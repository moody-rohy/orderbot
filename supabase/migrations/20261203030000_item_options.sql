-- Item options / modifiers (IMPROVEMENTS 2.2): "Hot / Ice", "Kurang manis", "Extra egg".
-- A group belongs to one menu item; deleting the item deletes its groups and options.
-- Order lines snapshot chosen options inside orders.lines (jsonb), so no orders change here.
-- RLS on with no policies, like every other table: only service_role reaches these.

create table public.option_groups (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  item_id uuid not null references public.menu_items(id) on delete cascade,
  name_en text not null,
  name_ms text not null,
  min_select integer not null default 0 check (min_select >= 0),
  max_select integer not null default 1 check (max_select >= 1),
  sort_order integer not null default 0,
  check (min_select <= max_select)
);
create index option_groups_item_idx on public.option_groups (tenant_id, item_id, sort_order);

create table public.options (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  group_id uuid not null references public.option_groups(id) on delete cascade,
  name_en text not null,
  name_ms text not null,
  price_delta_cents integer not null default 0 check (price_delta_cents >= 0),
  sold_out boolean not null default false,
  sort_order integer not null default 0
);
create index options_group_idx on public.options (tenant_id, group_id, sort_order);

alter table public.option_groups enable row level security;
alter table public.options enable row level security;
revoke all on public.option_groups, public.options from anon, authenticated;
grant select, insert, update, delete on public.option_groups, public.options to service_role;
