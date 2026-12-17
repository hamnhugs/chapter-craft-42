import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));
import { resumableEndpoint, uploadResumable } from "@/lib/resumableUpload";

const MB = 1024; // pieces scaled down for jsdom: 6 "MB" = 6 KB

/** A tiny TUS server: stores bytes, can fail a PATCH on demand. */
function fakeServer(opts: { failPatchOnce?: boolean; takeHalfThenFail?: boolean } = {}) {
  let stored = new Uint8Array(0);
  let length = 0;
  let failed = false;
  const calls: string[] = [];
  const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
    const h = new Headers(init.headers);
    calls.push(init.method!);
    if (init.method === "POST") {
      length = Number(h.get("upload-length"));
      return new Response(null, { status: 201, headers: { location: "/storage/v1/upload/resumable/abc" } });
    }
    if (init.method === "HEAD") return new Response(null, { status: 200, headers: { "upload-offset": String(stored.length) } });
    // PATCH
    const offset = Number(h.get("upload-offset"));
    if (offset !== stored.length) return new Response(null, { status: 409 });
    const body = await new Promise<Uint8Array>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(new Uint8Array(fr.result as ArrayBuffer));
      fr.onerror = () => reject(fr.error);
      fr.readAsArrayBuffer(init.body as Blob);
    });
    if (opts.takeHalfThenFail && !failed) {
      failed = true;
      const half = body.slice(0, body.length / 2);
      const next = new Uint8Array(stored.length + half.length); next.set(stored); next.set(half, stored.length); stored = next;
      throw new TypeError("connection reset");
    }
    if (opts.failPatchOnce && !failed) { failed = true; return new Response(null, { status: 503 }); }
    const next = new Uint8Array(stored.length + body.length); next.set(stored); next.set(body, stored.length); stored = next;
    return new Response(null, { status: 204, headers: { "upload-offset": String(stored.length) } });
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls, get stored() { return stored; }, get length() { return length; } };
}

function bookBytes(size: number) {
  const a = new Uint8Array(size);
  for (let i = 0; i < size; i++) a[i] = (i * 31 + 7) % 251;
  return a;
}

describe("resumable book upload", () => {
  beforeEach(() => { localStorage.clear(); vi.useRealTimers(); });

  it("uses the direct storage host", () => {
    expect(resumableEndpoint("https://abc123.supabase.co")).toBe("https://abc123.storage.supabase.co/storage/v1/upload/resumable");
    expect(resumableEndpoint("https://db.example.com")).toBe("https://db.example.com/storage/v1/upload/resumable");
  });

  it("sends the file in 6 MB pieces that reassemble byte for byte", async () => {
    const bytes = bookBytes(13 * MB + 123);
    const srv = fakeServer();
    await uploadResumable(new Blob([bytes]), { bucket: "book-pdfs", path: "u/b/x.pdf", contentType: "application/pdf", token: "t", chunkBytes: 6 * MB, fetchImpl: srv.fetchImpl });
    expect(srv.calls).toEqual(["POST", "PATCH", "PATCH", "PATCH"]);
    expect(srv.length).toBe(bytes.length);
    expect(srv.stored).toEqual(bytes);
  });

  it("retries a failed piece", async () => {
    const bytes = bookBytes(7 * MB);
    const srv = fakeServer({ failPatchOnce: true });
    await uploadResumable(new Blob([bytes]), { bucket: "b", path: "p", contentType: "application/pdf", token: "t", chunkBytes: 6 * MB, fetchImpl: srv.fetchImpl });
    expect(srv.stored).toEqual(bytes);
  }, 10_000);

  it("carries on from where the server stopped after a dropped connection", async () => {
    const bytes = bookBytes(7 * MB);
    const srv = fakeServer({ takeHalfThenFail: true });
    await uploadResumable(new Blob([bytes]), { bucket: "b", path: "p", contentType: "application/pdf", token: "t", chunkBytes: 6 * MB, fetchImpl: srv.fetchImpl });
    expect(srv.stored).toEqual(bytes);
  }, 10_000);

  it("gives up on a refusal it cannot fix", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 403 })) as unknown as typeof fetch;
    await expect(uploadResumable(new Blob([bookBytes(7 * MB)]), { bucket: "b", path: "p", contentType: "x", token: "t", chunkBytes: 6 * MB, fetchImpl })).rejects.toThrow(/403/);
  });
});
