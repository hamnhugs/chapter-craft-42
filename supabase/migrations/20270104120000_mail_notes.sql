-- Email to notes. A small script in the person's own Gmail looks for a secret
-- code in the subject and hands that mail over; it is saved as a note and
-- nothing in it is ever run. docs/email-to-notes/README.md
-- Idempotent. Ask Lovable to apply it.

CREATE TABLE IF NOT EXISTS public.mail_notes (
  user_id     uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  enabled     boolean NOT NULL DEFAULT false,
  -- Mail is taken only from these addresses.
  senders     text[] NOT NULL DEFAULT '{}',
  -- The secret word(s) in the subject.
  code        text NOT NULL DEFAULT '',
  -- Only the fingerprint of the script's key is kept.
  key_hash    text UNIQUE,
  wiki_id     uuid REFERENCES public.wikis(id) ON DELETE SET NULL,
  last_at     timestamptz,
  last_state  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.mail_notes_seen (
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  message_id text NOT NULL,
  entry_id   uuid,
  at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, message_id)
);
-- No policies on purpose: both are reached only through the functions below.
ALTER TABLE public.mail_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mail_notes_seen ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mail_notes, public.mail_notes_seen FROM anon, authenticated;

-- What the settings page shows. The key itself is never shown again.
CREATE OR REPLACE FUNCTION public.mail_notes_get() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((
    SELECT jsonb_build_object('enabled', m.enabled, 'senders', m.senders, 'code', m.code, 'wiki_id', m.wiki_id,
                              'linked', m.key_hash IS NOT NULL, 'last_at', m.last_at, 'last_state', m.last_state,
                              'saved', (SELECT count(*) FROM public.mail_notes_seen s WHERE s.user_id = m.user_id))
    FROM public.mail_notes m WHERE m.user_id = auth.uid()), '{}'::jsonb);
$$;

CREATE OR REPLACE FUNCTION public.mail_notes_save(_enabled boolean, _senders text[], _code text, _wiki_id uuid DEFAULT NULL, _key text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_uid uuid := auth.uid(); v_from text[]; v_code text := btrim(coalesce(_code, ''));
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not signed in' USING errcode = '42501'; END IF;
  SELECT coalesce(array_agg(DISTINCT lower(btrim(s))), '{}') INTO v_from FROM unnest(_senders) s WHERE btrim(s) <> '';
  IF cardinality(v_from) > 5 THEN RAISE EXCEPTION 'five addresses at most'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(v_from) s WHERE s !~ '^[^@[:space:]<>",;]+@[^@[:space:]<>",;]+\.[^@[:space:]<>",;]+$') THEN RAISE EXCEPTION 'that is not an email address'; END IF;
  IF _enabled AND cardinality(v_from) = 0 THEN RAISE EXCEPTION 'add the address you write from'; END IF;
  IF _enabled AND length(v_code) NOT BETWEEN 8 AND 60 THEN RAISE EXCEPTION 'the secret code needs 8 letters or more'; END IF;
  IF _key IS NOT NULL AND length(_key) < 40 THEN RAISE EXCEPTION 'that key is too short'; END IF;
  IF _wiki_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.wikis w WHERE w.id = _wiki_id AND w.user_id = v_uid) THEN
    RAISE EXCEPTION 'that notebook is not yours' USING errcode = '42501';
  END IF;
  INSERT INTO public.mail_notes AS m (user_id, enabled, senders, code, wiki_id, key_hash)
  VALUES (v_uid, _enabled, v_from, v_code, _wiki_id, CASE WHEN _key IS NULL THEN NULL ELSE encode(sha256(convert_to(_key, 'UTF8')), 'hex') END)
  ON CONFLICT (user_id) DO UPDATE SET enabled = excluded.enabled, senders = excluded.senders, code = excluded.code,
    wiki_id = excluded.wiki_id, key_hash = coalesce(excluded.key_hash, m.key_hash);
  RETURN public.mail_notes_get();
END $$;

-- One mail, checked and saved in one go. Service role only.
-- States: saved | again (had it already) | unknown (no such key) | off |
--         sender | unproven (the address may be forged) | code | empty | limit
CREATE OR REPLACE FUNCTION public.mail_notes_take(_key text, _message_id text, _from text, _proven boolean, _subject text, _title text, _content text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE m public.mail_notes%ROWTYPE; v_state text; v_wiki uuid; v_id uuid;
BEGIN
  SELECT * INTO m FROM public.mail_notes WHERE key_hash = encode(sha256(convert_to(coalesce(_key, ''), 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('state', 'unknown'); END IF;
  v_state := CASE
    WHEN NOT m.enabled THEN 'off'
    WHEN NOT (lower(btrim(coalesce(_from, ''))) = ANY (m.senders)) THEN 'sender'
    WHEN _proven IS NOT TRUE THEN 'unproven'
    WHEN length(m.code) < 8 OR position(lower(m.code) IN lower(coalesce(_subject, ''))) = 0 THEN 'code'
    WHEN EXISTS (SELECT 1 FROM public.mail_notes_seen s WHERE s.user_id = m.user_id AND s.message_id = _message_id) THEN 'again'
    WHEN btrim(coalesce(_content, '')) = '' AND btrim(coalesce(_title, '')) = '' THEN 'empty'
    WHEN (SELECT count(*) FROM public.mail_notes_seen s WHERE s.user_id = m.user_id AND s.at > now() - interval '1 day') >= 100 THEN 'limit'
    ELSE 'saved' END;
  IF v_state = 'saved' THEN
    SELECT id INTO v_wiki FROM public.wikis w WHERE w.user_id = m.user_id AND w.id = m.wiki_id;
    IF v_wiki IS NULL THEN
      SELECT id INTO v_wiki FROM public.wikis w WHERE w.user_id = m.user_id AND w.name = 'From email' ORDER BY created_at LIMIT 1;
    END IF;
    IF v_wiki IS NULL THEN
      INSERT INTO public.wikis (user_id, name, description, cover_color) VALUES (m.user_id, 'From email', 'Notes you sent yourself by email.', '#0EA5E9') RETURNING id INTO v_wiki;
    END IF;
    -- Always plain reading matter: never a tool or a program, whatever it says.
    INSERT INTO public.knowledge_entries (user_id, wiki_id, title, content, entry_type, tags, confidence, folder, maturity)
    VALUES (m.user_id, v_wiki, coalesce(nullif(left(btrim(_title), 200), ''), 'Note from email'), left(coalesce(_content, ''), 60000), 'fact', ARRAY['email'], 0.9, 'wiki', 'draft')
    RETURNING id INTO v_id;
    INSERT INTO public.mail_notes_seen (user_id, message_id, entry_id) VALUES (m.user_id, left(_message_id, 200), v_id);
  END IF;
  UPDATE public.mail_notes SET last_at = now(), last_state = v_state WHERE user_id = m.user_id AND v_state <> 'again';
  RETURN jsonb_build_object('state', v_state);
END $$;

REVOKE ALL ON FUNCTION public.mail_notes_get(), public.mail_notes_save(boolean, text[], text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mail_notes_get(), public.mail_notes_save(boolean, text[], text, uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.mail_notes_take(text, text, text, boolean, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mail_notes_take(text, text, text, boolean, text, text, text) TO service_role;
