-- Concurrent-message safety (IMPROVEMENTS 1.3).
--  * conversations.version: saves are compare-and-swap, so two quick taps can't
--    silently overwrite each other's cart changes.
--  * orders.idempotency_key: the runtime derives it from the conversation version
--    it loaded, so racing "Confirm" taps and webhook retries place one order.

alter table public.conversations add column version integer not null default 0;

alter table public.orders add column idempotency_key text;
create unique index orders_idempotency_idx on public.orders (tenant_id, idempotency_key);

-- Same as before, plus: an order whose idempotency_key already exists is returned
-- as-is, and doesn't use up an order number.
create or replace function public.create_order(p_tenant_id uuid, p_order jsonb)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_seq integer;
  v_row public.orders;
  v_key text := p_order->>'idempotency_key';
begin
  if v_key is not null then
    select * into v_row from public.orders where tenant_id = p_tenant_id and idempotency_key = v_key;
    if found then
      return v_row;
    end if;
  end if;

  begin
    update public.tenants set order_seq = order_seq + 1
    where id = p_tenant_id
    returning order_seq into v_seq;

    if v_seq is null then
      raise exception 'tenant % not found', p_tenant_id;
    end if;

    insert into public.orders (
      tenant_id, order_number, channel, chat_id, lang, customer_name, customer_phone,
      fulfilment, address, lines, subtotal_cents, delivery_fee_cents, total_cents, estimated_ready_at,
      idempotency_key
    ) values (
      p_tenant_id, v_seq,
      p_order->>'channel', p_order->>'chat_id', p_order->>'lang',
      p_order->>'customer_name', p_order->>'customer_phone',
      p_order->>'fulfilment', p_order->>'address', p_order->'lines',
      (p_order->>'subtotal_cents')::integer, (p_order->>'delivery_fee_cents')::integer,
      (p_order->>'total_cents')::integer, (p_order->>'estimated_ready_at')::timestamptz,
      v_key
    )
    returning * into v_row;
  exception when unique_violation then
    -- A concurrent call with the same key won the race; its order number stands
    -- and this block's order_seq bump is rolled back.
    if v_key is null then
      raise;
    end if;
    select * into v_row from public.orders where tenant_id = p_tenant_id and idempotency_key = v_key;
  end;

  return v_row;
end;
$$;

revoke execute on function public.create_order(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.create_order(uuid, jsonb) to service_role;
