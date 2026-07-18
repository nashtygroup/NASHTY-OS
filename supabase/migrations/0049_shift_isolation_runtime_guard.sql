begin;

alter table public.shifts
  add column if not exists terminal_device_id uuid;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'shifts_tenant_id_outlet_id_terminal_device_id_fkey'
      and conrelid = 'public.shifts'::regclass
  ) then
    alter table public.shifts
      add constraint shifts_tenant_id_outlet_id_terminal_device_id_fkey
      foreign key (tenant_id, outlet_id, terminal_device_id)
      references public.terminal_devices(tenant_id, outlet_id, id);
  end if;
end $$;

create unique index if not exists shifts_one_open_per_terminal
  on public.shifts (tenant_id, outlet_id, terminal_device_id)
  where status = 'open' and terminal_device_id is not null;

create index if not exists shifts_tenant_outlet_status_terminal_idx
  on public.shifts (tenant_id, outlet_id, status, terminal_device_id, started_at desc);

create index if not exists shift_reports_tenant_outlet_ended_idx
  on public.shift_reports (tenant_id, outlet_id, ended_at desc);

do $$
declare
  v_def text;
begin
  select pg_get_functiondef('public.create_order_command(jsonb,jsonb,uuid)'::regprocedure)
  into v_def;

  if v_def is null then
    raise exception 'public.create_order_command(jsonb,jsonb,uuid) was not found';
  end if;

  if position('if v_shift_id is not null and not exists (' in v_def) = 0 then
    raise exception 'create_order_command shift validation block did not match expected form';
  end if;

  v_def := replace(
    v_def,
    'if v_shift_id is not null and not exists (
    select 1 from public.shifts s
    where s.tenant_id = v_tenant_id and s.outlet_id = v_outlet_id
      and s.id = v_shift_id and s.staff_id = v_staff_id and s.status = ''open''
  ) then
    raise exception ''open staff shift is required'' using errcode = ''22023'';
  end if;',
    'if v_shift_id is null then
    raise exception ''open staff shift is required'' using errcode = ''22023'';
  end if;

  perform 1 from public.shifts s
  where s.tenant_id = v_tenant_id and s.outlet_id = v_outlet_id
    and s.id = v_shift_id and s.staff_id = v_staff_id and s.status = ''open''
    and (s.terminal_device_id is null or s.terminal_device_id = v_terminal_id)
  for update;
  if not found then
    raise exception ''open staff shift is required'' using errcode = ''22023'';
  end if;'
  );

  execute v_def;
end $$;

do $$
declare
  v_def text;
begin
  select pg_get_functiondef('public.manage_shift_command(jsonb,jsonb,uuid)'::regprocedure)
  into v_def;

  if v_def is null then
    raise exception 'public.manage_shift_command(jsonb,jsonb,uuid) was not found';
  end if;

  if position('insert into public.shifts(id,tenant_id,outlet_id,staff_id,opening_cash,petty_cash,notes)' in v_def) = 0 then
    raise exception 'manage_shift_command open insert block did not match expected form';
  end if;

  v_def := replace(
    v_def,
    'insert into public.shifts(id,tenant_id,outlet_id,staff_id,opening_cash,petty_cash,notes)
    values(v_shift_id,v_tenant_id,v_outlet_id,v_staff_id,v_opening_cash,v_petty_cash,',
    'insert into public.shifts(id,tenant_id,outlet_id,terminal_device_id,staff_id,opening_cash,petty_cash,notes)
    values(v_shift_id,v_tenant_id,v_outlet_id,v_terminal_id,v_staff_id,v_opening_cash,v_petty_cash,'
  );

  if position('open bill must be settled before closing shift' in v_def) = 0 then
    if position('if not found then raise exception ''open staff shift was not found'' using errcode=''P0002''; end if;' in v_def) = 0 then
      raise exception 'manage_shift_command close lock block did not match expected form';
    end if;

    v_def := replace(
      v_def,
      'if not found then raise exception ''open staff shift was not found'' using errcode=''P0002''; end if;

    select count(*) filter(where order_status not in (''voided'',''cancelled'')),',
      'if not found then raise exception ''open staff shift was not found'' using errcode=''P0002''; end if;
    if exists (
      select 1 from public.orders
      where tenant_id=v_tenant_id and outlet_id=v_outlet_id and shift_id=v_shift_id
        and payment_status=''pending'' and order_status not in (''voided'',''cancelled'')
    ) then
      raise exception ''open bill must be settled before closing shift'' using errcode=''22023'';
    end if;

    select count(*) filter(where order_status not in (''voided'',''cancelled'')),'
    );
  end if;

  execute v_def;
end $$;

commit;
