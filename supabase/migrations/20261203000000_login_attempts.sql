-- Brute-force protection for /login and /admin (IMPROVEMENTS 1.1).
-- Keys: 'tenant:<slug>', 'ip:<ip>', 'admin'. Rows are also created for slugs that
-- don't exist, so lockouts never reveal which business IDs are real.
-- RLS on with no policies, like every other table: only service_role reaches it.

create table public.login_attempts (
  key text primary key check (char_length(key) <= 200),
  failed_count integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.login_attempts enable row level security;
revoke all on public.login_attempts from anon, authenticated;
grant select, insert, update, delete on public.login_attempts to service_role;

-- Counts one failure atomically and sets the lock. Mirrors nextLoginLock() in
-- src/server/login-policy.ts; the policy numbers are passed in from there.
create or replace function public.record_login_failure(
  p_key text,
  p_threshold integer,
  p_base_seconds integer,
  p_max_seconds integer,
  p_reset_seconds integer
)
returns public.login_attempts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.login_attempts;
begin
  insert into public.login_attempts as la (key, failed_count, locked_until, updated_at)
  values (p_key, 1, null, now())
  on conflict (key) do update set
    failed_count = case
      when la.updated_at < now() - make_interval(secs => p_reset_seconds) then 1
      else la.failed_count + 1
    end,
    locked_until = null,
    updated_at = now()
  returning * into v_row;

  if v_row.failed_count >= p_threshold then
    update public.login_attempts
    set locked_until = now() + make_interval(secs => least(
      p_base_seconds * power(2, least(v_row.failed_count - p_threshold, 20)),
      p_max_seconds
    ))
    where key = p_key
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

revoke execute on function public.record_login_failure(text, integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.record_login_failure(text, integer, integer, integer, integer) to service_role;
