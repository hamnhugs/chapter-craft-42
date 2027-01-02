# Credit packs

Pay once (about $5), use it up as you chat, no monthly subscription. Credits
buy answers from one stronger model on the house's OpenRouter key. Free mode
stays free and carries on without them. People with their own keys are not
affected.

**Off until the admin switches it on. Test payments only.** The
`credits-checkout` function reads its own secret and refuses a live Stripe
key, so nobody can be charged. Going live means changing that file on purpose.

## How money is kept straight

- `credit_ledger` holds every cent in and out. The balance is its sum.
- Before an answer, the most it could cost is set aside. Afterwards that
  becomes OpenRouter's real charge. A failure costs nothing; stopping half way
  costs what had been written.
- A paid pack is read back from Stripe and can only count once.
- A pack is worth less than it costs ($4 of use for $5 by default), which
  covers Stripe's 2.9% + 30 cents and OpenRouter's top-up fee. The admin sets
  both, and a pack can't be worth more than its price.
- Google Play's version of the app shows no button: Play allows only its own
  payments there.

## To try it

1. Apply `supabase/migrations/20270105120000_credits.sql` (ask Lovable).
2. Deploy `credits-checkout` and redeploy `starter-chat`. The secret
   `OPENROUTER_HOUSE_KEY` has to be there, as for free mode.
3. Admin → Free mode → Credit packs: choose the model (an OpenRouter id and
   its two prices), switch it on, and press "Give me a pretend pack". That
   needs no Stripe at all.
4. To try the payment page: add the secret `STRIPE_TEST_SECRET_KEY` (Stripe →
   Developers → Test mode, it starts with `sk_test_`), and pay with Stripe's
   test card 4242 4242 4242 4242.
