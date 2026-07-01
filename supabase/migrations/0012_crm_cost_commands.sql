begin;

create or replace function public.crm_cost_command(
  p_tenant_id uuid, p_outlet_id uuid, p_staff_id uuid, p_action text, p_payload jsonb default '{}'::jsonb,
  p_idempotency_key uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_customer_id uuid;
  v_reward_id uuid;
  v_amount bigint;
  v_points_delta bigint;
  v_old_price bigint;
  v_new_price bigint;
  v_hpp bigint;
  v_sale_price bigint;
  v_result jsonb;
  v_is_mutation boolean;
  v_request_hash text;
  v_existing_hash text;
  v_existing_status text;
  v_existing_response jsonb;
  v_item_count integer;
  v_matched_count integer;
  v_category_id uuid;
  v_product_id uuid;
  v_name text;
  v_slug text;
  v_settings jsonb;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'payload must be an object'; end if;
  v_is_mutation := p_action in ('crm.saveCustomer','crm.deleteCustomer','crm.recordTransaction','crm.saveReward','crm.deleteReward','crm.adjustPoints',
    'cost.saveIngredient','cost.deleteIngredient','cost.adjustStock','cost.saveRecipe','cost.deleteRecipe',
    'cost.saveMenu','cost.deleteMenu','cost.saveSettings','cost.saveCategory','cost.deleteCategory');
  if v_is_mutation then
    if p_idempotency_key is null then raise exception 'idempotency key is required' using errcode='22023'; end if;
    v_request_hash := encode(extensions.digest(convert_to(jsonb_build_object('action',p_action,'payload',p_payload)::text,'UTF8'),'sha256'),'hex');
    insert into public.command_idempotency(tenant_id,outlet_id,command_type,idempotency_key,request_hash)
    values(p_tenant_id,p_outlet_id,'module_data',p_idempotency_key,v_request_hash)
    on conflict(tenant_id,outlet_id,command_type,idempotency_key) do nothing;
    if not found then
      select request_hash,status,response_body into v_existing_hash,v_existing_status,v_existing_response
      from public.command_idempotency where tenant_id=p_tenant_id and outlet_id=p_outlet_id and command_type='module_data'
        and idempotency_key=p_idempotency_key for update;
      if v_existing_hash<>v_request_hash then raise exception 'idempotency key reused with different payload' using errcode='23505'; end if;
      if v_existing_status='completed' then return v_existing_response; end if;
      raise exception 'idempotent command is already processing' using errcode='55000';
    end if;
  end if;

  case p_action
    when 'crm.dashboard' then
      select jsonb_build_object(
        'customers', count(*), 'points', coalesce(sum(points),0), 'totalSpent', coalesce(sum(projected_total_spent),0),
        'activeCustomers', count(*) filter (where status='active' and deleted_at is null)
      ) into v_result from (
        select c.*,
          case when coalesce(pos.visit_count,0)+coalesce(crm.visit_count,0)>0
            then coalesce(pos.total_spent,0)+coalesce(crm.total_spent,0)
            else c.total_spent
          end as projected_total_spent
        from public.crm_customers c
        left join lateral (
          select coalesce(sum(o.total),0) total_spent, count(*) visit_count
          from public.orders o
          where o.tenant_id=c.tenant_id and o.customer_phone=c.phone and o.deleted_at is null
            and o.payment_status in ('paid','partially_refunded') and o.order_status not in ('cancelled','voided')
        ) pos on true
        left join lateral (
          select coalesce(sum(t.amount),0) total_spent, count(*) visit_count
          from public.crm_transactions t
          where t.tenant_id=c.tenant_id and t.customer_id=c.id and t.deleted_at is null
        ) crm on true
        where c.tenant_id=p_tenant_id and c.deleted_at is null
      ) x;

    when 'crm.listCustomers' then
      select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)) into v_result from (
        select c.id,c.name,c.phone,c.email,c.points,
          case when coalesce(pos.visit_count,0)+coalesce(crm.visit_count,0)>0
            then coalesce(pos.total_spent,0)+coalesce(crm.total_spent,0)
            else c.total_spent
          end as total_spent,
          case when coalesce(pos.visit_count,0)+coalesce(crm.visit_count,0)>0
            then coalesce(pos.visit_count,0)+coalesce(crm.visit_count,0)
            else c.visit_count
          end as visit_count,
          c.region,c.city,c.tags,c.notes,
          nullif(greatest(
            coalesce(pos.last_transaction_at,'-infinity'::timestamptz),
            coalesce(crm.last_transaction_at,'-infinity'::timestamptz),
            coalesce(c.last_transaction_at,'-infinity'::timestamptz)
          ),'-infinity'::timestamptz) as last_transaction_at,
          c.status,c.created_at
        from public.crm_customers c
        left join lateral (
          select coalesce(sum(o.total),0) total_spent, count(*) visit_count, max(o.created_at) last_transaction_at
          from public.orders o
          where o.tenant_id=c.tenant_id and o.customer_phone=c.phone and o.deleted_at is null
            and o.payment_status in ('paid','partially_refunded') and o.order_status not in ('cancelled','voided')
        ) pos on true
        left join lateral (
          select coalesce(sum(t.amount),0) total_spent, count(*) visit_count, max(t.transaction_at) last_transaction_at
          from public.crm_transactions t
          where t.tenant_id=c.tenant_id and t.customer_id=c.id and t.deleted_at is null
        ) crm on true
        where c.tenant_id=p_tenant_id and c.deleted_at is null
          and (coalesce(p_payload->>'query','')='' or c.name ilike '%'||left(p_payload->>'query',100)||'%' or coalesce(c.phone,'') ilike '%'||left(p_payload->>'query',100)||'%')
        order by c.updated_at desc limit 200
      ) x;

    when 'crm.saveCustomer' then
      if nullif(trim(p_payload->>'name'),'') is null then raise exception 'customer name is required'; end if;
      v_id := coalesce(nullif(p_payload->>'id','')::uuid, gen_random_uuid());
      insert into public.crm_customers(id,tenant_id,name,phone,email,region,city,address_notes,tags,notes,status)
      values(v_id,p_tenant_id,left(trim(p_payload->>'name'),160),nullif(left(trim(p_payload->>'phone'),32),''),nullif(left(trim(p_payload->>'email'),254),''),
        nullif(left(trim(p_payload->>'region'),120),''),nullif(left(trim(p_payload->>'city'),120),''),nullif(left(trim(p_payload->>'addressNotes'),500),''),
        coalesce(p_payload->'tags','[]'::jsonb),nullif(left(trim(p_payload->>'notes'),1000),''),'active')
      on conflict(id) do update set name=excluded.name,phone=excluded.phone,email=excluded.email,region=excluded.region,city=excluded.city,
        address_notes=excluded.address_notes,tags=excluded.tags,notes=excluded.notes,updated_at=now()
      where crm_customers.tenant_id=p_tenant_id;
      v_result := jsonb_build_object('ok',true,'id',v_id);

    when 'crm.deleteCustomer' then
      v_id := (p_payload->>'id')::uuid;
      update public.crm_customers set deleted_at=now(),status='inactive',updated_at=now() where tenant_id=p_tenant_id and id=v_id and deleted_at is null;
      v_result := jsonb_build_object('ok',found);

    when 'crm.listTransactions' then
      select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)) into v_result from (
        select t.id,t.customer_id,c.name customer_name,t.amount,t.receipt_number,t.outlet_name,t.notes,t.transaction_at,'crm' source
        from public.crm_transactions t join public.crm_customers c on c.tenant_id=t.tenant_id and c.id=t.customer_id
        where t.tenant_id=p_tenant_id and t.deleted_at is null
        union all
        select o.id,c.id customer_id,coalesce(o.customer_name,c.name) customer_name,o.total amount,o.order_number receipt_number,
          out.name outlet_name,o.notes,o.created_at transaction_at,'pos' source
        from public.orders o
        join public.crm_customers c on c.tenant_id=o.tenant_id and c.phone=o.customer_phone and c.deleted_at is null
        left join public.outlets out on out.tenant_id=o.tenant_id and out.id=o.outlet_id
        where o.tenant_id=p_tenant_id and o.deleted_at is null
          and o.payment_status in ('paid','partially_refunded') and o.order_status not in ('cancelled','voided')
        order by transaction_at desc limit 200
      ) x;

    when 'crm.recordTransaction' then
      v_customer_id := (p_payload->>'customerId')::uuid;
      v_amount := (p_payload->>'amount')::bigint;
      v_points_delta := floor(v_amount / 20000.0)::bigint * 2;
      if v_amount < 0 or nullif(trim(p_payload->>'receiptNumber'),'') is null then raise exception 'invalid transaction'; end if;
      v_id := gen_random_uuid();
      insert into public.crm_transactions(id,tenant_id,customer_id,amount,receipt_number,outlet_name,notes,transaction_at)
      select v_id,p_tenant_id,v_customer_id,v_amount,left(trim(p_payload->>'receiptNumber'),100),o.name,nullif(left(trim(p_payload->>'notes'),500),''),now()
      from public.outlets o where o.tenant_id=p_tenant_id and o.id=p_outlet_id;
      if not found then raise exception 'outlet not found'; end if;
      update public.crm_customers set total_spent=total_spent+v_amount,visit_count=visit_count+1,points=points+v_points_delta,
        last_transaction_at=now(),updated_at=now() where tenant_id=p_tenant_id and id=v_customer_id and deleted_at is null;
      if not found then raise exception 'customer not found'; end if;
      if v_points_delta>0 then
        insert into public.crm_point_transactions(tenant_id,customer_id,points_delta,transaction_type,description,reference,created_by)
        values(p_tenant_id,v_customer_id,v_points_delta,'earn','Transaction points',p_payload->>'receiptNumber',p_staff_id::text);
      end if;
      v_result := jsonb_build_object('ok',true,'id',v_id);

    when 'crm.listRewards' then
      select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)) into v_result from (
        select id,title,description,points_required,is_active,is_unlimited,stock,expiry_start,expiry_end,hpp_cost,thumbnail_url
        from public.crm_rewards where tenant_id=p_tenant_id and deleted_at is null order by points_required,title limit 200
      ) x;

    when 'crm.saveReward' then
      if nullif(trim(p_payload->>'title'),'') is null then raise exception 'reward title is required'; end if;
      v_id := coalesce(nullif(p_payload->>'id','')::uuid,gen_random_uuid());
      insert into public.crm_rewards(id,tenant_id,title,description,points_required,is_active,is_unlimited,stock,hpp_cost)
      values(v_id,p_tenant_id,left(trim(p_payload->>'title'),160),nullif(left(trim(p_payload->>'description'),500),''),
        greatest((p_payload->>'pointsRequired')::bigint,0),coalesce((p_payload->>'isActive')::boolean,true),coalesce((p_payload->>'isUnlimited')::boolean,true),
        greatest(coalesce((p_payload->>'stock')::integer,0),0),greatest(coalesce((p_payload->>'hppCost')::bigint,0),0))
      on conflict(id) do update set title=excluded.title,description=excluded.description,points_required=excluded.points_required,is_active=excluded.is_active,
        is_unlimited=excluded.is_unlimited,stock=excluded.stock,hpp_cost=excluded.hpp_cost,updated_at=now() where crm_rewards.tenant_id=p_tenant_id;
      v_result := jsonb_build_object('ok',true,'id',v_id);

    when 'crm.deleteReward' then
      v_id := (p_payload->>'id')::uuid;
      update public.crm_rewards set deleted_at=now(),is_active=false,updated_at=now() where tenant_id=p_tenant_id and id=v_id and deleted_at is null;
      v_result := jsonb_build_object('ok',found);

    when 'crm.listPointTransactions' then
      select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)) into v_result from (
        select p.id,p.customer_id,c.name customer_name,p.reward_id,p.points_delta,p.transaction_type,p.description,p.reference,p.occurred_at
        from public.crm_point_transactions p join public.crm_customers c on c.tenant_id=p.tenant_id and c.id=p.customer_id
        where p.tenant_id=p_tenant_id and p.deleted_at is null order by p.occurred_at desc limit 200
      ) x;

    when 'crm.adjustPoints' then
      v_customer_id := (p_payload->>'customerId')::uuid;
      v_reward_id := nullif(p_payload->>'rewardId','')::uuid;
      v_points_delta := (p_payload->>'pointsDelta')::bigint;
      if v_points_delta=0 or nullif(trim(p_payload->>'description'),'') is null then raise exception 'invalid point adjustment'; end if;
      update public.crm_customers set points=points+v_points_delta,updated_at=now()
        where tenant_id=p_tenant_id and id=v_customer_id and deleted_at is null and points+v_points_delta>=0;
      if not found then raise exception 'customer not found or insufficient points'; end if;
      insert into public.crm_point_transactions(tenant_id,customer_id,reward_id,points_delta,transaction_type,description,reference,created_by)
      values(p_tenant_id,v_customer_id,v_reward_id,v_points_delta,case when v_points_delta<0 then 'redeem' else 'adjustment' end,
        left(trim(p_payload->>'description'),500),nullif(left(trim(p_payload->>'reference'),100),''),p_staff_id::text);
      if v_reward_id is not null and v_points_delta<0 then
        update public.crm_rewards set stock=case when is_unlimited then stock else stock-1 end,updated_at=now()
          where tenant_id=p_tenant_id and id=v_reward_id and deleted_at is null and is_active and (is_unlimited or stock>0);
        if not found then raise exception 'reward unavailable'; end if;
      end if;
      v_result := jsonb_build_object('ok',true);

    when 'cost.dashboard' then
      select jsonb_build_object('ingredients',count(*),'stockValue',coalesce(sum(round(stock_quantity*purchase_price/greatest(purchase_quantity,0.001))),0),
        'lowStock',count(*) filter(where stock_quantity<=minimum_stock)) into v_result
      from public.cost_ingredients where tenant_id=p_tenant_id and deleted_at is null;
      select v_result||jsonb_build_object('recipes',count(*),'averageFoodCostBps',coalesce(round(avg(food_cost_bps)),0)) into v_result
      from public.cost_recipes where tenant_id=p_tenant_id and deleted_at is null;

    when 'cost.listIngredients' then
      select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)) into v_result from (
        select id,name,category,purchase_price,purchase_quantity,unit,yield_ratio,stock_quantity,minimum_stock,supplier,updated_at
        from public.cost_ingredients where tenant_id=p_tenant_id and deleted_at is null
          and (coalesce(p_payload->>'query','')='' or name ilike '%'||left(p_payload->>'query',100)||'%') order by name limit 300
      ) x;

    when 'cost.saveIngredient' then
      if nullif(trim(p_payload->>'name'),'') is null then raise exception 'ingredient name is required'; end if;
      v_id := coalesce(nullif(p_payload->>'id','')::uuid,gen_random_uuid());
      v_new_price := greatest((p_payload->>'purchasePrice')::bigint,0);
      select purchase_price into v_old_price from public.cost_ingredients where tenant_id=p_tenant_id and id=v_id for update;
      insert into public.cost_ingredients(id,tenant_id,name,category,purchase_price,purchase_quantity,unit,yield_ratio,stock_quantity,minimum_stock,supplier)
      values(v_id,p_tenant_id,left(trim(p_payload->>'name'),160),nullif(left(trim(p_payload->>'category'),100),''),v_new_price,
        greatest((p_payload->>'purchaseQuantity')::numeric,0.001),nullif(left(trim(p_payload->>'unit'),32),''),
        greatest(least((p_payload->>'yieldRatio')::numeric,1),0.001),greatest(coalesce((p_payload->>'stockQuantity')::numeric,0),0),
        greatest(coalesce((p_payload->>'minimumStock')::numeric,0),0),nullif(left(trim(p_payload->>'supplier'),160),''))
      on conflict(id) do update set name=excluded.name,category=excluded.category,purchase_price=excluded.purchase_price,
        purchase_quantity=excluded.purchase_quantity,unit=excluded.unit,yield_ratio=excluded.yield_ratio,stock_quantity=excluded.stock_quantity,
        minimum_stock=excluded.minimum_stock,supplier=excluded.supplier,updated_at=now() where cost_ingredients.tenant_id=p_tenant_id;
      if v_old_price is distinct from v_new_price then
        insert into public.cost_price_history(tenant_id,ingredient_id,old_price,new_price,delta)
        values(p_tenant_id,v_id,coalesce(v_old_price,0),v_new_price,v_new_price-coalesce(v_old_price,0));
      end if;
      v_result := jsonb_build_object('ok',true,'id',v_id);

    when 'cost.deleteIngredient' then
      v_id := (p_payload->>'id')::uuid;
      update public.cost_ingredients set deleted_at=now(),updated_at=now() where tenant_id=p_tenant_id and id=v_id and deleted_at is null;
      v_result := jsonb_build_object('ok',found);

    when 'cost.adjustStock' then
      v_id := (p_payload->>'id')::uuid;
      update public.cost_ingredients
      set stock_quantity = greatest(coalesce((p_payload->>'stockQuantity')::numeric, stock_quantity), 0),
          updated_at=now()
      where tenant_id=p_tenant_id and id=v_id and deleted_at is null;
      v_result := jsonb_build_object('ok',found);

    when 'cost.listRecipes' then
      select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)) into v_result from (
        select id,name,category,status,hpp_total,sale_price,food_cost_bps,margin,items,yield_total,yield_unit,notes,updated_at
        from public.cost_recipes where tenant_id=p_tenant_id and deleted_at is null order by updated_at desc limit 200
      ) x;

    when 'cost.saveRecipe' then
      if nullif(trim(p_payload->>'name'),'') is null or jsonb_typeof(coalesce(p_payload->'items','[]'::jsonb))<>'array' then raise exception 'invalid recipe'; end if;
      v_item_count := jsonb_array_length(coalesce(p_payload->'items','[]'::jsonb));
      if v_item_count<1 or v_item_count>100 then raise exception 'recipe must contain 1 to 100 ingredients'; end if;
      v_id := coalesce(nullif(p_payload->>'id','')::uuid,gen_random_uuid());
      select coalesce(round(sum(
          case when item->>'type'='recipe'
            then (r.hpp_total/greatest(r.yield_total,0.001))*(item->>'quantity')::numeric
            else (i.purchase_price/greatest(i.purchase_quantity,0.001)/greatest(i.yield_ratio,0.001))*(item->>'quantity')::numeric
          end
        )),0),
        count(*) filter (where (item->>'type'='recipe' and r.id is not null) or (coalesce(item->>'type','bahan')<>'recipe' and i.id is not null))
        into v_hpp,v_matched_count from jsonb_array_elements(coalesce(p_payload->'items','[]'::jsonb)) item
        left join public.cost_ingredients i on coalesce(item->>'type','bahan')<>'recipe'
          and i.tenant_id=p_tenant_id and i.id=coalesce(item->>'ingredientId',item->>'refId')::uuid and i.deleted_at is null
        left join public.cost_recipes r on item->>'type'='recipe'
          and r.tenant_id=p_tenant_id and r.id=(item->>'refId')::uuid and r.deleted_at is null;
      if v_matched_count<>v_item_count or exists(select 1 from jsonb_array_elements(p_payload->'items') item where (item->>'quantity')::numeric<=0) then
        raise exception 'recipe contains an invalid ingredient or quantity';
      end if;
      v_hpp := coalesce(v_hpp,0); v_sale_price := greatest(coalesce((p_payload->>'salePrice')::bigint,0),0);
      insert into public.cost_recipes(id,tenant_id,name,category,status,hpp_total,sale_price,food_cost_bps,margin,items,yield_total,yield_unit,notes)
      values(v_id,p_tenant_id,left(trim(p_payload->>'name'),160),nullif(left(trim(p_payload->>'category'),100),''),
        case when p_payload->>'status'='active' then 'active' else 'draft' end,v_hpp,v_sale_price,
        case when v_sale_price>0 then round(v_hpp*10000.0/v_sale_price) else 0 end,v_sale_price-v_hpp,coalesce(p_payload->'items','[]'::jsonb),
        greatest(coalesce((p_payload->>'yieldTotal')::numeric,1),0.001),nullif(left(trim(p_payload->>'yieldUnit'),32),''),nullif(left(trim(p_payload->>'notes'),1000),''))
      on conflict(id) do update set name=excluded.name,category=excluded.category,status=excluded.status,hpp_total=excluded.hpp_total,
        sale_price=excluded.sale_price,food_cost_bps=excluded.food_cost_bps,margin=excluded.margin,items=excluded.items,yield_total=excluded.yield_total,
        yield_unit=excluded.yield_unit,notes=excluded.notes,iteration=cost_recipes.iteration+1,updated_at=now() where cost_recipes.tenant_id=p_tenant_id;
      v_result := jsonb_build_object('ok',true,'id',v_id,'hppTotal',v_hpp);

    when 'cost.deleteRecipe' then
      v_id := (p_payload->>'id')::uuid;
      update public.cost_recipes set deleted_at=now(),updated_at=now() where tenant_id=p_tenant_id and id=v_id and deleted_at is null;
      v_result := jsonb_build_object('ok',found);

    when 'cost.listMenus' then
      select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)) into v_result from (
        select p.id,p.name,c.name category,p.unit_price sale_price,p.cost_amount hpp_total,
          case when p.unit_price>0 then round(p.cost_amount*10000.0/p.unit_price)::integer else 0 end food_cost_bps,
          p.unit_price-p.cost_amount margin,coalesce(r.items,'[]'::jsonb) items,
          coalesce(r.notes,p.description) notes,p.image_url,p.is_sold_out,p.updated_at
        from public.products p
        join public.categories c on c.tenant_id=p.tenant_id and c.id=p.category_id
        left join lateral (
          select items,notes from public.cost_recipes r
          where r.tenant_id=p.tenant_id and r.name=p.name and r.deleted_at is null
          order by r.updated_at desc limit 1
        ) r on true
        where p.tenant_id=p_tenant_id and p.deleted_at is null and p.status='active'
        order by p.name limit 300
      ) x;

    when 'cost.saveMenu' then
      if nullif(trim(p_payload->>'name'),'') is null then raise exception 'menu name is required'; end if;
      v_id := coalesce(nullif(p_payload->>'id','')::uuid, gen_random_uuid());
      v_name := left(trim(p_payload->>'name'),160);
      select id into v_category_id from public.categories
      where tenant_id=p_tenant_id and deleted_at is null and lower(name)=lower(coalesce(nullif(trim(p_payload->>'category'),''),'Menu'))
      limit 1;
      if v_category_id is null then
        v_category_id := gen_random_uuid();
        v_slug := lower(regexp_replace(coalesce(nullif(trim(p_payload->>'category'),''),'Menu'),'[^a-zA-Z0-9]+','-','g'))||'-'||left(v_category_id::text,8);
        insert into public.categories(id,tenant_id,name,slug,status)
        values(v_category_id,p_tenant_id,left(coalesce(nullif(trim(p_payload->>'category'),''),'Menu'),120),v_slug,'active');
      end if;
      v_hpp := greatest(coalesce((p_payload->>'totalHpp')::bigint,(p_payload->>'hppTotal')::bigint,0),0);
      v_sale_price := greatest(coalesce((p_payload->>'salePrice')::bigint,(p_payload->>'hargaJual')::bigint,0),0);
      v_slug := lower(regexp_replace(v_name,'[^a-zA-Z0-9]+','-','g'))||'-'||left(v_id::text,8);
      insert into public.products(id,tenant_id,category_id,name,slug,description,unit_price,cost_amount,image_url,is_sold_out,status)
      values(v_id,p_tenant_id,v_category_id,v_name,v_slug,nullif(left(trim(p_payload->>'notes'),1000),''),v_sale_price,v_hpp,
        nullif(left(trim(coalesce(p_payload->>'imageUrl',p_payload->>'photoURL')),500),''),coalesce((p_payload->>'isSoldOut')::boolean,false),'active')
      on conflict(id) do update set category_id=excluded.category_id,name=excluded.name,description=excluded.description,
        unit_price=excluded.unit_price,cost_amount=excluded.cost_amount,image_url=coalesce(excluded.image_url,products.image_url),
        is_sold_out=excluded.is_sold_out,updated_at=now(),deleted_at=null
      where products.tenant_id=p_tenant_id;
      select id into v_product_id from public.cost_recipes
      where tenant_id=p_tenant_id and name=v_name and deleted_at is null order by updated_at desc limit 1;
      v_product_id := coalesce(v_product_id,gen_random_uuid());
      insert into public.cost_recipes(id,tenant_id,name,category,status,hpp_total,sale_price,food_cost_bps,margin,items,yield_total,yield_unit,notes)
      values(v_product_id,p_tenant_id,v_name,nullif(left(trim(p_payload->>'category'),100),''),'active',v_hpp,v_sale_price,
        case when v_sale_price>0 then round(v_hpp*10000.0/v_sale_price) else 0 end,v_sale_price-v_hpp,
        coalesce(p_payload->'items','[]'::jsonb),1,'porsi',nullif(left(trim(p_payload->>'notes'),1000),''))
      on conflict(id) do update set name=excluded.name,category=excluded.category,status='active',hpp_total=excluded.hpp_total,
        sale_price=excluded.sale_price,food_cost_bps=excluded.food_cost_bps,margin=excluded.margin,items=excluded.items,
        notes=excluded.notes,updated_at=now(),deleted_at=null where cost_recipes.tenant_id=p_tenant_id;
      v_result := jsonb_build_object('ok',true,'id',v_id);

    when 'cost.deleteMenu' then
      v_id := (p_payload->>'id')::uuid;
      select name into v_name from public.products where tenant_id=p_tenant_id and id=v_id and deleted_at is null;
      update public.products set deleted_at=now(),status='inactive',updated_at=now() where tenant_id=p_tenant_id and id=v_id and deleted_at is null;
      if v_name is not null then
        update public.cost_recipes set deleted_at=now(),updated_at=now() where tenant_id=p_tenant_id and name=v_name and deleted_at is null;
      end if;
      v_result := jsonb_build_object('ok',found);

    when 'cost.listPriceHistory' then
      select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)) into v_result from (
        select h.id,h.ingredient_id,i.name ingredient_name,h.old_price,h.new_price,h.delta,h.created_at
        from public.cost_price_history h join public.cost_ingredients i on i.tenant_id=h.tenant_id and i.id=h.ingredient_id
        where h.tenant_id=p_tenant_id and h.deleted_at is null order by h.created_at desc limit 300
      ) x;

    when 'cost.getSettings' then
      select value into v_settings from public.settings where tenant_id=p_tenant_id and outlet_id is not distinct from p_outlet_id
        and key='cost.settings' and deleted_at is null limit 1;
      v_result := jsonb_build_object('settings',coalesce(v_settings,'{}'::jsonb));

    when 'cost.saveSettings' then
      v_settings := coalesce(p_payload->'settings',p_payload);
      if jsonb_typeof(v_settings)<>'object' then raise exception 'settings must be an object'; end if;
      insert into public.settings(tenant_id,outlet_id,key,value)
      values(p_tenant_id,p_outlet_id,'cost.settings',v_settings)
      on conflict(tenant_id,outlet_id,key) do update set value=excluded.value,updated_at=now(),deleted_at=null;
      v_result := jsonb_build_object('ok',true,'settings',v_settings);

    when 'cost.listCategories' then
      if coalesce(p_payload->>'group','menu')='menu' then
        select jsonb_build_object('items',coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'group','menu') order by name),'[]'::jsonb))
        into v_result from public.categories where tenant_id=p_tenant_id and deleted_at is null and status='active';
      else
        select value into v_settings from public.settings where tenant_id=p_tenant_id and outlet_id is not distinct from p_outlet_id
          and key='cost.categories.'||coalesce(p_payload->>'group','ingredient') and deleted_at is null limit 1;
        v_result := jsonb_build_object('items',coalesce(v_settings,'[]'::jsonb));
      end if;

    when 'cost.saveCategory' then
      if nullif(trim(p_payload->>'name'),'') is null then raise exception 'category name is required'; end if;
      if coalesce(p_payload->>'group','menu')='menu' then
        v_id := coalesce(nullif(p_payload->>'id','')::uuid,gen_random_uuid());
        v_name := left(trim(p_payload->>'name'),120);
        v_slug := lower(regexp_replace(v_name,'[^a-zA-Z0-9]+','-','g'))||'-'||left(v_id::text,8);
        insert into public.categories(id,tenant_id,name,slug,status)
        values(v_id,p_tenant_id,v_name,v_slug,'active')
        on conflict(id) do update set name=excluded.name,slug=excluded.slug,status='active',updated_at=now(),deleted_at=null
        where categories.tenant_id=p_tenant_id;
      else
        v_id := coalesce(nullif(p_payload->>'id','')::uuid,gen_random_uuid());
        select coalesce(value,'[]'::jsonb) into v_settings from public.settings
        where tenant_id=p_tenant_id and outlet_id is not distinct from p_outlet_id and key='cost.categories.'||coalesce(p_payload->>'group','ingredient') and deleted_at is null limit 1;
        v_settings := coalesce((select jsonb_agg(item) from (
          select case when item->>'id'=v_id::text then jsonb_build_object('id',v_id,'name',left(trim(p_payload->>'name'),120),'group',coalesce(p_payload->>'group','ingredient')) else item end item
          from jsonb_array_elements(coalesce(v_settings,'[]'::jsonb)) item
          union all
          select jsonb_build_object('id',v_id,'name',left(trim(p_payload->>'name'),120),'group',coalesce(p_payload->>'group','ingredient'))
          where not exists(select 1 from jsonb_array_elements(coalesce(v_settings,'[]'::jsonb)) item where item->>'id'=v_id::text)
        ) s),'[]'::jsonb);
        insert into public.settings(tenant_id,outlet_id,key,value)
        values(p_tenant_id,p_outlet_id,'cost.categories.'||coalesce(p_payload->>'group','ingredient'),v_settings)
        on conflict(tenant_id,outlet_id,key) do update set value=excluded.value,updated_at=now(),deleted_at=null;
      end if;
      v_result := jsonb_build_object('ok',true,'id',v_id);

    when 'cost.deleteCategory' then
      v_id := (p_payload->>'id')::uuid;
      if coalesce(p_payload->>'group','menu')='menu' then
        update public.categories set status='inactive',deleted_at=now(),updated_at=now() where tenant_id=p_tenant_id and id=v_id;
      else
        select coalesce(value,'[]'::jsonb) into v_settings from public.settings
        where tenant_id=p_tenant_id and outlet_id is not distinct from p_outlet_id and key='cost.categories.'||coalesce(p_payload->>'group','ingredient') and deleted_at is null limit 1;
        v_settings := coalesce((select jsonb_agg(item) from jsonb_array_elements(coalesce(v_settings,'[]'::jsonb)) item where item->>'id'<>v_id::text),'[]'::jsonb);
        insert into public.settings(tenant_id,outlet_id,key,value)
        values(p_tenant_id,p_outlet_id,'cost.categories.'||coalesce(p_payload->>'group','ingredient'),v_settings)
        on conflict(tenant_id,outlet_id,key) do update set value=excluded.value,updated_at=now(),deleted_at=null;
      end if;
      v_result := jsonb_build_object('ok',true);

    else raise exception 'unsupported action';
  end case;
  v_result := coalesce(v_result,'{}'::jsonb);
  if v_is_mutation then
    insert into public.audit_events(tenant_id,outlet_id,actor_staff_id,event_type,entity_type,entity_id,request_id,details)
    values(p_tenant_id,p_outlet_id,p_staff_id,p_action,split_part(p_action,'.',1),coalesce(v_id,v_customer_id),p_idempotency_key,
      jsonb_build_object('action',p_action));
    update public.command_idempotency set status='completed',response_status=200,response_body=v_result,completed_at=now()
    where tenant_id=p_tenant_id and outlet_id=p_outlet_id and command_type='module_data' and idempotency_key=p_idempotency_key;
  end if;
  return v_result;
end;
$$;

revoke all on function public.crm_cost_command(uuid,uuid,uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.crm_cost_command(uuid,uuid,uuid,text,jsonb,uuid) to service_role;

commit;
