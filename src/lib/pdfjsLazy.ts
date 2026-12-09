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
