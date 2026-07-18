begin;

create or replace function public.sync_outlet_fee_settings(
  p_tenant_id uuid,
  p_outlet_id uuid
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tax_rate numeric;
  v_tax_enabled boolean;
  v_service_rate numeric;
  v_service_enabled boolean;
begin
  if p_outlet_id is null then
    return;
  end if;

  select nullif(value #>> '{}', '')::numeric
  into v_tax_rate
  from public.settings
  where tenant_id = p_tenant_id and outlet_id = p_outlet_id and key = 'taxRate' and deleted_at is null
  order by updated_at desc
  limit 1;

  select case lower(value #>> '{}')
    when 'false' then false
    when '0' then false
    else true
  end
  into v_tax_enabled
  from public.settings
  where tenant_id = p_tenant_id and outlet_id = p_outlet_id and key = 'taxEnabled' and deleted_at is null
  order by updated_at desc
  limit 1;

  select nullif(value #>> '{}', '')::numeric
  into v_service_rate
  from public.settings
  where tenant_id = p_tenant_id and outlet_id = p_outlet_id and key = 'serviceCharge' and deleted_at is null
  order by updated_at desc
  limit 1;

  select case lower(value #>> '{}')
    when 'false' then false
    when '0' then false
    else true
  end
  into v_service_enabled
  from public.settings
  where tenant_id = p_tenant_id and outlet_id = p_outlet_id and key = 'serviceChargeEnabled' and deleted_at is null
  order by updated_at desc
  limit 1;

  update public.outlets
  set tax_enabled = coalesce(v_tax_enabled, tax_enabled),
      tax_rate_bps = case
        when v_tax_rate is null then tax_rate_bps
        else least(10000, greatest(0, round(v_tax_rate * 100)::integer))
      end,
      service_charge_enabled = coalesce(v_service_enabled, service_charge_enabled),
      service_charge_rate_bps = case
        when v_service_rate is null then service_charge_rate_bps
        else least(10000, greatest(0, round(v_service_rate * 100)::integer))
      end,
      updated_at = now()
  where tenant_id = p_tenant_id and id = p_outlet_id;
end;
$$;

create or replace function public.settings_sync_outlet_fee_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.key in ('taxRate', 'taxEnabled', 'serviceCharge', 'serviceChargeEnabled') then
    perform public.sync_outlet_fee_settings(new.tenant_id, new.outlet_id);
  end if;
  return new;
end;
$$;

drop trigger if exists settings_sync_outlet_fee_settings on public.settings;
create trigger settings_sync_outlet_fee_settings
after insert or update of value, deleted_at on public.settings
for each row
execute function public.settings_sync_outlet_fee_settings();

create or replace function public.outlets_keep_fee_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tax_enabled boolean;
  v_service_enabled boolean;
begin
  select case lower(value #>> '{}')
    when 'false' then false
    when '0' then false
    else true
  end
  into v_tax_enabled
  from public.settings
  where tenant_id = new.tenant_id and outlet_id = new.id and key = 'taxEnabled' and deleted_at is null
  order by updated_at desc
  limit 1;

  select case lower(value #>> '{}')
    when 'false' then false
    when '0' then false
    else true
  end
  into v_service_enabled
  from public.settings
  where tenant_id = new.tenant_id and outlet_id = new.id and key = 'serviceChargeEnabled' and deleted_at is null
  order by updated_at desc
  limit 1;

  new.tax_enabled := coalesce(v_tax_enabled, new.tax_enabled);
  new.service_charge_enabled := coalesce(v_service_enabled, new.service_charge_enabled);
  return new;
end;
$$;

drop trigger if exists outlets_keep_fee_settings on public.outlets;
create trigger outlets_keep_fee_settings
before update of tax_enabled, tax_rate_bps, service_charge_enabled, service_charge_rate_bps on public.outlets
for each row
execute function public.outlets_keep_fee_settings();

commit;
