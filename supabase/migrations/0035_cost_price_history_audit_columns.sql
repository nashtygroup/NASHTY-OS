alter table public.cost_price_history add column if not exists notes text;
alter table public.cost_price_history add column if not exists updated_by text;
