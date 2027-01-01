begin;

-- The dashboard and reports read order_items.unit_cost, but no migration in this
-- repository created it, so they failed on a new database. It keeps the product's
-- cost at the time of sale, which later cost changes must not alter.
alter table public.order_items add column if not exists unit_cost bigint;

create or replace function public.capture_order_item_unit_cost()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(new.unit_cost, 0) = 0 then
    select p.cost_amount into new.unit_cost
    from public.products p
    where p.tenant_id = new.tenant_id and p.id = new.product_id;
  end if;
  return new;
end;
$$;

drop trigger if exists order_items_capture_unit_cost on public.order_items;
-- The original project already keeps this cost with its own trigger.
do $$
begin
  if not exists (select 1 from pg_catalog.pg_trigger where tgrelid = 'public.order_items'::regclass and tgname = 'order_items_set_cost_snapshot') then
    create trigger order_items_capture_unit_cost
      before insert on public.order_items
      for each row execute function public.capture_order_item_unit_cost();
  end if;
end;
$$;

revoke all on function public.capture_order_item_unit_cost() from public, anon, authenticated;

commit;
