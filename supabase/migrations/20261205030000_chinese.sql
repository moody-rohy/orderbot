-- Mandarin (IMPROVEMENTS 4.1). Optional Chinese names (null/empty = English) and 'zh' orders.
alter table public.categories add column name_zh text check (name_zh is null or char_length(name_zh) <= 60);
alter table public.menu_items add column name_zh text check (name_zh is null or char_length(name_zh) <= 60);
alter table public.option_groups add column name_zh text check (name_zh is null or char_length(name_zh) <= 40);
alter table public.options add column name_zh text check (name_zh is null or char_length(name_zh) <= 40);

-- The inline check from the init migration was auto-named orders_lang_check.
alter table public.orders drop constraint if exists orders_lang_check;
alter table public.orders add constraint orders_lang_check check (lang in ('en', 'ms', 'zh'));
