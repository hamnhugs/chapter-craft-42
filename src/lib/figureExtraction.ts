import { loadPdfjs } from "@/lib/pdfjsLazy";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";

// Client-side figure extraction from PDF books.
//
// Strategy ("locate via operators, crop via render" — the robust hybrid):
//   1. Walk each page's operator list tracking the transform stack to find
//      where images are PAINTED on the page (device-space rectangles).
//   2. Merge overlapping/adjacent rectangles — printers and design tools often
//      slice one visual figure into many strip XObjects.
//   3. Render the page ONCE through pdf.js's full pipeline and crop the merged
//      rectangles from that render. Cropping the render (instead of decoding
//      raw XObjects) is what guarantees correct colors (CMYK/JPX), composited
//      transparency masks, and whole figures — "what the reader sees".
//   4. Cheap noise filters run before any AI spend: size/aspect/coverage
//      thresholds plus a perceptual-hash pass that drops images repeating on
//      3+ pages (logos, headers, watermarks, page furniture).
//
//   5. VECTOR figures — charts and diagrams drawn with path operators, which
//      carry no image at all — are found the way pdffigures2 (Clark & Divvala,
//      JCDL 2016) and PyMuPDF's cluster_drawings find them: take the bounding
//      box of every painted path, cluster boxes that touch or nearly touch,
//      and keep a cluster when a "Figure 3.2"-style caption sits beside it or
//      when it is large and drawing-dense. Clusters join the image rectangles
//      before the merge, so a raster plot and its vector axes become one crop.
//
// EPUB uploads are converted to PDF client-side before storage (epubToPdf.ts),
// so their images arrive here as ordinary embedded rasters.

// pdf.js and its worker are loaded on first use: lib/pdfjsLazy.ts.

export interface ExtractedFigure {
  /** JPEG for storage/display, long edge ≤ STORE_MAX_EDGE. */
  blob: Blob;
  width: number;
  height: number;
  page: number;
  /** Nearby page text (caption band below, then above, then inside). */
  context: string;
  /** 64-bit perceptual hash, hex — persisted for dedup across re-runs. */
  phash: string;
}

export interface ExtractionResult {
  figures: ExtractedFigure[];
  scannedPages: number;
  /** Candidates dropped by the figure cap (not by quality filters). */
  droppedByCap: number;
}

const MAX_SCAN_PAGES = 800;
const MAX_FIGURES = 80;
const MAX_CANDIDATES_IN_FLIGHT = 240;
const RENDER_TARGET_EDGE = 1600; // px, long edge of the page render
const STORE_MAX_EDGE = 1200;     // px, long edge of the stored figure JPEG
const VLM_MAX_EDGE = 768;        // px, long edge sent to the vision model
const MERGE_GAP_PX = 12;
const MIN_DIM_PX = 64;
const MIN_PAGE_AREA_FRACTION = 0.01;
const MAX_ASPECT = 6;
const FULL_PAGE_COVERAGE = 0.92;
const HAMMING_DUP = 8;
const FURNITURE_PAGE_COUNT = 3;
const CONTEXT_CAP = 600;
// Vector-figure clustering (all in PDF points; scaled to pixels per page).
const VECTOR_CELL_PT = 6;          // occupancy-grid cell — boxes within ~1 cell cluster
const VECTOR_MIN_DIM_PT = 60;      // a cluster smaller than this is a rule, bullet or icon
const VECTOR_MAX_PATHS_SCANNED = 8000;
const VECTOR_BACKGROUND_FRACTION = 0.85; // a single box this big is a page background/border
const VECTOR_UNCAPTIONED_MIN_PATHS = 12;
const VECTOR_UNCAPTIONED_MIN_DIM_PT = 100;
const VECTOR_UNCAPTIONED_MAX_TEXT = 400; // chars inside — more is a text box or table, not a drawing
const VECTOR_UNCAPTIONED_MAX_PATHS = 1500; // denser is usually text outlined to curves
const VECTOR_UNCAPTIONED_MAX_PAGE_FRACTION = 0.6;
/** A line that opens like a figure caption. Tables are left out on purpose:
 *  their content is text the chapter already carries. */
const CAPTION_RE = /^\s*(fig(?:ure)?\.?|plate|chart|diagram|map|exhibit|illustration|graph)\s*[A-Z]?\d+/i;

export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** pdf.js matrix composition: result applies `m2` first, then `m1`. */
function mat(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function apply(m: number[], x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function intersect(a: Rect, b: Rect): Rect {
  return {
    x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0),
    x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1),
  };
}

const isEmptyRect = (r: Rect) => r.x1 - r.x0 < 3 || r.y1 - r.y0 < 3;

/**
 * Device-space rectangles of every VISIBLE image paint on the page.
 *
 * Beyond raw paint ops this tracks, as part of the graphics state:
 * - clip paths (W/W*) and form-XObject BBoxes, as device-space bounding
 *   boxes — producers crop images by clipping (InDesign frames, Word crops),
 *   and the render honors the clip while the paint op covers the full image;
 * - optional-content (layer) visibility — getOperatorList emits ops for
 *   hidden layers, but the render paints nothing there.
 * Both would otherwise yield crops of blank page or of content the reader
 * never sees.
 */
function collectImageRects(
  opList: { fnArray: number[]; argsArray: unknown[] },
  viewport: { convertToViewportPoint: (x: number, y: number) => number[] },
  ocConfig: { isVisible: (group: unknown) => boolean } | null,
  // pdf.js's operator table, handed in by the caller that loaded the library.
  OPS: (typeof import("pdfjs-dist"))["OPS"],
): { images: Rect[]; paths: Rect[] } {
  const IDENTITY = [1, 0, 0, 1, 0, 0];
  let ctm = IDENTITY.slice();
  let clip: Rect | null = null;
  const stack: { ctm: number[]; clip: Rect | null }[] = [];
  const ocStack: boolean[] = [];
  let hiddenDepth = 0; // count of enclosing invisible marked-content groups
  let lastPathBox: Rect | null = null;
  const rects: Rect[] = [];
  const pathRects: Rect[] = [];
  const PAINT_OPS = new Set<number>([
    OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke,
    OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke,
  ].filter((v) => typeof v === "number"));
  const { fnArray, argsArray } = opList;

  /** Bounding device rect of a user-space rectangle under matrix m. */
  const deviceRect = (m: number[], x0: number, y0: number, x1: number, y1: number): Rect => {
    const corners = [apply(m, x0, y0), apply(m, x1, y0), apply(m, x0, y1), apply(m, x1, y1)]
      .map(([x, y]) => viewport.convertToViewportPoint(x, y));
    const xs = corners.map((c) => c[0]);
    const ys = corners.map((c) => c[1]);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  };

  const pushImageRect = (m: number[]) => {
    if (hiddenDepth > 0) return; // inside a hidden layer — render paints nothing
    let r = deviceRect(m, 0, 0, 1, 1); // image ops paint the unit square
    if (clip) r = intersect(r, clip);
    if (!isEmptyRect(r)) rects.push(r);
  };

  const isBox = (v: unknown): v is ArrayLike<number> =>
    !!v && typeof v === "object" && (v as ArrayLike<number>).length === 4 &&
    Number.isFinite((v as ArrayLike<number>)[0]) && Number.isFinite((v as ArrayLike<number>)[1]) &&
    Number.isFinite((v as ArrayLike<number>)[2]) && Number.isFinite((v as ArrayLike<number>)[3]);

  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const args = argsArray[i] as any;
    if (fn === OPS.save) {
      stack.push({ ctm: ctm.slice(), clip });
    } else if (fn === OPS.restore) {
      const st = stack.pop();
      ctm = st ? st.ctm : IDENTITY.slice();
      clip = st ? st.clip : null;
    } else if (fn === OPS.transform) {
      ctm = mat(ctm, args as number[]);
    } else if (fn === OPS.constructPath) {
      // argsArray = [ops, coords, minMax]; minMax = [minX, minY, maxX, maxY]
      // in current user space — enough for a bounding-box clip.
      const mm = args?.[2];
      lastPathBox = isBox(mm) ? deviceRect(ctm, mm[0], mm[1], mm[2], mm[3]) : null;
    } else if (PAINT_OPS.has(fn)) {
      // A painted path: one stroke or fill of the box just constructed.
      // (Clip-only paths end with endPath and never reach here.)
      if (lastPathBox && hiddenDepth === 0 && pathRects.length < VECTOR_MAX_PATHS_SCANNED) {
        const r = clip ? intersect(lastPathBox, clip) : lastPathBox;
        if (r.x1 - r.x0 > 0.5 || r.y1 - r.y0 > 0.5) pathRects.push(r);
      }
      lastPathBox = null;
    } else if (fn === OPS.clip || fn === OPS.eoClip) {
      // Over-approximate non-rectangular clips by their bounding box.
      if (lastPathBox) clip = clip ? intersect(clip, lastPathBox) : lastPathBox;
    } else if (fn === OPS.endPath) {
      lastPathBox = null;
    } else if (fn === OPS.paintFormXObjectBegin) {
      // Forms nest their own coordinate space; treated as save + transform,
      // and their BBox clips the form's content.
      stack.push({ ctm: ctm.slice(), clip });
      const m = args?.[0];
      if (m && typeof m === "object" && (m as ArrayLike<number>).length === 6) {
        ctm = mat(ctm, Array.from(m as ArrayLike<number>));
      }
      const bbox = args?.[1];
      if (isBox(bbox)) {
        const b = deviceRect(ctm, bbox[0], bbox[1], bbox[2], bbox[3]);
        clip = clip ? intersect(clip, b) : b;
      }
    } else if (fn === OPS.paintFormXObjectEnd) {
      const st = stack.pop();
      ctm = st ? st.ctm : IDENTITY.slice();
      clip = st ? st.clip : null;
    } else if (fn === OPS.beginMarkedContentProps) {
      let visible = true;
      if (args?.[0] === "OC" && ocConfig) {
        try { visible = ocConfig.isVisible(args?.[1]) !== false; } catch { visible = true; }
      }
      ocStack.push(visible);
      if (!visible) hiddenDepth++;
    } else if (fn === OPS.beginMarkedContent) {
      ocStack.push(true);
    } else if (fn === OPS.endMarkedContent) {
      if (ocStack.pop() === false) hiddenDepth--;
    } else if (
      fn === OPS.paintImageXObject ||
      fn === OPS.paintInlineImageXObject ||
      fn === OPS.paintImageMaskXObject
    ) {
      pushImageRect(ctm);
    } else if (fn === OPS.paintImageXObjectRepeat) {
      // Optimized repeats carry their own placements: [id, scaleX, scaleY,
      // [x0, y0, x1, y1, ...]] — each instance is a separate paint.
      const scaleX = args?.[1], scaleY = args?.[2], positions = args?.[3];
      if (typeof scaleX === "number" && typeof scaleY === "number" && positions?.length >= 2) {
        for (let k = 0; k + 1 < positions.length; k += 2) {
          pushImageRect(mat(ctm, [scaleX, 0, 0, scaleY, positions[k], positions[k + 1]]));
        }
      }
    }
  }
  return { images: rects, paths: pathRects };
}

/**
 * Cluster painted-path boxes into candidate drawings.
 *
 * An occupancy grid rather than pairwise unions: a chart can carry thousands
 * of paths, and the grid is linear in paths + cells where repeated pairwise
 * merging is quadratic. Boxes are stamped onto a coarse grid; connected
 * cells (8-neighbourhood) are one cluster, which makes "within about one cell
 * of each other" the merge tolerance.
 */
export function clusterPathRects(
  rects: Rect[],
  pageW: number,
  pageH: number,
  cell: number,
): { rect: Rect; paths: number }[] {
  if (rects.length === 0 || pageW <= 0 || pageH <= 0 || cell <= 0) return [];
  const cols = Math.max(1, Math.ceil(pageW / cell));
  const rows = Math.max(1, Math.ceil(pageH / cell));
  const grid = new Uint8Array(cols * rows);
  const pageArea = pageW * pageH;
  const anchors: number[] = []; // one cell per stamped path, for counting
  const clampCol = (v: number) => Math.max(0, Math.min(cols - 1, Math.floor(v / cell)));
  const clampRow = (v: number) => Math.max(0, Math.min(rows - 1, Math.floor(v / cell)));
  for (const r of rects) {
    if (r.x1 <= 0 || r.y1 <= 0 || r.x0 >= pageW || r.y0 >= pageH) continue;
    const w = r.x1 - r.x0, h = r.y1 - r.y0;
    // One box the size of the page is a background fill or a border frame;
    // stamping it would weld everything on the page into one cluster.
    if (w * h >= pageArea * VECTOR_BACKGROUND_FRACTION) continue;
    const c0 = clampCol(r.x0), c1 = clampCol(r.x1), r0 = clampRow(r.y0), r1 = clampRow(r.y1);
    for (let y = r0; y <= r1; y++) grid.fill(1, y * cols + c0, y * cols + c1 + 1);
    anchors.push(r0 * cols + c0);
  }
  const labels = new Int32Array(cols * rows);
  const boxes: { c0: number; r0: number; c1: number; r1: number; paths: number }[] = [];
  const stack: number[] = [];
  for (let start = 0; start < grid.length; start++) {
    if (!grid[start] || labels[start]) continue;
    const label = boxes.length + 1;
    const box = { c0: cols, r0: rows, c1: -1, r1: -1, paths: 0 };
    labels[start] = label;
    stack.push(start);
    while (stack.length > 0) {
      const idx = stack.pop()!;
      const cx = idx % cols, cy = (idx - cx) / cols;
      if (cx < box.c0) box.c0 = cx;
      if (cx > box.c1) box.c1 = cx;
      if (cy < box.r0) box.r0 = cy;
      if (cy > box.r1) box.r1 = cy;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= rows) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          if (nx < 0 || nx >= cols) continue;
          const n = ny * cols + nx;
          if (grid[n] && !labels[n]) { labels[n] = label; stack.push(n); }
        }
      }
    }
    boxes.push(box);
  }
  for (const a of anchors) {
    const l = labels[a];
    if (l > 0) boxes[l - 1].paths += 1;
  }
  return boxes.map((b) => ({
    rect: {
      x0: b.c0 * cell, y0: b.r0 * cell,
      x1: Math.min(pageW, (b.c1 + 1) * cell), y1: Math.min(pageH, (b.r1 + 1) * cell),
    },
    paths: b.paths,
  }));
}

/**
 * Which path clusters are figures. A caption beside the cluster is the strong
 * signal (it is how a book itself says "this is a figure"); without one, a
 * cluster has to be large, drawing-dense and nearly text-free, which keeps
 * out the things that also draw paths: table grids, boxed sidebars, rules,
 * underlines and text that was outlined to curves.
 */
export function pickVectorFigures(
  clusters: { rect: Rect; paths: number }[],
  textItems: { str: string; x: number; y: number; w?: number; h?: number }[],
  pageW: number,
  pageH: number,
  ptToPx: number,
): Rect[] {
  // A drawing's own lettering — axis ticks, node names, legends — is text,
  // not paths, and usually sits just outside the path cluster. Short text
  // runs within a line's height of the cluster are pulled into the crop;
  // sentences (body text, the caption itself) are not.
  const reach = 16 * ptToPx;
  const withLabels = (r: Rect): Rect => {
    let g = { ...r };
    for (let pass = 0; pass < 2; pass++) {
      const before = g;
      for (const it of textItems) {
        if (it.str.trim().length > 28 || CAPTION_RE.test(it.str)) continue;
        const ix0 = it.x, ix1 = it.x + (it.w || 0), iy1 = it.y, iy0 = it.y - (it.h || 0);
        if (ix1 < before.x0 - reach || ix0 > before.x1 + reach || iy1 < before.y0 - reach || iy0 > before.y1 + reach) continue;
        g = { x0: Math.min(g.x0, ix0), y0: Math.min(g.y0, iy0), x1: Math.max(g.x1, ix1), y1: Math.max(g.y1, iy1) };
      }
    }
    return g;
  };
  const minDim = VECTOR_MIN_DIM_PT * ptToPx;
  const pageArea = pageW * pageH;
  const captions = textItems.filter((it) => CAPTION_RE.test(it.str));
  const out: Rect[] = [];
  for (const { rect: r, paths } of clusters) {
    const w = r.x1 - r.x0, h = r.y1 - r.y0;
    if (w < minDim || h < minDim) continue;
    if (w * h >= pageArea * VECTOR_BACKGROUND_FRACTION) continue;
    if (Math.max(w, h) / Math.min(w, h) > MAX_ASPECT) continue;
    // Captioned: a caption line starting just below (or just above) the
    // cluster, horizontally within its span.
    const captioned = captions.some((c) =>
      c.x >= r.x0 - w * 0.25 && c.x <= r.x1 &&
      ((c.y >= r.y1 - 2 && c.y <= r.y1 + pageH * 0.08) || (c.y <= r.y0 + 2 && c.y >= r.y0 - pageH * 0.06)));
    if (captioned && paths >= 3) { out.push(withLabels(r)); continue; }
    if (paths < VECTOR_UNCAPTIONED_MIN_PATHS || paths > VECTOR_UNCAPTIONED_MAX_PATHS) continue;
    if (w < VECTOR_UNCAPTIONED_MIN_DIM_PT * ptToPx || h < VECTOR_UNCAPTIONED_MIN_DIM_PT * ptToPx) continue;
    if (w * h > pageArea * VECTOR_UNCAPTIONED_MAX_PAGE_FRACTION) continue;
    // A page with no text layer at all gives no way to tell a drawing from
    // outlined text — leave those to the raster path.
    if (textItems.length === 0) continue;
    let inside = 0;
    for (const it of textItems) {
      if (it.x >= r.x0 && it.x <= r.x1 && it.y >= r.y0 && it.y <= r.y1) inside += it.str.length;
    }
    if (inside > VECTOR_UNCAPTIONED_MAX_TEXT) continue;
    out.push(withLabels(r));
  }
  return out;
}

/** Union rectangles that overlap or sit within `gap` px of each other. */
function mergeRects(input: Rect[], gap: number): Rect[] {
  const merged = input.map((r) => ({ ...r }));
  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < merged.length; i++) {
      for (let j = i + 1; j < merged.length; j++) {
        const a = merged[i], b = merged[j];
        if (a.x0 <= b.x1 + gap && b.x0 <= a.x1 + gap && a.y0 <= b.y1 + gap && b.y0 <= a.y1 + gap) {
          merged[i] = {
            x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0),
            x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1),
          };
          merged.splice(j, 1);
          changed = true;
          break outer;
        }
      }
    }
  }
  return merged;
}

/** 64-bit DCT perceptual hash of a canvas, as 16 hex chars. */
function phashFromCanvas(source: HTMLCanvasElement): string {
  const N = 32, K = 8;
  const c = document.createElement("canvas");
  c.width = N; c.height = N;
  const cx = c.getContext("2d")!;
  cx.fillStyle = "#fff";
  cx.fillRect(0, 0, N, N);
  cx.drawImage(source, 0, 0, N, N);
  const d = cx.getImageData(0, 0, N, N).data;
  const gray = new Float64Array(N * N);
  for (let i = 0; i < N * N; i++) {
    gray[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  }
  // 2D DCT-II — only the K×K low-frequency block is needed.
  const coeffs: number[] = [];
  for (let u = 0; u < K; u++) {
    for (let v = 0; v < K; v++) {
      let sum = 0;
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          sum += gray[y * N + x] *
            Math.cos(((2 * x + 1) * v * Math.PI) / (2 * N)) *
            Math.cos(((2 * y + 1) * u * Math.PI) / (2 * N));
        }
      }
      coeffs.push(sum);
    }
  }
  const ac = coeffs.slice(1); // drop DC term
  const median = [...ac].sort((a, b) => a - b)[Math.floor(ac.length / 2)];
  let bits = "";
  for (const cf of ac) bits += cf > median ? "1" : "0";
  let hex = "";
  for (let i = 0; i < bits.length; i += 4) {
    hex += parseInt(bits.slice(i, i + 4).padEnd(4, "0"), 2).toString(16);
  }
  return hex;
}

export function hammingHex(a: string, b: string): number {
  if (!a || !b || a.length !== b.length) return 64;
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) { dist += x & 1; x >>= 1; }
  }
  return dist;
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not encode figure image"))),
      "image/jpeg",
      quality,
    );
  });
}

/** Downscale a stored figure blob to a JPEG data URL for the vision call. */
export async function blobToScaledJpegDataUrl(blob: Blob, maxEdge = VLM_MAX_EDGE): Promise<string> {
  const bitmap = await createImageBitmap(blob);
  try {
    const t = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * t));
    const h = Math.max(1, Math.round(bitmap.height * t));
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const cx = c.getContext("2d")!;
    cx.fillStyle = "#fff";
    cx.fillRect(0, 0, w, h);
    cx.drawImage(bitmap, 0, 0, w, h);
    return c.toDataURL("image/jpeg", 0.8);
  } finally {
    bitmap.close();
  }
}

interface TextItemPos { str: string; x: number; y: number; w?: number; h?: number }

async function getPageTextPositions(
  page: PDFPageProxy,
  viewport: { convertToViewportPoint: (x: number, y: number) => number[] },
): Promise<TextItemPos[]> {
  try {
    const tc = await page.getTextContent();
    return (tc.items as any[])
      .filter((it) => typeof it.str === "string" && it.str.trim().length > 0)
      .map((it) => {
        const [x, y] = viewport.convertToViewportPoint(it.transform?.[4] ?? 0, it.transform?.[5] ?? 0);
        // Extent in viewport pixels (x,y is the baseline's left end).
        const [x2] = viewport.convertToViewportPoint((it.transform?.[4] ?? 0) + (Number(it.width) || 0), it.transform?.[5] ?? 0);
        const [, yTop] = viewport.convertToViewportPoint(it.transform?.[4] ?? 0, (it.transform?.[5] ?? 0) + (Number(it.height) || 0));
        return { str: it.str as string, x, y, w: Math.abs(x2 - x), h: Math.abs(y - yTop) };
      });
  } catch {
    return [];
  }
}

const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

/** Nearby text for a figure: caption band below first, then above, then inside. */
function contextForRect(items: TextItemPos[], rect: Rect, pageH: number): string {
  const band = (y0: number, y1: number) =>
    items
      .filter((it) => it.y >= y0 && it.y <= y1)
      .sort((a, b) => (Math.abs(a.y - b.y) > 2 ? a.y - b.y : a.x - b.x))
      .map((it) => it.str)
      .join(" ");
  const below = band(rect.y1, rect.y1 + pageH * 0.15);
  const above = band(rect.y0 - pageH * 0.12, rect.y0);
  const inside = band(rect.y0, rect.y1);
  return collapse([below, above, inside].filter(Boolean).join(" … ")).slice(0, CONTEXT_CAP);
}

interface Candidate extends ExtractedFigure { clusterPages?: Set<number> }

export async function extractFiguresFromPdf(opts: {
  file?: File | Blob;
  fileUrl?: string;
  onProgress?: (msg: string) => void;
}): Promise<ExtractionResult> {
  const { onProgress } = opts;
  const pdfjsLib = await loadPdfjs();
  let loadingTask;
  if (opts.file) {
    loadingTask = pdfjsLib.getDocument({ data: await opts.file.arrayBuffer() });
  } else if (opts.fileUrl) {
    loadingTask = pdfjsLib.getDocument({ url: opts.fileUrl });
  } else {
    throw new Error("No file provided for figure extraction.");
  }
  const pdf: PDFDocumentProxy = await loadingTask.promise;

  // Layer visibility for the operator walk — mirrors what page.render uses,
  // so we never crop regions the render leaves blank.
  const ocConfig = await pdf.getOptionalContentConfig().catch(() => null);

  const candidates: Candidate[] = [];
  const pageCount = Math.min(pdf.numPages, MAX_SCAN_PAGES);
  let stoppedEarlyAt = 0;

  try {
    for (let p = 1; p <= pageCount; p++) {
      if (candidates.length >= MAX_CANDIDATES_IN_FLIGHT) {
        // Memory ceiling: candidate blobs are held in RAM until the dedup
        // pass — an art book with thousands of images must not OOM the tab.
        stoppedEarlyAt = p;
        break;
      }
      onProgress?.(`Scanning page ${p}/${pageCount} — ${candidates.length} figure candidate${candidates.length === 1 ? "" : "s"}…`);
      let page: PDFPageProxy;
      try {
        page = await pdf.getPage(p);
      } catch { continue; }

      try {
        const base = page.getViewport({ scale: 1 });
        // Cap the render at RENDER_TARGET_EDGE on the long side: oversized
        // pages (plates, maps — PDF allows 14,400pt) downscale instead of
        // allocating a native-size canvas that OOMs or silently no-ops.
        const scale = Math.max(0.2, Math.min(2.5, RENDER_TARGET_EDGE / Math.max(base.width, base.height)));
        const viewport = page.getViewport({ scale });
        const pageW = viewport.width, pageH = viewport.height;
        const pageArea = pageW * pageH;

        const opList = await page.getOperatorList();
        const collected = collectImageRects(opList, viewport, ocConfig as any, pdfjsLib.OPS);
        if (collected.images.length === 0 && collected.paths.length < 3) continue;
        const textItems = await getPageTextPositions(page, viewport);
        // Vector drawings on this page, as extra rectangles for the merge.
        const vectorRects = collected.paths.length >= 3
          ? pickVectorFigures(
              clusterPathRects(collected.paths, pageW, pageH, VECTOR_CELL_PT * scale),
              textItems, pageW, pageH, scale,
            )
          : [];
        const raw = [...collected.images, ...vectorRects];
        if (raw.length === 0) continue;

        // Clamp to the page, merge slices, then filter noise.
        const clamped = raw
          .map((r) => ({
            x0: Math.max(0, r.x0), y0: Math.max(0, r.y0),
            x1: Math.min(pageW, r.x1), y1: Math.min(pageH, r.y1),
          }))
          .filter((r) => r.x1 - r.x0 > 2 && r.y1 - r.y0 > 2);
        const kept = mergeRects(clamped, MERGE_GAP_PX).filter((r) => {
          const w = r.x1 - r.x0, h = r.y1 - r.y0;
          if (w < MIN_DIM_PX || h < MIN_DIM_PX) return false;
          if (w * h < pageArea * MIN_PAGE_AREA_FRACTION) return false;
          if (Math.max(w, h) / Math.min(w, h) > MAX_ASPECT) return false;
          // A near-full-page image is a background, watermark, or whole-page
          // scan layer — not a croppable figure either way.
          if (w * h >= pageArea * FULL_PAGE_COVERAGE) return false;
          return true;
        });
        if (kept.length === 0) continue;

        // One full-quality render per page with kept figures.
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(pageW);
        canvas.height = Math.ceil(pageH);
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport }).promise;

        for (const r of kept) {
          // Small padding captures thin borders around the figure.
          const pad = 6;
          const sx = Math.max(0, Math.floor(r.x0 - pad));
          const sy = Math.max(0, Math.floor(r.y0 - pad));
          const sw = Math.min(canvas.width - sx, Math.ceil(r.x1 - r.x0 + pad * 2));
          const sh = Math.min(canvas.height - sy, Math.ceil(r.y1 - r.y0 + pad * 2));
          if (sw < 8 || sh < 8) continue;
          const t = Math.min(1, STORE_MAX_EDGE / Math.max(sw, sh));
          const crop = document.createElement("canvas");
          crop.width = Math.max(1, Math.round(sw * t));
          crop.height = Math.max(1, Math.round(sh * t));
          const cropCtx = crop.getContext("2d")!;
          cropCtx.fillStyle = "#fff";
          cropCtx.fillRect(0, 0, crop.width, crop.height);
          cropCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, crop.width, crop.height);

          const phash = phashFromCanvas(crop);
          const blob = await canvasToJpegBlob(crop, 0.85);
          candidates.push({
            blob,
            width: crop.width,
            height: crop.height,
            page: p,
            context: contextForRect(textItems, r, pageH),
            phash,
          });
          crop.width = 0; crop.height = 0;
        }
        canvas.width = 0; canvas.height = 0;
      } catch (e) {
        console.warn(`[figureExtraction] page ${p} failed`, e);
      } finally {
        try { page.cleanup(); } catch { /* ignore */ }
      }
      // Yield so the UI stays responsive between pages.
      await new Promise((r) => setTimeout(r, 0));
    }
  } finally {
    try { await pdf.destroy(); } catch { /* ignore */ }
  }

  // Cross-page dedup: cluster by perceptual hash. Images recurring on 3+
  // pages are page furniture (logos, headers) — drop the whole cluster.
  // A figure repeated on 1-2 pages keeps its first occurrence only.
  const clusters: { rep: Candidate; members: Candidate[]; pages: Set<number> }[] = [];
  for (const cand of candidates) {
    const cluster = clusters.find((cl) => hammingHex(cl.rep.phash, cand.phash) <= HAMMING_DUP);
    if (cluster) {
      cluster.members.push(cand);
      cluster.pages.add(cand.page);
    } else {
      clusters.push({ rep: cand, members: [cand], pages: new Set([cand.page]) });
    }
  }
  const unique = clusters
    .filter((cl) => cl.pages.size < FURNITURE_PAGE_COUNT)
    .map((cl) => cl.members[0])
    .sort((a, b) => a.page - b.page);

  const droppedByCap = Math.max(0, unique.length - MAX_FIGURES);
  return {
    figures: unique.slice(0, MAX_FIGURES),
    scannedPages: stoppedEarlyAt ? stoppedEarlyAt - 1 : pageCount,
    droppedByCap,
  };
}
