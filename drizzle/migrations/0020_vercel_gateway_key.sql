-- Vercel AI Gateway as another way to pay for Chat.
--
-- Client-read, like gemini_api_key: the Gateway accepts calls straight from the
-- browser, so the page needs the key. Row level security on user_settings
-- already keeps each row to its owner. Until this has run, the app keeps the key
-- on the reader's own device and moves it here by itself afterwards.
--
-- Idempotent.
ALTER TABLE public.user_settings ADD COLUMN IF NOT EXISTS vercel_api_key TEXT;
