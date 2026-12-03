-- Plans, trials and suspension (IMPROVEMENTS 3.1).
-- Existing shops get premium + active through the defaults, so nothing they use switches off.
-- New shops are created as kedai + trial by the app (createClient), not by these defaults.

alter table public.tenants
  add column plan text not null default 'premium' check (plan in ('kedai', 'restoran', 'premium')),
  add column status text not null default 'active' check (status in ('active', 'trial', 'suspended')),
  add column trial_ends_at timestamptz,
  add column billing_note text not null default '' check (char_length(billing_note) <= 500);
