-- Payment: DuitNow QR + proof of payment (IMPROVEMENTS 2.5).
-- payment_status is null for orders placed before this feature ("not tracked"),
-- so old orders don't all show as unpaid. New orders get 'unpaid' from create_order.
-- payment_proof_path is a key in the private 'payment-proofs' Storage bucket; the
-- dashboard only ever sees a short-lived signed URL for it.

alter table public.orders
  add column payment_status text check (payment_status in ('unpaid', 'proof_sent', 'paid')),
  add column payment_proof_path text check (payment_proof_path is null or char_length(payment_proof_path) <= 300);

-- Storage buckets. Guarded: plain Postgres (and the PGlite test) has no storage schema.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    -- Shop QR codes are shown to customers anyway, so this bucket is public.
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('shop-assets', 'shop-assets', true, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;
    -- Customers' transfer screenshots: private, read only through signed URLs.
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('payment-proofs', 'payment-proofs', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;
  end if;
end;
$$;

-- Same as 20261203040000, plus payment_status.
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
      idempotency_key, payment_status
    ) values (
      p_tenant_id, v_seq,
      p_order->>'channel', p_order->>'chat_id', p_order->>'lang',
      p_order->>'customer_name', p_order->>'customer_phone',
      p_order->>'fulfilment', p_order->>'address', p_order->'lines', p_order->>'note',
      (p_order->>'subtotal_cents')::integer, (p_order->>'delivery_fee_cents')::integer,
      (p_order->>'total_cents')::integer, (p_order->>'estimated_ready_at')::timestamptz,
      v_key, coalesce(p_order->>'payment_status', 'unpaid')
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
