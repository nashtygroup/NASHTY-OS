create table if not exists public.crm_transaction_sync (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  order_id uuid not null references public.orders(id),
  firebase_customer_id text not null,
  firebase_transaction_id text,
  crm_receipt_number text,
  sync_status text not null default 'pending'
    check (sync_status in ('pending', 'processing', 'synced', 'failed', 'conflict')),
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  is_test boolean not null default true,
  synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, order_id)
);

create index if not exists crm_transaction_sync_status_idx
  on public.crm_transaction_sync (sync_status);

create index if not exists crm_transaction_sync_tenant_idx
  on public.crm_transaction_sync (tenant_id);

create index if not exists crm_transaction_sync_order_idx
  on public.crm_transaction_sync (order_id);

alter table public.crm_transaction_sync enable row level security;

revoke all on public.crm_transaction_sync from anon, authenticated;

drop policy if exists no_client_access on public.crm_transaction_sync;
create policy no_client_access on public.crm_transaction_sync
  as restrictive for all to anon, authenticated
  using (false)
  with check (false);
