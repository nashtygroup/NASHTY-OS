begin;

-- Five cashier controls approved on 1 January 2027:
--   1. A cashier sign-in lasts 12 hours and still ends after 1 hour without use.
--   2. The void PIN locks for 5 minutes after 5 wrong tries, the staff who voids is recorded,
--      and browsers can no longer read the PIN.
--   3. A discount above 20% of the subtotal needs a manager's own PIN.
--   4. (POS only) The Refund switch in the void dialog is removed.
--   5. An order from a closed shift can be voided only by a manager, and the cash given back is
--      recorded as cash out (kas keluar) of the shift that is open now.
--
-- Like 0061, the installed functions are edited in place, so other changes to them survive.
-- Every edit must match exactly once; a second run finds the new text and does nothing.
-- No existing rows are deleted or rewritten, apart from the session length in auth_security_config.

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

-- ---------------------------------------------------------------------------------------------
-- 1. Sign-in length: 12 hours in total, 1 hour without use.
-- ---------------------------------------------------------------------------------------------
alter table public.auth_security_config
  drop constraint if exists auth_security_config_staff_session_seconds_check;
alter table public.auth_security_config
  add constraint auth_security_config_staff_session_seconds_check
    check (staff_session_seconds between 300 and 43200);
alter table public.auth_security_config
  alter column staff_session_seconds set default 43200,
  alter column staff_session_idle_seconds set default 3600;
update public.auth_security_config
set staff_session_seconds = 43200,
    staff_session_idle_seconds = 3600,
    updated_at = now()
where staff_session_seconds <> 43200 or staff_session_idle_seconds <> 3600;
-- A tenant without a config row also gets 12 hours.
select pg_temp.edit_function('public.staff_login_command(uuid,uuid,text,text,text,inet)'::regprocedure,
  E'  v_session_seconds integer := 3600;\n',
  E'  v_session_seconds integer := 43200;\n');
select pg_temp.edit_function('public.staff_login_command(uuid,uuid,text,text,text,inet)'::regprocedure,
  E'  v_session_seconds:=coalesce(v_session_seconds,3600);\n',
  E'  v_session_seconds:=coalesce(v_session_seconds,43200);\n');

-- ---------------------------------------------------------------------------------------------
-- 2. The void PIN is checked only by the server, so browsers no longer read it.
-- Backoffice only needs to know whether a PIN is set.
-- ---------------------------------------------------------------------------------------------
drop policy if exists hide_void_pin_from_browsers on public.settings;
create policy hide_void_pin_from_browsers on public.settings as restrictive
  for select to authenticated
  using (key <> 'voidPin');

create or replace function public.void_pin_configured()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.settings s
    where s.tenant_id = (select (private.current_terminal_context()).tenant_id)
      and (s.outlet_id is null or s.outlet_id = (select (private.current_terminal_context()).outlet_id))
      and s.key = 'voidPin' and s.deleted_at is null
      and coalesce(s.value #>> '{}', '') <> ''
  );
$$;
revoke all on function public.void_pin_configured() from public, anon;
grant execute on function public.void_pin_configured() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Shared tables
-- ---------------------------------------------------------------------------------------------

-- Wrong void PIN tries per outlet. The PIN is shared by the outlet, so the lock is too.
create table if not exists public.void_pin_state (
  tenant_id uuid not null references public.tenants(id),
  outlet_id uuid not null,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  last_failed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, outlet_id),
  foreign key (tenant_id, outlet_id) references public.outlets(tenant_id, id)
);
alter table public.void_pin_state enable row level security;
revoke all on public.void_pin_state from anon, authenticated;
drop policy if exists no_client_access on public.void_pin_state;
create policy no_client_access on public.void_pin_state as restrictive for all to anon, authenticated
  using (false) with check (false);

-- Cash taken out of the drawer of an open shift. Append only.
create table if not exists public.shift_cash_movements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  outlet_id uuid not null,
  shift_id uuid not null,
  kind text not null check (kind in ('cash_out')),
  amount bigint not null check (amount > 0),
  reason text not null check (length(btrim(reason)) between 3 and 500),
  order_id uuid,
  refund_id uuid,
  actor_staff_id uuid not null,
  approved_by_staff_id uuid,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, outlet_id) references public.outlets(tenant_id, id),
  foreign key (tenant_id, shift_id) references public.shifts(tenant_id, id),
  foreign key (tenant_id, outlet_id, order_id) references public.orders(tenant_id, outlet_id, id),
  foreign key (tenant_id, refund_id) references public.refunds(tenant_id, id),
  foreign key (tenant_id, actor_staff_id) references public.staff_profiles(tenant_id, id),
  foreign key (tenant_id, approved_by_staff_id) references public.staff_profiles(tenant_id, id),
  unique (tenant_id, refund_id)
);
create index if not exists shift_cash_movements_shift_idx
  on public.shift_cash_movements (tenant_id, shift_id);
alter table public.shift_cash_movements enable row level security;
revoke all on public.shift_cash_movements from anon, authenticated;
grant select on public.shift_cash_movements to authenticated;
drop policy if exists terminal_read_shift_cash_movements on public.shift_cash_movements;
create policy terminal_read_shift_cash_movements on public.shift_cash_movements
for select to authenticated
using (
  tenant_id = (select (private.current_terminal_context()).tenant_id)
  and outlet_id = (select (private.current_terminal_context()).outlet_id)
);
drop trigger if exists reject_shift_cash_movement_mutation on public.shift_cash_movements;
create trigger reject_shift_cash_movement_mutation
  before update or delete on public.shift_cash_movements
  for each row execute function private.reject_append_only_mutation();
drop trigger if exists reject_shift_cash_movement_truncate on public.shift_cash_movements;
create trigger reject_shift_cash_movement_truncate
  before truncate on public.shift_cash_movements
  for each statement execute function private.reject_append_only_mutation();

alter table public.shift_reports
  add column if not exists cash_out_total bigint not null default 0 check (cash_out_total >= 0);

-- Manager approvals for a discount (no order exists yet) and for voiding an order of a closed shift.
alter table public.manager_approvals alter column order_id drop not null;
alter table public.manager_approvals drop constraint if exists manager_approvals_purpose_check;
alter table public.manager_approvals add constraint manager_approvals_purpose_check
  check (purpose in ('void', 'refund', 'discount', 'closed_shift_void'));
alter table public.manager_approvals drop constraint if exists manager_approvals_order_required_check;
alter table public.manager_approvals add constraint manager_approvals_order_required_check
  check (purpose = 'discount' or order_id is not null);

-- ---------------------------------------------------------------------------------------------
-- Manager approval: new purposes, and they accept only the manager's own PIN (not the outlet
-- void PIN), so the approval names the manager who gave it.
-- ---------------------------------------------------------------------------------------------
select pg_temp.edit_function('public.manager_approval_command(uuid,uuid,uuid,text,text,uuid,text,bigint,text,text,inet)'::regprocedure,
  $$or p_order_id is null or p_purpose not in ('void','refund') or p_max_amount < 0$$,
  $$or (p_order_id is null and p_purpose <> 'discount') or p_purpose not in ('void','refund','discount','closed_shift_void') or p_max_amount < 0$$);
select pg_temp.edit_function('public.manager_approval_command(uuid,uuid,uuid,text,text,uuid,text,bigint,text,text,inet)'::regprocedure,
$from$  perform 1 from public.orders where tenant_id=v_terminal.tenant_id and outlet_id=v_terminal.outlet_id and id=p_order_id;
  if not found then raise exception 'order was not found' using errcode='P0002'; end if;
$from$,
$to$  if p_order_id is not null then
    perform 1 from public.orders where tenant_id=v_terminal.tenant_id and outlet_id=v_terminal.outlet_id and id=p_order_id;
    if not found then raise exception 'order was not found' using errcode='P0002'; end if;
  end if;
$to$);
select pg_temp.edit_function('public.manager_approval_command(uuid,uuid,uuid,text,text,uuid,text,bigint,text,text,inet)'::regprocedure,
$from$  if extensions.crypt(p_pin, sp.pin_hash) is distinct from sp.pin_hash
     and coalesce(v_void_pin,'') <> p_pin then$from$,
$to$  if extensions.crypt(p_pin, sp.pin_hash) is distinct from sp.pin_hash
     and (p_purpose in ('discount','closed_shift_void') or coalesce(v_void_pin,'') <> p_pin) then$to$)
-- The original project never received 0019, so its function already accepts only the manager's own PIN.
where position('v_void_pin' in pg_catalog.pg_get_functiondef('public.manager_approval_command(uuid,uuid,uuid,text,text,uuid,text,bigint,text,text,inet)'::regprocedure)) > 0;

-- ---------------------------------------------------------------------------------------------
-- 3. Discount above 20% of the subtotal needs a manager approval made on this terminal.
-- The approval is used once. It stays usable for 12 hours so a sale kept offline can still be
-- sent later with the same approval.
-- ---------------------------------------------------------------------------------------------
select pg_temp.edit_function('public.create_order_command(jsonb,jsonb,uuid)'::regprocedure,
  E'  v_session_staff_id uuid;\n',
  E'  v_session_staff_id uuid;\n  v_discount_manager_id uuid;\n  v_discount_approval_id uuid;\n');
select pg_temp.edit_function('public.create_order_command(jsonb,jsonb,uuid)'::regprocedure,
$from$  if v_discount > v_discount_limit then
    raise exception 'discount requires manager approval' using errcode = '42501';
  end if;
$from$,
$to$  if v_discount > v_discount_limit or v_discount * 5 > v_subtotal then
    if coalesce(p_order ->> 'discountApprovalId', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      v_discount_approval_id := (p_order ->> 'discountApprovalId')::uuid;
    end if;
    update public.manager_approvals a
    set consumed_at = now(), consumed_by_command_id = p_idempotency_key
    where a.id = v_discount_approval_id and a.tenant_id = v_tenant_id
      and a.outlet_id = v_outlet_id and a.terminal_id = v_terminal_id
      and a.purpose = 'discount' and a.consumed_at is null
      and a.created_at > now() - interval '12 hours'
      and a.max_amount >= v_discount
      and exists (select 1 from public.staff_profiles m
        where m.tenant_id = a.tenant_id and m.id = a.manager_staff_id
          and m.status = 'active' and m.deleted_at is null and m.role in ('owner', 'manager'))
    returning a.manager_staff_id into v_discount_manager_id;
    if v_discount_manager_id is null then
      raise exception 'discount above 20 percent requires manager approval' using errcode = '42501';
    end if;
    insert into public.audit_events(tenant_id, outlet_id, actor_staff_id, event_type,
      entity_type, entity_id, request_id, details)
    values(v_tenant_id, v_outlet_id, v_discount_manager_id, 'order.discount_approved', 'order',
      v_order_id, v_discount_approval_id, jsonb_build_object('approvalId', v_discount_approval_id,
        'orderIdempotencyKey', p_idempotency_key,
        'discount', v_discount, 'subtotal', v_subtotal, 'cashierStaffId', v_staff_id));
  end if;
$to$);

-- ---------------------------------------------------------------------------------------------
-- 2 and 5. Void with the outlet PIN.
-- ---------------------------------------------------------------------------------------------
select pg_temp.edit_function('public.void_order_with_pin_command(uuid,jsonb,uuid)'::regprocedure,
  E'  v_configured_pin text;\n',
  E'  v_configured_pin text;\n'
  || E'  v_actor_session_id uuid;\n'
  || E'  v_actor_staff_id uuid;\n'
  || E'  v_actor_role text;\n'
  || E'  v_pin_failed integer;\n'
  || E'  v_pin_locked_until timestamptz;\n'
  || E'  v_closed_shift boolean := false;\n'
  || E'  v_void_approval_id uuid;\n'
  || E'  v_void_manager_id uuid;\n'
  || E'  v_current_shift_id uuid;\n'
  || E'  v_cash_out bigint := 0;\n');

-- The staff signed in on the terminal is the one who voids. The edge function passes the
-- session it verified; the command checks it again.
select pg_temp.edit_function('public.void_order_with_pin_command(uuid,jsonb,uuid)'::regprocedure,
$from$  if not found then raise exception 'active terminal is required' using errcode='28000'; end if;

  select nullif(value #>> '{}','') into v_configured_pin$from$,
$to$  if not found then raise exception 'active terminal is required' using errcode='28000'; end if;

  if coalesce(p_action ->> 'actorSessionId', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_actor_session_id := (p_action ->> 'actorSessionId')::uuid;
  end if;
  select s.staff_id, sp.role into v_actor_staff_id, v_actor_role
  from public.staff_sessions s
  join public.staff_profiles sp on sp.tenant_id = s.tenant_id and sp.id = s.staff_id
  where s.id = v_actor_session_id and s.tenant_id = v_terminal.tenant_id
    and s.outlet_id = v_terminal.outlet_id and s.terminal_id = v_terminal.id
    and s.revoked_at is null and s.expires_at > now()
    and sp.status = 'active' and sp.deleted_at is null;
  if v_actor_staff_id is null then
    raise exception 'active staff session is required' using errcode='28000';
  end if;

  select nullif(value #>> '{}','') into v_configured_pin$to$);

-- Five wrong PINs lock the void PIN of the outlet for five minutes. A wrong PIN returns an
-- answer instead of raising, so the count is kept.
select pg_temp.edit_function('public.void_order_with_pin_command(uuid,jsonb,uuid)'::regprocedure,
$from$  if coalesce(v_configured_pin,'') = '' or v_configured_pin <> v_pin then
    raise exception 'void PIN is invalid' using errcode='42501';
  end if;
$from$,
$to$  insert into public.void_pin_state(tenant_id,outlet_id) values(v_terminal.tenant_id,v_terminal.outlet_id)
  on conflict (tenant_id,outlet_id) do nothing;
  select failed_attempts,locked_until into v_pin_failed,v_pin_locked_until
  from public.void_pin_state where tenant_id=v_terminal.tenant_id and outlet_id=v_terminal.outlet_id
  for update;
  if v_pin_locked_until is not null and v_pin_locked_until > now() then
    return jsonb_build_object('ok',false,'code','VOID_PIN_LOCKED','lockedUntil',v_pin_locked_until,'attemptsLeft',0);
  end if;
  if coalesce(v_configured_pin,'') = '' or v_configured_pin <> v_pin then
    v_pin_failed := case when v_pin_locked_until is not null then 1 else v_pin_failed + 1 end;
    v_pin_locked_until := case when v_pin_failed >= 5 then now() + interval '5 minutes' else null end;
    update public.void_pin_state set failed_attempts=v_pin_failed, locked_until=v_pin_locked_until,
      last_failed_at=now(), updated_at=now()
    where tenant_id=v_terminal.tenant_id and outlet_id=v_terminal.outlet_id;
    if v_pin_locked_until is not null then
      insert into public.audit_events(tenant_id,outlet_id,actor_staff_id,event_type,
        entity_type,entity_id,request_id,details)
      values(v_terminal.tenant_id,v_terminal.outlet_id,v_actor_staff_id,'void_pin.locked','order',
        v_order_id,gen_random_uuid(),jsonb_build_object('lockedUntil',v_pin_locked_until,'terminalId',v_terminal.id));
    end if;
    return jsonb_strip_nulls(jsonb_build_object('ok',false,
      'code',case when v_pin_locked_until is null then 'VOID_PIN_INVALID' else 'VOID_PIN_LOCKED' end,
      'attemptsLeft',greatest(0,5-v_pin_failed),'lockedUntil',v_pin_locked_until));
  end if;
  update public.void_pin_state set failed_attempts=0, locked_until=null, updated_at=now()
  where tenant_id=v_terminal.tenant_id and outlet_id=v_terminal.outlet_id and failed_attempts<>0;

  -- An order from a shift that is no longer open: only an owner or manager may void it, either
  -- signed in on the POS or by approving with their own PIN.
  select coalesce(s.status is distinct from 'open', true) into v_closed_shift
  from public.orders o
  left join public.shifts s on s.tenant_id=o.tenant_id and s.id=o.shift_id
  where o.tenant_id=v_terminal.tenant_id and o.outlet_id=v_terminal.outlet_id and o.id=v_order_id
    and o.deleted_at is null;
  v_closed_shift := coalesce(v_closed_shift,false);
  if v_closed_shift then
    if v_actor_role in ('owner','manager') then
      v_void_manager_id := v_actor_staff_id;
    else
      if coalesce(p_action ->> 'approvalId', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        v_void_approval_id := (p_action ->> 'approvalId')::uuid;
      end if;
      update public.manager_approvals a
      set consumed_at=now(), consumed_by_command_id=p_idempotency_key
      where a.id=v_void_approval_id and a.tenant_id=v_terminal.tenant_id
        and a.outlet_id=v_terminal.outlet_id and a.terminal_id=v_terminal.id
        and a.order_id=v_order_id and a.purpose='closed_shift_void'
        and a.consumed_at is null and a.expires_at>now()
        and exists (select 1 from public.staff_profiles m
          where m.tenant_id=a.tenant_id and m.id=a.manager_staff_id
            and m.status='active' and m.deleted_at is null and m.role in ('owner','manager'))
      returning a.manager_staff_id into v_void_manager_id;
      if v_void_manager_id is null then
        return jsonb_build_object('ok',false,'code','CLOSED_SHIFT_MANAGER_REQUIRED');
      end if;
    end if;

    -- Cash given back leaves the drawer of the shift that is open on this terminal now.
    select coalesce(sum((p.amount-p.change_amount)-coalesce((
      select sum(rp.amount) from public.refund_payments rp
      where rp.tenant_id=p.tenant_id and rp.payment_id=p.id),0)),0)
    into v_cash_out
    from public.payments p
    where p.tenant_id=v_terminal.tenant_id and p.order_id=v_order_id and p.method='tunai';
    if v_cash_out > 0 then
      select s.id into v_current_shift_id from public.shifts s
      where s.tenant_id=v_terminal.tenant_id and s.outlet_id=v_terminal.outlet_id and s.status='open'
        and (s.terminal_device_id=v_terminal.id
          or (s.terminal_device_id is null and s.staff_id=v_actor_staff_id))
      order by s.started_at desc
      limit 1;
      if v_current_shift_id is null then
        return jsonb_build_object('ok',false,'code','OPEN_SHIFT_REQUIRED');
      end if;
    end if;
  end if;
$to$);

-- A retry after signing in again has a new session; it is still the same void.
select pg_temp.edit_function('public.void_order_with_pin_command(uuid,jsonb,uuid)'::regprocedure,
  $$'action',p_action - 'voidPin'$$,
  $$'action',p_action - 'voidPin' - 'actorSessionId'$$);

select pg_temp.edit_function('public.void_order_with_pin_command(uuid,jsonb,uuid)'::regprocedure,
  $$    v_order_staff_id,v_order_staff_id,'void',null$$,
  $$    v_actor_staff_id,coalesce(v_void_manager_id,v_actor_staff_id),'void',v_void_approval_id$$);
select pg_temp.edit_function('public.void_order_with_pin_command(uuid,jsonb,uuid)'::regprocedure,
  $$'refund',v_refund_item_id,'sale_reversal',v_quantity,v_order_staff_id);$$,
  $$'refund',v_refund_item_id,'sale_reversal',v_quantity,v_actor_staff_id);$$);
select pg_temp.edit_function('public.void_order_with_pin_command(uuid,jsonb,uuid)'::regprocedure,
  $$'earn_reversal',-v_points_delta,v_reason,v_order_staff_id from public.orders o$$,
  $$'earn_reversal',-v_points_delta,v_reason,v_actor_staff_id from public.orders o$$);
select pg_temp.edit_function('public.void_order_with_pin_command(uuid,jsonb,uuid)'::regprocedure,
  E'  v_new_refunded_total:=v_previous_refunded+v_refund_amount;\n',
  E'  if v_cash_out > 0 and v_current_shift_id is not null then\n'
  || E'    insert into public.shift_cash_movements(tenant_id,outlet_id,shift_id,kind,amount,reason,\n'
  || E'      order_id,refund_id,actor_staff_id,approved_by_staff_id)\n'
  || E'    values(v_terminal.tenant_id,v_terminal.outlet_id,v_current_shift_id,''cash_out'',v_cash_out,\n'
  || E'      left(''Void order shift sebelumnya: ''||v_reason,500),v_order_id,v_refund_id,v_actor_staff_id,v_void_manager_id);\n'
  || E'  end if;\n'
  || E'  v_new_refunded_total:=v_previous_refunded+v_refund_amount;\n');
select pg_temp.edit_function('public.void_order_with_pin_command(uuid,jsonb,uuid)'::regprocedure,
$from$  values(v_terminal.tenant_id,v_terminal.outlet_id,v_order_staff_id,'order.voided','refund',
    v_refund_id,p_idempotency_key,jsonb_build_object('orderId',v_order_id,'amount',v_refund_amount,'method','voidPin'));$from$,
$to$  values(v_terminal.tenant_id,v_terminal.outlet_id,v_actor_staff_id,'order.voided','refund',
    v_refund_id,p_idempotency_key,jsonb_strip_nulls(jsonb_build_object('orderId',v_order_id,'amount',v_refund_amount,'method','voidPin',
      'orderStaffId',v_order_staff_id,'voidedByStaffId',v_actor_staff_id,'approvedByStaffId',v_void_manager_id,
      'closedShift',v_closed_shift,'cashOut',nullif(v_cash_out,0),'cashOutShiftId',v_current_shift_id)));$to$);
select pg_temp.edit_function('public.void_order_with_pin_command(uuid,jsonb,uuid)'::regprocedure,
  $$    'pointsReversed',v_points_delta);$$,
  $$    'pointsReversed',v_points_delta,'voidedByStaffId',v_actor_staff_id,'cashOut',v_cash_out,'cashOutShiftId',v_current_shift_id);$$);

-- ---------------------------------------------------------------------------------------------
-- 5. Closing a shift subtracts the cash out recorded in it.
-- ---------------------------------------------------------------------------------------------
select pg_temp.edit_function('public.manage_shift_command(jsonb,jsonb,uuid)'::regprocedure,
  E'  v_expected_cash bigint;\n',
  E'  v_expected_cash bigint;\n  v_cash_out_total bigint := 0;\n');
select pg_temp.edit_function('public.manage_shift_command(jsonb,jsonb,uuid)'::regprocedure,
  E'    v_expected_cash = v_opening_cash+v_cash_collected+v_petty_cash;\n',
  E'    select coalesce(sum(m.amount),0) into v_cash_out_total from public.shift_cash_movements m\n'
  || E'    where m.tenant_id=v_tenant_id and m.shift_id=v_shift_id and m.kind=''cash_out'';\n'
  || E'    v_expected_cash = v_opening_cash+v_cash_collected+v_petty_cash-v_cash_out_total;\n');
select pg_temp.edit_function('public.manage_shift_command(jsonb,jsonb,uuid)'::regprocedure,
  E'      void_total,net_collected,payment_breakdown,started_at,ended_at)\n',
  E'      void_total,net_collected,payment_breakdown,started_at,ended_at,cash_out_total)\n');
select pg_temp.edit_function('public.manage_shift_command(jsonb,jsonb,uuid)'::regprocedure,
  E'      v_void_total,v_net_collected,v_payment_breakdown,v_started_at,v_ended_at);\n',
  E'      v_void_total,v_net_collected,v_payment_breakdown,v_started_at,v_ended_at,v_cash_out_total);\n');
select pg_temp.edit_function('public.manage_shift_command(jsonb,jsonb,uuid)'::regprocedure,
  $$'expectedCash',v_expected_cash,'closingCash',v_closing_cash,'variance',v_variance,$$,
  $$'expectedCash',v_expected_cash,'cashOutTotal',v_cash_out_total,'closingCash',v_closing_cash,'variance',v_variance,$$);

commit;
