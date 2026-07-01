begin;

alter table public.cost_recipes add column if not exists is_menu boolean not null default false;
alter table public.cost_recipes add column if not exists include_overhead boolean not null default true;
alter table public.cost_recipes add column if not exists include_labor boolean not null default true;
alter table public.cost_recipes add column if not exists include_other_cost boolean not null default false;
alter table public.cost_recipes add column if not exists hpp_ingredients bigint not null default 0;
alter table public.cost_recipes add column if not exists overhead_amount bigint not null default 0;
alter table public.cost_recipes add column if not exists labor_amount bigint not null default 0;
alter table public.cost_recipes add column if not exists other_cost_amount bigint not null default 0;
alter table public.cost_recipes add column if not exists suggested_price bigint not null default 0;
alter table public.cost_recipes add column if not exists image_url text;

create or replace function public.sync_product_cost_recipe()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_hpp bigint;
  v_price bigint;
begin
  if tg_op = 'DELETE' then
    update public.cost_recipes
    set status='inactive', deleted_at=coalesce(deleted_at,now()), updated_at=now()
    where tenant_id=old.tenant_id and id=old.id and is_menu and deleted_at is null;
    return old;
  end if;

  if new.deleted_at is not null or new.status = 'inactive' then
    update public.cost_recipes
    set status='inactive', deleted_at=coalesce(new.deleted_at,now()), updated_at=now()
    where tenant_id=new.tenant_id and id=new.id and is_menu and deleted_at is null;
    return new;
  end if;

  v_hpp := greatest(coalesce(new.cost_amount,0),0);
  v_price := greatest(coalesce(new.unit_price,0),0);

  insert into public.cost_recipes(
    id,tenant_id,name,category,status,is_menu,hpp_total,hpp_ingredients,sale_price,
    food_cost_bps,margin,items,yield_total,yield_unit,notes,image_url
  )
  values(
    new.id,new.tenant_id,new.name,
    (select c.name from public.categories c where c.tenant_id=new.tenant_id and c.id=new.category_id),
    case when new.status = 'soldout' then 'active' else coalesce(nullif(new.status,''),'active') end,
    true,v_hpp,v_hpp,v_price,
    case when v_price>0 then round(v_hpp*10000.0/v_price)::integer else 0 end,
    v_price-v_hpp,'[]'::jsonb,1,'porsi',new.description,new.image_url
  )
  on conflict(id) do update set
    name=excluded.name,
    category=excluded.category,
    status=excluded.status,
    is_menu=true,
    hpp_total=excluded.hpp_total,
    hpp_ingredients=case
      when coalesce(jsonb_array_length(public.cost_recipes.items),0)=0
        and public.cost_recipes.overhead_amount=0
        and public.cost_recipes.labor_amount=0
        and public.cost_recipes.other_cost_amount=0
      then excluded.hpp_ingredients
      else public.cost_recipes.hpp_ingredients
    end,
    sale_price=excluded.sale_price,
    food_cost_bps=excluded.food_cost_bps,
    margin=excluded.margin,
    notes=coalesce(public.cost_recipes.notes,excluded.notes),
    image_url=coalesce(excluded.image_url,public.cost_recipes.image_url),
    updated_at=now(),
    deleted_at=null
  where public.cost_recipes.tenant_id=new.tenant_id;

  return new;
end;
$$;

drop trigger if exists products_sync_cost_recipe on public.products;
create trigger products_sync_cost_recipe
after insert or update or delete on public.products
for each row execute function public.sync_product_cost_recipe();

insert into public.cost_recipes(
  id,tenant_id,name,category,status,is_menu,hpp_total,hpp_ingredients,sale_price,
  food_cost_bps,margin,items,yield_total,yield_unit,notes,image_url
)
select
  p.id,p.tenant_id,p.name,c.name,
  case when p.status = 'soldout' then 'active' else coalesce(nullif(p.status,''),'active') end,
  true,greatest(coalesce(p.cost_amount,0),0),greatest(coalesce(p.cost_amount,0),0),greatest(coalesce(p.unit_price,0),0),
  case when coalesce(p.unit_price,0)>0 then round(greatest(coalesce(p.cost_amount,0),0)*10000.0/greatest(coalesce(p.unit_price,0),0))::integer else 0 end,
  greatest(coalesce(p.unit_price,0),0)-greatest(coalesce(p.cost_amount,0),0),
  '[]'::jsonb,1,'porsi',p.description,p.image_url
from public.products p
left join public.categories c on c.tenant_id=p.tenant_id and c.id=p.category_id
where p.deleted_at is null and p.status <> 'inactive'
on conflict(id) do update set
  name=excluded.name,
  category=excluded.category,
  status=excluded.status,
  is_menu=true,
  hpp_total=excluded.hpp_total,
  hpp_ingredients=case
    when coalesce(jsonb_array_length(public.cost_recipes.items),0)=0
      and public.cost_recipes.overhead_amount=0
      and public.cost_recipes.labor_amount=0
      and public.cost_recipes.other_cost_amount=0
    then excluded.hpp_ingredients
    else public.cost_recipes.hpp_ingredients
  end,
  sale_price=excluded.sale_price,
  food_cost_bps=excluded.food_cost_bps,
  margin=excluded.margin,
  image_url=coalesce(excluded.image_url,public.cost_recipes.image_url),
  updated_at=now(),
  deleted_at=null
where public.cost_recipes.tenant_id=excluded.tenant_id;

revoke all on function public.sync_product_cost_recipe() from public,anon,authenticated;
grant execute on function public.sync_product_cost_recipe() to service_role;

commit;
