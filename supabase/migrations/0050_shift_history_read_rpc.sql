begin;

create or replace function public.get_shift_history(
  p_limit integer default 7,
  p_shift_id uuid default null
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with terminal as (
    select
      (private.current_terminal_context()).tenant_id as tenant_id,
      (private.current_terminal_context()).outlet_id as outlet_id
  ),
  scoped_shifts as (
    select s.*
    from public.shifts s
    join terminal t on t.tenant_id = s.tenant_id and t.outlet_id = s.outlet_id
    where s.status = 'closed'
      and s.ended_at is not null
      and (p_shift_id is null or s.id = p_shift_id)
    order by s.ended_at desc
    limit least(greatest(coalesce(p_limit, 7), 1), 7)
  ),
  order_stats as (
    select
      o.shift_id,
      count(*) filter (where o.payment_status in ('paid','partially_refunded','refunded') and o.order_status not in ('voided','cancelled')) as paid_order_count,
      count(*) filter (where o.payment_status = 'pending' and o.order_status not in ('voided','cancelled')) as open_bill_count,
      count(*) filter (where o.order_status in ('voided','cancelled')) as void_count,
      coalesce(sum(o.subtotal) filter (where o.payment_status in ('paid','partially_refunded','refunded') and o.order_status not in ('voided','cancelled')), 0)::bigint as gross_sales,
      coalesce(sum(o.discount) filter (where o.payment_status in ('paid','partially_refunded','refunded') and o.order_status not in ('voided','cancelled')), 0)::bigint as total_discount,
      coalesce(sum(o.tax) filter (where o.payment_status in ('paid','partially_refunded','refunded') and o.order_status not in ('voided','cancelled')), 0)::bigint as total_tax,
      coalesce(sum(o.service_charge) filter (where o.payment_status in ('paid','partially_refunded','refunded') and o.order_status not in ('voided','cancelled')), 0)::bigint as total_service_charge,
      coalesce(sum(o.total) filter (where o.payment_status in ('paid','partially_refunded','refunded') and o.order_status not in ('voided','cancelled')), 0)::bigint as booked_sales
    from public.orders o
    join scoped_shifts s on s.tenant_id = o.tenant_id and s.outlet_id = o.outlet_id and s.id = o.shift_id
    where o.deleted_at is null
    group by o.shift_id
  ),
  refund_stats as (
    select
      o.shift_id,
      coalesce(sum(r.amount) filter (where r.kind = 'refund'), 0)::bigint as refund_total,
      coalesce(sum(r.amount) filter (where r.kind = 'void'), 0)::bigint as void_total
    from public.refunds r
    join public.orders o on o.tenant_id = r.tenant_id and o.id = r.order_id
    join scoped_shifts s on s.tenant_id = o.tenant_id and s.outlet_id = o.outlet_id and s.id = o.shift_id
    group by o.shift_id
  ),
  payment_stats as (
    select
      payment_totals.shift_id,
      coalesce(jsonb_object_agg(payment_totals.method, payment_totals.net_amount), '{}'::jsonb) as payment_breakdown,
      coalesce(sum(payment_totals.net_amount), 0)::bigint as net_collected
    from (
      select
        o.shift_id,
        p.method,
        sum((p.amount - p.change_amount) - coalesce((
          select sum(rp.amount)
          from public.refund_payments rp
          where rp.tenant_id = p.tenant_id and rp.payment_id = p.id
        ), 0))::bigint as net_amount
      from public.payments p
      join public.orders o on o.tenant_id = p.tenant_id and o.id = p.order_id
      join scoped_shifts s on s.tenant_id = o.tenant_id and s.outlet_id = o.outlet_id and s.id = o.shift_id
      where o.deleted_at is null
      group by o.shift_id, p.method
    ) payment_totals
    group by payment_totals.shift_id
  )
  select jsonb_build_object(
    'shifts',
    coalesce(jsonb_agg(jsonb_build_object(
      'shift_id', s.id,
      'id', s.id,
      'status', s.status,
      'report_status', case when sr.shift_id is null then 'reconstructed' else 'snapshot' end,
      'tenant_id', s.tenant_id,
      'outlet_id', s.outlet_id,
      'outlet_name', o.name,
      'terminal_device_id', s.terminal_device_id,
      'opened_by', jsonb_build_object('id', opened.id, 'name', coalesce(opened.name, 'Kasir')),
      'closed_by', case when sr.staff_id is null then null else jsonb_build_object('id', closed.id, 'name', coalesce(closed.name, 'Kasir')) end,
      'staff_id', coalesce(sr.staff_id, s.staff_id),
      'staff_name', coalesce(closed.name, opened.name, 'Kasir'),
      'started_at', coalesce(sr.started_at, s.started_at),
      'ended_at', coalesce(sr.ended_at, s.ended_at),
      'order_count', coalesce(sr.order_count, os.paid_order_count, 0),
      'paid_order_count', coalesce(os.paid_order_count, sr.order_count, 0),
      'open_bill_count', coalesce(os.open_bill_count, 0),
      'void_count', coalesce(sr.void_count, os.void_count, 0),
      'gross_sales', coalesce(sr.gross_sales, os.gross_sales, 0),
      'total_discount', coalesce(sr.total_discount, os.total_discount, 0),
      'total_tax', coalesce(sr.total_tax, os.total_tax, 0),
      'total_service_charge', coalesce(sr.total_service_charge, os.total_service_charge, 0),
      'booked_sales', coalesce(sr.booked_sales, os.booked_sales, 0),
      'refund_total', coalesce(sr.refund_total, rs.refund_total, 0),
      'void_total', coalesce(sr.void_total, rs.void_total, 0),
      'net_collected', coalesce(sr.net_collected, ps.net_collected, 0),
      'payment_breakdown', coalesce(sr.payment_breakdown, ps.payment_breakdown, '{}'::jsonb),
      'opening_cash', coalesce(sr.opening_cash, s.opening_cash, 0),
      'remaining_petty_cash', coalesce(sr.petty_cash, s.petty_cash, 0),
      'petty_cash', coalesce(sr.petty_cash, s.petty_cash, 0),
      'cash_collected', coalesce((coalesce(sr.payment_breakdown, ps.payment_breakdown, '{}'::jsonb)->>'tunai')::bigint, 0),
      'expected_cash', coalesce(sr.expected_cash, s.expected_cash),
      'actual_closing_cash', coalesce(sr.closing_cash, s.closing_cash),
      'closing_cash', coalesce(sr.closing_cash, s.closing_cash),
      'variance', case
        when coalesce(sr.closing_cash, s.closing_cash) is null or coalesce(sr.expected_cash, s.expected_cash) is null then null
        else coalesce(sr.variance, s.variance, coalesce(sr.closing_cash, s.closing_cash) - coalesce(sr.expected_cash, s.expected_cash))
      end
    ) order by s.ended_at desc), '[]'::jsonb)
  )
  from scoped_shifts s
  join public.outlets o on o.tenant_id = s.tenant_id and o.id = s.outlet_id
  left join public.shift_reports sr on sr.tenant_id = s.tenant_id and sr.shift_id = s.id
  left join public.staff_profiles opened on opened.tenant_id = s.tenant_id and opened.id = s.staff_id
  left join public.staff_profiles closed on closed.tenant_id = s.tenant_id and closed.id = sr.staff_id
  left join order_stats os on os.shift_id = s.id
  left join refund_stats rs on rs.shift_id = s.id
  left join payment_stats ps on ps.shift_id = s.id;
$$;

revoke all on function public.get_shift_history(integer, uuid) from public, anon;
grant execute on function public.get_shift_history(integer, uuid) to authenticated;

create index if not exists shifts_tenant_outlet_closed_ended_idx
  on public.shifts (tenant_id, outlet_id, ended_at desc)
  where status = 'closed';

create index if not exists orders_tenant_outlet_shift_payment_idx
  on public.orders (tenant_id, outlet_id, shift_id, payment_status, order_status)
  where deleted_at is null;

commit;
