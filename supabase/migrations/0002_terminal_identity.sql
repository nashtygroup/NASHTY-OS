begin;

-- Staff identity is separate from the Supabase Auth identity used by a terminal.
alter table public.staff_profiles
  drop constraint staff_profiles_id_fkey;
alter table public.staff_profiles
  alter column id set default gen_random_uuid();
alter table public.staff_profiles
  add column auth_user_id uuid unique references auth.users(id) on delete set null;

create table public.terminal_devices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  outlet_id uuid not null,
  auth_user_id uuid not null unique references auth.users(id) on delete restrict,
  name text not null,
  device_key_hash text not null check (device_key_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'active' check (status in ('active', 'revoked')),
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, outlet_id) references public.outlets(tenant_id, id),
  check ((status = 'revoked') = (revoked_at is not null)),
  unique (tenant_id, outlet_id, id)
);

create table public.auth_security_config (
  tenant_id uuid primary key references public.tenants(id),
  max_failed_attempts integer not null default 3
    check (max_failed_attempts between 3 and 10),
  lockout_seconds integer not null default 300
    check (lockout_seconds between 60 and 3600),
  staff_session_seconds integer not null default 3600
    check (staff_session_seconds between 300 and 3600),
  staff_session_idle_seconds integer not null default 3600
    check (staff_session_idle_seconds between 300 and 3600),
  manager_approval_seconds integer not null default 300
    check (manager_approval_seconds between 60 and 900),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.staff_login_state (
  tenant_id uuid not null references public.tenants(id),
  staff_id uuid not null,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  last_failed_at timestamptz,
  last_succeeded_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, staff_id),
  foreign key (tenant_id, staff_id)
    references public.staff_profiles(tenant_id, id) on delete cascade
);

create table public.staff_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  outlet_id uuid not null,
  terminal_id uuid not null,
  staff_id uuid not null,
  token_hash text not null unique,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  revoke_reason text,
  created_at timestamptz not null default now(),
  check (token_hash ~ '^[0-9a-f]{64}$'),
  check (expires_at > issued_at),
  check ((revoked_at is null and revoke_reason is null) or
         (revoked_at is not null and revoke_reason is not null)),
  foreign key (tenant_id, outlet_id, terminal_id)
    references public.terminal_devices(tenant_id, outlet_id, id),
  foreign key (tenant_id, staff_id)
    references public.staff_profiles(tenant_id, id),
  unique (tenant_id, outlet_id, id)
);

create table public.staff_login_attempts (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants(id),
  outlet_id uuid not null,
  terminal_id uuid not null,
  staff_id uuid,
  succeeded boolean not null,
  failure_code text check (failure_code in (
    'unknown_pin', 'invalid_pin', 'staff_inactive', 'staff_locked',
    'terminal_revoked', 'outlet_mismatch'
  )),
  client_fingerprint_hash text
    check (client_fingerprint_hash is null or client_fingerprint_hash ~ '^[0-9a-f]{64}$'),
  ip_address inet,
  attempted_at timestamptz not null default now(),
  check ((succeeded and failure_code is null) or
         (not succeeded and failure_code is not null)),
  foreign key (tenant_id, outlet_id, terminal_id)
    references public.terminal_devices(tenant_id, outlet_id, id),
  foreign key (tenant_id, staff_id)
    references public.staff_profiles(tenant_id, id)
);

create index staff_sessions_active_lookup_idx
  on public.staff_sessions (token_hash, expires_at)
  where revoked_at is null;
create index staff_sessions_staff_idx
  on public.staff_sessions (tenant_id, staff_id, expires_at desc);
create index staff_login_attempts_lockout_idx
  on public.staff_login_attempts (tenant_id, staff_id, attempted_at desc)
  where succeeded = false;

alter table public.terminal_devices enable row level security;
alter table public.auth_security_config enable row level security;
alter table public.staff_login_state enable row level security;
alter table public.staff_sessions enable row level security;
alter table public.staff_login_attempts enable row level security;

comment on column public.terminal_devices.device_key_hash is
  'SHA-256 hex digest; never store the raw device credential.';
comment on column public.staff_sessions.token_hash is
  'SHA-256 hex digest; the raw staff session token is returned once.';

commit;
