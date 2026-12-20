-- Customer ratings: one 1–5 star tap after an order is completed.

alter table public.orders
  add column rating smallint check (rating between 1 and 5),
  add column rated_at timestamptz;
