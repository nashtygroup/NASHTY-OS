begin;

create table public.shift_reports (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  outlet_id uuid not null,
  shift_id uuid not null,
  staff_id uuid not null,
  opening_cash bigint not null check (opening_cash >= 0),
  petty_cash bigint not null check (petty_cash >= 0),
  closing_cash bigint not null check (closing_cash >= 0),
  expected_cash bigint not null,
  variance bigint not null,
  order_count bigint not null check (order_count >= 0),
  void_count bigint not null check (void_count >= 0),
  gross_sales bigint not null,
  total_discount bigint not null,
  total_tax bigint not null,
  total_service_charge bigint not null,
  booked_sales bigint not null,
  refund_total bigint not null,
  void_total bigint not null,
  net_collected bigint not null,
  payment_breakdown jsonb not null,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, outlet_id) references public.outlets(tenant_id, id),
  foreign key (tenant_id, shift_id) references public.shifts(tenant_id, id),
  foreign key (tenant_id, staff_id) references public.staff_profiles(tenant_id, id),
  unique (tenant_id, shift_id),
  unique (tenant_id, id)
);

create trigger reject_shift_report_mutation
before update or delete on public.shift_reports
for each row execute function private.reject_append_only_mutation();
create trigger reject_shift_report_truncate
before truncate on public.shift_reports
for each statement execute function private.reject_append_only_mutation();

alter table public.shift_reports enable row level security;
revoke all on public.shift_reports from anon, authenticated;
grant select on public.shift_reports to authenticated;
create policy terminal_read_shift_reports on public.shift_reports
for select to authenticated
using (
  tenant_id=(select (private.current_terminal_context()).tenant_id)
  and outlet_id=(select (private.current_terminal_context()).outlet_id)
);

create or replace function public.manage_shift_command(
  p_context jsonb,
  p_input jsonb,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := (p_context->>'tenantId')::uuid;
  v_outlet_id uuid := (p_context->>'outletId')::uuid;
  v_terminal_id uuid := (p_context->>'terminalId')::uuid;
  v_staff_session_id uuid := (p_context->>'staffSessionId')::uuid;
  v_staff_id uuid;
  v_action text := p_input->>'action';
  v_shift_id uuid := nullif(p_input->>'shiftId','')::uuid;
  v_report_id uuid := gen_random_uuid();
  v_opening_cash bigint;
  v_petty_cash bigint;
  v_closing_cash bigint;
  v_adjustment bigint;
  v_expected_cash bigint;
  v_variance bigint;
  v_started_at timestamptz;
  v_ended_at timestamptz := now();
  v_order_count bigint;
  v_void_count bigint;
  v_gross_sales bigint;
  v_total_discount bigint;
  v_total_tax bigint;
  v_total_service_charge bigint;
  v_booked_sales bigint;
  v_refund_total bigint;
  v_void_total bigint;
  v_net_collected bigint;
  v_breakdown_total bigint;
  v_cash_collected bigint;
  v_payment_breakdown jsonb;
  v_request_hash text;
  v_existing_hash text;
  v_existing_status text;
  v_existing_response jsonb;
  v_response jsonb;
begin
  if p_context is null or jsonb_typeof(p_context)<>'object'
     or p_input is null or jsonb_typeof(p_input)<>'object'
     or v_action not in ('open','close','adjustPettyCash') or p_idempotency_key is null then
    raise exception 'shift command input is invalid' using errcode='22023';
  end if;

  select s.staff_id into v_staff_id
  from public.staff_sessions s
  join public.terminal_devices t
    on t.tenant_id=s.tenant_id and t.outlet_id=s.outlet_id and t.id=s.terminal_id
  join public.staff_profiles sp on sp.tenant_id=s.tenant_id and sp.id=s.staff_id
  where s.id=v_staff_session_id and s.tenant_id=v_tenant_id
    and s.outlet_id=v_outlet_id and s.terminal_id=v_terminal_id
    and s.revoked_at is null and s.expires_at>now()
    and t.status='active' and t.revoked_at is null
    and sp.status='active' and sp.deleted_at is null
    and (sp.outlet_id is null or sp.outlet_id=v_outlet_id);
  if v_staff_id is null then
    raise exception 'active staff session is required' using errcode='28000';
  end if;

  v_request_hash:=encode(extensions.digest(convert_to(jsonb_build_object(
    'tenantId',v_tenant_id,'outletId',v_outlet_id,'staffId',v_staff_id,'input',p_input
  )::text,'UTF8'),'sha256'),'hex');
  insert into public.command_idempotency(tenant_id,outlet_id,command_type,idempotency_key,request_hash)
  values(v_tenant_id,v_outlet_id,'shift_'||v_action,p_idempotency_key,v_request_hash)
  on conflict (tenant_id,outlet_id,command_type,idempotency_key) do nothing;
  if not found then
    select request_hash,status,response_body into v_existing_hash,v_existing_status,v_existing_response
    from public.command_idempotency where tenant_id=v_tenant_id and outlet_id=v_outlet_id
      and command_type='shift_'||v_action and idempotency_key=p_idempotency_key for update;
    if v_existing_hash<>v_request_hash then
      raise exception 'idempotency key was already used with a different payload' using errcode='23505';
    end if;
    if v_existing_status='completed' then return v_existing_response; end if;
    raise exception 'idempotent command is already processing' using errcode='55000';
  end if;

  if v_action='open' then
    v_opening_cash:=(p_input->>'openingCash')::bigint;
    v_petty_cash:=coalesce((p_input->>'pettyCash')::bigint,0);
    if v_opening_cash<0 or v_petty_cash<0 then
      raise exception 'opening and petty cash must be non-negative integers' using errcode='22023';
    end if;
    v_shift_id:=gen_random_uuid();
    insert into public.shifts(id,tenant_id,outlet_id,staff_id,opening_cash,petty_cash,notes)
    values(v_shift_id,v_tenant_id,v_outlet_id,v_staff_id,v_opening_cash,v_petty_cash,
      nullif(left(p_input->>'notes',1000),''));
    v_response:=jsonb_build_object('shiftId',v_shift_id,'status','open','openingCash',v_opening_cash,'pettyCash',v_petty_cash);
  elsif v_action='adjustPettyCash' then
    v_adjustment:=coalesce((p_input->>'amount')::bigint,0);
    if v_shift_id is null or v_adjustment<=0 then
      raise exception 'petty cash adjustment input is invalid' using errcode='22023';
    end if;
    select petty_cash into v_petty_cash
    from public.shifts where tenant_id=v_tenant_id and outlet_id=v_outlet_id
      and id=v_shift_id and staff_id=v_staff_id and status='open'
    for update;
    if not found then raise exception 'open staff shift was not found' using errcode='P0002'; end if;
    if v_petty_cash<v_adjustment then
      raise exception 'insufficient petty cash' using errcode='22023';
    end if;
    update public.shifts set petty_cash=petty_cash-v_adjustment
    where tenant_id=v_tenant_id and id=v_shift_id
    returning petty_cash into v_petty_cash;
    v_response:=jsonb_build_object('shiftId',v_shift_id,'status','open','pettyCash',v_petty_cash,'adjustment',v_adjustment);
  else
    v_closing_cash:=(p_input->>'closingCash')::bigint;
    if v_closing_cash<0 then
      raise exception 'closing_cash must be a non-negative integer' using errcode='22023';
    end if;
    select opening_cash,petty_cash,started_at
    into v_opening_cash,v_petty_cash,v_started_at
    from public.shifts where tenant_id=v_tenant_id and outlet_id=v_outlet_id
      and id=v_shift_id and staff_id=v_staff_id and status='open'
    for update;
    if not found then raise exception 'open staff shift was not found' using errcode='P0002'; end if;
    if exists (
      select 1 from public.orders
      where tenant_id=v_tenant_id and outlet_id=v_outlet_id and shift_id=v_shift_id
        and payment_status='pending' and order_status not in ('voided','cancelled')
    ) then
      raise exception 'open bill must be settled before closing shift' using errcode='22023';
    end if;

    select count(*) filter(where order_status not in ('voided','cancelled')),
      count(*) filter(where order_status='voided'),
      coalesce(sum(subtotal) filter(where order_status not in ('voided','cancelled')),0),
      coalesce(sum(discount) filter(where order_status not in ('voided','cancelled')),0),
      coalesce(sum(tax) filter(where order_status not in ('voided','cancelled')),0),
      coalesce(sum(service_charge) filter(where order_status not in ('voided','cancelled')),0),
      coalesce(sum(total) filter(where order_status not in ('voided','cancelled')),0)
    into v_order_count,v_void_count,v_gross_sales,v_total_discount,v_total_tax,
      v_total_service_charge,v_booked_sales
    from public.orders where tenant_id=v_tenant_id and outlet_id=v_outlet_id and shift_id=v_shift_id;

    select coalesce(sum(r.amount) filter(where r.kind='refund'),0),
      coalesce(sum(r.amount) filter(where r.kind='void'),0)
    into v_refund_total,v_void_total from public.refunds r
    join public.orders o on o.tenant_id=r.tenant_id and o.id=r.order_id
    where o.tenant_id=v_tenant_id and o.outlet_id=v_outlet_id and o.shift_id=v_shift_id;

    select coalesce(jsonb_object_agg(method,net_amount),'{}'::jsonb),coalesce(sum(net_amount),0)
    into v_payment_breakdown,v_net_collected from (
      select p.method,sum((p.amount-p.change_amount)-coalesce((
        select sum(rp.amount) from public.refund_payments rp
        where rp.tenant_id=p.tenant_id and rp.payment_id=p.id
      ),0))::bigint as net_amount
      from public.payments p join public.orders o on o.tenant_id=p.tenant_id and o.id=p.order_id
      where o.tenant_id=v_tenant_id and o.outlet_id=v_outlet_id and o.shift_id=v_shift_id
      group by p.method
    ) payment_totals;
    select coalesce(sum(value::bigint),0) into v_breakdown_total from jsonb_each_text(v_payment_breakdown);
    if v_breakdown_total<>v_net_collected then
      raise exception 'payment breakdown does not reconcile' using errcode='22000';
    end if;
    v_cash_collected:=coalesce((v_payment_breakdown->>'tunai')::bigint,0);
    v_expected_cash = v_opening_cash+v_cash_collected+v_petty_cash;
    v_variance:=v_closing_cash-v_expected_cash;

    insert into public.shift_reports(id,tenant_id,outlet_id,shift_id,staff_id,
      opening_cash,petty_cash,closing_cash,expected_cash,variance,order_count,void_count,
      gross_sales,total_discount,total_tax,total_service_charge,booked_sales,refund_total,
      void_total,net_collected,payment_breakdown,started_at,ended_at)
    values(v_report_id,v_tenant_id,v_outlet_id,v_shift_id,v_staff_id,
      v_opening_cash,v_petty_cash,v_closing_cash,v_expected_cash,v_variance,v_order_count,v_void_count,
      v_gross_sales,v_total_discount,v_total_tax,v_total_service_charge,v_booked_sales,v_refund_total,
      v_void_total,v_net_collected,v_payment_breakdown,v_started_at,v_ended_at);
    update public.shifts set closing_cash=v_closing_cash,expected_cash=v_expected_cash,
      variance=v_variance,status='closed',ended_at=v_ended_at,
      notes=coalesce(nullif(left(p_input->>'notes',1000),''),notes)
    where tenant_id=v_tenant_id and id=v_shift_id;
    v_response:=jsonb_build_object('shiftId',v_shift_id,'reportId',v_report_id,'status','closed',
      'expectedCash',v_expected_cash,'closingCash',v_closing_cash,'variance',v_variance,
      'orderCount',v_order_count,'voidCount',v_void_count,'netCollected',v_net_collected,
      'paymentBreakdown',v_payment_breakdown);
  end if;

  insert into public.audit_events(tenant_id,outlet_id,actor_staff_id,event_type,
    entity_type,entity_id,request_id,details)
  values(v_tenant_id,v_outlet_id,v_staff_id,'shift.'||v_action,'shift',v_shift_id,
    p_idempotency_key,v_response);
  update public.command_idempotency set status='completed',response_status=200,response_body=v_response,
    resource_type='shift',resource_id=v_shift_id,completed_at=now()
  where tenant_id=v_tenant_id and outlet_id=v_outlet_id
    and command_type='shift_'||v_action and idempotency_key=p_idempotency_key;
  return v_response;
end;
$$;

revoke all on function public.manage_shift_command(jsonb,jsonb,uuid)
  from public, anon, authenticated;
grant execute on function public.manage_shift_command(jsonb,jsonb,uuid) to service_role;

commit;
