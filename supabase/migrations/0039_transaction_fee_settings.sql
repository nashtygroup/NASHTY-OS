-- Align Cost/POS transaction fee defaults with current business rules.

with defaults as (
  select jsonb_build_object(
    'commission', jsonb_build_object('gofood',20,'grabfood',20,'shopeefood',20),
    'transactionFee', jsonb_build_object('gofood',1000,'grabfood',0,'shopeefood',0),
    'paymentFee', jsonb_build_object('qris',0.7,'debitBca',0.15,'debitNonBca',1)
  ) value
)
update public.settings s
set value = coalesce(s.value,'{}'::jsonb)
  || jsonb_build_object(
    'commission', coalesce(s.value->'commission','{}'::jsonb)
      || jsonb_build_object('gofood',20,'grabfood',20,'shopeefood',20),
    'transactionFee', coalesce(s.value->'transactionFee','{}'::jsonb)
      || jsonb_build_object('gofood',1000,'grabfood',0,'shopeefood',0),
    'paymentFee', coalesce(s.value->'paymentFee','{}'::jsonb)
      || jsonb_build_object('qris',0.7,'debitBca',0.15,'debitNonBca',1)
  ),
  updated_at = now(),
  deleted_at = null
from defaults
where s.key = 'cost.settings';

insert into public.settings(tenant_id,outlet_id,key,value)
select o.tenant_id,o.id,'cost.settings',jsonb_build_object(
  'overhead',15,
  'labor',20,
  'biayaLain',0,
  'target',35,
  'basis','hpp',
  'commission', jsonb_build_object('gofood',20,'grabfood',20,'shopeefood',20),
  'transactionFee', jsonb_build_object('gofood',1000,'grabfood',0,'shopeefood',0),
  'paymentFee', jsonb_build_object('qris',0.7,'debitBca',0.15,'debitNonBca',1),
  'restaurantName','Nashty Restaurant',
  'restaurantAddress','',
  'restaurantPhone','',
  'restaurantEmail',''
)
from public.outlets o
where o.deleted_at is null
on conflict (tenant_id,outlet_id,key) do nothing;
