begin;

alter table public.cost_recipes add column if not exists is_menu boolean not null default false;
alter table public.cost_recipes add column if not exists include_overhead boolean not null default true;
alter table public.cost_recipes add column if not exists include_labor boolean not null default true;
alter table public.cost_recipes add column if not exists include_other_cost boolean not null default false;
alter table public.cost_recipes add column if not exists hpp_ingredients bigint not null default 0;
alter table public.cost_recipes add column if not exists overhead_amount bigint not null default 0;
alter table public.cost_recipes add column if not exists labor_amount bigint not null default 0;
alter table public.cost_recipes add column if not exists other_cost_amount bigint not null default 0;
alter table public.cost_recipes add column if not exists suggested_price bigint not null default 0;
alter table public.cost_recipes add column if not exists image_url text;

alter table public.cost_price_history add column if not exists notes text;
alter table public.cost_price_history add column if not exists updated_by text;

create table if not exists public.cost_inventory_logs (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id),
  ingredient_id uuid not null, log_type text not null check(log_type in ('masuk','keluar','adjust')),
  quantity numeric(14,3) not null default 0, old_stock numeric(14,3) not null default 0,
  new_stock numeric(14,3) not null default 0, unit text, notes text, created_by text,
  created_at timestamptz not null default now(), deleted_at timestamptz,
  foreign key(tenant_id,ingredient_id) references public.cost_ingredients(tenant_id,id)
);
alter table public.cost_inventory_logs enable row level security;
revoke all on public.cost_inventory_logs from anon,authenticated;

create or replace function public.recalculate_cost_recipes(p_tenant_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_pass integer;
  v_settings jsonb;
  v_target numeric;
  v_overhead numeric;
  v_labor numeric;
  v_other numeric;
begin
  -- cascade cost recalculation: refresh stale ingredient/sub-recipe costs through nested recipes and menus.
  select value into v_settings from public.settings
  where tenant_id=p_tenant_id and key='cost.settings' and deleted_at is null order by updated_at desc limit 1;
  v_settings := coalesce(v_settings,'{}'::jsonb);
  v_target := greatest(coalesce((v_settings->>'target')::numeric,35),0.001);
  v_overhead := coalesce((v_settings->>'overhead')::numeric,15);
  v_labor := coalesce((v_settings->>'labor')::numeric,20);
  v_other := coalesce((v_settings->>'biayaLain')::numeric,0);

  for v_pass in 1..8 loop
    with recalculated as (
      select r.id,
        coalesce(calc.items,'[]'::jsonb) items,
        coalesce(round(calc.hpp),0)::bigint hpp_ingredients
      from public.cost_recipes r
      cross join lateral (
        select jsonb_agg(
            item || jsonb_build_object(
              'hargaPerUnit', unit_cost,
              'subtotal', round(qty * unit_cost),
              'quantity', qty,
              'qty', qty
            ) order by ord
          ) items,
          sum(qty * unit_cost) hpp
        from jsonb_array_elements(coalesce(r.items,'[]'::jsonb)) with ordinality raw(item,ord)
        cross join lateral (
          select greatest(coalesce(nullif(item->>'quantity','')::numeric,nullif(item->>'qty','')::numeric,1),0.001) qty
        ) q
        left join public.cost_ingredients i on coalesce(item->>'type','bahan')<>'recipe'
          and i.tenant_id=p_tenant_id and i.id=nullif(coalesce(item->>'ingredientId',item->>'refId'),'')::uuid and i.deleted_at is null
        left join public.cost_recipes sub on item->>'type'='recipe'
          and sub.tenant_id=p_tenant_id and sub.id=nullif(item->>'refId','')::uuid and sub.deleted_at is null
        cross join lateral (
          select case when item->>'type'='recipe'
            then coalesce(sub.hpp_total / greatest(sub.yield_total,0.001),0)
            else coalesce(i.purchase_price / greatest(i.purchase_quantity,0.001) / greatest(i.yield_ratio,0.001),0)
          end unit_cost
        ) c
      ) calc
      where r.tenant_id=p_tenant_id and r.deleted_at is null
    ),
    totals as (
      select id, items, hpp_ingredients,
        round(hpp_ingredients * v_overhead / 100.0)::bigint overhead_amount,
        round(hpp_ingredients * v_labor / 100.0)::bigint labor_amount,
        round(hpp_ingredients * v_other / 100.0)::bigint other_cost_amount
      from recalculated
    )
    update public.cost_recipes r
    set items=totals.items,
      hpp_ingredients=totals.hpp_ingredients,
      overhead_amount=case when r.is_menu then totals.overhead_amount else 0 end,
      labor_amount=case when r.is_menu then totals.labor_amount else 0 end,
      other_cost_amount=case when r.is_menu then totals.other_cost_amount else 0 end,
      hpp_total=totals.hpp_ingredients
        + case when r.is_menu and r.include_overhead then totals.overhead_amount else 0 end
        + case when r.is_menu and r.include_labor then totals.labor_amount else 0 end
        + case when r.is_menu and r.include_other_cost then totals.other_cost_amount else 0 end,
      food_cost_bps=case when r.sale_price>0 then round((totals.hpp_ingredients
        + case when r.is_menu and r.include_overhead then totals.overhead_amount else 0 end
        + case when r.is_menu and r.include_labor then totals.labor_amount else 0 end
        + case when r.is_menu and r.include_other_cost then totals.other_cost_amount else 0 end) * 10000.0 / r.sale_price)::integer else 0 end,
      margin=r.sale_price - (totals.hpp_ingredients
        + case when r.is_menu and r.include_overhead then totals.overhead_amount else 0 end
        + case when r.is_menu and r.include_labor then totals.labor_amount else 0 end
        + case when r.is_menu and r.include_other_cost then totals.other_cost_amount else 0 end),
      suggested_price=case when r.is_menu then round((totals.hpp_ingredients
        + case when r.include_overhead then totals.overhead_amount else 0 end
        + case when r.include_labor then totals.labor_amount else 0 end
        + case when r.include_other_cost then totals.other_cost_amount else 0 end) * 100.0 / v_target)::bigint else 0 end,
      updated_at=now()
    from totals
    where r.id=totals.id and r.tenant_id=p_tenant_id;
  end loop;

  update public.products p
  set cost_amount=r.hpp_total, unit_price=r.sale_price, image_url=coalesce(r.image_url,p.image_url), updated_at=now()
  from public.cost_recipes r
  where p.tenant_id=p_tenant_id and r.tenant_id=p_tenant_id and r.is_menu and r.deleted_at is null
    and p.deleted_at is null and (p.id=r.id or p.name=r.name);
end;
$$;

create or replace function public.cost_command(
  p_tenant_id uuid, p_outlet_id uuid, p_staff_id uuid, p_action text, p_payload jsonb default '{}'::jsonb,
  p_idempotency_key uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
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
  v_name text;
  v_slug text;
  v_settings jsonb;
  v_stock_old numeric;
  v_stock_new numeric;
  v_qty numeric;
  v_log_type text;
  v_hpp_ingredients bigint;
  v_overhead bigint;
  v_labor bigint;
  v_other bigint;
  v_target numeric;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'payload must be an object'; end if;
  v_is_mutation := p_action in (
    'cost.saveIngredient','cost.deleteIngredient','cost.adjustStock','cost.updateIngredientPrice',
    'cost.saveRecipe','cost.promoteRecipe','cost.deleteRecipe','cost.saveMenu','cost.deleteMenu',
    'cost.saveSettings','cost.saveCategory','cost.deleteCategory'
  );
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
    when 'cost.dashboard' then
      select jsonb_build_object('ingredients',count(*),'stockValue',coalesce(sum(round(stock_quantity*purchase_price/greatest(purchase_quantity,0.001))),0),
        'lowStock',count(*) filter(where stock_quantity<=minimum_stock)) into v_result
      from public.cost_ingredients where tenant_id=p_tenant_id and deleted_at is null;
      select v_result||jsonb_build_object('recipes',count(*) filter(where not is_menu),'menus',count(*) filter(where is_menu),
        'averageFoodCostBps',coalesce(round(avg(food_cost_bps) filter (where is_menu)),0)) into v_result
      from public.cost_recipes where tenant_id=p_tenant_id and deleted_at is null;

    when 'cost.listIngredients' then
      select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)) into v_result from (
        select id,name,category,purchase_price,purchase_quantity,unit,yield_ratio,stock_quantity,minimum_stock,supplier,updated_at
        from public.cost_ingredients where tenant_id=p_tenant_id and deleted_at is null
          and (coalesce(p_payload->>'query','')='' or name ilike '%'||left(p_payload->>'query',100)||'%') order by name limit 500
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
        insert into public.cost_price_history(tenant_id,ingredient_id,old_price,new_price,delta,notes,updated_by)
        values(p_tenant_id,v_id,coalesce(v_old_price,0),v_new_price,v_new_price-coalesce(v_old_price,0),
          nullif(left(trim(p_payload->>'notes'),500),''),p_staff_id::text);
        perform public.recalculate_cost_recipes(p_tenant_id);
      end if;
      v_result := jsonb_build_object('ok',true,'id',v_id);

    when 'cost.updateIngredientPrice' then
      v_id := (p_payload->>'id')::uuid;
      v_new_price := greatest((p_payload->>'purchasePrice')::bigint,0);
      select purchase_price into v_old_price from public.cost_ingredients where tenant_id=p_tenant_id and id=v_id and deleted_at is null for update;
      if not found then raise exception 'ingredient not found'; end if;
      update public.cost_ingredients set purchase_price=v_new_price,updated_at=now() where tenant_id=p_tenant_id and id=v_id;
      insert into public.cost_price_history(tenant_id,ingredient_id,old_price,new_price,delta,notes,updated_by)
      values(p_tenant_id,v_id,coalesce(v_old_price,0),v_new_price,v_new_price-coalesce(v_old_price,0),
        nullif(left(trim(p_payload->>'notes'),500),''),p_staff_id::text);
      perform public.recalculate_cost_recipes(p_tenant_id);
      v_result := jsonb_build_object('ok',true,'id',v_id);

    when 'cost.deleteIngredient' then
      v_id := (p_payload->>'id')::uuid;
      update public.cost_ingredients set deleted_at=now(),updated_at=now() where tenant_id=p_tenant_id and id=v_id and deleted_at is null;
      v_result := jsonb_build_object('ok',found);

    when 'cost.adjustStock' then
      v_id := (p_payload->>'id')::uuid;
      v_log_type := case when p_payload->>'type' in ('masuk','keluar','adjust') then p_payload->>'type' else 'adjust' end;
      select stock_quantity into v_stock_old from public.cost_ingredients where tenant_id=p_tenant_id and id=v_id and deleted_at is null for update;
      if not found then raise exception 'ingredient not found'; end if;
      v_qty := coalesce((p_payload->>'quantity')::numeric,(p_payload->>'qty')::numeric,0);
      v_stock_new := case
        when p_payload ? 'stockQuantity' then greatest((p_payload->>'stockQuantity')::numeric,0)
        when v_log_type='masuk' then greatest(v_stock_old+v_qty,0)
        when v_log_type='keluar' then greatest(v_stock_old-v_qty,0)
        else greatest(v_qty,0)
      end;
      update public.cost_ingredients set stock_quantity=v_stock_new,updated_at=now() where tenant_id=p_tenant_id and id=v_id;
      insert into public.cost_inventory_logs(tenant_id,ingredient_id,log_type,quantity,old_stock,new_stock,unit,notes,created_by)
      select p_tenant_id,id,v_log_type,abs(v_stock_new-v_stock_old),v_stock_old,v_stock_new,unit,nullif(left(trim(p_payload->>'notes'),500),''),p_staff_id::text
      from public.cost_ingredients where tenant_id=p_tenant_id and id=v_id;
      v_result := jsonb_build_object('ok',true,'id',v_id,'stockQuantity',v_stock_new);

    when 'cost.listInventoryLogs' then
      select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)) into v_result from (
        select l.id,l.ingredient_id,i.name ingredient_name,l.log_type,l.quantity,l.old_stock,l.new_stock,l.unit,l.notes,l.created_by,l.created_at
        from public.cost_inventory_logs l join public.cost_ingredients i on i.tenant_id=l.tenant_id and i.id=l.ingredient_id
        where l.tenant_id=p_tenant_id and l.deleted_at is null order by l.created_at desc limit 300
      ) x;

    when 'cost.listRecipes' then
      select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)) into v_result from (
        select id,name,category,status,hpp_total,sale_price,food_cost_bps,margin,iteration,responsible_chef,items,
          yield_total,yield_unit,notes,updated_at
        from public.cost_recipes where tenant_id=p_tenant_id and deleted_at is null and not is_menu order by updated_at desc limit 300
      ) x;

    when 'cost.saveRecipe' then
      if nullif(trim(p_payload->>'name'),'') is null or jsonb_typeof(coalesce(p_payload->'items','[]'::jsonb))<>'array' then raise exception 'invalid recipe'; end if;
      v_item_count := jsonb_array_length(coalesce(p_payload->'items','[]'::jsonb));
      if v_item_count<1 or v_item_count>100 then raise exception 'recipe must contain 1 to 100 ingredients'; end if;
      v_id := coalesce(nullif(p_payload->>'id','')::uuid,gen_random_uuid());
      select coalesce(round(sum(case when item->>'type'='recipe'
            then (r.hpp_total/greatest(r.yield_total,0.001))*coalesce(nullif(item->>'quantity','')::numeric,nullif(item->>'qty','')::numeric,1)
            else (i.purchase_price/greatest(i.purchase_quantity,0.001)/greatest(i.yield_ratio,0.001))*coalesce(nullif(item->>'quantity','')::numeric,nullif(item->>'qty','')::numeric,1)
          end)),0),
        count(*) filter (where (item->>'type'='recipe' and r.id is not null) or (coalesce(item->>'type','bahan')<>'recipe' and i.id is not null))
        into v_hpp,v_matched_count from jsonb_array_elements(coalesce(p_payload->'items','[]'::jsonb)) item
        left join public.cost_ingredients i on coalesce(item->>'type','bahan')<>'recipe'
          and i.tenant_id=p_tenant_id and i.id=nullif(coalesce(item->>'ingredientId',item->>'refId'),'')::uuid and i.deleted_at is null
        left join public.cost_recipes r on item->>'type'='recipe'
          and r.tenant_id=p_tenant_id and r.id=nullif(item->>'refId','')::uuid and r.deleted_at is null;
      if v_matched_count<>v_item_count then raise exception 'recipe contains an invalid ingredient or recipe'; end if;
      v_sale_price := greatest(coalesce((p_payload->>'salePrice')::bigint,0),0);
      insert into public.cost_recipes(id,tenant_id,name,category,status,is_menu,hpp_total,hpp_ingredients,sale_price,food_cost_bps,margin,items,yield_total,yield_unit,notes,responsible_chef,iteration)
      values(v_id,p_tenant_id,left(trim(p_payload->>'name'),160),nullif(left(trim(p_payload->>'category'),100),''),
        case when p_payload->>'status' in ('active','final') then 'active' else 'draft' end,false,v_hpp,v_hpp,v_sale_price,
        case when v_sale_price>0 then round(v_hpp*10000.0/v_sale_price) else 0 end,v_sale_price-v_hpp,coalesce(p_payload->'items','[]'::jsonb),
        greatest(coalesce((p_payload->>'yieldTotal')::numeric,1),0.001),nullif(left(trim(p_payload->>'yieldUnit'),32),''),
        nullif(left(trim(p_payload->>'notes'),2000),''),nullif(left(trim(coalesce(p_payload->>'responsibleChef',p_payload->>'chefPenanggung')),160),''),
        greatest(coalesce((p_payload->>'iteration')::integer,(p_payload->>'iterasi')::integer,1),1))
      on conflict(id) do update set name=excluded.name,category=excluded.category,status=excluded.status,is_menu=false,hpp_total=excluded.hpp_total,
        hpp_ingredients=excluded.hpp_ingredients,sale_price=excluded.sale_price,food_cost_bps=excluded.food_cost_bps,margin=excluded.margin,
        items=excluded.items,yield_total=excluded.yield_total,yield_unit=excluded.yield_unit,notes=excluded.notes,
        responsible_chef=excluded.responsible_chef,iteration=excluded.iteration,updated_at=now(),deleted_at=null
      where cost_recipes.tenant_id=p_tenant_id;
      perform public.recalculate_cost_recipes(p_tenant_id);
      v_result := jsonb_build_object('ok',true,'id',v_id,'hppTotal',v_hpp);

    when 'cost.promoteRecipe' then
      v_id := (p_payload->>'id')::uuid;
      update public.cost_recipes set status='active',updated_at=now() where tenant_id=p_tenant_id and id=v_id and deleted_at is null and not is_menu;
      v_result := jsonb_build_object('ok',found,'id',v_id);

    when 'cost.deleteRecipe' then
      v_id := (p_payload->>'id')::uuid;
      update public.cost_recipes set deleted_at=now(),updated_at=now() where tenant_id=p_tenant_id and id=v_id and deleted_at is null and not is_menu;
      v_result := jsonb_build_object('ok',found);

    when 'cost.listMenus' then
      select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)) into v_result from (
        select p.id,p.name,c.name category,p.unit_price sale_price,p.cost_amount hpp_total,
          case when p.unit_price>0 then round(p.cost_amount*10000.0/p.unit_price)::integer else 0 end food_cost_bps,
          p.unit_price-p.cost_amount margin,coalesce(r.items,'[]'::jsonb) items,coalesce(r.notes,p.description) notes,
          coalesce(r.hpp_ingredients,p.cost_amount) hpp_ingredients,r.overhead_amount,r.labor_amount,r.other_cost_amount,
          r.include_overhead,r.include_labor,r.include_other_cost,r.suggested_price,coalesce(r.image_url,p.image_url) image_url,
          p.is_sold_out,p.updated_at
        from public.products p
        join public.categories c on c.tenant_id=p.tenant_id and c.id=p.category_id
        left join public.cost_recipes r on r.tenant_id=p.tenant_id and r.deleted_at is null and (r.id=p.id or r.name=p.name) and r.is_menu
        where p.tenant_id=p_tenant_id and p.deleted_at is null and p.status='active'
        order by p.name limit 500
      ) x;

    when 'cost.saveMenu' then
      if nullif(trim(p_payload->>'name'),'') is null then raise exception 'menu name is required'; end if;
      v_id := coalesce(nullif(p_payload->>'id','')::uuid, gen_random_uuid());
      v_name := left(trim(p_payload->>'name'),160);
      select id into v_category_id from public.categories
      where tenant_id=p_tenant_id and deleted_at is null and lower(name)=lower(coalesce(nullif(trim(p_payload->>'category'),''),'Menu')) limit 1;
      if v_category_id is null then
        v_category_id := gen_random_uuid();
        v_slug := lower(regexp_replace(coalesce(nullif(trim(p_payload->>'category'),''),'Menu'),'[^a-zA-Z0-9]+','-','g'))||'-'||left(v_category_id::text,8);
        insert into public.categories(id,tenant_id,name,slug,status)
        values(v_category_id,p_tenant_id,left(coalesce(nullif(trim(p_payload->>'category'),''),'Menu'),120),v_slug,'active');
      end if;
      v_hpp_ingredients := greatest(coalesce((p_payload->>'hppBahan')::bigint,(p_payload->>'hppIngredients')::bigint,0),0);
      v_overhead := greatest(coalesce((p_payload->>'overhead')::bigint,(p_payload->>'overheadAmount')::bigint,0),0);
      v_labor := greatest(coalesce((p_payload->>'labor')::bigint,(p_payload->>'laborAmount')::bigint,0),0);
      v_other := greatest(coalesce((p_payload->>'biayaLain')::bigint,(p_payload->>'otherCostAmount')::bigint,0),0);
      v_hpp := greatest(coalesce((p_payload->>'totalHpp')::bigint,(p_payload->>'hppTotal')::bigint,
        v_hpp_ingredients + case when coalesce((p_payload->>'includeOverhead')::boolean,true) then v_overhead else 0 end
        + case when coalesce((p_payload->>'includeLabor')::boolean,true) then v_labor else 0 end
        + case when coalesce((p_payload->>'includeBiayaLain')::boolean,false) then v_other else 0 end),0);
      v_sale_price := greatest(coalesce((p_payload->>'salePrice')::bigint,(p_payload->>'hargaJual')::bigint,0),0);
      v_target := greatest(coalesce((p_payload->>'target')::numeric,35),0.001);
      v_slug := lower(regexp_replace(v_name,'[^a-zA-Z0-9]+','-','g'))||'-'||left(v_id::text,8);
      insert into public.products(id,tenant_id,category_id,name,slug,description,unit_price,cost_amount,image_url,is_sold_out,status)
      values(v_id,p_tenant_id,v_category_id,v_name,v_slug,nullif(left(trim(p_payload->>'notes'),1000),''),v_sale_price,v_hpp,
        nullif(left(trim(coalesce(p_payload->>'imageUrl',p_payload->>'photoURL')),500),''),coalesce((p_payload->>'isSoldOut')::boolean,false),'active')
      on conflict(id) do update set category_id=excluded.category_id,name=excluded.name,description=excluded.description,
        unit_price=excluded.unit_price,cost_amount=excluded.cost_amount,image_url=coalesce(excluded.image_url,products.image_url),
        is_sold_out=excluded.is_sold_out,status='active',updated_at=now(),deleted_at=null where products.tenant_id=p_tenant_id;
      insert into public.cost_recipes(id,tenant_id,name,category,status,is_menu,hpp_total,hpp_ingredients,sale_price,food_cost_bps,margin,items,
        yield_total,yield_unit,notes,include_overhead,include_labor,include_other_cost,overhead_amount,labor_amount,other_cost_amount,suggested_price,image_url)
      values(v_id,p_tenant_id,v_name,nullif(left(trim(p_payload->>'category'),100),''),'active',true,v_hpp,v_hpp_ingredients,v_sale_price,
        case when v_sale_price>0 then round(v_hpp*10000.0/v_sale_price) else 0 end,v_sale_price-v_hpp,coalesce(p_payload->'items','[]'::jsonb),
        1,'porsi',nullif(left(trim(p_payload->>'notes'),1000),''),coalesce((p_payload->>'includeOverhead')::boolean,true),
        coalesce((p_payload->>'includeLabor')::boolean,true),coalesce((p_payload->>'includeBiayaLain')::boolean,false),
        v_overhead,v_labor,v_other,round(v_hpp*100.0/v_target)::bigint,nullif(left(trim(coalesce(p_payload->>'imageUrl',p_payload->>'photoURL')),500),''))
      on conflict(id) do update set name=excluded.name,category=excluded.category,status='active',is_menu=true,hpp_total=excluded.hpp_total,
        hpp_ingredients=excluded.hpp_ingredients,sale_price=excluded.sale_price,food_cost_bps=excluded.food_cost_bps,margin=excluded.margin,
        items=excluded.items,notes=excluded.notes,include_overhead=excluded.include_overhead,include_labor=excluded.include_labor,
        include_other_cost=excluded.include_other_cost,overhead_amount=excluded.overhead_amount,labor_amount=excluded.labor_amount,
        other_cost_amount=excluded.other_cost_amount,suggested_price=excluded.suggested_price,image_url=coalesce(excluded.image_url,cost_recipes.image_url),
        updated_at=now(),deleted_at=null where cost_recipes.tenant_id=p_tenant_id;
      v_result := jsonb_build_object('ok',true,'id',v_id);

    when 'cost.deleteMenu' then
      v_id := (p_payload->>'id')::uuid;
      update public.products set deleted_at=now(),status='inactive',updated_at=now() where tenant_id=p_tenant_id and id=v_id and deleted_at is null;
      update public.cost_recipes set deleted_at=now(),updated_at=now() where tenant_id=p_tenant_id and id=v_id and is_menu and deleted_at is null;
      v_result := jsonb_build_object('ok',found);

    when 'cost.listPriceHistory' then
      select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)) into v_result from (
        select h.id,h.ingredient_id,i.name ingredient_name,h.old_price,h.new_price,h.delta,h.notes,h.updated_by,h.created_at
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
      perform public.recalculate_cost_recipes(p_tenant_id);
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
    values(p_tenant_id,p_outlet_id,p_staff_id,p_action,'cost',v_id,p_idempotency_key,jsonb_build_object('action',p_action));
    update public.command_idempotency set status='completed',response_status=200,response_body=v_result,completed_at=now()
    where tenant_id=p_tenant_id and outlet_id=p_outlet_id and command_type='module_data' and idempotency_key=p_idempotency_key;
  end if;
  return v_result;
end;
$$;

revoke all on function public.recalculate_cost_recipes(uuid) from public,anon,authenticated;
revoke all on function public.cost_command(uuid,uuid,uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.cost_command(uuid,uuid,uuid,text,jsonb,uuid) to service_role;

commit;
