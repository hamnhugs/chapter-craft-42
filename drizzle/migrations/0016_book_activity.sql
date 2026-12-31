-- Reading activity per book: opened or not, how long, when last.
--
-- One row per book, per DEVICE, per day. A device only ever writes its own
-- rows, and writes TOTALS rather than increments, so an upload that is retried
-- or arrives twice changes nothing, and two devices can never overwrite each
-- other (a grow-only counter). A book's real numbers are the sum over devices.
--
-- The app counts on the device first and works without this table; applying it
-- makes the numbers follow the account. Idempotent: safe to apply twice.
-- Apply via a Lovable-chat prompt or the Supabase SQL editor; git push does
-- not run migrations.

CREATE TABLE IF NOT EXISTS public.book_activity (
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  book_id uuid NOT NULL REFERENCES public.books(id) ON DELETE CASCADE,
  device_id text NOT NULL CHECK (char_length(device_id) BETWEEN 1 AND 64),
  -- The reader's own calendar day, not UTC's.
  day date NOT NULL,
  opens integer NOT NULL DEFAULT 0 CHECK (opens >= 0),
  read_seconds integer NOT NULL DEFAULT 0 CHECK (read_seconds BETWEEN 0 AND 90000),
  listen_seconds integer NOT NULL DEFAULT 0 CHECK (listen_seconds BETWEEN 0 AND 90000),
  last_page integer CHECK (last_page IS NULL OR last_page >= 1),
  first_opened_at timestamptz,
  last_opened_at timestamptz,
  last_chat_at timestamptz,
  -- Known to have been opened before the app counted (a saved page, a highlight).
  before_tracking boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, book_id, device_id, day)
);
CREATE INDEX IF NOT EXISTS book_activity_book_idx ON public.book_activity (book_id);

-- "Keep this one": the tidy-up suggestion leaves the book alone until then.
CREATE TABLE IF NOT EXISTS public.book_keeps (
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  book_id uuid NOT NULL REFERENCES public.books(id) ON DELETE CASCADE,
  keep_until timestamptz NOT NULL,
  PRIMARY KEY (user_id, book_id)
);
CREATE INDEX IF NOT EXISTS book_keeps_book_idx ON public.book_keeps (book_id);

ALTER TABLE public.book_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.book_keeps ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Own book activity" ON public.book_activity;
CREATE POLICY "Own book activity" ON public.book_activity
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.books b WHERE b.id = book_id AND b.user_id = (SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "Own book keeps" ON public.book_keeps;
CREATE POLICY "Own book keeps" ON public.book_keeps
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.books b WHERE b.id = book_id AND b.user_id = (SELECT auth.uid()))
  );

-- One row per book per device, so opening the Library never downloads years of
-- days. security_invoker: the caller's own row policies apply to the view.
CREATE OR REPLACE VIEW public.book_activity_totals WITH (security_invoker = true) AS
SELECT
  user_id, book_id, device_id,
  sum(opens)::integer AS opens,
  sum(read_seconds)::integer AS read_seconds,
  sum(listen_seconds)::integer AS listen_seconds,
  coalesce(sum(read_seconds + listen_seconds) FILTER (WHERE day > current_date - 7), 0)::integer AS week_seconds,
  (array_agg(last_page ORDER BY last_opened_at DESC NULLS LAST) FILTER (WHERE last_page IS NOT NULL))[1] AS last_page,
  min(first_opened_at) AS first_opened_at,
  max(last_opened_at) AS last_opened_at,
  max(last_chat_at) AS last_chat_at,
  bool_or(before_tracking) AS before_tracking
FROM public.book_activity
GROUP BY user_id, book_id, device_id;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.book_activity, public.book_keeps TO authenticated;
GRANT SELECT ON public.book_activity_totals TO authenticated;
GRANT ALL ON public.book_activity, public.book_keeps TO service_role;
GRANT SELECT ON public.book_activity_totals TO service_role;
