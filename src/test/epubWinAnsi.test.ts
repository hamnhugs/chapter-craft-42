import { describe, expect, it } from "vitest";
import { jsPDF } from "jspdf";
import { toWinAnsi } from "@/lib/epubToPdf";

describe("toWinAnsi (EPUB → PDF text)", () => {
  it("leaves ordinary book text alone", () => {
    const s = "“Carl,” she said — it’s café time… €5 • done";
    expect(toWinAnsi(s)).toBe(s);
  });

  it("drops invisible characters and plain-spaces odd spaces", () => {
    expect(toWinAnsi("Zero​width­y﻿")).toBe("Zerowidthy");
    expect(toWinAnsi("Narrow space thin")).toBe("Narrow space thin");
  });

  it("spells out ligatures, styled letters and symbols", () => {
    expect(toWinAnsi("ﬁrst ﬂoor")).toBe("first floor");
    expect(toWinAnsi("𝐁𝐎𝐋𝐃 ＦＵＬＬ")).toBe("BOLD FULL");
    expect(toWinAnsi("Go → now, 3 − 1")).toBe("Go -> now, 3 - 1");
    expect(toWinAnsi("Łódź")).toBe("Lódz");
  });

  it("drops what cannot be drawn", () => {
    expect(toWinAnsi("Hi 😀 ж")).toBe("Hi  ");
  });

  it("keeps jsPDF writing the line as one-byte text (no spaced-out letters)", () => {
    const pdf = new jsPDF({ unit: "pt", format: "letter" });
    pdf.setFont("Helvetica");
    pdf.text(toWinAnsi("Zero​width ﬁrst → line 😀"), 50, 50);
    const raw = pdf.output();
    expect(raw).toContain("(Zerowidth first -> line ) Tj");
  });
});

const readBytes = (b: Blob) => new Promise<Uint8Array>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(new Uint8Array(r.result as ArrayBuffer));
  r.onerror = () => rej(r.error);
  r.readAsArrayBuffer(b);
});

describe("convertEpubToPdf with an awkward chapter opening", () => {
  it("reads back as whole words, not spaced-out letters", async () => {
    const JSZip = (await import("jszip")).default;
    const { convertEpubToPdf } = await import("@/lib/epubToPdf");
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const zip = new JSZip();
    zip.file("META-INF/container.xml", '<container><rootfiles><rootfile full-path="OEBPS/c.opf"/></rootfiles></container>');
    zip.file("OEBPS/c.opf", '<package><manifest><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>');
    zip.file("OEBPS/ch1.xhtml", "<html><body><h1>Chapter One</h1><p>T​H​E ﬁrst thing Carl noticed was the cat — Princess Donut.</p><p>Plain second line.</p></body></html>");
    const epub = new File([await zip.generateAsync({ type: "arraybuffer" })], "dcc.epub");
    const { file } = await convertEpubToPdf(epub);
    const doc = await pdfjs.getDocument({ data: await readBytes(file) }).promise;
    const tc = await (await doc.getPage(1)).getTextContent();
    const text = (tc.items as { str: string }[]).map((i) => i.str).join(" ");
    expect(text).toContain("THE first thing Carl noticed was the cat — Princess Donut.");
    expect(text).not.toMatch(/\b\w \w \w\b/);
  });
});
