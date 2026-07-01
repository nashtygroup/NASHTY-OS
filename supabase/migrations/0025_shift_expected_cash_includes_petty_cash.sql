begin;

do $$
declare
  v_function_sql text;
begin
  select pg_get_functiondef('public.manage_shift_command(jsonb,jsonb,uuid)'::regprocedure)
    into v_function_sql;

  if v_function_sql is null then
    raise exception 'public.manage_shift_command(jsonb,jsonb,uuid) was not found';
  end if;

  if position('v_expected_cash = v_opening_cash+v_cash_collected-v_petty_cash;' in v_function_sql) > 0 then
    execute replace(
      v_function_sql,
      'v_expected_cash = v_opening_cash+v_cash_collected-v_petty_cash;',
      'v_expected_cash = v_opening_cash+v_cash_collected+v_petty_cash;'
    );
  elsif position('v_expected_cash = v_opening_cash+v_cash_collected+v_petty_cash;' in v_function_sql) = 0 then
    raise exception 'manage_shift_command expected cash formula did not match a known petty-cash form';
  end if;
end $$;

commit;
