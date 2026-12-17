/**
 * pdf.js, fetched the first time something needs it.
 *
 * It is ~375 kB of script. Imported at the top of bookStructure.ts and
 * figureExtraction.ts it rode along in the app's startup download, although
 * nothing touches a PDF until a book is opened, uploaded or scanned for
 * chapters. Every caller already awaited the document load, so waiting for
 * the library first changes nothing they can observe.
 *
 * The worker is the copy built with the app (same origin, so the production
 * Content-Security-Policy allows it).
 */
type PdfJs = typeof import("pdfjs-dist");

export const PDF_WORKER_SRC = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

let loading: Promise<PdfJs> | null = null;

export function loadPdfjs(): Promise<PdfJs> {
  if (!loading) {
    loading = import("pdfjs-dist").then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = PDF_WORKER_SRC;
      return lib;
    });
    // A failed download must not be remembered: the next call tries again.
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

/** Files above this are read in ranges instead of copied into memory whole. */
export const RANGE_READ_MIN_BYTES = 6 * 1024 * 1024;

/**
 * Open a PDF from a picked file without holding a copy of all of it.
 *
 * `getDocument({ data: await file.arrayBuffer() })` puts the whole book in
 * the page's memory (and once more in the worker). On a phone, a big book
 * held like that while the file picker or another app is in front is what
 * gets the page killed and reloaded. A File is backed by the disk, so for big
 * files pdf.js asks for the byte ranges it needs (the cross-reference table,
 * page one) and only those are read.
 * https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib.html
 *
 * Only reading for the title, cover and page count goes through here; the
 * whole file is still what gets uploaded and split into chapters.
 */
export async function openPdfBlob(file: Blob) {
  const lib = await loadPdfjs();
  if (file.size <= RANGE_READ_MIN_BYTES) {
    return lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  }
  const first = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  class BlobRange extends lib.PDFDataRangeTransport {
    requestDataRange(begin: number, end: number) {
      file.slice(begin, end).arrayBuffer().then(
        (buf) => this.onDataRange(begin, new Uint8Array(buf)),
        () => this.abort(),
      );
    }
  }
  const range = new BlobRange(file.size, first);
  try {
    return await lib.getDocument({ range, disableAutoFetch: true, disableStream: true }).promise;
  } catch {
    // An odd file the range reader cannot make sense of: the old way.
    return lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  }
}
