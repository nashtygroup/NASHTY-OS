-- Safe verification query for the POC.
-- NASHTY OS should use the existing composite uniqueness for tenant-scoped
-- member imports: unique (tenant_id, legacy_id).
do $$
begin
  if not exists (
    select 1
    from pg_constraint c
    join pg_attribute a
      on a.attrelid = c.conrelid
     and a.attnum = c.conkey[1]
    where c.conrelid = 'public.members'::regclass
      and c.contype = 'u'
      and array_length(c.conkey, 1) = 2
      and pg_get_constraintdef(c.oid) = 'UNIQUE (tenant_id, legacy_id)'
  ) then
    raise exception 'public.members must have unique (tenant_id, legacy_id) before running Firebase customer sync';
  end if;
end $$;
