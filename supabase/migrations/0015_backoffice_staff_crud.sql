begin;

alter table public.staff_profiles
  add column if not exists phone text,
  add column if not exists email text;

create or replace function public.backoffice_command(
  p_tenant_id uuid, p_outlet_id uuid, p_staff_id uuid, p_action text, p_payload jsonb default '{}'::jsonb,
  p_idempotency_key uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_product_id uuid;
  v_group_id uuid;
  v_result jsonb := '{}'::jsonb;
  v_request_hash text;
  v_existing_hash text;
  v_existing_status text;
  v_existing_response jsonb;
  v_name text;
  v_old_name text;
  v_slug text;
  v_option jsonb;
  v_unit_price bigint;
  v_cost_amount bigint;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'payload must be an object'; end if;
  if p_idempotency_key is null then raise exception 'idempotency key is required' using errcode='22023'; end if;

  v_request_hash := encode(extensions.digest(convert_to(jsonb_build_object('action',p_action,'payload',p_payload)::text,'UTF8'),'sha256'),'hex');
  insert into public.command_idempotency(tenant_id,outlet_id,command_type,idempotency_key,request_hash)
  values(p_tenant_id,p_outlet_id,'backoffice_data',p_idempotency_key,v_request_hash)
  on conflict(tenant_id,outlet_id,command_type,idempotency_key) do nothing;
  if not found then
    select request_hash,status,response_body into v_existing_hash,v_existing_status,v_existing_response
    from public.command_idempotency where tenant_id=p_tenant_id and outlet_id=p_outlet_id and command_type='backoffice_data'
      and idempotency_key=p_idempotency_key for update;
    if v_existing_hash<>v_request_hash then raise exception 'idempotency key reused with different payload' using errcode='23505'; end if;
    if v_existing_status='completed' then return v_existing_response; end if;
    raise exception 'idempotent command is already processing' using errcode='55000';
  end if;

  case p_action
    when 'backoffice.saveSettings' then
      for v_name, v_option in select key, value from jsonb_each(coalesce(p_payload->'settings','{}'::jsonb)) loop
        insert into public.settings(tenant_id,outlet_id,key,value)
        values(p_tenant_id,p_outlet_id,left(v_name,120),v_option)
        on conflict(tenant_id,outlet_id,key) do update set value=excluded.value,updated_at=now(),deleted_at=null;
        if v_name = 'taxRate' then
          update public.outlets set tax_enabled=((v_option #>> '{}')::numeric > 0), tax_rate_bps=least(10000,greatest(0,round((v_option #>> '{}')::numeric * 100)::integer)), updated_at=now()
          where tenant_id=p_tenant_id and id=p_outlet_id;
        elsif v_name = 'serviceCharge' then
          update public.outlets set service_charge_enabled=((v_option #>> '{}')::numeric > 0), service_charge_rate_bps=least(10000,greatest(0,round((v_option #>> '{}')::numeric * 100)::integer)), updated_at=now()
          where tenant_id=p_tenant_id and id=p_outlet_id;
        end if;
      end loop;
      v_result := jsonb_build_object('success',true);

    when 'backoffice.saveOutlet' then
      if nullif(trim(p_payload->>'name'),'') is null then raise exception 'outlet name is required'; end if;
      v_id := coalesce(nullif(p_payload->>'id','')::uuid,gen_random_uuid());
      v_name := left(trim(p_payload->>'name'),140);
      v_slug := lower(regexp_replace(v_name,'[^a-zA-Z0-9]+','-','g'))||'-'||left(v_id::text,8);
      insert into public.outlets(id,tenant_id,name,slug,address,phone,status)
      values(v_id,p_tenant_id,v_name,v_slug,nullif(left(trim(p_payload->>'address'),500),''),nullif(left(trim(p_payload->>'phone'),80),''),
        coalesce(nullif(p_payload->>'status',''),'active'))
      on conflict(id) do update set name=excluded.name,address=excluded.address,phone=excluded.phone,status=excluded.status,updated_at=now(),deleted_at=null
      where outlets.tenant_id=p_tenant_id;
      v_result := jsonb_build_object('success',true,'outlet',jsonb_build_object('id',v_id));

    when 'backoffice.saveUser' then
      if nullif(trim(p_payload->>'name'),'') is null then raise exception 'staff name is required'; end if;
      if coalesce(nullif(p_payload->>'role',''),'') not in ('owner','manager','cashier','kitchen') then raise exception 'staff role is invalid'; end if;
      v_id := coalesce(nullif(p_payload->>'id','')::uuid,gen_random_uuid());
      if not exists(select 1 from public.staff_profiles where tenant_id=p_tenant_id and id=v_id) and nullif(p_payload->>'pin','') is null then
        raise exception 'pin is required for new staff';
      end if;
      v_name := left(trim(p_payload->>'name'),140);
      v_slug := lower(regexp_replace(v_name,'[^a-zA-Z0-9]+','-','g'))||'-'||left(v_id::text,8);
      insert into public.staff_profiles(id,tenant_id,outlet_id,name,role,pin_hash,status,phone,email)
      values(v_id,p_tenant_id,nullif(p_payload->>'outletId','')::uuid,v_name,coalesce(nullif(p_payload->>'role',''),'cashier'),
        coalesce(
          nullif(extensions.crypt(nullif(p_payload->>'pin',''),extensions.gen_salt('bf',10)),''),
          (select pin_hash from public.staff_profiles where tenant_id=p_tenant_id and id=v_id)
        ),coalesce(nullif(p_payload->>'status',''),'active'),
        nullif(left(trim(p_payload->>'phone'),80),''),nullif(left(trim(p_payload->>'email'),160),''))
      on conflict(id) do update set outlet_id=excluded.outlet_id,name=excluded.name,role=excluded.role,status=excluded.status,
        phone=excluded.phone,email=excluded.email,
        pin_hash=case when nullif(p_payload->>'pin','') is null then staff_profiles.pin_hash else extensions.crypt(p_payload->>'pin',extensions.gen_salt('bf',10)) end,
        updated_at=now(),deleted_at=null
      where staff_profiles.tenant_id=p_tenant_id;
      v_result := jsonb_build_object('success',true,'user',jsonb_build_object('id',v_id));

    when 'backoffice.deleteUser' then
      v_id := (p_payload->>'id')::uuid;
      update public.staff_profiles set status='inactive',deleted_at=now(),updated_at=now() where tenant_id=p_tenant_id and id=v_id;
      v_result := jsonb_build_object('success',found);
      update public.staff_sessions set revoked_at=coalesce(revoked_at,now()) where tenant_id=p_tenant_id and staff_id=v_id and revoked_at is null;

    when 'backoffice.saveCategory' then
      if nullif(trim(p_payload->>'name'),'') is null then raise exception 'category name is required'; end if;
      v_id := coalesce(nullif(p_payload->>'id','')::uuid,gen_random_uuid());
      v_name := left(trim(p_payload->>'name'),120);
      v_slug := lower(regexp_replace(v_name,'[^a-zA-Z0-9]+','-','g'))||'-'||left(v_id::text,8);
      insert into public.categories(id,tenant_id,name,slug,description,status)
      values(v_id,p_tenant_id,v_name,v_slug,nullif(left(trim(p_payload->>'description'),500),''),coalesce(nullif(p_payload->>'status',''),'active'))
      on conflict(id) do update set name=excluded.name,slug=excluded.slug,description=excluded.description,status=excluded.status,updated_at=now(),deleted_at=null
      where categories.tenant_id=p_tenant_id;
      v_result := jsonb_build_object('success',true,'category',jsonb_build_object('id',v_id));

    when 'backoffice.deleteCategory' then
      v_id := (p_payload->>'id')::uuid;
      update public.categories set status='inactive',deleted_at=now(),updated_at=now() where tenant_id=p_tenant_id and id=v_id;
      v_result := jsonb_build_object('success',found);

    when 'backoffice.saveProduct' then
      if nullif(trim(p_payload->>'name'),'') is null then raise exception 'product name is required'; end if;
      if nullif(p_payload->>'categoryId','') is null then raise exception 'category is required'; end if;
      v_id := coalesce(nullif(p_payload->>'id','')::uuid,gen_random_uuid());
      v_name := left(trim(p_payload->>'name'),160);
      v_slug := lower(regexp_replace(v_name,'[^a-zA-Z0-9]+','-','g'))||'-'||left(v_id::text,8);
      select name into v_old_name from public.products where tenant_id=p_tenant_id and id=v_id and deleted_at is null;
      v_unit_price := greatest(coalesce((p_payload->>'price')::bigint,(p_payload->>'unitPrice')::bigint,0),0);
      v_cost_amount := greatest(coalesce((p_payload->>'costAmount')::bigint,(p_payload->>'cost')::bigint,(p_payload->>'cost_amount')::bigint,0),0);
      insert into public.products(id,tenant_id,category_id,name,slug,description,unit_price,cost_amount,sku,image_url,is_favorite,is_sold_out,production_time_minutes,status)
      values(v_id,p_tenant_id,(p_payload->>'categoryId')::uuid,v_name,v_slug,nullif(left(trim(p_payload->>'description'),1000),''),
        v_unit_price,
        v_cost_amount,nullif(left(trim(p_payload->>'sku'),80),''),
        nullif(left(trim(p_payload->>'imageUrl'),500),''),coalesce((p_payload->>'isFavorite')::boolean,false),
        coalesce((p_payload->>'isSoldOut')::boolean,false),greatest(coalesce((p_payload->>'productionTimeMinutes')::integer,(p_payload->>'production_time_minutes')::integer,10),1),
        coalesce(nullif(p_payload->>'status',''),'active'))
      on conflict(id) do update set category_id=excluded.category_id,name=excluded.name,slug=excluded.slug,description=excluded.description,
        unit_price=excluded.unit_price,
        cost_amount=case when p_payload ? 'costAmount' or p_payload ? 'cost' or p_payload ? 'cost_amount' then excluded.cost_amount else products.cost_amount end,
        sku=excluded.sku,image_url=excluded.image_url,
        is_favorite=excluded.is_favorite,is_sold_out=excluded.is_sold_out,production_time_minutes=excluded.production_time_minutes,status=excluded.status,updated_at=now(),deleted_at=null
      where products.tenant_id=p_tenant_id;
      update public.cost_recipes r
      set name=v_name,
        category=(select c.name from public.categories c where c.tenant_id=p_tenant_id and c.id=(p_payload->>'categoryId')::uuid),
        sale_price=v_unit_price,
        hpp_total=case when p_payload ? 'costAmount' or p_payload ? 'cost' or p_payload ? 'cost_amount' then v_cost_amount else r.hpp_total end,
        food_cost_bps=case when v_unit_price>0 then round((case when p_payload ? 'costAmount' or p_payload ? 'cost' or p_payload ? 'cost_amount' then v_cost_amount else r.hpp_total end)*10000.0/v_unit_price)::integer else 0 end,
        margin=v_unit_price-(case when p_payload ? 'costAmount' or p_payload ? 'cost' or p_payload ? 'cost_amount' then v_cost_amount else r.hpp_total end),
        updated_at=now()
      where r.tenant_id=p_tenant_id and r.deleted_at is null and r.name in (v_name,coalesce(v_old_name,v_name));
      if p_payload ? 'modifierGroupIds' and jsonb_typeof(coalesce(p_payload->'modifierGroupIds','[]'::jsonb))='array' then
        delete from public.product_modifiers where tenant_id=p_tenant_id and product_id=v_id;
        insert into public.product_modifiers(tenant_id,product_id,modifier_group_id,display_order)
        select p_tenant_id,v_id,value::text::uuid,(row_number() over())::integer
        from jsonb_array_elements_text(p_payload->'modifierGroupIds')
        on conflict(product_id,modifier_group_id) do nothing;
      end if;
      v_result := jsonb_build_object('success',true,'product',jsonb_build_object('id',v_id));

    when 'backoffice.deleteProduct' then
      v_id := (p_payload->>'id')::uuid;
      update public.products set status='inactive',deleted_at=now(),updated_at=now() where tenant_id=p_tenant_id and id=v_id;
      v_result := jsonb_build_object('success',found);

    when 'backoffice.updateCategoryProductionTime' then
      v_id := (p_payload->>'categoryId')::uuid;
      update public.products set production_time_minutes=greatest(coalesce((p_payload->>'timeMinutes')::integer,10),1),updated_at=now()
      where tenant_id=p_tenant_id and category_id=v_id and deleted_at is null;
      v_result := jsonb_build_object('success',true,'updatedProducts',coalesce((select count(*) from public.products where tenant_id=p_tenant_id and category_id=v_id and deleted_at is null),0));

    when 'backoffice.duplicateProduct' then
      v_product_id := (p_payload->>'id')::uuid;
      v_id := gen_random_uuid();
      insert into public.products(id,tenant_id,category_id,name,slug,description,unit_price,cost_amount,sku,image_url,is_favorite,is_sold_out,stock_tracking,stock_quantity,production_time_minutes,status)
      select v_id,tenant_id,category_id,name||' Copy',lower(regexp_replace(name||' copy','[^a-zA-Z0-9]+','-','g'))||'-'||left(v_id::text,8),
        description,unit_price,cost_amount,null,image_url,false,is_sold_out,stock_tracking,stock_quantity,production_time_minutes,status
      from public.products where tenant_id=p_tenant_id and id=v_product_id and deleted_at is null;
      if not found then raise exception 'product not found'; end if;
      insert into public.product_modifiers(tenant_id,product_id,modifier_group_id,display_order)
      select p_tenant_id,v_id,modifier_group_id,display_order from public.product_modifiers where tenant_id=p_tenant_id and product_id=v_product_id;
      v_result := jsonb_build_object('success',true,'product',jsonb_build_object('id',v_id));

    when 'backoffice.saveModifierGroup' then
      if nullif(trim(p_payload->>'name'),'') is null then raise exception 'modifier name is required'; end if;
      v_group_id := coalesce(nullif(p_payload->>'id','')::uuid,gen_random_uuid());
      insert into public.modifier_groups(id,tenant_id,name,selection_type,is_required,min_select,max_select,status)
      values(v_group_id,p_tenant_id,left(trim(p_payload->>'name'),120),case when p_payload->>'type'='multiple' then 'multiple' else 'single' end,
        coalesce((p_payload->>'required')::boolean,false),greatest(coalesce((p_payload->>'minSelect')::integer,0),0),
        greatest(coalesce((p_payload->>'maxSelect')::integer,1),greatest(coalesce((p_payload->>'minSelect')::integer,0),0),1),'active')
      on conflict(id) do update set name=excluded.name,selection_type=excluded.selection_type,is_required=excluded.is_required,
        min_select=excluded.min_select,max_select=excluded.max_select,updated_at=now(),deleted_at=null where modifier_groups.tenant_id=p_tenant_id;
      if jsonb_typeof(coalesce(p_payload->'options','[]'::jsonb))='array' then
        for v_option in select value from jsonb_array_elements(p_payload->'options') loop
          insert into public.modifier_options(tenant_id,group_id,name,unit_price,display_order)
          values(p_tenant_id,v_group_id,left(trim(v_option->>'name'),120),greatest(coalesce((v_option->>'priceAdjustment')::bigint,0),0),
            (coalesce((select count(*) from public.modifier_options where tenant_id=p_tenant_id and group_id=v_group_id),0)+1)::integer);
        end loop;
      end if;
      v_result := jsonb_build_object('success',true,'modifier',jsonb_build_object('id',v_group_id));

    when 'backoffice.deleteModifierGroup' then
      v_group_id := (p_payload->>'id')::uuid;
      update public.modifier_groups set status='inactive',deleted_at=now(),updated_at=now() where tenant_id=p_tenant_id and id=v_group_id;
      delete from public.product_modifiers where tenant_id=p_tenant_id and modifier_group_id=v_group_id;
      v_result := jsonb_build_object('success',found);

    when 'backoffice.saveModifierOption' then
      v_group_id := (p_payload->>'groupId')::uuid;
      if nullif(trim(p_payload->>'name'),'') is null then raise exception 'option name is required'; end if;
      v_id := coalesce(nullif(p_payload->>'id','')::uuid,gen_random_uuid());
      insert into public.modifier_options(id,tenant_id,group_id,name,unit_price,status)
      values(v_id,p_tenant_id,v_group_id,left(trim(p_payload->>'name'),120),greatest(coalesce((p_payload->>'priceAdjustment')::bigint,0),0),'active')
      on conflict(id) do update set name=excluded.name,unit_price=excluded.unit_price,updated_at=now(),deleted_at=null where modifier_options.tenant_id=p_tenant_id;
      v_result := jsonb_build_object('success',true,'option',jsonb_build_object('id',v_id));

    when 'backoffice.deleteModifierOption' then
      v_id := (p_payload->>'id')::uuid;
      update public.modifier_options set status='inactive',deleted_at=now(),updated_at=now() where tenant_id=p_tenant_id and id=v_id;
      v_result := jsonb_build_object('success',found);

    when 'backoffice.assignProductModifier' then
      insert into public.product_modifiers(tenant_id,product_id,modifier_group_id)
      values(p_tenant_id,(p_payload->>'productId')::uuid,(p_payload->>'groupId')::uuid)
      on conflict(product_id,modifier_group_id) do nothing;
      v_result := jsonb_build_object('success',true);

    when 'backoffice.unassignProductModifier' then
      delete from public.product_modifiers where tenant_id=p_tenant_id and product_id=(p_payload->>'productId')::uuid and modifier_group_id=(p_payload->>'groupId')::uuid;
      v_result := jsonb_build_object('success',true);

    else raise exception 'unsupported action';
  end case;

  insert into public.audit_events(tenant_id,outlet_id,actor_staff_id,event_type,entity_type,entity_id,request_id,details)
  values(p_tenant_id,p_outlet_id,p_staff_id,p_action,'backoffice',coalesce(v_id,v_product_id,v_group_id),p_idempotency_key,jsonb_build_object('action',p_action));
  update public.command_idempotency set status='completed',response_status=200,response_body=v_result,completed_at=now()
  where tenant_id=p_tenant_id and outlet_id=p_outlet_id and command_type='backoffice_data' and idempotency_key=p_idempotency_key;
  return v_result;
end;
$$;

revoke all on function public.backoffice_command(uuid,uuid,uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.backoffice_command(uuid,uuid,uuid,text,jsonb,uuid) to service_role;
grant select (id,tenant_id,outlet_id,name,role,status,created_at,updated_at,phone,email) on public.staff_profiles to authenticated;

commit;
