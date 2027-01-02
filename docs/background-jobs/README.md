# Background jobs on free models

Chapters, summaries, tags, shelves, note links and the rest run by themselves, on free models, on the house's own keys. Nobody using BookWorm picks a model for them, pays for them, or sees them. Admin → Background jobs lists every one: what it does, why it exists, its model right now, its last run and its last failure.

Off until you switch it on. Until then every job runs the way it always did.

## What to set up (only you can)

1. **Apply the database update** `supabase/migrations/20270103120000_background_jobs.sql` (ask Lovable to apply it).
2. **Add at least one key as a Supabase secret** (Edge Functions → Secrets). They are asked in this order:
   - `OPENROUTER_HOUSE_KEY`: the same one free mode uses. Free models allow 50 requests a day, or 1,000 once $10 has ever been added. The balance may not be below zero.
   - `GEMINI_HOUSE_KEY` (or the `GEMINI_API_KEY` that is there already): use a Google project **without billing**. On a project with billing, Google charges for these calls.
   - `NVIDIA_HOUSE_KEY`: a free key from build.nvidia.com.
3. **Deploy the functions**: new are `background-ask` and `background-tick`; changed are `auto-structure`, `auto-tag`, `describe-figures`, `knowledge-consolidate`, `knowledge-lint`, `video-to-pdf` and `prompt-incubator-sweep`.
4. **Admin → Background jobs**: switch it on, press **Choose again**, and check that models show up on the right.

The five-minute heartbeat is set up by the database update when the project has `pg_cron` and `pg_net`. If the page says it has not been heard, run this in the SQL editor and read the notice: `select * from cron.job where jobname = 'background-tick';`

## How it works

- **Never billed.** A job is only sent to an OpenRouter id that ends in `:free` or to `openrouter/free` (`isFree` in `_shared/house-pick.ts`), to Gemini, or to NVIDIA. The daily picker alone may be a paid model, if you name one.
- **The picker** runs once a day. It reads OpenRouter's list, the same one the model picker in the app shows, keeps the free ones that can do the work, lets a model rank them, sends each of the best a one-line test, and saves the ones that answer. Gemini's and NVIDIA's own lists come after.
- **A refusal** rests that model: a minute and a half for "too busy", until tomorrow for a used-up day, six hours for one that is gone. The next model is asked straight away.
- **Nobody free?** The question is kept and tried again after 5, 10, 20, 40, then every 60 minutes, for two weeks. The app remembers which book was waiting, asks again, and finds the answer there. Then the kept copy is deleted.
- **Limits**: jobs per person and per day, on the admin page.
- **Adding a job**: one entry in `_shared/background-jobs.ts`, then `forJob("its-id", settings)` in the app, or `houseFetch(userId, "its-id", body)` in a function.

Live voice, questions in Chat and anything someone is waiting for are not background jobs. They stay on the model that person uses.

## Checked, and not

`src/test/backgroundJobs.test.ts` covers the choosing, the refusals and the waiting. The functions were also run against a local Postgres with stand-in model companies. Not checked: a real free model, the heartbeat in a real project, Supabase's own time limit on a slow model.
