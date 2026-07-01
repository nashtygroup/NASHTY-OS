alter table public.outlets
  alter column discount_without_approval_limit set default 9223372036854775807;

update public.outlets
set discount_without_approval_limit = 9223372036854775807
where discount_without_approval_limit < 9223372036854775807;
