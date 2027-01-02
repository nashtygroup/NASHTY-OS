begin;

-- payments.method used to accept eight hardcoded codes. Codes are now validated by
-- format here and, for anything beyond the standard eight, against the tenant's
-- configured catalog (settings key "paymentMethods"). Existing rows are untouched.
do $$
declare
  v_constraint record;
begin
  for v_constraint in
    select c.conname
    from pg_catalog.pg_constraint c
    where c.conrelid = 'public.payments'::regclass
      and c.contype = 'c'
      and pg_catalog.pg_get_constraintdef(c.oid) like '%method%'
      and pg_catalog.pg_get_constraintdef(c.oid) like '%grabfood%'
  loop
    execute format('alter table public.payments drop constraint %I', v_constraint.conname);
  end loop;
end;
$$;

alter table public.payments drop constraint if exists payments_method_format_check;
alter table public.payments
  add constraint payments_method_format_check check (method ~ '^[a-z][a-z0-9_]{1,39}$');

create or replace function public.payment_method_is_allowed(p_tenant_id uuid, p_method text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_method in ('tunai','qris','transfer','bca','debit','gofood','grabfood','shopee')
    or exists (
      select 1
      from public.settings s
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(s.value) = 'array' then s.value else '[]'::jsonb end
      ) entry
      where s.tenant_id = p_tenant_id
        and s.key = 'paymentMethods'
        and s.deleted_at is null
        and entry ->> 'code' = p_method
    );
$$;

create or replace function public.enforce_payment_method()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.payment_method_is_allowed(new.tenant_id, new.method) then
    raise exception 'payment method is invalid' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists payments_enforce_method on public.payments;
create trigger payments_enforce_method
  before insert or update of method on public.payments
  for each row execute function public.enforce_payment_method();

revoke all on function public.payment_method_is_allowed(uuid,text) from public, anon, authenticated;
revoke all on function public.enforce_payment_method() from public, anon, authenticated;
grant execute on function public.payment_method_is_allowed(uuid,text) to service_role;

-- settle_open_bill_command repeats the hardcoded list. Only that condition is replaced,
-- on the definition that is actually installed, so any later change to it survives.
do $$
declare
  v_definition text := pg_catalog.pg_get_functiondef('public.settle_open_bill_command(jsonb,jsonb,uuid)'::regprocedure);
  v_patched text;
begin
  if v_definition like '%payment_method_is_allowed%' then
    return;
  end if;
  v_patched := regexp_replace(
    v_definition,
    'if\s+v_method\s+not\s+in\s*\([^)]*\)\s*then',
    'if v_method is null or not public.payment_method_is_allowed(v_tenant_id, v_method) then',
    'i'
  );
  if v_patched = v_definition then
    raise exception 'settle_open_bill_command does not contain the expected payment method check';
  end if;
  execute v_patched;
end;
$$;

-- Make the four requested methods available wherever payment methods were already configured.
update public.settings s
set value = s.value || (
      select coalesce(jsonb_agg(m.entry || jsonb_build_object('display_order', 7 + m.position) order by m.position), '[]'::jsonb)
      from (values
        (1, jsonb_build_object('id', null, 'code', 'kredit_bca', 'name', 'Kredit BCA', 'description', 'Kartu kredit BCA', 'type', 'card', 'icon', '#2563EB', 'status', 'active')),
        (2, jsonb_build_object('id', null, 'code', 'kartu_kredit', 'name', 'Kartu Kredit', 'description', 'Kartu kredit bank lain', 'type', 'card', 'icon', '#7C3AED', 'status', 'active')),
        (3, jsonb_build_object('id', null, 'code', 'kredit_amex', 'name', 'Kredit AMEX', 'description', 'Kartu kredit American Express', 'type', 'card', 'icon', '#0E7490', 'status', 'active')),
        (4, jsonb_build_object('id', null, 'code', 'voucher_tiktok', 'name', 'Voucher Tiktok', 'description', 'Voucher dari TikTok', 'type', 'other', 'icon', '#DB2777', 'status', 'active'))
      ) as m(position, entry)
      where not exists (
        select 1 from jsonb_array_elements(s.value) existing
        where existing ->> 'code' = m.entry ->> 'code'
      )
    ),
    updated_at = now()
where s.key = 'paymentMethods'
  and s.deleted_at is null
  and case when jsonb_typeof(s.value) = 'array' then jsonb_array_length(s.value) > 0 else false end;

commit;
