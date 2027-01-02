-- Credit packs: pay once, use it up, no subscription. Credits buy answers
-- from a stronger model on the house's OpenRouter key; free mode stays free.
-- Off until the admin switches it on, and TEST PAYMENTS ONLY: the
-- credits-checkout function refuses a live Stripe key. docs/credits/README.md
-- Idempotent. Ask Lovable to apply it.

CREATE TABLE IF NOT EXISTS public.credit_settings (
  id           boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled      boolean NOT NULL DEFAULT false,
  price_cents  integer NOT NULL DEFAULT 500 CHECK (price_cents BETWEEN 100 AND 10000),
  -- What a pack is worth in model use. Less than the price: Stripe keeps
  -- 2.9% + 30 cents of it, and OpenRouter takes a fee on top-ups.
  pack_usd     numeric NOT NULL DEFAULT 4 CHECK (pack_usd > 0 AND pack_usd <= 100),
  -- An OpenRouter id, and its price per million tokens (for what is set aside).
  model        text NOT NULL DEFAULT '',
  price_in     numeric NOT NULL DEFAULT 3 CHECK (price_in BETWEEN 0 AND 100),
  price_out    numeric NOT NULL DEFAULT 15 CHECK (price_out BETWEEN 0 AND 200)
);
INSERT INTO public.credit_settings (id) VALUES (true) ON CONFLICT DO NOTHING;

-- Every cent in and out. The balance is its sum; nothing else keeps one.
CREATE TABLE IF NOT EXISTS public.credit_ledger (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usd        numeric NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('pack', 'pretend', 'use')),
  -- The Stripe checkout session, so one payment can never count twice.
  ref        text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS credit_ledger_user ON public.credit_ledger (user_id);
CREATE TABLE IF NOT EXISTS public.credit_prefs (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  using_them boolean NOT NULL DEFAULT true
);
ALTER TABLE public.credit_settings ENABLE ROW LEVEL SECURITY;  -- no policies: functions only
ALTER TABLE public.credit_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_prefs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.credit_settings, public.credit_ledger, public.credit_prefs FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.credit_balance(_user_id uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(sum(usd), 0) FROM public.credit_ledger WHERE user_id = _user_id;
$$;

-- For the app: what this person has.
CREATE OR REPLACE FUNCTION public.credits_status() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('enabled', s.enabled, 'price_cents', s.price_cents, 'pack_usd', s.pack_usd,
    'usd', greatest(0, public.credit_balance(auth.uid())),
    'using', coalesce((SELECT p.using_them FROM public.credit_prefs p WHERE p.user_id = auth.uid()), true))
  FROM public.credit_settings s WHERE s.id AND auth.uid() IS NOT NULL;
$$;
CREATE OR REPLACE FUNCTION public.credits_use(_on boolean) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.credit_prefs (user_id, using_them) SELECT auth.uid(), coalesce(_on, true) WHERE auth.uid() IS NOT NULL
  ON CONFLICT (user_id) DO UPDATE SET using_them = excluded.using_them;
$$;

-- A paid pack. True the first time a payment is seen, false ever after.
CREATE OR REPLACE FUNCTION public.credits_add(_user_id uuid, _ref text, _kind text DEFAULT 'pack') RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_id uuid;
BEGIN
  INSERT INTO public.credit_ledger (user_id, usd, kind, ref)
  SELECT _user_id, s.pack_usd, _kind, _ref FROM public.credit_settings s WHERE s.id
  ON CONFLICT (ref) DO NOTHING RETURNING id INTO v_id;
  RETURN v_id IS NOT NULL;
END $$;

-- Which model credits buy for this person now. No row: use free mode.
CREATE OR REPLACE FUNCTION public.credits_model(_user_id uuid) RETURNS TABLE(model text, price_in numeric, price_out numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.model, s.price_in, s.price_out FROM public.credit_settings s
  WHERE s.id AND s.enabled AND s.model <> '' AND public.credit_balance(_user_id) > 0
    AND coalesce((SELECT p.using_them FROM public.credit_prefs p WHERE p.user_id = _user_id), true);
$$;
-- Set the most it could cost aside first, one at a time per person, so many
-- at once can't spend the same cents. Null: not enough left.
CREATE OR REPLACE FUNCTION public.credits_begin(_user_id uuid, _usd numeric) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_id uuid;
BEGIN
  IF _usd IS NULL OR _usd < 0 THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('credits' || _user_id::text));
  IF public.credit_balance(_user_id) < _usd THEN RETURN NULL; END IF;
  INSERT INTO public.credit_ledger (user_id, usd, kind) VALUES (_user_id, -_usd, 'use') RETURNING id INTO v_id;
  RETURN v_id;
END $$;
CREATE OR REPLACE FUNCTION public.credits_settle(_id uuid, _usd numeric) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.credit_ledger SET usd = -greatest(0, _usd) WHERE id = _id AND kind = 'use';
$$;

CREATE OR REPLACE FUNCTION public.admin_credits() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'not authorized' USING errcode = '42501'; END IF;
  RETURN (SELECT to_jsonb(s) - 'id' || jsonb_build_object(
    'packs', (SELECT count(*) FROM public.credit_ledger WHERE kind = 'pack'),
    'owed', (SELECT coalesce(sum(usd), 0) FROM public.credit_ledger)) FROM public.credit_settings s WHERE s.id);
END $$;
CREATE OR REPLACE FUNCTION public.admin_credits_save(_enabled boolean, _price_cents integer, _pack_usd numeric, _model text, _price_in numeric, _price_out numeric) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'not authorized' USING errcode = '42501'; END IF;
  IF _model <> '' AND _model !~ '^[a-z0-9][a-z0-9._-]*/[a-z0-9._:-]+$' THEN RAISE EXCEPTION 'Not an OpenRouter model id: %', _model USING errcode = '22023'; END IF;
  IF _enabled AND _model = '' THEN RAISE EXCEPTION 'Pick the model credits buy.' USING errcode = '22023'; END IF;
  IF _pack_usd * 100 > _price_cents THEN RAISE EXCEPTION 'A pack can not be worth more than it costs.' USING errcode = '22023'; END IF;
  UPDATE public.credit_settings SET enabled = _enabled, price_cents = _price_cents, pack_usd = _pack_usd, model = _model, price_in = _price_in, price_out = _price_out WHERE id;
END $$;

REVOKE ALL ON FUNCTION public.credit_balance(uuid), public.credits_add(uuid, text, text), public.credits_model(uuid), public.credits_begin(uuid, numeric), public.credits_settle(uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credits_add(uuid, text, text), public.credits_model(uuid), public.credits_begin(uuid, numeric), public.credits_settle(uuid, numeric) TO service_role;
REVOKE ALL ON FUNCTION public.credits_status(), public.credits_use(boolean), public.admin_credits(), public.admin_credits_save(boolean, integer, numeric, text, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.credits_status(), public.credits_use(boolean), public.admin_credits(), public.admin_credits_save(boolean, integer, numeric, text, numeric, numeric) TO authenticated;
