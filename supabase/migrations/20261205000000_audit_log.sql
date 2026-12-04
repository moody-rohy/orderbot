-- Audit trail for platform-admin actions (IMPROVEMENTS 3.2), starting with support logins
-- ("Open dashboard as this shop"). Append-only from the app: it never updates or deletes rows.
-- RLS on with no policies, like every other table: only service_role reaches it.

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text not null check (char_length(actor) <= 100),
  action text not null check (char_length(action) <= 50),
  tenant_id uuid references public.tenants (id) on delete set null,
  details text not null default '' check (char_length(details) <= 1000)
);

create index audit_log_at_idx on public.audit_log (at desc);

alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;
grant select, insert on public.audit_log to service_role;
