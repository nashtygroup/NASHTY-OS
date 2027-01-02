create extension if not exists pg_net;
create extension if not exists pg_cron with schema pg_catalog;

grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

create or replace function public.invoke_crm_transaction_sync_worker()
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
    raise exception 'crm transaction sync worker vault secrets are missing';
  end if;

  select net.http_post(
    url := rtrim(v_project_url, '/') || '/functions/v1/crm-transaction-sync-worker',
    body := jsonb_build_object('source', 'pg_cron', 'limit', 3),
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

revoke all on function public.invoke_crm_transaction_sync_worker()
  from public, anon, authenticated;
grant execute on function public.invoke_crm_transaction_sync_worker()
  to postgres, service_role;

do $$
declare
  v_job_id bigint;
begin
  select jobid
  into v_job_id
  from cron.job
  where jobname = 'crm-transaction-sync-worker-every-minute'
  limit 1;

  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;
end;
$$;

select cron.schedule(
  'crm-transaction-sync-worker-every-minute',
  '* * * * *',
  $$select public.invoke_crm_transaction_sync_worker();$$
);
