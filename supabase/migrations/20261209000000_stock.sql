-- Stock counts (BACKLOG I3): portions left per item. null = not counted.

alter table public.menu_items add column stock integer check (stock is null or stock >= 0);

-- Takes the ordered portions off each counted item and sells it out at 0, in one statement.
-- p_lines: [{"item_id": "...", "qty": 2}, ...]; the same item may appear more than once.
create or replace function public.take_stock(p_tenant_id uuid, p_lines jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  with wanted as (
    select (l->>'item_id')::uuid as item_id, sum((l->>'qty')::integer) as qty
    from jsonb_array_elements(p_lines) l
    group by 1
  )
  update public.menu_items m
  set stock = greatest(m.stock - w.qty, 0),
      sold_out = m.sold_out or m.stock - w.qty <= 0
  from wanted w
  where m.id = w.item_id and m.tenant_id = p_tenant_id and m.stock is not null;
$$;

revoke execute on function public.take_stock(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.take_stock(uuid, jsonb) to service_role;
