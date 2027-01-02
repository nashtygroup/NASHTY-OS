create or replace function public.kds_enabled_for_order(
  p_tenant_id uuid,
  p_outlet_id uuid
)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select (s.value #>> '{}')::boolean
    from public.settings s
    where s.tenant_id = p_tenant_id
      and s.key = 'kdsEnabled'
      and s.deleted_at is null
      and (s.outlet_id = p_outlet_id or s.outlet_id is null)
    order by (s.outlet_id is null), s.updated_at desc
    limit 1
  ), true)
$$;

create or replace function public.orders_apply_kds_enabled()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.order_status in ('confirmed', 'preparing', 'ready')
     and not public.kds_enabled_for_order(new.tenant_id, new.outlet_id) then
    new.order_status := 'completed';
  end if;
  return new;
end;
$$;

drop trigger if exists orders_apply_kds_enabled on public.orders;
create trigger orders_apply_kds_enabled
before insert on public.orders
for each row
execute function public.orders_apply_kds_enabled();

create or replace function public.order_items_apply_kds_enabled()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_outlet_id uuid;
  v_order_status text;
begin
  select o.outlet_id, o.order_status
  into v_outlet_id, v_order_status
  from public.orders o
  where o.tenant_id = new.tenant_id and o.id = new.order_id;

  if v_order_status = 'completed'
     and not public.kds_enabled_for_order(new.tenant_id, v_outlet_id) then
    new.kitchen_status := 'completed';
  end if;
  return new;
end;
$$;

drop trigger if exists order_items_apply_kds_enabled on public.order_items;
create trigger order_items_apply_kds_enabled
before insert on public.order_items
for each row
execute function public.order_items_apply_kds_enabled();
