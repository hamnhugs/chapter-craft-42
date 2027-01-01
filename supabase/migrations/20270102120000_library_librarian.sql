-- What the automatic librarian remembers about one reader: whether it may
-- work, which books and shelves the reader arranged by hand (it leaves those
-- alone), and how to undo the last tidy.
--
-- The app keeps this on the device and works without this table; applying it
-- makes the same answers follow the account to every device. Idempotent: safe
-- to apply twice. Apply via a Lovable-chat prompt or the Supabase SQL editor;
-- git push does not run migrations.

CREATE TABLE IF NOT EXISTS public.library_librarian (
  user_id uuid PRIMARY KEY DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  state jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(state) = 'object' AND octet_length(state::text) <= 1000000),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.library_librarian ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Own librarian" ON public.library_librarian;
CREATE POLICY "Own librarian" ON public.library_librarian
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.library_librarian TO authenticated;
GRANT ALL ON public.library_librarian TO service_role;
