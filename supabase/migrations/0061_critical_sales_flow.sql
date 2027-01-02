begin;

-- Edits the functions that are actually installed, so other changes to them survive.
-- Every edit must match exactly once; a second run finds the new text and does nothing.
create or replace function pg_temp.edit_function(p_function regprocedure, p_from text, p_to text)
returns void
language plpgsql
as $edit$
declare
  v_definition text := replace(pg_catalog.pg_get_functiondef(p_function), E'\r', '');
  v_from text := replace(p_from, E'\r', '');
  v_to text := replace(p_to, E'\r', '');
begin
  if position(v_to in v_definition) > 0 then return; end if;
  if (length(v_definition) - length(replace(v_definition, v_from, ''))) <> length(v_from) then
    raise exception 'expected text was not found exactly once in %: %', p_function, left(v_from, 80);
  end if;
  execute replace(v_definition, v_from, v_to);
end;
$edit$;

-- 1. A paid option is charged for every item, not once per order line.
select pg_temp.edit_function('public.create_order_command(jsonb,jsonb,uuid)'::regprocedure,
  '+ round(v_option_price::numeric * v_modifier_quantity)::bigint;',
  '+ round(v_option_price::numeric * v_modifier_quantity * v_quantity)::bigint;');

-- 2. Sales kept on the device while offline may be sent later by whoever is signed in on the
-- same terminal. They stay booked to the cashier who owns the shift; the sender is audited.
select pg_temp.edit_function('public.create_order_command(jsonb,jsonb,uuid)'::regprocedure,
  E'  v_staff_id uuid;\n',
  E'  v_staff_id uuid;\n  v_session_staff_id uuid;\n');
select pg_temp.edit_function('public.create_order_command(jsonb,jsonb,uuid)'::regprocedure,
$from$  perform 1 from public.shifts s
  where s.tenant_id = v_tenant_id and s.outlet_id = v_outlet_id
    and s.id = v_shift_id and s.staff_id = v_staff_id and s.status = 'open'
    and (s.terminal_device_id is null or s.terminal_device_id = v_terminal_id)
  for update;
  if not found then
$from$,
$to$  v_session_staff_id := v_staff_id;
  select s.staff_id into v_staff_id from public.shifts s
  where s.tenant_id = v_tenant_id and s.outlet_id = v_outlet_id
    and s.id = v_shift_id and s.status = 'open'
    and (s.terminal_device_id = v_terminal_id
      or (s.terminal_device_id is null and s.staff_id = v_session_staff_id))
  for update;
  if not found then
    -- A resend of a sale that was already stored gets the original answer back.
    select c.response_body into v_existing_response
    from public.command_idempotency c
    where c.tenant_id = v_tenant_id and c.outlet_id = v_outlet_id
      and c.command_type = 'create_order' and c.idempotency_key = p_idempotency_key
      and c.status = 'completed';
    if found then return v_existing_response; end if;
$to$);
select pg_temp.edit_function('public.create_order_command(jsonb,jsonb,uuid)'::regprocedure,
  $$jsonb_build_object('orderNumber', v_order_number, 'total', v_total)$$,
  $$jsonb_build_object('orderNumber', v_order_number, 'total', v_total, 'submittedByStaffId', v_session_staff_id)$$);

-- 3. An unpaid open bill can be voided: there is no payment to give back.
select pg_temp.edit_function('public.void_order_with_pin_command(uuid,jsonb,uuid)'::regprocedure,
  'if v_allocation_total<>v_refund_amount then',
  'if v_allocation_total<>v_refund_amount and exists(select 1 from public.payments p where p.tenant_id=v_terminal.tenant_id and p.order_id=v_order_id) then');
select pg_temp.edit_function('public.void_order_with_pin_command(uuid,jsonb,uuid)'::regprocedure,
  $$payment_status = case when v_new_refunded_total$$,
  $$payment_status = case when not exists(select 1 from public.payments p where p.tenant_id=v_terminal.tenant_id and p.order_id=v_order_id) then 'cancelled' when v_new_refunded_total$$);
select pg_temp.edit_function('public.void_order_with_pin_command(uuid,jsonb,uuid)'::regprocedure,
$from$    case when v_new_refunded_total=v_order_total then 'refunded' else 'partially_refunded' end,
    'pointsReversed'$from$,
$to$    (select o.payment_status from public.orders o where o.tenant_id=v_terminal.tenant_id and o.id=v_order_id),
    'pointsReversed'$to$);

-- 4. Petty cash is the change float. Giving change does not reduce it, because the full note
-- received is in the drawer too. Older POS versions still send this action after each sale.
select pg_temp.edit_function('public.manage_shift_command(jsonb,jsonb,uuid)'::regprocedure,
$from$    if v_petty_cash<v_adjustment then
      raise exception 'insufficient petty cash' using errcode='22023';
    end if;
    update public.shifts set petty_cash=petty_cash-v_adjustment
    where tenant_id=v_tenant_id and id=v_shift_id
    returning petty_cash into v_petty_cash;
$from$,
$to$    -- Intentionally leaves the float unchanged.
$to$);

-- 5. An owner or manager may close a shift its cashier left open. The report stays in the
-- cashier's name; the audit entry and the note name who closed it.
select pg_temp.edit_function('public.manage_shift_command(jsonb,jsonb,uuid)'::regprocedure,
  E'  v_staff_id uuid;\n',
  E'  v_staff_id uuid;\n  v_shift_staff_id uuid;\n  v_closed_by text;\n');
select pg_temp.edit_function('public.manage_shift_command(jsonb,jsonb,uuid)'::regprocedure,
$from$    select opening_cash,petty_cash,started_at
    into v_opening_cash,v_petty_cash,v_started_at
    from public.shifts where tenant_id=v_tenant_id and outlet_id=v_outlet_id
      and id=v_shift_id and staff_id=v_staff_id and status='open'
    for update;
    if not found then raise exception 'open staff shift was not found' using errcode='P0002'; end if;
$from$,
$to$    select opening_cash,petty_cash,started_at,staff_id
    into v_opening_cash,v_petty_cash,v_started_at,v_shift_staff_id
    from public.shifts where tenant_id=v_tenant_id and outlet_id=v_outlet_id
      and id=v_shift_id and status='open'
      and (staff_id=v_staff_id or exists(select 1 from public.staff_profiles m
        where m.tenant_id=v_tenant_id and m.id=v_staff_id and m.role in ('owner','manager')))
    for update;
    if not found then raise exception 'open staff shift was not found' using errcode='P0002'; end if;
    if v_shift_staff_id<>v_staff_id then
      select 'Ditutup oleh '||name||' ('||role||')' into v_closed_by
      from public.staff_profiles where tenant_id=v_tenant_id and id=v_staff_id;
    end if;
$to$);
select pg_temp.edit_function('public.manage_shift_command(jsonb,jsonb,uuid)'::regprocedure,
  'values(v_report_id,v_tenant_id,v_outlet_id,v_shift_id,v_staff_id,',
  'values(v_report_id,v_tenant_id,v_outlet_id,v_shift_id,v_shift_staff_id,');
select pg_temp.edit_function('public.manage_shift_command(jsonb,jsonb,uuid)'::regprocedure,
  $$      notes=coalesce(nullif(left(p_input->>'notes',1000),''),notes)$$,
  $$      notes=coalesce(nullif(concat_ws(E'\n',v_closed_by,nullif(left(p_input->>'notes',1000),'')),''),notes)$$);
select pg_temp.edit_function('public.manage_shift_command(jsonb,jsonb,uuid)'::regprocedure,
  $$jsonb_build_object('shiftId',v_shift_id,'reportId',v_report_id,'status','closed',$$,
  $$jsonb_build_object('shiftId',v_shift_id,'reportId',v_report_id,'status','closed','shiftStaffId',v_shift_staff_id,$$);

commit;
