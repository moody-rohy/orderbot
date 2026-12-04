-- Menu photos (IMPROVEMENTS 2.4). image_url is a public link: an upload to the 'menu-images'
-- bucket (Supabase mode) or a pasted https link. null = no photo, the bot behaves as before.
alter table public.menu_items
  add column image_url text check (image_url is null or char_length(image_url) <= 500);

-- Storage bucket. Guarded: plain Postgres (and the PGlite test) has no storage schema.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    -- Menu photos are shown to customers anyway, so this bucket is public.
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('menu-images', 'menu-images', true, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;
  end if;
end;
$$;
