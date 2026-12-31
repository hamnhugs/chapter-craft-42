-- Questions about a chapter that were missed, and the day each one comes back
-- (src/lib/recallStore.ts). The app keeps them on the device and works without
-- this table; applying it makes them follow the account. Safe to apply twice.
create table if not exists public.recall_questions (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  chapter text not null check (char_length(chapter) <= 200),
  page integer not null check (page >= 1),
  question text not null check (char_length(question) <= 300),
  answer text not null check (char_length(answer) <= 500),
  quote text check (char_length(quote) <= 400),
  due_on date,
  streak smallint not null default 0 check (streak >= 0),
  updated_at timestamptz not null default now()
);
create index if not exists recall_questions_user_idx on public.recall_questions (user_id, due_on);
create index if not exists recall_questions_book_idx on public.recall_questions (book_id);
alter table public.recall_questions enable row level security;
drop policy if exists "Own recall questions" on public.recall_questions;
create policy "Own recall questions" on public.recall_questions
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.books b where b.id = book_id and b.user_id = (select auth.uid()))
  );
grant select, insert, update, delete on public.recall_questions to authenticated;
revoke all on public.recall_questions from anon;
