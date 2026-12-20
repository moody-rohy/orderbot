-- Promo codes (BACKLOG F3): the discount taken off the subtotal and the code the customer typed.

alter table public.orders
  add column discount_cents integer not null default 0 check (discount_cents >= 0),
  add column promo_code text check (promo_code is null or char_length(promo_code) <= 20);

-- Same as 20261207000000, plus discount_cents and promo_code.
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
      fulfilment, address, lines, note, subtotal_cents, delivery_fee_cents, total_cents, estimated_ready_at,
      idempotency_key, payment_status, scheduled_for, discount_cents, promo_code
    ) values (
      p_tenant_id, v_seq,
      p_order->>'channel', p_order->>'chat_id', p_order->>'lang',
      p_order->>'customer_name', p_order->>'customer_phone',
      p_order->>'fulfilment', p_order->>'address', p_order->'lines', p_order->>'note',
      (p_order->>'subtotal_cents')::integer, (p_order->>'delivery_fee_cents')::integer,
      (p_order->>'total_cents')::integer, (p_order->>'estimated_ready_at')::timestamptz,
      v_key, coalesce(p_order->>'payment_status', 'unpaid'), (p_order->>'scheduled_for')::timestamptz,
      coalesce((p_order->>'discount_cents')::integer, 0), p_order->>'promo_code'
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
