begin;

-- Inventory is read through the service-role Cost gateway, but its tenant and
-- ingredient filters still need a covering index as the log grows.
create index if not exists cost_inventory_logs_tenant_ingredient_created_idx
on public.cost_inventory_logs(tenant_id,ingredient_id,created_at desc)
where deleted_at is null;

-- Cost recipes are tenant-wide. Keep the tenant-level Cost settings document in
-- step with the outlet row used by the authenticated Cost UI so recalculation
-- and the screen always use the same values.
create or replace function public.sync_cost_settings_to_tenant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.key <> 'cost.settings'
    or new.outlet_id is null
    or new.deleted_at is not null
  then
    return new;
  end if;

  update public.settings
  set value = coalesce(value,'{}'::jsonb)
      || new.value
      || jsonb_build_object('cost_management',new.value),
    updated_at = now(),
    deleted_at = null
  where tenant_id = new.tenant_id
    and outlet_id is null
    and key = 'cost.settings';

  if not found then
    insert into public.settings(tenant_id,outlet_id,key,value)
    values(
      new.tenant_id,
      null,
      'cost.settings',
      new.value || jsonb_build_object('cost_management',new.value)
    );
  end if;

  return new;
end;
$$;

drop trigger if exists settings_sync_cost_settings_to_tenant on public.settings;
create trigger settings_sync_cost_settings_to_tenant
after insert or update of value,deleted_at on public.settings
for each row execute function public.sync_cost_settings_to_tenant();

revoke all on function public.sync_cost_settings_to_tenant() from public,anon,authenticated;
grant execute on function public.sync_cost_settings_to_tenant() to service_role;

-- Use the imported tenant-level Firebase Cost settings as the canonical initial
-- percentages while retaining outlet-only transaction and payment fee fields.
with canonical as (
  select
    tenant_id,
    coalesce(value->'cost_management',value) as value
  from public.settings
  where outlet_id is null
    and key = 'cost.settings'
    and deleted_at is null
),
defaults as (
  select jsonb_build_object(
    'overhead',15,
    'labor',20,
    'biayaLain',0,
    'target',35,
    'basis','hpp',
    'commission',jsonb_build_object('gofood',20,'grabfood',20,'shopeefood',20),
    'transactionFee',jsonb_build_object('gofood',1000,'grabfood',0,'shopeefood',0),
    'paymentFee',jsonb_build_object('qris',0.7,'debitBca',0.15,'debitNonBca',1),
    'restaurantName','Nashty Restaurant',
    'restaurantAddress','',
    'restaurantPhone','',
    'restaurantEmail',''
  ) as value
)
update public.settings outlet_settings
set value = defaults.value
    || coalesce(outlet_settings.value,'{}'::jsonb)
    || canonical.value,
  updated_at = now(),
  deleted_at = null
from canonical
cross join defaults
where outlet_settings.tenant_id = canonical.tenant_id
  and outlet_settings.outlet_id is not null
  and outlet_settings.key = 'cost.settings';

-- Ensure active outlets without a Cost settings row receive the same canonical
-- document. Existing rows were updated above and are left intact here.
with canonical as (
  select
    tenant_id,
    coalesce(value->'cost_management',value) as value
  from public.settings
  where outlet_id is null
    and key = 'cost.settings'
    and deleted_at is null
),
defaults as (
  select jsonb_build_object(
    'overhead',15,
    'labor',20,
    'biayaLain',0,
    'target',35,
    'basis','hpp',
    'commission',jsonb_build_object('gofood',20,'grabfood',20,'shopeefood',20),
    'transactionFee',jsonb_build_object('gofood',1000,'grabfood',0,'shopeefood',0),
    'paymentFee',jsonb_build_object('qris',0.7,'debitBca',0.15,'debitNonBca',1),
    'restaurantName','Nashty Restaurant',
    'restaurantAddress','',
    'restaurantPhone','',
    'restaurantEmail',''
  ) as value
)
insert into public.settings(tenant_id,outlet_id,key,value)
select outlet.tenant_id,outlet.id,'cost.settings',defaults.value||canonical.value
from public.outlets outlet
join canonical on canonical.tenant_id=outlet.tenant_id
cross join defaults
where outlet.deleted_at is null
  and not exists (
    select 1
    from public.settings existing
    where existing.tenant_id=outlet.tenant_id
      and existing.outlet_id=outlet.id
      and existing.key='cost.settings'
      and existing.deleted_at is null
  );

do $$
declare
  tenant record;
begin
  for tenant in
    select distinct tenant_id
    from public.settings
    where key='cost.settings' and deleted_at is null
  loop
    perform public.recalculate_cost_recipes(tenant.tenant_id);
  end loop;
end;
$$;

commit;
