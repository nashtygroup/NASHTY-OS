begin;

alter table public.shift_reports disable trigger reject_shift_report_mutation;

with repaired as (
  select
    sr.id,
    sr.tenant_id,
    sr.shift_id,
    sr.closing_cash,
    sr.opening_cash + coalesce((sr.payment_breakdown ->> 'tunai')::bigint, 0) + sr.petty_cash as expected_cash
  from public.shift_reports sr
  where sr.expected_cash
    <> sr.opening_cash + coalesce((sr.payment_breakdown ->> 'tunai')::bigint, 0) + sr.petty_cash
)
update public.shift_reports sr
set expected_cash = repaired.expected_cash,
    variance = repaired.closing_cash - repaired.expected_cash
from repaired
where sr.id = repaired.id;

alter table public.shift_reports enable trigger reject_shift_report_mutation;

with repaired as (
  select tenant_id, shift_id, expected_cash, variance
  from public.shift_reports
)
update public.shifts s
set expected_cash = repaired.expected_cash,
    variance = repaired.variance
from repaired
where s.tenant_id = repaired.tenant_id
  and s.id = repaired.shift_id
  and s.status = 'closed'
  and (s.expected_cash is distinct from repaired.expected_cash
       or s.variance is distinct from repaired.variance);

commit;
