-- Item descriptions: one short line per language, shown in the bot and on the public menu.

alter table public.menu_items
  add column description_en text check (description_en is null or char_length(description_en) <= 200),
  add column description_ms text check (description_ms is null or char_length(description_ms) <= 200);
