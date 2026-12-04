-- Staff logins (IMPROVEMENTS 3.3, Premium). Staff only: the owner keeps signing in with
-- tenants.dashboard_password_hash as the reserved username 'owner', so nothing is copied.
-- RLS on with no policies, like every other table: only service_role reaches it.

create table public.tenant_users (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  username text not null check (username ~ '^[a-z0-9][a-z0-9_.-]{2,29}$' and username <> 'owner'),
  password_hash text not null,
  role text not null default 'staff' check (role in ('staff')),
  created_at timestamptz not null default now(),
  unique (tenant_id, username)
);

alter table public.tenant_users enable row level security;
revoke all on public.tenant_users from anon, authenticated;
grant select, insert, update, delete on public.tenant_users to service_role;
