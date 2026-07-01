begin;

create extension if not exists pgcrypto with schema extensions;

create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  legacy_id text unique,
  name text not null,
  slug text not null unique,
  plan text not null default 'starter' check (plan in ('starter', 'pro', 'enterprise')),
  status text not null default 'active' check (status in ('active', 'suspended', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.outlets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  legacy_id text,
  name text not null,
  slug text not null,
  address text,
  phone text,
  status text not null default 'active' check (status in ('active', 'inactive', 'maintenance')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (tenant_id, slug),
  unique (tenant_id, legacy_id),
  unique (tenant_id, id)
);

create table public.staff_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id),
  outlet_id uuid,
  legacy_id text,
  name text not null,
  role text not null check (role in ('owner', 'manager', 'cashier', 'kitchen')),
  pin_hash text not null,
  status text not null default 'active' check (status in ('active', 'inactive', 'locked', 'deleted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key (tenant_id, outlet_id) references public.outlets(tenant_id, id),
  unique (tenant_id, legacy_id),
  unique (tenant_id, id)
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  legacy_id text,
  name text not null,
  slug text not null,
  description text,
  display_order integer not null default 0,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (tenant_id, slug),
  unique (tenant_id, legacy_id),
  unique (tenant_id, id)
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  category_id uuid not null,
  legacy_id text,
  name text not null,
  slug text not null,
  description text,
  unit_price bigint not null check (unit_price >= 0),
  cost_amount bigint not null default 0 check (cost_amount >= 0),
  sku text,
  image_url text,
  is_favorite boolean not null default false,
  is_sold_out boolean not null default false,
  stock_tracking boolean not null default false,
  stock_quantity numeric(14, 3) not null default 0,
  production_time_minutes integer not null default 10 check (production_time_minutes > 0),
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key (tenant_id, category_id) references public.categories(tenant_id, id),
  unique (tenant_id, slug),
  unique (tenant_id, legacy_id),
  unique (tenant_id, id)
);

create table public.modifier_groups (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  legacy_id text,
  name text not null,
  selection_type text not null check (selection_type in ('single', 'multiple')),
  is_required boolean not null default false,
  min_select integer not null default 0 check (min_select >= 0),
  max_select integer not null default 1 check (max_select >= min_select),
  display_order integer not null default 0,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (tenant_id, legacy_id),
  unique (tenant_id, id)
);

create table public.modifier_options (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  group_id uuid not null,
  legacy_id text,
  name text not null,
  kind text not null default 'option' check (kind in ('option', 'addon')),
  unit_price bigint not null default 0 check (unit_price >= 0),
  display_order integer not null default 0,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key (tenant_id, group_id) references public.modifier_groups(tenant_id, id),
  unique (tenant_id, legacy_id),
  unique (tenant_id, id)
);

create table public.product_modifiers (
  tenant_id uuid not null references public.tenants(id),
  product_id uuid not null,
  modifier_group_id uuid not null,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (product_id, modifier_group_id),
  foreign key (tenant_id, product_id) references public.products(tenant_id, id),
  foreign key (tenant_id, modifier_group_id) references public.modifier_groups(tenant_id, id)
);

create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  outlet_id uuid not null,
  staff_id uuid not null,
  legacy_id text,
  opening_cash bigint not null default 0 check (opening_cash >= 0),
  petty_cash bigint not null default 0 check (petty_cash >= 0),
  closing_cash bigint check (closing_cash >= 0),
  expected_cash bigint check (expected_cash >= 0),
  variance bigint,
  notes text,
  status text not null default 'open' check (status in ('open', 'closed')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, outlet_id) references public.outlets(tenant_id, id),
  foreign key (tenant_id, staff_id) references public.staff_profiles(tenant_id, id),
  unique (tenant_id, legacy_id),
  unique (tenant_id, id)
);

create unique index shifts_one_open_per_staff
  on public.shifts (tenant_id, outlet_id, staff_id)
  where status = 'open';

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  outlet_id uuid not null,
  shift_id uuid,
  staff_id uuid not null,
  member_id uuid,
  legacy_id text,
  idempotency_key uuid not null,
  order_number text not null,
  order_type text not null check (order_type in ('dine-in', 'takeaway', 'gofood', 'grabfood', 'shopeefood')),
  table_number text,
  guest_count integer not null default 0 check (guest_count between 0 and 99),
  customer_name text,
  customer_phone text,
  delivery_note text,
  subtotal bigint not null check (subtotal >= 0),
  discount bigint not null default 0 check (discount >= 0),
  tax bigint not null default 0 check (tax >= 0),
  service_charge bigint not null default 0 check (service_charge >= 0),
  total bigint not null check (total >= 0),
  tax_rate_bps integer not null default 0 check (tax_rate_bps between 0 and 10000),
  service_charge_rate_bps integer not null default 0 check (service_charge_rate_bps between 0 and 10000),
  payment_status text not null default 'pending' check (payment_status in ('pending', 'paid', 'partially_refunded', 'refunded', 'cancelled')),
  order_status text not null default 'confirmed' check (order_status in ('confirmed', 'preparing', 'ready', 'completed', 'voided', 'cancelled')),
  notes text,
  completed_at timestamptz,
  voided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (discount <= subtotal),
  check (total = subtotal - discount + tax + service_charge),
  foreign key (tenant_id, outlet_id) references public.outlets(tenant_id, id),
  foreign key (tenant_id, shift_id) references public.shifts(tenant_id, id),
  foreign key (tenant_id, staff_id) references public.staff_profiles(tenant_id, id),
  unique (tenant_id, outlet_id, idempotency_key),
  unique (tenant_id, outlet_id, order_number),
  unique (tenant_id, legacy_id),
  unique (tenant_id, id)
);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  order_id uuid not null,
  product_id uuid,
  legacy_id text,
  product_name text not null,
  quantity numeric(14, 3) not null check (quantity > 0),
  unit_price bigint not null check (unit_price >= 0),
  subtotal bigint not null check (subtotal >= 0),
  notes text,
  kitchen_status text not null default 'confirmed' check (kitchen_status in ('confirmed', 'preparing', 'ready', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, order_id) references public.orders(tenant_id, id),
  foreign key (tenant_id, product_id) references public.products(tenant_id, id),
  unique (tenant_id, legacy_id),
  unique (tenant_id, id)
);

create table public.order_item_modifiers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  order_item_id uuid not null,
  modifier_group_id uuid,
  modifier_option_id uuid,
  kind text not null check (kind in ('option', 'addon')),
  group_name text not null,
  option_name text not null,
  quantity numeric(14, 3) not null default 1 check (quantity > 0),
  unit_price bigint not null default 0 check (unit_price >= 0),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, order_item_id) references public.order_items(tenant_id, id),
  foreign key (tenant_id, modifier_group_id) references public.modifier_groups(tenant_id, id),
  foreign key (tenant_id, modifier_option_id) references public.modifier_options(tenant_id, id)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  order_id uuid not null,
  legacy_id text,
  method text not null check (method in ('tunai', 'qris', 'transfer', 'bca', 'debit', 'gofood', 'grabfood', 'shopee')),
  amount bigint not null check (amount > 0),
  change_amount bigint not null default 0 check (change_amount >= 0),
  platform_reference text,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, order_id) references public.orders(tenant_id, id),
  unique (tenant_id, legacy_id),
  unique (tenant_id, id)
);

create table public.settings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  outlet_id uuid,
  key text not null,
  value jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key (tenant_id, outlet_id) references public.outlets(tenant_id, id),
  unique nulls not distinct (tenant_id, outlet_id, key)
);

create index orders_kds_queue_idx
  on public.orders (tenant_id, outlet_id, order_status, created_at)
  where deleted_at is null;
create index order_items_order_idx on public.order_items (tenant_id, order_id);
create index payments_order_idx on public.payments (tenant_id, order_id);
create index products_menu_idx on public.products (tenant_id, category_id, status, is_sold_out);

alter table public.tenants enable row level security;
alter table public.outlets enable row level security;
alter table public.staff_profiles enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.modifier_groups enable row level security;
alter table public.modifier_options enable row level security;
alter table public.product_modifiers enable row level security;
alter table public.shifts enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_item_modifiers enable row level security;
alter table public.payments enable row level security;
alter table public.settings enable row level security;

commit;
