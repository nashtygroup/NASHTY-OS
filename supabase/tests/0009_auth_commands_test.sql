\set ON_ERROR_STOP on

insert into auth.users(id) values ('10000000-0000-0000-0000-000000000001');
insert into public.tenants(id,name,slug) values ('20000000-0000-0000-0000-000000000001','Test Tenant','test-tenant');
insert into public.outlets(id,tenant_id,name,slug) values (
  '30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','Test Outlet','test-outlet'
);
insert into public.staff_profiles(id,tenant_id,outlet_id,name,role,pin_hash) values
  ('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','Cashier','cashier',extensions.crypt('1234',extensions.gen_salt('bf',10))),
  ('40000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','Manager','manager',extensions.crypt('5678',extensions.gen_salt('bf',10)));
insert into public.terminal_devices(id,tenant_id,outlet_id,auth_user_id,name,device_key_hash) values (
  '50000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000001','Test Terminal',repeat('a',64)
);
insert into public.orders(id,tenant_id,outlet_id,staff_id,idempotency_key,order_number,order_type,subtotal,total) values (
  '60000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',
  '40000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000001','SNY-TEST-1','dine-in',10000,10000
);

do $$
declare r jsonb; sid uuid;
begin
  for i in 1..3 loop
    r:=public.staff_login_command('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','9999',repeat(i::text,64),null,null);
  end loop;
  if r->>'code'<>'STAFF_LOCKED' then raise exception 'third failure must lock staff: %',r; end if;
  if (select failed_attempts from public.staff_login_state where staff_id='40000000-0000-0000-0000-000000000001')<>3 then
    raise exception 'failed attempts were not persisted';
  end if;
  r:=public.staff_login_command('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','1234',repeat('4',64),null,null);
  if r->>'code'<>'STAFF_LOCKED' then raise exception 'correct PIN must not bypass lockout'; end if;
  update public.staff_login_state set locked_until=now()-interval '1 second' where staff_id='40000000-0000-0000-0000-000000000001';
  r:=public.staff_login_command('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','1234',repeat('5',64),null,null);
  if not (r->>'ok')::boolean then raise exception 'valid login failed: %',r; end if;
  sid:=(r->>'sessionId')::uuid;
  if (select token_hash from public.staff_sessions where id=sid)<>repeat('5',64) then raise exception 'session hash mismatch'; end if;

  r:=public.manager_approval_command('10000000-0000-0000-0000-000000000001',sid,
    '40000000-0000-0000-0000-000000000001','1234',repeat('6',64),
    '60000000-0000-0000-0000-000000000001','refund',5000,'Customer return',null,null);
  if r->>'code'<>'MANAGER_REQUIRED' then raise exception 'cashier approved manager action: %',r; end if;
  r:=public.manager_approval_command('10000000-0000-0000-0000-000000000001',sid,
    '40000000-0000-0000-0000-000000000002','0000',repeat('7',64),
    '60000000-0000-0000-0000-000000000001','refund',5000,'Customer return',null,null);
  if r->>'code'<>'PIN_INVALID' then raise exception 'bad manager PIN was accepted: %',r; end if;
  r:=public.manager_approval_command('10000000-0000-0000-0000-000000000001',sid,
    '40000000-0000-0000-0000-000000000002','5678',repeat('8',64),
    '60000000-0000-0000-0000-000000000001','refund',5000,'Customer return',null,null);
  if not (r->>'ok')::boolean then raise exception 'valid manager approval failed: %',r; end if;
  if not exists(select 1 from public.manager_approvals where id=(r->>'approvalId')::uuid and consumed_at is null) then
    raise exception 'approval was not persisted';
  end if;
end $$;

do $$ begin
  if has_function_privilege('authenticated','public.staff_login_command(uuid,uuid,text,text,text,inet)','execute') then
    raise exception 'authenticated role can execute staff login command directly';
  end if;
  if has_function_privilege('anon','public.manager_approval_command(uuid,uuid,uuid,text,text,uuid,text,bigint,text,text,inet)','execute') then
    raise exception 'anon role can execute manager approval command directly';
  end if;
end $$;
