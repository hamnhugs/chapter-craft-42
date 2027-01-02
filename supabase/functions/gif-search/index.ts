// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any */
// One reaction GIF for a few search words, from Giphy. The Giphy key is a
// server secret (GIPHY_API_KEY), so it never reaches the browser. Signed-in
// users only (verify_jwt in config.toml). Returns the first suitable result
// on Giphy's media host, which is the only one the app will draw.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** Any mediaN.giphy.com address → media.giphy.com, the host the app allows. */
function mediaUrl(raw: unknown): string | null {
  try {
    const u = new URL(String(raw));
    if (u.protocol !== "https:" || !/^(?:media\d*|i)\.giphy\.com$/.test(u.hostname) || !u.pathname.startsWith("/media/")) return null;
    return `https://media.giphy.com${u.pathname}`;
  } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const key = Deno.env.get("GIPHY_API_KEY");
  if (!key) return json({ gif: null, reason: "not_set_up" });
  let q = "";
  try { q = String((await req.json())?.q ?? ""); } catch { /* empty */ }
  q = q.replace(/[^\p{L}\p{N}' -]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  if (q.length < 2) return json({ gif: null, reason: "no_words" }, 400);

  const url = new URL("https://api.giphy.com/v1/gifs/search");
  url.searchParams.set("api_key", key);
  url.searchParams.set("q", q);
  url.searchParams.set("limit", "8");
  url.searchParams.set("rating", "pg");
  url.searchParams.set("lang", "en");
  const res = await fetch(url);
  if (!res.ok) return json({ gif: null, reason: `giphy_${res.status}` }, 502);
  const rows = ((await res.json())?.data ?? []) as Array<Record<string, any>>;
  // A little variety: one of the first few good ones, not always the first.
  const good = rows
    .map((r) => {
      const im = r.images?.fixed_height ?? {};
      const src = mediaUrl(im.webp) ?? mediaUrl(im.url);
      return src ? { id: String(r.id), url: src, width: Number(im.width) || 200, height: Number(im.height) || 200, title: String(r.title || q).slice(0, 120) } : null;
    })
    .filter(Boolean)
    .slice(0, 4);
  if (!good.length) return json({ gif: null, reason: "none_found" });
  return json({ gif: good[Math.floor(Math.random() * good.length)] });
});
