begin;

create table if not exists public.firebase_customers_sync_state (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  mode text not null default 'bootstrap'
    check (mode in ('bootstrap', 'incremental')),
  bootstrap_started_at timestamptz not null default now(),
  bootstrap_page_token text,
  cursor_updated_at timestamptz not null,
  cursor_document_id text,
  consecutive_failures integer not null default 0
    check (consecutive_failures >= 0),
  retry_after timestamptz,
  last_error text,
  last_success_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.firebase_customers_sync_state enable row level security;

revoke all on public.firebase_customers_sync_state
  from public, anon, authenticated;
grant select, insert, update on public.firebase_customers_sync_state
  to service_role;

create or replace function public.invoke_firebase_customers_sync_worker()
returns bigint
language plpgsql
security definer
set search_path = public, vault, net, pg_catalog
as $$
declare
  v_project_url text;
  v_worker_secret text;
  v_request_id bigint;
begin
  select decrypted_secret
  into v_project_url
  from vault.decrypted_secrets
  where name = 'crm_transaction_sync_worker_project_url'
  limit 1;

  select decrypted_secret
  into v_worker_secret
  from vault.decrypted_secrets
  where name = 'crm_transaction_sync_worker_secret'
  limit 1;

  if coalesce(v_project_url, '') = '' or coalesce(v_worker_secret, '') = '' then
    raise exception 'firebase customers sync worker vault secrets are missing';
  end if;

  select net.http_post(
    url := rtrim(v_project_url, '/') || '/functions/v1/firebase-customers-sync-worker',
    body := jsonb_build_object(
      'source', 'pg_cron',
      'limit', 200,
      'tenantId', '062b7464-1fa0-520d-a58b-85b96ae18674'
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-crm-worker-secret', v_worker_secret
    ),
    timeout_milliseconds := 25000
  )
  into v_request_id;

  return v_request_id;
end;
$$;

revoke all on function public.invoke_firebase_customers_sync_worker()
  from public, anon, authenticated;
grant execute on function public.invoke_firebase_customers_sync_worker()
  to postgres, service_role;

do $$
declare
  v_job record;
begin
  for v_job in
    select jobid
    from cron.job
    where jobname in (
      'firebase-customers-sync-worker-every-minute',
      'firebase-customers-sync-worker-every-five-minutes'
    )
  loop
    perform cron.unschedule(v_job.jobid);
  end loop;
end;
$$;

select cron.schedule(
  'firebase-customers-sync-worker-every-five-minutes',
  '*/5 * * * *',
  $$select public.invoke_firebase_customers_sync_worker();$$
);

commit;
