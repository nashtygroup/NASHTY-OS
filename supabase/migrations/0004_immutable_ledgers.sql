begin;

create table public.members (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  legacy_id text,
  name text not null,
  phone text not null,
  email text,
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (tenant_id, phone),
  unique (tenant_id, legacy_id),
  unique (tenant_id, id)
);

alter table public.orders
  add constraint orders_tenant_id_member_id_fkey
  foreign key (tenant_id, member_id) references public.members(tenant_id, id);

alter table public.orders
  add constraint orders_tenant_id_outlet_id_id_key unique (tenant_id, outlet_id, id);

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  outlet_id uuid not null,
  product_id uuid not null,
  order_item_id uuid,
  source_type text not null check (source_type in ('order_item', 'refund', 'void', 'adjustment', 'import')),
  source_id uuid not null,
  movement_type text not null check (movement_type in ('sale', 'sale_reversal', 'refund_return', 'adjustment_in', 'adjustment_out', 'opening_balance')),
  quantity_delta numeric(14, 3) not null check (quantity_delta <> 0),
  reason text,
  actor_staff_id uuid,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, outlet_id) references public.outlets(tenant_id, id),
  foreign key (tenant_id, product_id) references public.products(tenant_id, id),
  foreign key (tenant_id, order_item_id) references public.order_items(tenant_id, id),
  foreign key (tenant_id, actor_staff_id) references public.staff_profiles(tenant_id, id),
  unique (tenant_id, source_type, source_id, movement_type),
  unique (tenant_id, id)
);

create table public.point_transactions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  outlet_id uuid not null,
  member_id uuid not null,
  order_id uuid,
  source_type text not null check (source_type in ('order', 'refund', 'void', 'adjustment', 'import', 'expiry')),
  source_id uuid not null,
  transaction_type text not null check (transaction_type in ('earn', 'redeem', 'earn_reversal', 'redeem_reversal', 'adjustment', 'expiry', 'opening_balance')),
  points_delta bigint not null check (points_delta <> 0),
  reason text,
  actor_staff_id uuid,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, outlet_id) references public.outlets(tenant_id, id),
  foreign key (tenant_id, member_id) references public.members(tenant_id, id),
  foreign key (tenant_id, outlet_id, order_id) references public.orders(tenant_id, outlet_id, id),
  foreign key (tenant_id, actor_staff_id) references public.staff_profiles(tenant_id, id),
  unique (tenant_id, source_type, source_id, transaction_type),
  unique (tenant_id, id)
);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  outlet_id uuid not null,
  order_id uuid not null,
  idempotency_key uuid not null,
  amount bigint not null check (amount > 0),
  reason text not null,
  requested_by_staff_id uuid not null,
  approved_by_staff_id uuid not null,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, outlet_id) references public.outlets(tenant_id, id),
  foreign key (tenant_id, outlet_id, order_id) references public.orders(tenant_id, outlet_id, id),
  foreign key (tenant_id, requested_by_staff_id) references public.staff_profiles(tenant_id, id),
  foreign key (tenant_id, approved_by_staff_id) references public.staff_profiles(tenant_id, id),
  unique (tenant_id, outlet_id, idempotency_key),
  unique (tenant_id, id)
);

create table public.refund_payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  refund_id uuid not null,
  payment_id uuid not null,
  amount bigint not null check (amount > 0),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, refund_id) references public.refunds(tenant_id, id),
  foreign key (tenant_id, payment_id) references public.payments(tenant_id, id),
  unique (tenant_id, refund_id, payment_id),
  unique (tenant_id, id)
);

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  outlet_id uuid,
  actor_auth_user_id uuid references auth.users(id),
  actor_staff_id uuid,
  event_type text not null,
  entity_type text not null,
  entity_id uuid,
  request_id uuid,
  details jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, outlet_id) references public.outlets(tenant_id, id),
  foreign key (tenant_id, actor_staff_id) references public.staff_profiles(tenant_id, id),
  unique (tenant_id, request_id),
  unique (tenant_id, id)
);

create table public.command_idempotency (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  outlet_id uuid not null,
  command_type text not null,
  idempotency_key uuid not null,
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'processing' check (status in ('processing', 'completed', 'failed')),
  response_status integer check (response_status between 100 and 599),
  response_body jsonb,
  resource_type text,
  resource_id uuid,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  foreign key (tenant_id, outlet_id) references public.outlets(tenant_id, id),
  unique (tenant_id, outlet_id, command_type, idempotency_key),
  unique (tenant_id, id)
);

create or replace function private.reject_append_only_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'append-only relation % cannot be %', tg_table_name, tg_op
    using errcode = '55000';
end;
$$;

revoke all on function private.reject_append_only_mutation() from public;

create trigger reject_stock_movement_mutation
before update or delete on public.stock_movements
for each row execute function private.reject_append_only_mutation();

create trigger reject_point_transaction_mutation
before update or delete on public.point_transactions
for each row execute function private.reject_append_only_mutation();

create trigger reject_refund_mutation
before update or delete on public.refunds
for each row execute function private.reject_append_only_mutation();

create trigger reject_refund_payment_mutation
before update or delete on public.refund_payments
for each row execute function private.reject_append_only_mutation();

create trigger reject_audit_event_mutation
before update or delete on public.audit_events
for each row execute function private.reject_append_only_mutation();

create trigger reject_stock_movement_truncate
before truncate on public.stock_movements
for each statement execute function private.reject_append_only_mutation();

create trigger reject_point_transaction_truncate
before truncate on public.point_transactions
for each statement execute function private.reject_append_only_mutation();

create trigger reject_refund_truncate
before truncate on public.refunds
for each statement execute function private.reject_append_only_mutation();

create trigger reject_refund_payment_truncate
before truncate on public.refund_payments
for each statement execute function private.reject_append_only_mutation();

create trigger reject_audit_event_truncate
before truncate on public.audit_events
for each statement execute function private.reject_append_only_mutation();

create index stock_movements_product_time_idx
  on public.stock_movements (tenant_id, outlet_id, product_id, occurred_at);
create index point_transactions_member_time_idx
  on public.point_transactions (tenant_id, member_id, occurred_at);
create index refunds_order_idx on public.refunds (tenant_id, order_id);
create index audit_events_entity_idx on public.audit_events (tenant_id, entity_type, entity_id, occurred_at);

alter table public.members enable row level security;
alter table public.stock_movements enable row level security;
alter table public.point_transactions enable row level security;
alter table public.refunds enable row level security;
alter table public.refund_payments enable row level security;
alter table public.audit_events enable row level security;
alter table public.command_idempotency enable row level security;

revoke all on public.members, public.stock_movements, public.point_transactions,
  public.refunds, public.refund_payments, public.audit_events, public.command_idempotency
  from anon, authenticated;

grant select on public.members to authenticated;
grant select on public.stock_movements to authenticated;
grant select on public.point_transactions to authenticated;
grant select on public.refunds to authenticated;
grant select on public.refund_payments to authenticated;

create policy terminal_read_members on public.members
for select to authenticated
using (
  tenant_id = (select (private.current_terminal_context()).tenant_id)
  and deleted_at is null
);

create policy terminal_read_stock_movements on public.stock_movements
for select to authenticated
using (
  tenant_id = (select (private.current_terminal_context()).tenant_id)
  and outlet_id = (select (private.current_terminal_context()).outlet_id)
);

create policy terminal_read_point_transactions on public.point_transactions
for select to authenticated
using (
  tenant_id = (select (private.current_terminal_context()).tenant_id)
  and outlet_id = (select (private.current_terminal_context()).outlet_id)
);

create policy terminal_read_refunds on public.refunds
for select to authenticated
using (
  tenant_id = (select (private.current_terminal_context()).tenant_id)
  and outlet_id = (select (private.current_terminal_context()).outlet_id)
);

create policy terminal_read_refund_payments on public.refund_payments
for select to authenticated
using (
  tenant_id = (select (private.current_terminal_context()).tenant_id)
  and exists (
    select 1 from public.refunds r
    where r.tenant_id = refund_payments.tenant_id
      and r.id = refund_payments.refund_id
      and r.outlet_id = (select (private.current_terminal_context()).outlet_id)
  )
);

commit;
