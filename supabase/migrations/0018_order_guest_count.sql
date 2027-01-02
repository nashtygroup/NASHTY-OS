begin;

alter table public.orders
  add column if not exists guest_count integer not null default 0 check (guest_count between 0 and 99);

create or replace function public.create_order_command(
  p_context jsonb,
  p_order jsonb,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := (p_context ->> 'tenantId')::uuid;
  v_outlet_id uuid := (p_context ->> 'outletId')::uuid;
  v_terminal_id uuid := (p_context ->> 'terminalId')::uuid;
  v_staff_session_id uuid := (p_context ->> 'staffSessionId')::uuid;
  v_staff_id uuid;
  v_shift_id uuid := nullif(p_order ->> 'shiftId', '')::uuid;
  v_member_id uuid := nullif(p_order ->> 'memberId', '')::uuid;
  v_order_id uuid := gen_random_uuid();
  v_order_number text;
  v_operational_date date;
  v_daily_number bigint;
  v_outlet_timezone text;
  v_tax_enabled boolean;
  v_tax_rate_bps integer;
  v_service_charge_enabled boolean;
  v_service_charge_rate_bps integer;
  v_discount_limit bigint;
  v_subtotal bigint := 0;
  v_discount bigint := 0;
  v_base bigint;
  v_tax bigint;
  v_service_charge bigint;
  v_total bigint;
  v_payment_total bigint := 0;
  v_points bigint := 0;
  v_request_hash text;
  v_existing_hash text;
  v_existing_status text;
  v_existing_response jsonb;
  v_response jsonb;
  v_item jsonb;
  v_modifier jsonb;
  v_payment jsonb;
  v_product_id uuid;
  v_product_name text;
  v_unit_price bigint;
  v_stock_tracking boolean;
  v_stock_quantity numeric(14, 3);
  v_quantity numeric(14, 3);
  v_item_id uuid;
  v_item_subtotal bigint;
  v_modifier_subtotal bigint;
  v_option_id uuid;
  v_group_id uuid;
  v_group_name text;
  v_option_name text;
  v_option_kind text;
  v_option_price bigint;
  v_modifier_quantity numeric(14, 3);
  v_payment_method text;
  v_payment_amount bigint;
  v_change_amount bigint;
  v_guest_count integer;
  v_is_open_bill boolean := false;
  v_customer_phone text;
  v_customer_name text;
  v_crm_customer_id uuid;
  v_crm_points bigint := 0;
begin
  if p_context is null or jsonb_typeof(p_context) <> 'object' then
    raise exception 'context must be an object' using errcode = '22023';
  end if;
  if p_order is null or jsonb_typeof(p_order) <> 'object' then
    raise exception 'order must be an object' using errcode = '22023';
  end if;
  if p_idempotency_key is null then
    raise exception 'idempotency key is required' using errcode = '22023';
  end if;

  select s.staff_id
  into v_staff_id
  from public.staff_sessions s
  join public.terminal_devices t
    on t.tenant_id = s.tenant_id and t.outlet_id = s.outlet_id and t.id = s.terminal_id
  join public.staff_profiles sp
    on sp.tenant_id = s.tenant_id and sp.id = s.staff_id
  where s.id = v_staff_session_id
    and s.tenant_id = v_tenant_id
    and s.outlet_id = v_outlet_id
    and s.terminal_id = v_terminal_id
    and s.revoked_at is null
    and s.expires_at > now()
    and t.status = 'active'
    and t.revoked_at is null
    and sp.status = 'active'
    and sp.deleted_at is null
    and (sp.outlet_id is null or sp.outlet_id = v_outlet_id);

  if v_staff_id is null then
    raise exception 'active staff session is required' using errcode = '28000';
  end if;

  select o.timezone, o.tax_enabled, o.tax_rate_bps,
         o.service_charge_enabled, o.service_charge_rate_bps,
         o.discount_without_approval_limit
  into v_outlet_timezone, v_tax_enabled, v_tax_rate_bps,
       v_service_charge_enabled, v_service_charge_rate_bps, v_discount_limit
  from public.outlets o
  where o.tenant_id = v_tenant_id and o.id = v_outlet_id
    and o.status = 'active' and o.deleted_at is null;

  if not found then
    raise exception 'active outlet is required' using errcode = '22023';
  end if;

  begin
    v_operational_date := timezone(v_outlet_timezone, now())::date;
  exception when invalid_parameter_value then
    raise exception 'outlet timezone is invalid' using errcode = '22023';
  end;

  if v_shift_id is not null and not exists (
    select 1 from public.shifts s
    where s.tenant_id = v_tenant_id and s.outlet_id = v_outlet_id
      and s.id = v_shift_id and s.staff_id = v_staff_id and s.status = 'open'
  ) then
    raise exception 'open staff shift is required' using errcode = '22023';
  end if;

  if v_member_id is not null and not exists (
    select 1 from public.members m
    where m.tenant_id = v_tenant_id and m.id = v_member_id
      and m.status = 'active' and m.deleted_at is null
  ) then
    raise exception 'active member was not found' using errcode = '22023';
  end if;

  if jsonb_typeof(p_order -> 'items') <> 'array'
     or jsonb_array_length(p_order -> 'items') < 1
     or jsonb_array_length(p_order -> 'items') > 100 then
    raise exception 'items must contain between 1 and 100 entries' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_order -> 'payments', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_order -> 'payments', '[]'::jsonb)) > 10 then
    raise exception 'payments must be an array with at most 10 entries' using errcode = '22023';
  end if;

  v_request_hash := encode(extensions.digest(
    convert_to(jsonb_build_object(
      'tenantId', v_tenant_id,
      'outletId', v_outlet_id,
      'staffId', v_staff_id,
      'order', p_order
    )::text, 'UTF8'),
    'sha256'
  ), 'hex');

  insert into public.command_idempotency (
    tenant_id, outlet_id, command_type, idempotency_key, request_hash
  ) values (
    v_tenant_id, v_outlet_id, 'create_order', p_idempotency_key, v_request_hash
  )
  on conflict (tenant_id, outlet_id, command_type, idempotency_key) do nothing;

  if not found then
    select c.request_hash, c.status, c.response_body
    into v_existing_hash, v_existing_status, v_existing_response
    from public.command_idempotency c
    where c.tenant_id = v_tenant_id and c.outlet_id = v_outlet_id
      and c.command_type = 'create_order' and c.idempotency_key = p_idempotency_key
    for update;

    if v_existing_hash <> v_request_hash then
      raise exception 'idempotency key was already used with a different payload'
        using errcode = '23505';
    end if;
    if v_existing_status = 'completed' then
      return v_existing_response;
    end if;
    raise exception 'idempotent command is already processing' using errcode = '55000';
  end if;

  for v_item in select value from jsonb_array_elements(p_order -> 'items')
  loop
    v_product_id := (v_item ->> 'productId')::uuid;
    v_quantity := (v_item ->> 'quantity')::numeric;
    if v_quantity <= 0 or scale(v_quantity) > 3 then
      raise exception 'item quantity must be positive with at most 3 decimals' using errcode = '22023';
    end if;

    select p.name, p.unit_price, p.stock_tracking, p.stock_quantity
    into v_product_name, v_unit_price, v_stock_tracking, v_stock_quantity
    from public.products p
    where p.tenant_id = v_tenant_id and p.id = v_product_id
      and p.status = 'active' and not p.is_sold_out and p.deleted_at is null
    for update;
    if not found then
      raise exception 'active product was not found' using errcode = '22023';
    end if;
    if v_stock_tracking and v_stock_quantity < v_quantity then
      raise exception 'insufficient product stock' using errcode = '22023';
    end if;

    v_item_subtotal := round(v_unit_price::numeric * v_quantity)::bigint;
    v_modifier_subtotal := 0;
    if jsonb_typeof(coalesce(v_item -> 'modifiers', '[]'::jsonb)) <> 'array' then
      raise exception 'item modifiers must be an array' using errcode = '22023';
    end if;
    for v_modifier in select value from jsonb_array_elements(coalesce(v_item -> 'modifiers', '[]'::jsonb))
    loop
      v_option_id := (v_modifier ->> 'optionId')::uuid;
      v_modifier_quantity := coalesce((v_modifier ->> 'quantity')::numeric, 1);
      if v_modifier_quantity <= 0 or scale(v_modifier_quantity) > 3 then
        raise exception 'modifier quantity must be positive with at most 3 decimals' using errcode = '22023';
      end if;
      select mo.group_id, mg.name, mo.name, mo.kind, mo.unit_price
      into v_group_id, v_group_name, v_option_name, v_option_kind, v_option_price
      from public.modifier_options mo
      join public.modifier_groups mg
        on mg.tenant_id = mo.tenant_id and mg.id = mo.group_id
      join public.product_modifiers pm
        on pm.tenant_id = mo.tenant_id and pm.modifier_group_id = mo.group_id
      where mo.tenant_id = v_tenant_id and mo.id = v_option_id
        and pm.product_id = v_product_id
        and mo.status = 'active' and mo.deleted_at is null
        and mg.status = 'active' and mg.deleted_at is null;
      if not found then
        raise exception 'modifier is not available for product' using errcode = '22023';
      end if;
      v_modifier_subtotal := v_modifier_subtotal
        + round(v_option_price::numeric * v_modifier_quantity)::bigint;
    end loop;
    v_subtotal := v_subtotal + v_item_subtotal + v_modifier_subtotal;
  end loop;

  v_discount := coalesce((p_order ->> 'discount')::bigint, 0);
  if v_discount < 0 then
    raise exception 'discount cannot be negative' using errcode = '22023';
  end if;
  v_discount := least(v_discount, v_subtotal);
  if v_discount > v_discount_limit then
    raise exception 'discount requires manager approval' using errcode = '42501';
  end if;
  v_base := v_subtotal - v_discount;
  v_tax := case when v_tax_enabled
    then round(v_base::numeric * v_tax_rate_bps / 10000)::bigint else 0 end;
  v_service_charge := case when v_service_charge_enabled
    then round(v_base::numeric * v_service_charge_rate_bps / 10000)::bigint else 0 end;
  v_total := v_base + v_tax + v_service_charge;
  v_guest_count := greatest(0, least(99, coalesce((p_order ->> 'guestCount')::integer, 0)));
  v_is_open_bill := coalesce(p_order ->> 'paymentStatus', '') = 'pending';
  v_customer_phone := nullif(regexp_replace(coalesce(p_order ->> 'customerPhone', ''), '\D', '', 'g'), '');
  v_customer_name := coalesce(nullif(left(trim(coalesce(p_order ->> 'customerName', '')), 160), ''), 'Pelanggan ' || coalesce(v_customer_phone, 'POS'));

  for v_payment in select value from jsonb_array_elements(coalesce(p_order -> 'payments', '[]'::jsonb))
  loop
    v_payment_amount := (v_payment ->> 'amount')::bigint;
    v_change_amount := coalesce((v_payment ->> 'changeAmount')::bigint, 0);
    if v_payment_amount <= 0 or v_change_amount < 0 or v_change_amount > v_payment_amount then
      raise exception 'payment amount or change is invalid' using errcode = '22023';
    end if;
    v_payment_total := v_payment_total + v_payment_amount - v_change_amount;
  end loop;
  if v_is_open_bill and jsonb_array_length(coalesce(p_order -> 'payments', '[]'::jsonb)) <> 0 then
    raise exception 'open bill must not include payments' using errcode = '22023';
  end if;
  if not v_is_open_bill and v_payment_total <> v_total then
    raise exception 'payment total must equal order total' using errcode = '22023';
  end if;

  insert into private.daily_order_counters (
    tenant_id, outlet_id, operational_date, last_number
  ) values (v_tenant_id, v_outlet_id, v_operational_date, 1)
  on conflict (tenant_id, outlet_id, operational_date) do update
    set last_number = private.daily_order_counters.last_number + 1,
        updated_at = now()
  returning last_number into v_daily_number;

  v_order_number := 'SNY-' || to_char(v_operational_date, 'YYYYMMDD') || '-'
    || lpad(v_daily_number::text, 4, '0');

  if v_customer_phone is not null then
    insert into public.crm_customers (
      tenant_id, name, phone, status, last_transaction_at
    ) values (
      v_tenant_id, v_customer_name, v_customer_phone, 'active', now()
    )
    on conflict (tenant_id, phone) do update
      set name = case
            when excluded.name is not null and excluded.name <> '' and excluded.name <> 'Guest'
              then excluded.name
            else public.crm_customers.name
          end,
          status = 'active',
          last_transaction_at = now(),
          updated_at = now(),
          deleted_at = null
    returning id into v_crm_customer_id;
  end if;

  insert into public.orders (
    id, tenant_id, outlet_id, shift_id, staff_id, member_id, idempotency_key,
    order_number, order_type, table_number, guest_count, customer_name, customer_phone,
    delivery_note, subtotal, discount, tax, service_charge, total,
    tax_rate_bps, service_charge_rate_bps, payment_status, order_status, notes
  ) values (
    v_order_id, v_tenant_id, v_outlet_id, v_shift_id, v_staff_id, v_member_id,
    p_idempotency_key, v_order_number, p_order ->> 'orderType',
    nullif(left(p_order ->> 'tableNumber', 50), ''),
    v_guest_count,
    nullif(left(v_customer_name, 200), ''),
    v_customer_phone,
    nullif(left(p_order ->> 'deliveryNote', 1000), ''),
    v_subtotal, v_discount, v_tax, v_service_charge, v_total,
    case when v_tax_enabled then v_tax_rate_bps else 0 end,
    case when v_service_charge_enabled then v_service_charge_rate_bps else 0 end,
    case when v_is_open_bill then 'pending' else 'paid' end, 'confirmed', nullif(left(p_order ->> 'notes', 1000), '')
  );

  for v_item in select value from jsonb_array_elements(p_order -> 'items')
  loop
    v_product_id := (v_item ->> 'productId')::uuid;
    v_quantity := (v_item ->> 'quantity')::numeric;
    select p.name, p.unit_price, p.stock_tracking
    into v_product_name, v_unit_price, v_stock_tracking
    from public.products p where p.tenant_id = v_tenant_id and p.id = v_product_id;
    v_item_id := gen_random_uuid();
    v_item_subtotal := round(v_unit_price::numeric * v_quantity)::bigint;

    insert into public.order_items (
      id, tenant_id, order_id, product_id, product_name, quantity, unit_price, subtotal, notes
    ) values (
      v_item_id, v_tenant_id, v_order_id, v_product_id, v_product_name,
      v_quantity, v_unit_price, v_item_subtotal, nullif(left(v_item ->> 'notes', 500), '')
    );

    if v_stock_tracking then
      update public.products
      set stock_quantity = stock_quantity - v_quantity, updated_at = now()
      where tenant_id = v_tenant_id and id = v_product_id and stock_quantity >= v_quantity;
      if not found then
        raise exception 'insufficient product stock' using errcode = '22023';
      end if;
      insert into public.stock_movements (
        tenant_id, outlet_id, product_id, order_item_id, source_type, source_id,
        movement_type, quantity_delta, actor_staff_id
      ) values (
        v_tenant_id, v_outlet_id, v_product_id, v_item_id, 'order_item', v_item_id,
        'sale', -v_quantity, v_staff_id
      );
    end if;

    for v_modifier in select value from jsonb_array_elements(coalesce(v_item -> 'modifiers', '[]'::jsonb))
    loop
      v_option_id := (v_modifier ->> 'optionId')::uuid;
      v_modifier_quantity := coalesce((v_modifier ->> 'quantity')::numeric, 1);
      select mo.group_id, mg.name, mo.name, mo.kind, mo.unit_price
      into v_group_id, v_group_name, v_option_name, v_option_kind, v_option_price
      from public.modifier_options mo
      join public.modifier_groups mg on mg.tenant_id = mo.tenant_id and mg.id = mo.group_id
      where mo.tenant_id = v_tenant_id and mo.id = v_option_id;
      insert into public.order_item_modifiers (
        tenant_id, order_item_id, modifier_group_id, modifier_option_id,
        kind, group_name, option_name, quantity, unit_price
      ) values (
        v_tenant_id, v_item_id, v_group_id, v_option_id, v_option_kind,
        v_group_name, v_option_name, v_modifier_quantity, v_option_price
      );
    end loop;
  end loop;

  for v_payment in select value from jsonb_array_elements(p_order -> 'payments')
  loop
    v_payment_method := case v_payment ->> 'method'
      when 'cash' then 'tunai' else v_payment ->> 'method' end;
    v_payment_amount := (v_payment ->> 'amount')::bigint;
    v_change_amount := coalesce((v_payment ->> 'changeAmount')::bigint, 0);
    insert into public.payments (
      tenant_id, order_id, method, amount, change_amount, platform_reference
    ) values (
      v_tenant_id, v_order_id, v_payment_method, v_payment_amount, v_change_amount,
      nullif(left(v_payment ->> 'platformReference', 200), '')
    );
  end loop;

  if v_member_id is not null and v_total >= 100000 then
    v_points := 6 + ((v_total - 100000) / 50000) * 3;
    insert into public.point_transactions (
      tenant_id, outlet_id, member_id, order_id, source_type, source_id,
      transaction_type, points_delta, actor_staff_id
    ) values (
      v_tenant_id, v_outlet_id, v_member_id, v_order_id, 'order', v_order_id,
      'earn', v_points, v_staff_id
    );
  end if;

  if v_crm_customer_id is not null then
    v_crm_points := floor(v_total::numeric / 20000.0)::bigint * 2;
    update public.crm_customers
    set total_spent = total_spent + v_total,
        visit_count = visit_count + 1,
        points = points + v_crm_points,
        last_transaction_at = now(),
        updated_at = now()
    where tenant_id = v_tenant_id and id = v_crm_customer_id and deleted_at is null;

    if v_crm_points > 0 then
      insert into public.crm_point_transactions (
        tenant_id, customer_id, points_delta, transaction_type, description, reference, created_by
      ) values (
        v_tenant_id, v_crm_customer_id, v_crm_points, 'earn',
        'POS order points', v_order_number, v_staff_id::text
      );
    end if;
  end if;

  insert into public.audit_events (
    tenant_id, outlet_id, actor_staff_id, event_type, entity_type, entity_id,
    request_id, details
  ) values (
    v_tenant_id, v_outlet_id, v_staff_id, 'order.created', 'order', v_order_id,
    p_idempotency_key, jsonb_build_object('orderNumber', v_order_number, 'total', v_total)
  );

  v_response := jsonb_build_object(
    'orderId', v_order_id,
    'orderNumber', v_order_number,
    'operationalDate', v_operational_date,
    'subtotal', v_subtotal,
    'discount', v_discount,
    'tax', v_tax,
    'serviceCharge', v_service_charge,
    'total', v_total,
    'pointsEarned', v_points,
    'crmCustomerId', v_crm_customer_id,
    'crmPointsEarned', v_crm_points
  );

  update public.command_idempotency
  set status = 'completed', response_status = 201, response_body = v_response,
      resource_type = 'order', resource_id = v_order_id, completed_at = now()
  where tenant_id = v_tenant_id and outlet_id = v_outlet_id
    and command_type = 'create_order' and idempotency_key = p_idempotency_key;

  return v_response;
end;
$$;

revoke all on function public.create_order_command(jsonb, jsonb, uuid)
  from public, anon, authenticated;
grant execute on function public.create_order_command(jsonb, jsonb, uuid)
  to service_role;

commit;
