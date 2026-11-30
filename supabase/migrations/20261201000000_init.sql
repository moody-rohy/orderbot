-- OrderBot schema. All access goes through the server with the service-role key,
-- so RLS is enabled on every table with NO policies: anon/authenticated clients
-- can read or write nothing directly. Realtime uses Broadcast (no table access).


create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{1,48}$'),
  settings jsonb not null,
  dashboard_password_hash text not null,
  telegram_bot_token text,
  telegram_webhook_secret text not null,
  whatsapp_phone_number_id text,
  whatsapp_access_token text,
  order_seq integer not null default 1000,
  created_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name_en text not null,
  name_ms text not null,
  sort_order integer not null default 0,
  hidden boolean not null default false
);
create index categories_tenant_idx on public.categories (tenant_id, sort_order);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  name_en text not null,
  name_ms text not null,
  price_cents integer not null check (price_cents >= 0),
  sold_out boolean not null default false,
  hidden boolean not null default false,
  sort_order integer not null default 0
);
create index menu_items_tenant_idx on public.menu_items (tenant_id, category_id, sort_order);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  order_number integer not null,
  channel text not null check (channel in ('telegram', 'whatsapp', 'web')),
  chat_id text not null,
  lang text not null check (lang in ('en', 'ms')),
  customer_name text not null,
  customer_phone text not null,
  fulfilment text not null check (fulfilment in ('pickup', 'delivery')),
  address text,
  lines jsonb not null,
  subtotal_cents integer not null,
  delivery_fee_cents integer not null default 0,
  total_cents integer not null,
  status text not null default 'new'
    check (status in ('new', 'preparing', 'ready', 'completed', 'cancelled')),
  estimated_ready_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, order_number)
);
create index orders_tenant_created_idx on public.orders (tenant_id, created_at desc);
create index orders_chat_idx on public.orders (tenant_id, channel, chat_id, created_at desc);

create table public.conversations (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  channel text not null,
  chat_id text not null,
  state jsonb not null,
  last_update_id text,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, channel, chat_id)
);

create table public.web_outbox (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  chat_id text not null,
  message jsonb not null,
  created_at timestamptz not null default now()
);
create index web_outbox_chat_idx on public.web_outbox (tenant_id, chat_id, id);

alter table public.tenants enable row level security;
alter table public.categories enable row level security;
alter table public.menu_items enable row level security;
alter table public.orders enable row level security;
alter table public.conversations enable row level security;
alter table public.web_outbox enable row level security;

-- Only the server's service_role may use these tables through the Data API.
-- (Explicit, because new projects may not grant API access to new tables automatically.)
revoke all on all tables in schema public from anon, authenticated;
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Atomically assigns the next per-tenant order number and inserts the order.
create or replace function public.create_order(p_tenant_id uuid, p_order jsonb)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_seq integer;
  v_row public.orders;
begin
  update public.tenants set order_seq = order_seq + 1
  where id = p_tenant_id
  returning order_seq into v_seq;

  if v_seq is null then
    raise exception 'tenant % not found', p_tenant_id;
  end if;

  insert into public.orders (
    tenant_id, order_number, channel, chat_id, lang, customer_name, customer_phone,
    fulfilment, address, lines, subtotal_cents, delivery_fee_cents, total_cents, estimated_ready_at
  ) values (
    p_tenant_id, v_seq,
    p_order->>'channel', p_order->>'chat_id', p_order->>'lang',
    p_order->>'customer_name', p_order->>'customer_phone',
    p_order->>'fulfilment', p_order->>'address', p_order->'lines',
    (p_order->>'subtotal_cents')::integer, (p_order->>'delivery_fee_cents')::integer,
    (p_order->>'total_cents')::integer, (p_order->>'estimated_ready_at')::timestamptz
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke execute on function public.create_order(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.create_order(uuid, jsonb) to service_role;
