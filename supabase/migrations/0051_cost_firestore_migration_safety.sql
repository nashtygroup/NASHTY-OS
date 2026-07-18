begin;

alter table public.cost_ingredients
  alter column purchase_price type numeric(14,4) using purchase_price::numeric;

alter table public.cost_recipes
  alter column hpp_total type numeric(14,4) using hpp_total::numeric,
  alter column margin type numeric(14,4) using margin::numeric,
  alter column hpp_ingredients type numeric(14,4) using hpp_ingredients::numeric,
  alter column overhead_amount type numeric(14,4) using overhead_amount::numeric,
  alter column labor_amount type numeric(14,4) using labor_amount::numeric,
  alter column other_cost_amount type numeric(14,4) using other_cost_amount::numeric,
  alter column suggested_price type numeric(14,4) using suggested_price::numeric;

alter table public.cost_recipes
  add column if not exists commission_breakdown jsonb not null default '{}'::jsonb;

alter table public.cost_price_history
  alter column old_price type numeric(14,4) using old_price::numeric,
  alter column new_price type numeric(14,4) using new_price::numeric,
  alter column delta type numeric(14,4) using delta::numeric;

alter table public.cost_price_history
  add column if not exists delta_percent numeric(10,4);

alter table public.products
  alter column cost_amount type numeric(14,4) using cost_amount::numeric;

create table if not exists public.migration_runs (
  id uuid primary key default gen_random_uuid(),
  migration_key text not null unique,
  tenant_id uuid not null references public.tenants(id),
  source_project_id text not null,
  source_database_id text not null default '(default)',
  status text not null check (status in ('dry_run','running','success','failed','rolled_back')),
  execute_mode boolean not null default false,
  source_counts jsonb not null default '{}'::jsonb,
  target_counts_before jsonb not null default '{}'::jsonb,
  target_counts_after jsonb not null default '{}'::jsonb,
  crm_checksums_before jsonb not null default '{}'::jsonb,
  crm_checksums_after jsonb not null default '{}'::jsonb,
  report jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.raw_firebase_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  migration_run_id uuid references public.migration_runs(id),
  source_project_id text not null,
  source_database_id text not null default '(default)',
  collection_name text not null,
  legacy_id text not null,
  source_path text not null,
  raw jsonb not null,
  source_created_at timestamptz,
  source_updated_at timestamptz,
  archived_at timestamptz not null default now(),
  unique (tenant_id, collection_name, legacy_id)
);

create table if not exists public.firebase_id_mappings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  migration_run_id uuid references public.migration_runs(id),
  source_project_id text not null,
  source_collection text not null,
  source_legacy_id text not null,
  target_table text not null,
  target_id uuid not null,
  relation jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, source_collection, source_legacy_id, target_table)
);

create table if not exists public.cleanup_audit (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  migration_run_id uuid references public.migration_runs(id),
  table_name text not null,
  record_id uuid not null,
  legacy_id text,
  classification text not null check (classification in ('firebase_actual','firebase_clone_or_sync','dummy','system_required','unknown')),
  action text not null check (action in ('preserve','soft_delete','replace','skip','restore')),
  reason text not null,
  snapshot jsonb not null,
  acted_at timestamptz not null default now(),
  unique (tenant_id, migration_run_id, table_name, record_id, action)
);

create table if not exists public.cost_recipe_products (
  tenant_id uuid not null references public.tenants(id),
  recipe_id uuid not null,
  product_id uuid not null,
  source text not null default 'firebase_cost_migration',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, recipe_id, product_id),
  foreign key (tenant_id, recipe_id) references public.cost_recipes(tenant_id, id),
  foreign key (tenant_id, product_id) references public.products(tenant_id, id)
);

alter table public.migration_runs enable row level security;
alter table public.raw_firebase_documents enable row level security;
alter table public.firebase_id_mappings enable row level security;
alter table public.cleanup_audit enable row level security;
alter table public.cost_recipe_products enable row level security;

revoke all on public.migration_runs, public.raw_firebase_documents, public.firebase_id_mappings,
  public.cleanup_audit, public.cost_recipe_products from anon, authenticated;

commit;
