# Free mode, paid by local sponsors

People who bring no AI key of their own use BookWorm on the house's key. They see no keys, companies or model names. Local businesses you sign up yourself pay for it. There is no ad network and no tracking script.

## What to set up (only you can)

1. **Apply the database update** `supabase/migrations/20270102180000_house_free_mode.sql` (ask Lovable to apply it). It adds the daily allowance, your model list, the sponsor tables and the public `sponsors` picture bucket.
2. **Add your OpenRouter key as a Supabase secret** named `OPENROUTER_HOUSE_KEY` (Edge Functions → Secrets). It is read only inside `starter-chat`. It never reaches a browser, the database or the app's settings. Top that account up yourself, and think about giving the key a credit limit on OpenRouter as a second cap.
3. **Deploy the `starter-chat` function** again, so it picks up the new code.
4. In **Admin → Free mode**:
   - Turn on **Free every day**.
   - Pick **My OpenRouter key**.
   - List your models, best first (OpenRouter ids). The next one answers when one can't.
   - Set the highest price among them, the questions per person per day, and the most one person may cost per day.
   The monthly cap for everyone together stays under **Messages & free questions**.
5. *Sponsors are switched off for now (`SPONSORS_ON` in `src/lib/sponsors.ts`): no card under Chat and no Sponsors page. The tables stay.* Once on, in **Admin → Sponsors**, add each business with a name, a headline, a line or two, a link, and a picture if you have one. **Share** (1 to 10) sets how often a sponsor comes up next to the others. **From** and **Until** set when the sponsor is shown. Views and taps are counted per day so you can show a sponsor what they got.

## How it stays cheap

- Before each request, `starter_begin` sets aside the most it could cost, one request at a time. If that would go past the person's daily allowance, their daily dollar limit or the month's cap, the request doesn't go out.
- Afterwards, OpenRouter's own bill (`usage.cost`) replaces what was set aside.
- A person who has used today's questions is told they come back tomorrow.

## Simple mode

Someone with no key of their own doesn't see the Models, API keys, Images & video or power-tool sections of Settings. Under Account, **Advanced settings** brings them back for anyone who wants their own keys. Admins always see everything.
