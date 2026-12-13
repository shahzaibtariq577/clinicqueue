/**
 * A tiny PDF writer (no library needed).
 * It can only do what the billing report and receipts need: text in Helvetica, lines and filled boxes.
 * Letters outside the basic Latin set (for example Urdu) cannot be drawn with these built-in fonts,
 * so they are shown as "?" in the PDF. The CSV export keeps them exactly.
 */

// Character widths (per 1000 units) of Helvetica for ASCII 32..126. Used to align and shorten text.
const W_REG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const W_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

/** Keeps only characters the built-in fonts can draw. */
export function pdfSafe(text: string): string {
  return text.replace(/[\r\n\t\u00a0\u202f\u2007]+/g, ' ').replace(/[^\x20-\x7e]/g, '?');
}

export function textWidth(text: string, size: number, bold = false): number {
  const table = bold ? W_BOLD : W_REG;
  let total = 0;
  for (const ch of pdfSafe(text)) total += table[ch.charCodeAt(0) - 32] ?? 556;
  return (total * size) / 1000;
}

/** Cuts text with "..." so it fits in `maxWidth` points. */
export function fitText(text: string, maxWidth: number, size: number, bold = false): string {
  const clean = pdfSafe(text);
  if (textWidth(clean, size, bold) <= maxWidth) return clean;
  let out = clean;
  while (out.length > 1 && textWidth(`${out}...`, size, bold) > maxWidth) out = out.slice(0, -1);
  return `${out}...`;
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const num = (n: number) => (Math.round(n * 100) / 100).toString();

export type Rgb = [number, number, number]; // each 0..1

export interface TextOptions {
  size?: number;
  bold?: boolean;
  align?: 'left' | 'right' | 'center';
  color?: Rgb;
}

/** Coordinates: (0,0) is the TOP-left corner of the page and y grows downwards (easier to think about). */
export class PdfDocument {
  readonly pages: string[][] = [];
  constructor(readonly width: number, readonly height: number) {}

  addPage(): number {
    this.pages.push([]);
    return this.pages.length - 1;
  }

  private ops(page: number): string[] {
    const p = this.pages[page];
    if (!p) throw new Error('No such page');
    return p;
  }

  text(page: number, x: number, y: number, text: string, opt: TextOptions = {}): void {
    const size = opt.size ?? 10;
    const bold = opt.bold ?? false;
    const safe = pdfSafe(text);
    const w = textWidth(safe, size, bold);
    const left = opt.align === 'right' ? x - w : opt.align === 'center' ? x - w / 2 : x;
    const [r, g, b] = opt.color ?? [0, 0, 0];
    // y is the text baseline, measured from the top.
    this.ops(page).push(
      `BT /${bold ? 'F2' : 'F1'} ${num(size)} Tf ${num(r)} ${num(g)} ${num(b)} rg ${num(left)} ${num(this.height - y)} Td (${esc(safe)}) Tj ET`
    );
  }

  line(page: number, x1: number, y1: number, x2: number, y2: number, width = 0.5, color: Rgb = [0.6, 0.6, 0.6]): void {
    const [r, g, b] = color;
    this.ops(page).push(
      `${num(r)} ${num(g)} ${num(b)} RG ${num(width)} w ${num(x1)} ${num(this.height - y1)} m ${num(x2)} ${num(this.height - y2)} l S`
    );
  }

  rect(page: number, x: number, y: number, w: number, h: number, fill: Rgb): void {
    const [r, g, b] = fill;
    this.ops(page).push(`${num(r)} ${num(g)} ${num(b)} rg ${num(x)} ${num(this.height - y - h)} ${num(w)} ${num(h)} re f`);
  }

  toBuffer(): Buffer {
    // Object numbers: 1 catalog, 2 pages, 3 Helvetica, 4 Helvetica-Bold, then (page, content) pairs.
    const objects: string[] = [];
    const pageIds = this.pages.map((_, i) => 5 + i * 2);
    objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${this.pages.length} >>`;
    objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    this.pages.forEach((ops, i) => {
      const pageId = 5 + i * 2;
      const stream = ops.join('\n');
      objects[pageId] =
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(this.width)} ${num(this.height)}] ` +
        `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId + 1} 0 R >>`;
      objects[pageId + 1] = `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`;
    });

    let out = '%PDF-1.4\n';
    const offsets: number[] = [];
    for (let id = 1; id < objects.length; id++) {
      offsets[id] = Buffer.byteLength(out, 'latin1');
      out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
    }
    const xref = Buffer.byteLength(out, 'latin1');
    out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
    for (let id = 1; id < objects.length; id++) out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
    out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, 'latin1');
  }
}