-- Which pages of a book have been read, heard, or talked about in Chat.
--
-- One row per book per DEVICE. A device only ever writes its own row, so two
-- can never overwrite each other; the app adds them up. `marks` holds page
-- ranges, e.g. {"read":[[1,42]],"heard":[[43,50]],"talked":[[88,88]]}.
--
-- The app records on the device first and works without this table; applying
-- it makes the record follow the account. Idempotent: safe to apply twice.
-- Apply via a Lovable-chat prompt or the Supabase SQL editor; git push does
-- not run migrations.

CREATE TABLE IF NOT EXISTS public.book_coverage (
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  book_id uuid NOT NULL REFERENCES public.books(id) ON DELETE CASCADE,
  device_id text NOT NULL CHECK (char_length(device_id) BETWEEN 1 AND 64),
  marks jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(marks) = 'object' AND octet_length(marks::text) <= 200000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, book_id, device_id)
);
CREATE INDEX IF NOT EXISTS book_coverage_book_idx ON public.book_coverage (book_id);

ALTER TABLE public.book_coverage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Own book coverage" ON public.book_coverage;
CREATE POLICY "Own book coverage" ON public.book_coverage
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.books b WHERE b.id = book_id AND b.user_id = (SELECT auth.uid()))
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.book_coverage TO authenticated;
GRANT ALL ON public.book_coverage TO service_role;
