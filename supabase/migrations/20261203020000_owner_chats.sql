-- New-order alerts to the owner's own Telegram (IMPROVEMENTS 2.1).
-- The owner gets a one-time code in Settings and sends "/owner <code>" to their shop
-- bot; that chat then receives order alerts with status buttons.
-- RLS on with no policies, like every other table: only service_role reaches these.

create table public.owner_chats (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  chat_id text not null,
  name text not null default '',
  created_at timestamptz not null default now(),
  primary key (tenant_id, chat_id)
);

-- One active code per business; generating a new one replaces it.
create table public.owner_link_codes (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  code text not null,
  expires_at timestamptz not null
);

alter table public.owner_chats enable row level security;
alter table public.owner_link_codes enable row level security;
revoke all on public.owner_chats, public.owner_link_codes from anon, authenticated;
grant select, insert, update, delete on public.owner_chats, public.owner_link_codes to service_role;
