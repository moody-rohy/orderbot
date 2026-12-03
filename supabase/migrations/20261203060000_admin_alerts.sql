-- Error alerts to the OrderBot operator (IMPROVEMENTS 1.4).
-- One row per (scope, event): scope is the tenant id, or 'global'. Repeats bump the count,
-- so a failing shop can't fill the table. Telegram is pinged at most once per window.
-- RLS on with no policies, like every other table: only service_role reaches it.

create table public.admin_alerts (
  scope text not null check (char_length(scope) <= 100),
  event text not null check (char_length(event) <= 50),
  tenant_slug text not null default '' check (char_length(tenant_slug) <= 100),
  details text not null default '' check (char_length(details) <= 1000),
  count integer not null default 1,
  last_at timestamptz not null default now(),
  last_sent_at timestamptz,
  primary key (scope, event)
);

create index admin_alerts_last_at_idx on public.admin_alerts (last_at desc);

alter table public.admin_alerts enable row level security;
revoke all on public.admin_alerts from anon, authenticated;
grant select, insert, update, delete on public.admin_alerts to service_role;

-- Records one occurrence atomically; returns true when this one should be sent
-- (no alert for the same scope + event was sent within p_window_seconds).
create or replace function public.record_admin_alert(
  p_scope text,
  p_event text,
  p_tenant_slug text,
  p_details text,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sent timestamptz;
begin
  insert into public.admin_alerts as a (scope, event, tenant_slug, details, count, last_at, last_sent_at)
  values (p_scope, p_event, p_tenant_slug, p_details, 1, now(), now())
  on conflict (scope, event) do update set
    tenant_slug = excluded.tenant_slug,
    details = excluded.details,
    count = a.count + 1,
    last_at = now(),
    last_sent_at = case
      when a.last_sent_at is null or a.last_sent_at <= now() - make_interval(secs => p_window_seconds) then now()
      else a.last_sent_at
    end
  returning last_sent_at into v_sent;
  return v_sent = now();
end;
$$;

revoke execute on function public.record_admin_alert(text, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.record_admin_alert(text, text, text, text, integer) to service_role;
