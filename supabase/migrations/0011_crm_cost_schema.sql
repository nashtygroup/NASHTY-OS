begin;

create table public.crm_customers (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id),
  legacy_id text, name text not null, phone text, email text, points bigint not null default 0,
  total_spent bigint not null default 0, visit_count integer not null default 0,
  region text, city text, address_notes text, tags jsonb not null default '[]', notes text,
  spending_segment text, frequency_segment text, retention_segment text,
  last_transaction_at timestamptz, status text not null default 'active' check(status in ('active','inactive')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  unique(tenant_id,legacy_id), unique(tenant_id,phone), unique(tenant_id,id)
);
create table public.crm_transactions (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id),
  customer_id uuid not null, legacy_id text, order_id uuid, amount bigint not null check(amount>=0),
  receipt_number text not null, outlet_name text, notes text, source text not null default 'crm',
  transaction_at timestamptz not null, created_at timestamptz not null default now(), deleted_at timestamptz,
  foreign key(tenant_id,customer_id) references public.crm_customers(tenant_id,id),
  foreign key(tenant_id,order_id) references public.orders(tenant_id,id), unique(tenant_id,legacy_id)
);
create table public.crm_rewards (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id), legacy_id text,
  title text not null, description text, points_required bigint not null check(points_required>=0), is_active boolean not null default true,
  is_unlimited boolean not null default true, stock integer not null default 0, expiry_start timestamptz, expiry_end timestamptz,
  hpp_cost bigint not null default 0, thumbnail_url text, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), deleted_at timestamptz, unique(tenant_id,legacy_id), unique(tenant_id,id)
);
create table public.crm_point_transactions (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id),
  customer_id uuid not null, reward_id uuid, legacy_id text, points_delta bigint not null check(points_delta<>0),
  transaction_type text not null check(transaction_type in ('earn','redeem','adjustment','import')),
  description text, reference text, created_by text, occurred_at timestamptz not null default now(), deleted_at timestamptz,
  foreign key(tenant_id,customer_id) references public.crm_customers(tenant_id,id),
  foreign key(tenant_id,reward_id) references public.crm_rewards(tenant_id,id), unique(tenant_id,legacy_id)
);
create table public.crm_reviews (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id),
  customer_id uuid not null, entries jsonb not null default '[]', rating integer not null default 0 check(rating between 0 and 5),
  tags jsonb not null default '[]', comment text, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), deleted_at timestamptz,
  foreign key(tenant_id,customer_id) references public.crm_customers(tenant_id,id), unique(tenant_id,customer_id)
);

create table public.cost_ingredients (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id), legacy_id text,
  name text not null, category text, purchase_price bigint not null default 0, purchase_quantity numeric(14,3) not null default 1,
  unit text, yield_ratio numeric(8,5) not null default 1, stock_quantity numeric(14,3) not null default 0,
  minimum_stock numeric(14,3) not null default 0, supplier text, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), deleted_at timestamptz, unique(tenant_id,legacy_id), unique(tenant_id,id)
);
create table public.cost_recipes (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id), legacy_id text,
  name text not null, category text, status text not null default 'draft', hpp_total bigint not null default 0,
  sale_price bigint not null default 0, food_cost_bps integer not null default 0, margin bigint not null default 0,
  iteration integer not null default 1, responsible_chef text, items jsonb not null default '[]',
  yield_total numeric(14,3) not null default 1, yield_unit text, notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  unique(tenant_id,legacy_id), unique(tenant_id,id)
);
create table public.cost_price_history (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id),
  ingredient_id uuid not null, legacy_id text, old_price bigint not null default 0, new_price bigint not null default 0,
  delta bigint not null default 0, created_at timestamptz not null default now(), deleted_at timestamptz,
  foreign key(tenant_id,ingredient_id) references public.cost_ingredients(tenant_id,id), unique(tenant_id,legacy_id)
);

alter table public.crm_customers enable row level security;
alter table public.crm_transactions enable row level security;
alter table public.crm_rewards enable row level security;
alter table public.crm_point_transactions enable row level security;
alter table public.crm_reviews enable row level security;
alter table public.cost_ingredients enable row level security;
alter table public.cost_recipes enable row level security;
alter table public.cost_price_history enable row level security;
revoke all on public.crm_customers,public.crm_transactions,public.crm_rewards,public.crm_point_transactions,public.crm_reviews,
  public.cost_ingredients,public.cost_recipes,public.cost_price_history from anon,authenticated;

commit;
