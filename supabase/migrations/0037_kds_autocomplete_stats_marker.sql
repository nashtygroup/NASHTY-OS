alter table public.orders
  add column if not exists kds_auto_completed boolean not null default false;

alter table public.order_items
  add column if not exists kds_auto_completed boolean not null default false;

create or replace function public.orders_apply_kds_enabled()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.order_status in ('confirmed', 'preparing', 'ready')
     and not public.kds_enabled_for_order(new.tenant_id, new.outlet_id) then
    new.order_status := 'completed';
    new.completed_at := coalesce(new.completed_at, new.created_at, now());
    new.kds_auto_completed := true;
  end if;
  return new;
end;
$$;

create or replace function public.order_items_apply_kds_enabled()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_outlet_id uuid;
  v_order_status text;
  v_order_auto_completed boolean;
begin
  select o.outlet_id, o.order_status, o.kds_auto_completed
  into v_outlet_id, v_order_status, v_order_auto_completed
  from public.orders o
  where o.tenant_id = new.tenant_id and o.id = new.order_id;

  if v_order_status = 'completed'
     and v_order_auto_completed
     and not public.kds_enabled_for_order(new.tenant_id, v_outlet_id) then
    new.kitchen_status := 'completed';
    new.kds_auto_completed := true;
  end if;
  return new;
end;
$$;
