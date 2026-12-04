-- Printable QR poster (IMPROVEMENTS 2.8): the Telegram bot's @username, from getMe,
-- so the poster can link to t.me/<username>. Cleared whenever the token changes.

alter table public.tenants
  add column telegram_bot_username text check (telegram_bot_username is null or telegram_bot_username ~ '^[A-Za-z0-9_]{5,64}$');
