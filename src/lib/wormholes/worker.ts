/// <reference lib="webworker" />
import { env, pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";
import { DIMS, norm, quantize, searchVectors, type Block } from "./vectors";
import type { FoundPassage, Passage } from "./types";

/**
 * The worm's memory of the library: the small language model that turns a
 * passage into numbers, the index, and the search. All of it on the device
 * and off the main thread. No book text leaves from here.
 */

// mdbr-leaf-ir: 23 MB (46 on the graphics chip), and the best of five small
// models at finding a book passage from a modern paraphrase of it (docs/wormholes/README.md).
const MODEL = "MongoDB/mdbr-leaf-ir";
/** Bump when the model, the pooling or the passage cutting changes. */
const VERSION = "leaf-ir-60w-1";
const QUERY_PREFIX = "Represent this sentence for searching relevant passages: ";
let batch = 8;

env.allowLocalModels = false;
// Several threads need cross-origin isolation, which would break sign-in and
// book covers. One thread it is.
if (env.backends.onnx.wasm) env.backends.onnx.wasm.numThreads = 1;

interface Row {
  key: string;
  uid: string;
  bookId: string;
  chapterId: string;
  version: string;
  starts: number[];
  pages: number[];
  texts: string[];
  vecs: Int8Array;
}
interface Loaded extends Block { starts: number[]; pages: number[]; texts: string[] }

export type WorkerRequest =
  | { id: number; op: "open"; uid: string; chapters: Array<{ bookId: string; chapterId: string }> }
  | { id: number; op: "model" }
  | { id: number; op: "add"; uid: string; bookId: string; chapterId: string; passages: Passage[]; rest: number }
  | { id: number; op: "search"; sentences: string[]; exceptBook?: string; onlyBooks?: string[]; limit: number; perBook: number }
  | { id: number; op: "forget"; uid: string };

let db: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  return (db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open("bookworm-library", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("chapters", { keyPath: "key" }).createIndex("uid", "uid"); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { db = null; reject(r.error); };
  }));
}
const wait = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

const index = new Map<string, Loaded>();
let owner = "";

type Load = (task: string, model: string, opts: object) => Promise<FeatureExtractionPipeline>;
// Called through a plain signature: the library's overloads are more than the
// type checker will expand.
const load = pipeline as unknown as Load;

const onProgress = (p: { status?: string; progress?: number; total?: number }) => {
  // The weights are the only file big enough to be worth a bar.
  if (p.status === "progress" && (p.total ?? 0) > 5e6) self.postMessage({ progress: Math.round(p.progress ?? 0) });
};

/** Some graphics drivers run a model without an error and return nonsense.
 *  A sentence must sit closer to its paraphrase than to a stranger, and at
 *  about the distance measured on the CPU (0.27 and 0.05). */
async function makesSense(fe: FeatureExtractionPipeline): Promise<boolean> {
  const out = (await fe([
    `${QUERY_PREFIX}What upsets people is not events but their opinions about events.`,
    "It is not what things are objectively and in themselves, but what they are for us, in our way of looking at them, that makes us happy or the reverse. As Epictetus says, Men are not influenced by things, but by their thoughts about things.",
    "As a rule, the stronger the susceptibility to unpleasant impressions, the weaker is the susceptibility to pleasant ones, and vice versa.",
  ], { pooling: "mean", normalize: true })).data as Float32Array;
  const with0 = (n: number) => { let s = 0; for (let i = 0; i < DIMS; i++) s += out[i] * out[n * DIMS + i]; return s; };
  return Math.abs(with0(1) - 0.27) < 0.05 && Math.abs(with0(2) - 0.05) < 0.06;
}

/** Graphics chip first: nine times faster on a 2020 laptop (71 passages a
 *  second against 8). Both make the same vectors to within rounding, so an
 *  index begun on one can be finished on the other. */
async function start(): Promise<FeatureExtractionPipeline> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu;
    const adapter = await gpu?.requestAdapter();
    if (adapter?.features.has("shader-f16")) {
      const fe = await load("feature-extraction", MODEL, { device: "webgpu", dtype: "fp16", progress_callback: onProgress });
      if (await makesSense(fe)) { batch = 16; return fe; }
      await fe.dispose();
    }
  } catch (e) {
    console.warn("Bookworm: no luck with the graphics chip, using the processor.", e);
  }
  return load("feature-extraction", MODEL, { device: "wasm", dtype: "q8", progress_callback: onProgress });
}

let model: Promise<FeatureExtractionPipeline> | null = null;
function getModel(): Promise<FeatureExtractionPipeline> {
  if (!model) {
    model = start();
    model.catch(() => { model = null; });
  }
  return model;
}

// One run at a time; a search goes ahead of the reading still queued.
const waiting: Array<{ urgent: boolean; go: () => void }> = [];
let busy = false;
async function turn<T>(urgent: boolean, work: () => Promise<T>): Promise<T> {
  if (busy) await new Promise<void>((go) => {
    const at = urgent ? waiting.findIndex((w) => !w.urgent) : -1;
    if (at >= 0) waiting.splice(at, 0, { urgent, go }); else waiting.push({ urgent, go });
  });
  busy = true;
  try { return await work(); } finally {
    const next = waiting.shift();
    if (next) next.go(); else busy = false;
  }
}

async function embed(texts: string[], urgent: boolean): Promise<Float32Array> {
  const fe = await getModel();
  return turn(urgent, async () => (await fe(texts, { pooling: "mean", normalize: true })).data as Float32Array);
}

function remember(r: Row) {
  const norms = new Float32Array(r.starts.length);
  for (let i = 0; i < norms.length; i++) norms[i] = norm(r.vecs, i * DIMS);
  index.set(r.chapterId, { bookId: r.bookId, chapterId: r.chapterId, vecs: r.vecs, norms, starts: r.starts, pages: r.pages, texts: r.texts });
}

async function handle(m: WorkerRequest): Promise<unknown> {
  switch (m.op) {
    case "open": {
      // What is already read, for this account only. Chapters that are gone
      // from the library are gone from here too.
      if (owner !== m.uid) { index.clear(); owner = m.uid; }
      const want = new Map(m.chapters.map((c) => [c.chapterId, c.bookId]));
      for (const id of [...index.keys()]) if (!want.has(id)) index.delete(id);
      const d = await openDb();
      const rows = await wait(d.transaction("chapters").objectStore("chapters").index("uid").getAll(m.uid) as IDBRequest<Row[]>);
      const stale: string[] = [];
      for (const r of rows) {
        if (r.version !== VERSION || want.get(r.chapterId) !== r.bookId) stale.push(r.key);
        else if (!index.has(r.chapterId)) remember(r);
      }
      if (stale.length) {
        const s = d.transaction("chapters", "readwrite").objectStore("chapters");
        for (const k of stale) s.delete(k);
      }
      return [...index.keys()];
    }
    case "model":
      await getModel();
      return true;
    case "add": {
      const n = m.passages.length;
      const vecs = new Int8Array(n * DIMS);
      // Like lengths together: a batch is padded to its longest passage.
      const order = m.passages.map((_, i) => i).sort((a, b) => m.passages[a].text.length - m.passages[b].text.length);
      await getModel();
      const size = batch;
      for (let i = 0; i < n; i += size) {
        const ids = order.slice(i, i + size);
        const t = performance.now();
        const out = await embed(ids.map((j) => m.passages[j].text), false);
        ids.forEach((j, k) => quantize(out.subarray(k * DIMS, (k + 1) * DIMS), vecs, j * DIMS));
        // Breathe: `rest` of the time it worked, so a phone stays cool.
        await new Promise((r) => setTimeout(r, (performance.now() - t) * m.rest));
      }
      // Turned off, or signed out, while this chapter was being read.
      if (owner !== m.uid) return false;
      const row: Row = {
        key: `${m.uid}|${m.chapterId}`, uid: m.uid, bookId: m.bookId, chapterId: m.chapterId, version: VERSION,
        starts: m.passages.map((p) => p.start), pages: m.passages.map((p) => p.page), texts: m.passages.map((p) => p.text), vecs,
      };
      remember(row);
      const d = await openDb();
      await wait(d.transaction("chapters", "readwrite").objectStore("chapters").put(row));
      return true;
    }
    case "search": {
      if (m.sentences.length === 0) return [];
      const out = await embed(m.sentences.map((s) => QUERY_PREFIX + s), true);
      const blocks = [...index.values()];
      const only = m.onlyBooks ? new Set(m.onlyBooks) : undefined;
      return m.sentences.map((_, i) =>
        searchVectors(blocks, out.subarray(i * DIMS, (i + 1) * DIMS), { limit: m.limit, perBook: m.perBook, exceptBook: m.exceptBook, onlyBooks: only })
          .map((h): FoundPassage => {
            const b = blocks[h.block];
            return {
              bookId: b.bookId, chapterId: b.chapterId, start: b.starts[h.row], page: b.pages[h.row], text: b.texts[h.row], score: h.score,
              before: (b.texts[h.row - 1] ?? "").slice(-300), after: (b.texts[h.row + 1] ?? "").slice(0, 300),
            };
          }));
    }
    case "forget": {
      index.clear();
      owner = "";
      const d = await openDb();
      const s = d.transaction("chapters", "readwrite").objectStore("chapters");
      const keys = await wait(s.index("uid").getAllKeys(m.uid));
      for (const k of keys) s.delete(k);
      return true;
    }
  }
}

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const { id } = e.data;
  handle(e.data).then(
    (result) => self.postMessage({ id, result }),
    (err) => self.postMessage({ id, error: err instanceof Error ? err.message : String(err) }),
  );
};
