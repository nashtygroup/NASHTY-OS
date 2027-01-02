begin;

-- New categories were created with display_order 0, which put them above every
-- category that had been ordered. Place them after the last one instead.
create or replace function public.place_new_category_last()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.display_order = 0 then
    select coalesce(max(c.display_order), 0) + 1 into new.display_order
    from public.categories c
    where c.tenant_id = new.tenant_id and c.deleted_at is null;
  end if;
  return new;
end;
$$;

drop trigger if exists categories_place_new_last on public.categories;
create trigger categories_place_new_last
  before insert on public.categories
  for each row execute function public.place_new_category_last();

revoke all on function public.place_new_category_last() from public, anon, authenticated;

commit;
