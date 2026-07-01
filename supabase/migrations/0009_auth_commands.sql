begin;

create or replace function public.staff_login_command(
  p_terminal_auth_user_id uuid,
  p_staff_id uuid,
  p_pin text,
  p_token_hash text,
  p_client_fingerprint_hash text default null,
  p_ip_address inet default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_terminal public.terminal_devices%rowtype;
  sp public.staff_profiles%rowtype;
  v_max_attempts integer := 3;
  v_lockout_seconds integer := 300;
  v_session_seconds integer := 3600;
  v_failed_attempts integer := 0;
  v_locked_until timestamptz;
  v_session_id uuid;
  v_expires_at timestamptz;
  v_code text;
begin
  if p_terminal_auth_user_id is null or p_staff_id is null
     or p_pin !~ '^[0-9]{4,8}$' or p_token_hash !~ '^[0-9a-f]{64}$'
     or (p_client_fingerprint_hash is not null and p_client_fingerprint_hash !~ '^[0-9a-f]{64}$') then
    raise exception 'invalid staff login input' using errcode = '22023';
  end if;

  select * into v_terminal from public.terminal_devices
  where auth_user_id = p_terminal_auth_user_id for update;
  if not found or v_terminal.status <> 'active' or v_terminal.revoked_at is not null then
    raise exception 'active terminal is required' using errcode = '28000';
  end if;

  select * into sp from public.staff_profiles
  where tenant_id = v_terminal.tenant_id and id = p_staff_id
    and (outlet_id is null or outlet_id = v_terminal.outlet_id)
  for update;
  if not found or sp.status <> 'active' or sp.deleted_at is not null then
    insert into public.staff_login_attempts(
      tenant_id,outlet_id,terminal_id,staff_id,succeeded,failure_code,client_fingerprint_hash,ip_address
    ) values (
      v_terminal.tenant_id,v_terminal.outlet_id,v_terminal.id,
      case when found then p_staff_id else null end,false,
      case when found then 'staff_inactive' else 'outlet_mismatch' end,
      p_client_fingerprint_hash,p_ip_address
    );
    return jsonb_build_object('ok',false,'code','STAFF_UNAVAILABLE');
  end if;

  select max_failed_attempts,lockout_seconds,staff_session_seconds
    into v_max_attempts,v_lockout_seconds,v_session_seconds
  from public.auth_security_config where tenant_id=v_terminal.tenant_id;
  v_max_attempts:=coalesce(v_max_attempts,3);
  v_lockout_seconds:=coalesce(v_lockout_seconds,300);
  v_session_seconds:=coalesce(v_session_seconds,3600);

  insert into public.staff_login_state(tenant_id,staff_id) values(v_terminal.tenant_id,p_staff_id)
  on conflict (tenant_id,staff_id) do nothing;
  select failed_attempts,locked_until into v_failed_attempts,v_locked_until
  from public.staff_login_state where tenant_id=v_terminal.tenant_id and staff_id=p_staff_id
  for update;

  if v_locked_until is not null and v_locked_until > now() then
    insert into public.staff_login_attempts(tenant_id,outlet_id,terminal_id,staff_id,succeeded,failure_code,client_fingerprint_hash,ip_address)
    values(v_terminal.tenant_id,v_terminal.outlet_id,v_terminal.id,p_staff_id,false,'staff_locked',p_client_fingerprint_hash,p_ip_address);
    return jsonb_build_object('ok',false,'code','STAFF_LOCKED','lockedUntil',v_locked_until);
  end if;

  if extensions.crypt(p_pin, sp.pin_hash) is distinct from sp.pin_hash then
    v_failed_attempts := case when v_locked_until is not null and v_locked_until <= now() then 1 else v_failed_attempts+1 end;
    v_locked_until := case when v_failed_attempts >= v_max_attempts then now()+make_interval(secs=>v_lockout_seconds) else null end;
    update public.staff_login_state set failed_attempts=v_failed_attempts,locked_until=v_locked_until,
      last_failed_at=now(),updated_at=now()
    where tenant_id=v_terminal.tenant_id and staff_id=p_staff_id;
    insert into public.staff_login_attempts(tenant_id,outlet_id,terminal_id,staff_id,succeeded,failure_code,client_fingerprint_hash,ip_address)
    values(v_terminal.tenant_id,v_terminal.outlet_id,v_terminal.id,p_staff_id,false,'invalid_pin',p_client_fingerprint_hash,p_ip_address);
    v_code:=case when v_locked_until is null then 'PIN_INVALID' else 'STAFF_LOCKED' end;
    return jsonb_strip_nulls(jsonb_build_object('ok',false,'code',v_code,'lockedUntil',v_locked_until));
  end if;

  update public.staff_login_state set failed_attempts=0,locked_until=null,last_succeeded_at=now(),updated_at=now()
  where tenant_id=v_terminal.tenant_id and staff_id=p_staff_id;
  v_session_id:=gen_random_uuid();
  v_expires_at:=now()+make_interval(secs=>v_session_seconds);
  insert into public.staff_sessions(id,tenant_id,outlet_id,terminal_id,staff_id,token_hash,expires_at,last_seen_at)
  values(v_session_id,v_terminal.tenant_id,v_terminal.outlet_id,v_terminal.id,p_staff_id,p_token_hash,v_expires_at,now());
  insert into public.staff_login_attempts(tenant_id,outlet_id,terminal_id,staff_id,succeeded,client_fingerprint_hash,ip_address)
  values(v_terminal.tenant_id,v_terminal.outlet_id,v_terminal.id,p_staff_id,true,p_client_fingerprint_hash,p_ip_address);
  update public.terminal_devices set last_seen_at=now(),updated_at=now() where id=v_terminal.id;
  return jsonb_build_object('ok',true,'sessionId',v_session_id,'expiresAt',v_expires_at,
    'tenantId',v_terminal.tenant_id,'outletId',v_terminal.outlet_id,'terminalId',v_terminal.id,
    'staffId',sp.id,'staffName',sp.name,'staffRole',sp.role);
end;
$$;

create or replace function public.manager_approval_command(
  p_terminal_auth_user_id uuid,
  p_requester_staff_session_id uuid,
  p_manager_staff_id uuid,
  p_pin text,
  p_token_hash text,
  p_order_id uuid,
  p_purpose text,
  p_max_amount bigint,
  p_reason text,
  p_client_fingerprint_hash text default null,
  p_ip_address inet default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_terminal public.terminal_devices%rowtype;
  sp public.staff_profiles%rowtype;
  v_max_attempts integer := 3;
  v_lockout_seconds integer := 300;
  v_approval_seconds integer := 300;
  v_failed_attempts integer := 0;
  v_locked_until timestamptz;
  v_manager_session_id uuid := gen_random_uuid();
  v_approval_id uuid := gen_random_uuid();
  v_expires_at timestamptz;
  v_code text;
begin
  if p_terminal_auth_user_id is null or p_requester_staff_session_id is null or p_manager_staff_id is null
     or p_pin !~ '^[0-9]{4,8}$' or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_order_id is null or p_purpose not in ('void','refund') or p_max_amount < 0
     or length(btrim(p_reason)) not between 3 and 500
     or (p_client_fingerprint_hash is not null and p_client_fingerprint_hash !~ '^[0-9a-f]{64}$') then
    raise exception 'invalid manager approval input' using errcode='22023';
  end if;
  select * into v_terminal from public.terminal_devices
  where auth_user_id=p_terminal_auth_user_id and status='active' and revoked_at is null for update;
  if not found then raise exception 'active terminal is required' using errcode='28000'; end if;
  perform 1 from public.staff_sessions s join public.staff_profiles requester
    on requester.tenant_id=s.tenant_id and requester.id=s.staff_id
  where s.id=p_requester_staff_session_id and s.tenant_id=v_terminal.tenant_id
    and s.outlet_id=v_terminal.outlet_id and s.terminal_id=v_terminal.id
    and s.revoked_at is null and s.expires_at>now()
    and requester.status='active' and requester.deleted_at is null;
  if not found then raise exception 'active requester staff session is required' using errcode='28000'; end if;
  perform 1 from public.orders where tenant_id=v_terminal.tenant_id and outlet_id=v_terminal.outlet_id and id=p_order_id;
  if not found then raise exception 'order was not found' using errcode='P0002'; end if;

  select * into sp from public.staff_profiles
  where tenant_id=v_terminal.tenant_id and id=p_manager_staff_id
    and (outlet_id is null or outlet_id=v_terminal.outlet_id) for update;
  if not found or sp.status<>'active' or sp.deleted_at is not null or sp.role not in ('owner', 'manager') then
    insert into public.staff_login_attempts(tenant_id,outlet_id,terminal_id,staff_id,succeeded,failure_code,client_fingerprint_hash,ip_address)
    values(v_terminal.tenant_id,v_terminal.outlet_id,v_terminal.id,case when found then p_manager_staff_id else null end,
      false,case when found then 'staff_inactive' else 'outlet_mismatch' end,p_client_fingerprint_hash,p_ip_address);
    return jsonb_build_object('ok',false,'code','MANAGER_REQUIRED');
  end if;

  select max_failed_attempts,lockout_seconds,manager_approval_seconds
  into v_max_attempts,v_lockout_seconds,v_approval_seconds
  from public.auth_security_config where tenant_id=v_terminal.tenant_id;
  v_max_attempts:=coalesce(v_max_attempts,3); v_lockout_seconds:=coalesce(v_lockout_seconds,300);
  v_approval_seconds:=coalesce(v_approval_seconds,300);
  insert into public.staff_login_state(tenant_id,staff_id) values(v_terminal.tenant_id,p_manager_staff_id)
  on conflict (tenant_id,staff_id) do nothing;
  select failed_attempts,locked_until into v_failed_attempts,v_locked_until from public.staff_login_state
  where tenant_id=v_terminal.tenant_id and staff_id=p_manager_staff_id for update;
  if v_locked_until is not null and v_locked_until>now() then
    insert into public.staff_login_attempts(tenant_id,outlet_id,terminal_id,staff_id,succeeded,failure_code,client_fingerprint_hash,ip_address)
    values(v_terminal.tenant_id,v_terminal.outlet_id,v_terminal.id,p_manager_staff_id,false,'staff_locked',p_client_fingerprint_hash,p_ip_address);
    return jsonb_build_object('ok',false,'code','STAFF_LOCKED','lockedUntil',v_locked_until);
  end if;
  if extensions.crypt(p_pin, sp.pin_hash) is distinct from sp.pin_hash then
    v_failed_attempts:=case when v_locked_until is not null and v_locked_until<=now() then 1 else v_failed_attempts+1 end;
    v_locked_until:=case when v_failed_attempts>=v_max_attempts then now()+make_interval(secs=>v_lockout_seconds) else null end;
    update public.staff_login_state set failed_attempts=v_failed_attempts,locked_until=v_locked_until,
      last_failed_at=now(),updated_at=now() where tenant_id=v_terminal.tenant_id and staff_id=p_manager_staff_id;
    insert into public.staff_login_attempts(tenant_id,outlet_id,terminal_id,staff_id,succeeded,failure_code,client_fingerprint_hash,ip_address)
    values(v_terminal.tenant_id,v_terminal.outlet_id,v_terminal.id,p_manager_staff_id,false,'invalid_pin',p_client_fingerprint_hash,p_ip_address);
    v_code:=case when v_locked_until is null then 'PIN_INVALID' else 'STAFF_LOCKED' end;
    return jsonb_strip_nulls(jsonb_build_object('ok',false,'code',v_code,'lockedUntil',v_locked_until));
  end if;

  update public.staff_login_state set failed_attempts=0,locked_until=null,last_succeeded_at=now(),updated_at=now()
  where tenant_id=v_terminal.tenant_id and staff_id=p_manager_staff_id;
  v_expires_at:=now()+make_interval(secs=>v_approval_seconds);
  insert into public.staff_sessions(id,tenant_id,outlet_id,terminal_id,staff_id,token_hash,expires_at,last_seen_at)
  values(v_manager_session_id,v_terminal.tenant_id,v_terminal.outlet_id,v_terminal.id,p_manager_staff_id,p_token_hash,v_expires_at,now());
  insert into public.manager_approvals(id,tenant_id,outlet_id,terminal_id,staff_session_id,manager_staff_id,
    order_id,purpose,max_amount,reason,expires_at)
  values(v_approval_id,v_terminal.tenant_id,v_terminal.outlet_id,v_terminal.id,v_manager_session_id,p_manager_staff_id,
    p_order_id,p_purpose,p_max_amount,btrim(p_reason),v_expires_at);
  insert into public.staff_login_attempts(tenant_id,outlet_id,terminal_id,staff_id,succeeded,client_fingerprint_hash,ip_address)
  values(v_terminal.tenant_id,v_terminal.outlet_id,v_terminal.id,p_manager_staff_id,true,p_client_fingerprint_hash,p_ip_address);
  return jsonb_build_object('ok',true,'approvalId',v_approval_id,'expiresAt',v_expires_at,
    'purpose',p_purpose,'maxAmount',p_max_amount,'managerStaffId',p_manager_staff_id,'consumedAt',null);
end;
$$;

revoke all on function public.staff_login_command(uuid,uuid,text,text,text,inet) from public, anon, authenticated;
grant execute on function public.staff_login_command(uuid,uuid,text,text,text,inet) to service_role;
revoke all on function public.manager_approval_command(uuid,uuid,uuid,text,text,uuid,text,bigint,text,text,inet) from public, anon, authenticated;
grant execute on function public.manager_approval_command(uuid,uuid,uuid,text,text,uuid,text,bigint,text,text,inet) to service_role;

commit;
