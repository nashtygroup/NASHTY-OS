begin;

alter table public.auth_security_config
  add column if not exists staff_session_idle_seconds integer not null default 3600;

update public.auth_security_config
set staff_session_seconds = least(staff_session_seconds, 3600),
    staff_session_idle_seconds = least(staff_session_idle_seconds, 3600),
    updated_at = now();

alter table public.auth_security_config
  alter column staff_session_seconds set default 3600,
  alter column staff_session_idle_seconds set default 3600;

alter table public.auth_security_config
  drop constraint if exists auth_security_config_staff_session_seconds_check,
  drop constraint if exists auth_security_config_staff_session_idle_seconds_check,
  add constraint auth_security_config_staff_session_seconds_check
    check (staff_session_seconds between 300 and 3600),
  add constraint auth_security_config_staff_session_idle_seconds_check
    check (staff_session_idle_seconds between 300 and 3600);

commit;
