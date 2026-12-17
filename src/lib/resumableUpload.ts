/**
 * Book files to Supabase Storage in 6 MB pieces (the TUS resumable protocol).
 *
 * Supabase's one-shot upload is meant for files up to about 6 MB. A larger
 * book sent in one go has to get through in a single request: one dropped
 * connection and the whole thing starts again. Sent in pieces, a hiccup costs
 * one piece, and a reload in the middle (Android killing the page, a new
 * build) can carry on where it stopped when the same file is picked again.
 *
 * Only the TRANSFER is split. Storage puts the pieces back together into the
 * one PDF, byte for byte, so chapter detection and the reader see exactly the
 * file they always did.
 *
 * Hand-written rather than tus-js-client: the protocol is three requests, and
 * this way the app's dependencies stay as they are.
 * https://supabase.com/docs/guides/storage/uploads/resumable-uploads
 */
import { supabase } from "@/integrations/supabase/client";

/** Files at or below this go up in one request, as before. */
export const RESUMABLE_MIN_BYTES = 6 * 1024 * 1024;
/** Supabase requires exactly this piece size. */
const CHUNK_BYTES = 6 * 1024 * 1024;
const MAX_TRIES_PER_CHUNK = 4;
const RESUME_KEY = "cc.tusUploads";
const RESUME_MAX_MS = 23 * 60 * 60_000; // Supabase keeps an unfinished upload 24 h

const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL ?? "https://ktzaysdkdkocqhewwtnn.supabase.co";
const SUPABASE_KEY: string | undefined = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

/** The direct storage host is the one Supabase recommends for big files. */
export function resumableEndpoint(base = SUPABASE_URL): string {
  const url = new URL(base);
  const m = url.hostname.match(/^([a-z0-9]+)\.supabase\.co$/);
  if (m) url.hostname = `${m[1]}.storage.supabase.co`;
  return `${url.origin}/storage/v1/upload/resumable`;
}

const b64 = (s: string) => btoa(unescape(encodeURIComponent(s)));

type Saved = Record<string, { url: string; at: number }>;
function readSaved(): Saved {
  try {
    const all = JSON.parse(localStorage.getItem(RESUME_KEY) || "{}") as Saved;
    const now = Date.now();
    for (const k of Object.keys(all)) if (!all[k]?.at || now - all[k].at > RESUME_MAX_MS) delete all[k];
    return all;
  } catch {
    return {};
  }
}
function writeSaved(all: Saved) {
  try { localStorage.setItem(RESUME_KEY, JSON.stringify(all)); } catch { /* storage blocked */ }
}

export interface ResumableOptions {
  bucket: string;
  path: string;
  contentType: string;
  upsert?: boolean;
  onProgress?: (sent: number, total: number) => void;
  /** Test seams. */
  fetchImpl?: typeof fetch;
  chunkBytes?: number;
  token?: string;
}

class UploadError extends Error {
  constructor(message: string, readonly status = 0) { super(message); }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const retryable = (status: number) => status === 0 || status === 409 || status === 423 || status === 429 || status >= 500;

export async function uploadResumable(file: Blob & { name?: string; lastModified?: number }, opts: ResumableOptions): Promise<void> {
  const doFetch = opts.fetchImpl ?? fetch.bind(globalThis);
  const token = opts.token ?? (await supabase.auth.getSession()).data.session?.access_token;
  if (!token) throw new UploadError("Not signed in", 401);
  const base: Record<string, string> = { authorization: `Bearer ${token}`, "tus-resumable": "1.0.0" };
  if (SUPABASE_KEY) base.apikey = SUPABASE_KEY;

  const total = file.size;
  const fingerprint = `${opts.bucket}/${opts.path}|${total}|${file.lastModified ?? 0}`;
  const saved = readSaved();

  const send = async (url: string, init: RequestInit) => {
    try {
      return await doFetch(url, init);
    } catch (e) {
      throw new UploadError(e instanceof Error ? e.message : "Network error", 0);
    }
  };

  // Where the server already has bytes up to (a resumed upload), or a new one.
  let uploadUrl: string | null = saved[fingerprint]?.url ?? null;
  let offset = 0;
  if (uploadUrl) {
    const head = await send(uploadUrl, { method: "HEAD", headers: base }).catch(() => null);
    const at = head?.ok ? Number(head.headers.get("upload-offset")) : NaN;
    if (Number.isFinite(at) && at >= 0 && at <= total) offset = at;
    else uploadUrl = null;
  }
  if (!uploadUrl) {
    const meta = [
      `bucketName ${b64(opts.bucket)}`,
      `objectName ${b64(opts.path)}`,
      `contentType ${b64(opts.contentType)}`,
      `cacheControl ${b64("3600")}`,
    ].join(",");
    const res = await send(resumableEndpoint(), {
      method: "POST",
      headers: { ...base, "upload-length": String(total), "upload-metadata": meta, "x-upsert": opts.upsert ? "true" : "false" },
    });
    const loc = res.headers.get("location");
    if (res.status !== 201 || !loc) throw new UploadError(`Upload could not start (${res.status})`, res.status);
    uploadUrl = new URL(loc, resumableEndpoint()).toString();
    saved[fingerprint] = { url: uploadUrl, at: Date.now() };
    writeSaved(saved);
  }

  opts.onProgress?.(offset, total);
  let tries = 0;
  while (offset < total) {
    // Cut from the current offset every time: after a failure the server may
    // already hold part of the last piece.
    const piece = file.slice(offset, Math.min(offset + (opts.chunkBytes ?? CHUNK_BYTES), total));
    try {
      const res = await send(uploadUrl, {
        method: "PATCH",
        headers: { ...base, "upload-offset": String(offset), "content-type": "application/offset+octet-stream" },
        body: piece,
      });
      if (res.status !== 204) throw new UploadError(`Upload piece failed (${res.status})`, res.status);
      const next = Number(res.headers.get("upload-offset"));
      offset = Number.isFinite(next) && next > offset ? next : offset + piece.size;
      tries = 0;
      opts.onProgress?.(offset, total);
    } catch (e) {
      tries += 1;
      const status = e instanceof UploadError ? e.status : 0;
      if (tries >= MAX_TRIES_PER_CHUNK || !retryable(status)) throw e;
      await wait(800 * tries);
      const head = await send(uploadUrl, { method: "HEAD", headers: base }).catch(() => null);
      const at = head?.ok ? Number(head.headers.get("upload-offset")) : NaN;
      if (Number.isFinite(at) && at >= offset && at <= total) offset = at;
    }
  }

  const done = readSaved();
  delete done[fingerprint];
  writeSaved(done);
}
