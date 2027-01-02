import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { nativeInfo } from "@/lib/nativeShell";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useChatSettings } from "@/hooks/useChatSettings";
import { closeModelPicker, useModelPicker } from "@/lib/modelPickerNav";
import {
  ageDays, ago, cachedMarket, compareCost, fetchCategory, fetchGeminiMarket, fetchHosts, fetchMarket, fetchNvidiaMarket,
  findModels, fullDate, isNew, perMillion, priceLine, replyCost, resolveSaved, tokens, typedModelId, TYPICAL, usd,
  type Host, type Market, type MarketModel, type MarketSort,
} from "@/lib/modelMarket";
import { fetchAccount, fetchHistory, momentum, type AccountInfo, type UsageHistory } from "@/lib/openrouterAccount";
import { averageReply, readSpend } from "@/lib/modelSpend";
import { modelProvider, providerConfigured, providerKeyUrl, providerLabel } from "@/lib/providers/registry";
import { formatContext, OR_CATEGORIES } from "@/lib/openrouterCatalog";
import { isBatchOnlyModel, isEmbeddingModel } from "@/lib/utils";
import { requestSettingsSection } from "@/lib/settingsNav";
import { cachedVercelMarket, fetchVercelMarket, findTwin, toVercelMarket } from "@/lib/shops";
import { cachedVercelCatalog } from "@/lib/vercelCatalog";
import { checkVercel, VERCEL_CREDIT_URL, openVercel } from "@/lib/vercelAccount";
import ConnectOpenRouter from "./ConnectOpenRouter";
import ConnectVercel from "./ConnectVercel";
import DollarBook from "./DollarBook";
import ModelStage from "./ModelStage";
import "@/styles/model-picker.css";

type Source = "openrouter" | "vercel" | "saved" | "nvidia" | "gemini";
const SOURCES: Array<{ id: Source; label: string }> = [
  { id: "openrouter", label: "OpenRouter" },
  { id: "vercel", label: "Vercel" },
  { id: "saved", label: "Saved" },
  { id: "nvidia", label: "NVIDIA" },
  { id: "gemini", label: "Gemini" },
];
const SORTS: Array<{ id: MarketSort; label: string }> = [
  { id: "used", label: "Most used" },
  { id: "smart", label: "Smartest" },
  { id: "new", label: "Newest" },
  { id: "cheap", label: "Cheapest" },
];
const categoryLabel = (c: string) => (c === "marketing/seo" ? "SEO" : c[0].toUpperCase() + c.slice(1));
const sym = (name: string) => <span className="material-symbols-outlined" aria-hidden>{name}</span>;
const domId = (id: string) => `mp-${id.replace(/[^a-zA-Z0-9]/g, "_")}`;

interface RowProps {
  m: MarketModel; place: number | null; on: boolean; current: boolean; saved: boolean;
  /** On the Saved tab the button deletes; elsewhere it is a bookmark. */
  bin: boolean;
  sort: MarketSort; onPick: (m: MarketModel) => void; onToggle: (m: MarketModel) => void;
}
/* The button sits beside the option, not in it, and the option names it with
   aria-actions (ARIA 1.3, the APG's listbox-actions pattern). Few browsers
   read that yet, so it is not a tab stop: S and Delete do the same from the
   list, and the model's own page has the button in full. */
const Row = React.memo<RowProps>(
  ({ m, place, on, current, saved, bin, sort, onPick, onToggle }) => (
    <div role="presentation" className="mp-line">
    <div role="option" id={domId(m.id)} aria-selected={on} className="mp-row" data-on={on || undefined} data-current={current || undefined} onClick={() => onPick(m)}
      {...{ "aria-actions": `${domId(m.id)}-act` }}>
      <span className="mp-place">{place ?? "–"}</span>
      <span className="mp-row-main">
        <span className="mp-row-name">
          <span className="mp-clip">{m.name}</span>
          {current && <span className="mp-tag" data-kind="current">In use</span>}
          {!current && isNew(m) && <span className="mp-tag">New</span>}
        </span>
        <span className="mp-row-sub">
          {m.maker}{m.released > 0 && <> · {sort === "new" ? ago(m.released) : fullDate(m.released)}</>}
        </span>
      </span>
      <span className="mp-row-price">
        {m.free ? <b>Free</b> : m.price && m.price !== "varies" ? (
          <><span><b>{perMillion(m.price.prompt)}</b> in</span><span>{perMillion(m.price.completion)} out</span></>
        ) : <span>{m.price === "varies" ? "Varies" : "–"}</span>}
        {sort === "smart" && m.intelligence !== null && <span className="mp-iq">{m.intelligence} / 100</span>}
      </span>
    </div>
    <button type="button" id={`${domId(m.id)}-act`} tabIndex={-1} className="mp-act" data-saved={saved || undefined} onClick={() => onToggle(m)}
      aria-label={saved ? `Remove ${m.name} from saved` : `Save ${m.name}`} title={saved ? "Remove from saved" : "Save to your list"}>
      {sym(!saved ? "bookmark_add" : bin ? "delete" : "bookmark_added")}
    </button>
    </div>
  ),
);
Row.displayName = "ModelRow";

const Fact: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="mp-fact"><dt>{label}</dt><dd>{children}</dd></div>
);

const PickerBody: React.FC<{ startConnect: boolean; onOpenSettings: () => void }> = ({ startConnect, onOpenSettings }) => {
  const { user } = useAuth();
  const s = useChatSettings();
  const { apiKey, geminiApiKey, vercelApiKey, nvidiaKeyLast4, savedModels, selectedModel } = s;

  const [market, setMarket] = useState<Market | null>(() => cachedMarket());
  const [error, setError] = useState<string | null>(null);
  const [nvidia, setNvidia] = useState<MarketModel[] | null>(null);
  const [gemini, setGemini] = useState<MarketModel[] | null>(null);
  const [vercelRaw, setVercel] = useState<MarketModel[] | null>(() => cachedVercelMarket());
  const [vercelError, setVercelError] = useState<string | null>(null);
  const [credit, setCredit] = useState<{ balance: number | null } | "bad" | null>(null);
  const [otherError, setOtherError] = useState<string | null>(null);
  const [history, setHistory] = useState<UsageHistory | null>(null);
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [accountError, setAccountError] = useState(false);

  const [source, setSource] = useState<Source>(() => {
    const p = modelProvider(selectedModel);
    return p === "starter" || p === "house" ? "openrouter" : p;
  });
  const [sort, setSort] = useState<MarketSort>("used");
  const [q, setQ] = useState("");
  const [free, setFree] = useState(false);
  const [vision, setVision] = useState(false);
  const [category, setCategory] = useState("");
  const [categoryIds, setCategoryIds] = useState<string[] | null>(null);
  const [focusId, setFocusId] = useState(selectedModel);
  /** On a narrow screen the list and the model's page take turns. */
  const [page, setPage] = useState<"list" | "model">(startConnect ? "model" : "list");
  const [connect, setConnect] = useState<false | "openrouter" | "vercel">(() => !startConnect ? false : modelProvider(selectedModel) === "vercel" ? "vercel" : "openrouter");
  const [pending, setPending] = useState<MarketModel | null>(null);
  const [chosenTick, setChosenTick] = useState(0);
  const [hosts, setHosts] = useState<{ id: string; list: Host[] } | null>(null);
  /** What just happened to the saved list. Stays until the next thing does:
   *  an Undo that times out is one some people never reach. */
  const [note, setNote] = useState<{ text: string; undo?: () => void } | null>(null);
  const [checking, setChecking] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const loadMarket = useCallback((force = false) => {
    setError(null);
    fetchMarket(force).then(setMarket).catch((e) => setError(e?.message || "The model list didn't load."));
  }, []);
  useEffect(() => loadMarket(), [loadMarket]);
  // Both shops' lists, whichever is open: each model's page compares them.
  const loadVercel = useCallback((force = false) => {
    setVercelError(null);
    fetchVercelMarket(force).then(setVercel).catch((e) => setVercelError(e?.message || "Vercel's list didn't load."));
  }, []);
  useEffect(() => loadVercel(), [loadVercel]);
  // Places and scores come from OpenRouter's list, which may land second.
  const vercel = useMemo(() => {
    const rows = cachedVercelCatalog()?.rows;
    return vercelRaw && rows && market ? toVercelMarket(rows, market.models) : vercelRaw;
  }, [vercelRaw, market]);
  const loadCredit = useCallback(() => {
    if (!vercelApiKey) { setCredit(null); return; }
    void checkVercel(vercelApiKey).then((c) => setCredit(c.ok === true ? { balance: c.balance } : "bad"));
  }, [vercelApiKey]);
  useEffect(() => {
    loadCredit();
    window.addEventListener("focus", loadCredit);
    return () => window.removeEventListener("focus", loadCredit);
  }, [loadCredit]);
  // Nothing chosen yet: start on the most used one rather than an empty page.
  useEffect(() => {
    if (focusId || !market) return;
    setFocusId(findModels(market.models, "used")[0]?.id ?? "");
  }, [focusId, market]);

  const loadAccount = useCallback(() => {
    if (!apiKey) { setAccount(null); return; }
    fetchAccount(apiKey).then((a) => { setAccount(a); setAccountError(false); }).catch(() => setAccountError(true));
  }, [apiKey]);
  useEffect(() => {
    loadAccount();
    if (apiKey) fetchHistory(apiKey).then(setHistory).catch(() => { /* the page says there is no chart */ });
    // Back from the top-up window: show the new balance.
    window.addEventListener("focus", loadAccount);
    return () => window.removeEventListener("focus", loadAccount);
  }, [apiKey, loadAccount]);

  useEffect(() => {
    let on = true;
    setOtherError(null);
    const fail = (e: unknown) => { if (on) setOtherError(e instanceof Error ? e.message : "That list didn't load."); };
    if (source === "nvidia" && !nvidia) fetchNvidiaMarket().then((l) => on && setNvidia(l)).catch(fail);
    if (source === "gemini" && !gemini && geminiApiKey) fetchGeminiMarket(geminiApiKey).then((l) => on && setGemini(l)).catch(fail);
    return () => { on = false; };
  }, [source, nvidia, gemini, geminiApiKey]);

  useEffect(() => {
    let on = true;
    setCategoryIds(null);
    if (category) fetchCategory(category).then((ids) => on && setCategoryIds(ids)).catch(() => { if (on) setCategoryIds([]); });
    return () => { on = false; };
  }, [category]);

  const lists = useMemo(() => [market?.models ?? [], nvidia ?? [], gemini ?? [], vercel ?? []], [market, nvidia, gemini, vercel]);
  const current = useMemo(() => resolveSaved(selectedModel, lists), [selectedModel, lists]);
  const rows = useMemo(() => {
    const f = { q, free, vision };
    if (source === "saved") {
      const usable = savedModels.filter((id) => !isEmbeddingModel(id) && !isBatchOnlyModel(id)).map((id) => resolveSaved(id, lists));
      return usable.filter((m) => findModels([{ ...m, variant: null }], "used", f).length > 0);
    }
    if (source === "nvidia") return findModels(nvidia ?? [], "used", f);
    if (source === "gemini") return findModels(gemini ?? [], "used", f);
    if (source === "vercel") return findModels(vercel ?? [], sort, f);
    const found = findModels(market?.models ?? [], sort, f);
    if (!categoryIds) return found;
    const at = new Map(categoryIds.map((id, i) => [id, i]));
    const inIt = found.filter((m) => at.has(m.id));
    return sort === "used" ? inIt.sort((a, b) => at.get(a.id)! - at.get(b.id)!) : inIt;
  }, [source, savedModels, lists, nvidia, gemini, vercel, market, sort, q, free, vision, categoryIds]);

  // Looking something up on the Saved tab finds the rest of the market too,
  // so adding a model never means leaving the list it goes on.
  const more = useMemo(() => {
    if (source !== "saved" || !q.trim()) return [];
    const have = new Set(savedModels);
    return findModels(lists.flat(), "used", { q, free, vision }).filter((x) => !have.has(x.id)).slice(0, 30);
  }, [source, q, savedModels, lists, free, vision]);
  const all = useMemo(() => (more.length ? [...rows, ...more] : rows), [rows, more]);
  const typed = useMemo(() => {
    const id = source === "saved" || source === "openrouter" ? typedModelId(q) : null;
    return id && market && !savedModels.includes(id) && !lists.some((l) => l.some((x) => x.id === id)) ? id : null;
  }, [q, source, market, savedModels, lists]);

  const m = useMemo(() => resolveSaved(focusId, lists), [focusId, lists]);
  const spend = useMemo(() => readSpend(user?.id), [user?.id]);
  const mine = useMemo(() => averageReply(spend), [spend]);
  const basis = mine ?? TYPICAL;

  const pickRow = useCallback((x: MarketModel) => {
    setFocusId(x.id);
    setConnect(false);
    setPage("model");
    bodyRef.current?.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    if (m.provider !== "openrouter" || m.price === "varies" || !m.slug) return;
    let on = true;
    // Arrowing down the list should not ask about every model passed.
    const t = setTimeout(() => { fetchHosts(m.id).then((list) => on && setHosts({ id: m.id, list })).catch(() => { /* optional */ }); }, 350);
    return () => { on = false; clearTimeout(t); };
  }, [m.id, m.provider, m.price, m.slug]);

  const keys = { apiKey, geminiApiKey, vercelApiKey, nvidiaKeyLast4 };
  const usable = providerConfigured(m.provider, keys);
  const canConnect = m.provider === "openrouter" || m.provider === "vercel";
  const isCurrent = m.id === selectedModel;

  const twin = useMemo(() => findTwin(m, market?.models ?? [], vercel ?? []), [m, market, vercel]);
  /** Whose account the corner shows: the shop you are looking at. */
  const shop = m.provider === "vercel" && source !== "openrouter" || source === "vercel" ? "vercel" : "openrouter";

  const choose = (x: MarketModel) => {
    if ((x.provider === "openrouter" && !apiKey) || (x.provider === "vercel" && !vercelApiKey)) { setPending(x); setConnect(x.provider); return; }
    s.chooseModel(x.id);
    setChosenTick((n) => n + 1);
  };

  const latest = useRef({ s, lists });
  latest.current = { s, lists };
  const toggleSaved = useCallback((x: MarketModel) => {
    const { s, lists } = latest.current;
    if (!s.savedModels.includes(x.id)) {
      s.saveModel(x.id);
      setNote({ text: `Saved ${x.name}.` });
      return;
    }
    const gone = s.dropModel(x.id);
    if (!gone) { setNote({ text: `${x.name} is the only model you have for Chat. Save another first, then remove it.` }); return; }
    setNote({
      text: `Removed ${x.name}.${gone.nowUsing ? ` Chat now uses ${resolveSaved(gone.nowUsing, lists).name}.` : ""}`,
      undo: () => { gone.undo(); setNote({ text: `${x.name} is back on your list.` }); },
    });
  }, []);

  const saveTyped = async (id: string) => {
    setChecking(true);
    try {
      await fetchHosts(id);
      s.saveModel(id);
      setFocusId(id);
      setQ("");
      setSource("saved");
      setNote({ text: `Saved ${id}.` });
    } catch (e) {
      setNote({ text: e instanceof Error && e.message === "404" ? `OpenRouter has no model called ${id}. Check the spelling.` : "OpenRouter didn't answer, so nothing was saved. Try again." });
    } finally { setChecking(false); }
  };

  const onVercelKey = async (key: string, balance: number | null) => {
    const where = await s.saveVercelKey(key);
    if (!where) return false;
    setCredit({ balance });
    connected();
    if (where === "device") setNote({ text: "Connected on this device. Your other devices will need the key too, for now." });
    return true;
  };
  const onKey = (key: string) => { s.saveApiKey(key, true); connected(); };
  const connected = () => {
    setConnect(false);
    if (pending) {
      setFocusId(pending.id);
      s.chooseModel(pending.id);
      setChosenTick((n) => n + 1);
      setPending(null);
    }
  };

  const move = (e: React.KeyboardEvent) => {
    const i = all.findIndex((r) => r.id === focusId);
    const to = e.key === "ArrowDown" ? Math.min(all.length - 1, i + 1) : e.key === "ArrowUp" ? Math.max(0, i - 1) : -1;
    const typing = e.target instanceof HTMLInputElement;
    const isSaved = i >= 0 && savedModels.includes(all[i].id);
    if (!typing && i >= 0 && !e.ctrlKey && !e.metaKey && !e.altKey && (isSaved ? e.key === "Delete" || e.key === "Backspace" : e.key.toLowerCase() === "s")) {
      e.preventDefault();
      toggleSaved(all[i]);
      // Off the Saved list, its row goes: carry on from the next one.
      if (isSaved && source === "saved" && savedModels.length > 1) setFocusId((all[i + 1] ?? all[i - 1] ?? all[i]).id);
    } else if (to >= 0 && all[to]) {
      e.preventDefault();
      setFocusId(all[to].id);
      setConnect(false);
      document.getElementById(domId(all[to].id))?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && i >= 0) {
      e.preventDefault();
      setPage("model");
      if (usable || canConnect) choose(m);
    }
  };

  const mo = momentum(history, m.slug);
  const max = mo ? Math.max(...mo.series, 1) : 1;
  const series = useMemo(() => (mo ? mo.series.map((v) => v / max) : null), [mo, max]);
  const cost = replyCost(m, basis);
  const versus = compareCost(m, current, basis);
  const paid = spend[m.id];
  const low = account?.balance !== null && account?.balance !== undefined && account.balance < 1;
  const hostList = hosts?.id === m.id ? hosts.list : null;
  const rankedCount = useMemo(() => Math.max(0, ...(market?.models ?? []).map((x) => x.rank ?? 0)), [market]);

  const topUp = () => window.open("https://openrouter.ai/settings/credits", "bookworm-openrouter", "popup,width=520,height=780");

  return (
    <div className="mp" data-page={page}>
      <header className="mp-head">
        <DialogPrimitive.Title className="mp-title">Choose a model</DialogPrimitive.Title>
        <DialogPrimitive.Description className="sr-only">
          Every model Chat can use, with its price, release date and place in OpenRouter's weekly ranking.
        </DialogPrimitive.Description>
        {shop === "vercel" ? (
          vercelApiKey ? (
            <button type="button" className="mp-account" data-low={(credit && credit !== "bad" && credit.balance !== null && credit.balance < 0.5) || undefined}
              onClick={credit === "bad" ? () => { setConnect("vercel"); setPage("model"); } : nativeInfo().store ? undefined : () => openVercel(VERCEL_CREDIT_URL)}
              title={nativeInfo().store || credit === "bad" ? undefined : "Add credit in a small window, from $1"}>
              {credit === "bad" ? "Vercel key needs a look"
                : credit?.balance != null ? <><b>{usd(Math.max(0, Math.floor(credit.balance * 100) / 100))}</b> left <span>· Add credit</span></>
                : <>Vercel connected <span>· Add credit</span></>}
            </button>
          ) : connect ? null : (
            <button type="button" className="mp-account" data-connect onClick={() => { setPending(null); setConnect("vercel"); setPage("model"); }}>Connect Vercel</button>
          )
        ) : apiKey ? (
          <button type="button" className="mp-account" data-low={low || undefined} onClick={nativeInfo().store ? undefined : topUp} title={nativeInfo().store ? undefined : "Add credit in a small window"}>
            {account?.balance !== null && account?.balance !== undefined
              ? <><b>{account.balance < 0 ? `-${usd(-account.balance)}` : usd(Math.floor(account.balance * 100) / 100)}</b> left <span>· Add credit</span></>
              : accountError ? "OpenRouter didn't answer" : <>OpenRouter connected <span>· Add credit</span></>}
          </button>
        ) : connect ? null : (
          <button type="button" className="mp-account" data-connect onClick={() => { setPending(null); setConnect("openrouter"); setPage("model"); }}>
            Connect OpenRouter
          </button>
        )}
        <DialogPrimitive.Close className="mp-icon" aria-label="Close">{sym("close")}</DialogPrimitive.Close>
      </header>

      <section className="mp-list" aria-label="Models">
        <div className="mp-tools">
          <div className="mp-seg" role="group" aria-label="Where from">
            {SOURCES.map((x) => (
              <button key={x.id} type="button" aria-pressed={source === x.id} onClick={() => { setSource(x.id); listRef.current?.scrollTo({ top: 0 }); }}>{x.label}</button>
            ))}
          </div>
          <div className="mp-search">
            {sym("search")}
            <input
              ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={move} placeholder={source === "saved" ? "Find a model to use or add" : "Find a model or maker"}
              role="combobox" aria-expanded aria-controls="mp-listbox" aria-activedescendant={all.some((r) => r.id === focusId) ? domId(focusId) : undefined}
              aria-label="Find a model" autoComplete="off" spellCheck={false}
            />
          </div>
          <div className="mp-filters">
            {(source === "openrouter" || source === "vercel") && SORTS.map((x) => (
              <button key={x.id} type="button" className="mp-toggle" data-on={sort === x.id || undefined} aria-pressed={sort === x.id}
                onClick={() => { setSort(x.id); listRef.current?.scrollTo({ top: 0 }); }}>{x.label}</button>
            ))}
            {(source === "openrouter" || source === "vercel") && <span className="mp-div" aria-hidden />}
            <button type="button" className="mp-toggle" data-on={free || undefined} aria-pressed={free} onClick={() => setFree(!free)}>Free</button>
            <button type="button" className="mp-toggle" data-on={vision || undefined} aria-pressed={vision} onClick={() => setVision(!vision)}>Sees images</button>
            {source === "openrouter" && (
              <select className="mp-toggle" data-on={category || undefined} value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Popular for">
                <option value="">Popular for…</option>
                {OR_CATEGORIES.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
              </select>
            )}
          </div>
        </div>
        <div className="mp-rows" id="mp-listbox" role="listbox" aria-label="Models" tabIndex={0} ref={listRef} onKeyDown={move}
          aria-activedescendant={all.some((r) => r.id === focusId) ? domId(focusId) : undefined}>
          {all.map((r, i) => (
            <React.Fragment key={r.id}>
            {more.length > 0 && i === rows.length && <p role="presentation" className="mp-more">{rows.length ? "Not on your list yet" : "Not on your list yet. Save one to add it."}</p>}
            <Row m={r} saved={savedModels.includes(r.id)} bin={source === "saved"} onToggle={toggleSaved} place={categoryIds && sort === "used" && source === "openrouter" ? i + 1 : r.rank}
              on={r.id === focusId && !connect} current={r.id === selectedModel} sort={source === "openrouter" || source === "vercel" ? sort : "used"} onPick={pickRow} />
            </React.Fragment>
          ))}
          {all.length === 0 && !typed && (
            <div className="mp-empty">
              {source === "openrouter" && error ? (
                <><p>{error}</p><Button variant="outline" size="sm" onClick={() => loadMarket(true)}>Try again</Button></>
              ) : source === "vercel" && vercelError ? (
                <><p>{vercelError}</p><Button variant="outline" size="sm" onClick={() => loadVercel(true)}>Try again</Button></>
              ) : source === "gemini" && !geminiApiKey ? (
                <p>Add a Gemini key in Settings to see Google's own list. It's free to get.</p>
              ) : otherError && (source === "nvidia" || source === "gemini") ? <p>{otherError}</p>
              : (source === "openrouter" && !market) || (source === "vercel" && !vercel) || (source === "nvidia" && !nvidia) || (source === "gemini" && !gemini) || (category && !categoryIds)
                ? <p role="status">Loading models…</p>
                : category && categoryIds?.length === 0 ? <p>That category didn't load. Pick it again, or browse the full list.</p>
                : <p>No model matches. Try fewer filters.</p>}
            </div>
          )}
        </div>
        {typed ? (
          <button type="button" className="mp-add" disabled={checking} onClick={() => void saveTyped(typed)}>
            {sym("bookmark_add")} <span className="mp-clip">{checking ? "Checking with OpenRouter…" : `Save ${typed}`}</span>
          </button>
        ) : source === "saved" && !q.trim() ? (
          <button type="button" className="mp-add" onClick={() => { setSource("openrouter"); listRef.current?.scrollTo({ top: 0 }); searchRef.current?.focus(); }}>
            {sym("add")} Add models
          </button>
        ) : null}
        <p className="mp-source">
          {market?.stale ? "Couldn't refresh. Prices are from " + new Date(market.at).toLocaleString() : source === "vercel" ? "Vercel's prices, per million tokens. Ranked by a week of use on OpenRouter." : "Prices per million tokens. Ranked by a week of use on OpenRouter."}
        </p>
      </section>

      <section className="mp-model" aria-label={connect ? `Connect ${providerLabel(connect)}` : m.name}>
        <button type="button" className="mp-back" onClick={() => { setPage("list"); setConnect(false); }}>{sym("arrow_back")} All models</button>
        {connect ? (
          <div className="mp-scroll">
            {connect === "vercel" ? <ConnectVercel pendingName={pending?.name ?? null} onKey={onVercelKey} onCancel={() => { setConnect(false); setPending(null); setPage("list"); }} /> :
            <ConnectOpenRouter pendingName={pending?.name ?? null} onKey={onKey} onCancel={() => { setConnect(false); setPending(null); setPage("list"); }} />}
          </div>
        ) : (
          <>
            <div className="mp-scroll" ref={bodyRef}>
              <div className="mp-stage" data-chart={series ? "" : undefined}>
                <ModelStage modelId={m.id} series={series} peak={tokens(max)} ageDays={m.released ? ageDays(m.released) : 0} chosenTick={chosenTick} />
                <div className="mp-stage-words" key={m.id}>
                  {m.rank && <p className="mp-rank"><b>#{m.rank}</b> <span>of {rankedCount} this week</span></p>}
                  <h3 className="mp-name">{m.name}</h3>
                  <p className="mp-maker">{m.maker || providerLabel(m.provider)}{m.released > 0 && <> · Released {fullDate(m.released)}</>}</p>
                </div>
                {mo && <p className="sr-only">Used for {tokens(mo.week)} tokens in the last seven days; busiest day {tokens(max)}.</p>}
              </div>

              <div className="mp-content">
                <p className="mp-usage">
                  {mo ? (
                    <><b>{tokens(mo.week)}</b> tokens in the last 7 days
                      {mo.change !== null && <>, {Math.abs(mo.change) < 0.02 ? "level with" : <b>{mo.change > 0 ? "up" : "down"} {Math.round(Math.abs(mo.change) * 100)}%</b>} {Math.abs(mo.change) < 0.02 ? "" : "on "}the week before</>}. The chart is its last 30 days.</>
                  ) : m.provider === "vercel" ? "Runs on your Vercel credit."
                  : m.provider !== "openrouter" ? (m.note || `Runs on your ${providerLabel(m.provider)} key. ${providerLabel(m.provider)} publishes no ranking.`)
                  : !apiKey ? <>Connect OpenRouter to see its last 30 days of use here.</>
                  : history ? "Outside OpenRouter's daily top 50, so there is no day-by-day chart."
                  : "Usage chart loading…"}
                </p>

                <div className="mp-price">
                  <h4>What you pay</h4>
                  {m.price && m.price !== "varies" && !m.free ? (
                    <div className="mp-price-grid">
                      <div><b>{perMillion(m.price.prompt)}</b><span>per million tokens in</span></div>
                      <div><b>{perMillion(m.price.completion)}</b><span>per million tokens out</span></div>
                      {cost !== null && <div data-main><b>{usd(cost)}</b><span>about, per reply</span></div>}
                    </div>
                  ) : (
                    <p className="mp-body"><b>{m.free ? "Free" : priceLine(m)}</b>{" "}
                      {m.free && m.provider === "openrouter" && <>with a daily limit{account?.freeLeft !== null && account?.freeLeft !== undefined ? `: ${account.freeLeft} left today` : ""}.</>}
                      {m.free && m.provider !== "openrouter" && "within the provider's own rate limits."}
                      {m.price === "varies" && "It passes each message to another model and charges that model's price."}
                    </p>
                  )}
                  {versus && <p className="mp-body mp-versus">{versus}.</p>}
                  {paid && paid.replies > 0 && (
                    <p className="mp-body">You've paid <b>{usd(paid.usd)}</b> for {paid.replies.toLocaleString("en-US")} {paid.replies === 1 ? "reply" : "replies"} from it on this device.</p>
                  )}
                  {cost !== null && cost > 0 && (
                    <p className="mp-fine">
                      A reply is figured at {tokens(basis.inTok)} tokens in and {tokens(basis.outTok)} out, {mine ? `your average over ${mine.replies} replies` : "a typical Chat turn with tools and notes"}.
                      {m.price && m.price !== "varies" && m.price.cacheRead !== null && <> Repeated text costs {perMillion(m.price.cacheRead)}.</>}
                      {m.price && m.price !== "varies" && m.price.tiers.map((t) => <React.Fragment key={t.minPromptTokens}> Past {tokens(t.minPromptTokens)} tokens in, {perMillion(t.promptUsd)} in and {perMillion(t.completionUsd)} out.</React.Fragment>)}
                    </p>
                  )}
                  {account && isCurrent && account.week !== null && (
                    <p className="mp-fine">This key, all models: {usd(account.today ?? 0)} today, {usd(account.week)} this week, {usd(account.month ?? 0)} this month.</p>
                  )}
                </div>

                {canConnect && !m.free && m.price !== "varies" && <DollarBook m={m} twin={twin} basis={basis} spend={spend} onSwitch={(x) => { setSource(x.provider as Source); pickRow(x); }} />}

                {m.tools === false && <p className="mp-warn">It can't use Chat's tools, so it won't save notes, search your books or open pages.</p>}
                {m.retires && <p className="mp-warn">OpenRouter switches this model off on {fullDate(Date.parse(m.retires) / 1000)}.</p>}
                {m.description && <p className="mp-body">{m.description}</p>}

                {m.scores.length > 0 && (
                  <div className="mp-scores">
                    <h4>Test scores</h4>
                    {m.scores.map((x) => (
                      <div key={x.label} className="mp-score">
                        <span>{x.label}</span>
                        <span className="mp-bar" aria-hidden><i style={{ transform: `scaleX(${Math.min(1, x.value / 100)})` }} /></span>
                        <b>{Math.round(x.value)}</b>
                      </div>
                    ))}
                    <p className="mp-fine">Out of 100, from Artificial Analysis.</p>
                  </div>
                )}

                <dl className="mp-facts">
                  {m.released > 0 && <Fact label="Released">{fullDate(m.released)}, {ago(m.released)}</Fact>}
                  {m.knowledgeCutoff && <Fact label="Knows up to">{fullDate(Date.parse(m.knowledgeCutoff) / 1000)}</Fact>}
                  {m.context > 0 && <Fact label="Reads at once">{formatContext(m.context)} tokens</Fact>}
                  {m.maxOutput && <Fact label="Longest answer">{formatContext(m.maxOutput)} tokens</Fact>}
                  <Fact label="Takes">{["text", m.vision && "images", m.files && "files", m.audio && "audio"].filter(Boolean).join(", ")}</Fact>
                  {m.reasoning && <Fact label="Thinks first">Yes</Fact>}
                  {m.openWeights && <Fact label="Open weights">Yes</Fact>}
                  {hostList && hostList.length > 0 && (
                    <Fact label="Run by">
                      {hostList.slice(0, 3).map((h) => h.name).join(", ")}{hostList.length > 3 ? ` and ${hostList.length - 3} more` : ""}
                    </Fact>
                  )}
                  <Fact label="Model id"><code>{m.id}</code></Fact>
                </dl>
                {(mo || m.rank) && <p className="mp-fine">Source: OpenRouter (openrouter.ai/rankings){history?.asOf && mo ? `, as of ${new Date(history.asOf).toLocaleString()}` : ""}.</p>}
              </div>
            </div>
            <footer className="mp-foot">
              <Button variant="outline" className="mp-save" aria-pressed={savedModels.includes(m.id)} aria-label={savedModels.includes(m.id) ? `Remove ${m.name} from saved` : `Save ${m.name}`} onClick={() => toggleSaved(m)}>
                {sym(savedModels.includes(m.id) ? "bookmark_added" : "bookmark_add")} {savedModels.includes(m.id) ? "Saved" : "Save"}
              </Button>
              {!usable && !canConnect ? (
                <>
                  <span className="mp-fine">Needs a {providerLabel(m.provider)} key. <a href={providerKeyUrl(m.provider)} target="_blank" rel="noreferrer">Get one</a></span>
                  <Button onClick={() => { requestSettingsSection("keys"); closeModelPicker(); onOpenSettings(); }}>Add key in Settings</Button>
                </>
              ) : isCurrent && usable ? (
                <>
                  <span className="mp-inuse" role="status">{sym("check")} Answering in Chat</span>
                  <Button variant="outline" onClick={closeModelPicker}>Done</Button>
                </>
              ) : (
                <Button className="mp-cta" onClick={() => choose(m)}>{usable ? `Use ${m.name}` : `Connect and use ${m.name}`}</Button>
              )}
            </footer>
          </>
        )}
      </section>
      <div className="mp-note" role="status" data-empty={!note || undefined}>
        {note && (
          <>
            <span>{note.text}</span>
            {note.undo && <button type="button" onClick={() => { note.undo!(); listRef.current?.focus(); }}>Undo</button>}
            <button type="button" className="mp-note-x" aria-label="Dismiss" onClick={() => setNote(null)}>{sym("close")}</button>
          </>
        )}
      </div>
    </div>
  );
};

/** Mounted once, in Index; opened from the chip, the tools sheet or Settings. */
const ModelPicker: React.FC<{ onOpenSettings: () => void }> = ({ onOpenSettings }) => {
  const { open, connect } = useModelPicker();
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => { if (!o) closeModelPicker(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="mp-overlay" />
        {/* No field takes focus on opening: on a phone that raises the keyboard over the list. */}
        <DialogPrimitive.Content className="mp-dialog" onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }}>
          <PickerBody startConnect={connect} onOpenSettings={onOpenSettings} />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};

export default ModelPicker;
