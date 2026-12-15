import { inflateRawSync } from 'node:zlib';

/**
 * Reading a shop's own price list from a file it uploads (partner panel "Bulk saman"), without any extra library:
 *   - CSV / TSV / plain text (also "Save as CSV" from Excel)
 *   - Excel .xlsx (first sheet): a zip of XML files, read here with Node's own zlib
 * Every row becomes a draft { name, size, price }; the shop checks and edits the list before anything is saved.
 * PDF price lists and photos of lists go to the AI reader instead (price-list-ai.ts).
 */
export type DraftRow = { name: string; size: string | null; price: number | null };

export const MAX_ROWS = 300;

/** "Rs. 1,250/-" -> 1250, "" -> null. */
export function toPrice(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 && v < 10_000_000 ? Math.round(v * 100) / 100 : null;
  const s = String(v ?? '').replace(/rs\.?|pkr|\/-|,|\s/gi, '');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return n >= 0 && n < 10_000_000 ? n : null;
}

const clean = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** Table (rows of cells) -> draft rows. Finds the name / price / size columns from a header row if there is one. */
export function rowsFromTable(table: unknown[][]): DraftRow[] {
  const rows = table.map((r) => r.map((c) => (typeof c === 'number' ? c : clean(c, 200)))).filter((r) => r.some((c) => c !== '' && c != null));
  if (!rows.length) return [];
  const head = rows[0].map((c) => String(c).toLowerCase());
  const find = (re: RegExp) => head.findIndex((h) => re.test(h));
  let nameCol = find(/name|naam|item|product|saman|description|cheez|نام/);
  let priceCol = find(/price|rate|qeemat|keemat|mrp|rs|amount|قیمت|ریٹ/);
  const sizeCol = find(/size|pack|unit|weight|wazan|qty|packing|سائز/);
  const hasHeader = nameCol >= 0 || priceCol >= 0;
  const body = hasHeader ? rows.slice(1) : rows;
  if (nameCol < 0) {
    // No header: the first mostly-text column is the name, the last mostly-number column the price.
    const width = Math.max(...body.map((r) => r.length));
    const isNum = (i: number) => body.filter((r) => toPrice(r[i]) !== null).length >= body.length / 2;
    nameCol = [...Array(width).keys()].find((i) => !isNum(i)) ?? 0;
    if (priceCol < 0) priceCol = [...Array(width).keys()].reverse().find((i) => i !== nameCol && isNum(i)) ?? -1;
  }
  const out: DraftRow[] = [];
  for (const r of body) {
    const name = clean(r[nameCol], 200);
    if (name.length < 2 || toPrice(name) !== null) continue;
    out.push({ name, size: sizeCol >= 0 ? clean(r[sizeCol], 60) || null : null, price: priceCol >= 0 ? toPrice(r[priceCol]) : null });
    if (out.length >= MAX_ROWS) break;
  }
  return out;
}

/** CSV / TSV / semicolon text, with "quoted, cells". */
export function parseDelimited(text: string): unknown[][] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).slice(0, MAX_ROWS + 20);
  const first = lines.find((l) => l.trim()) ?? '';
  const sep = ['\t', ';', ','].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  return lines.map((line) => {
    const cells: string[] = [];
    let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"' && cur === '') q = true;
      else if (ch === sep) { cells.push(cur); cur = ''; }
      else cur += ch;
    }
    cells.push(cur);
    return cells;
  });
}

/** The files inside a zip (only the ones asked for), using the zip's central directory. */
function unzip(buf: Buffer, wanted: (name: string) => boolean): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66_000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), raw = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    p += 46 + nl + xl + cl;
    if (!wanted(name) || raw > 40_000_000) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    out.set(name, method === 0 ? Buffer.from(data) : inflateRawSync(data, { maxOutputLength: 40_000_000 }));
  }
  return out;
}

const xmlText = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** First sheet of an .xlsx as rows of cells. */
export function parseXlsx(buf: Buffer): unknown[][] {
  const files = unzip(buf, (n) => n === 'xl/sharedStrings.xml' || n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const shared = [...(files.get('xl/sharedStrings.xml')?.toString('utf8') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xmlText(m[1]));
  // The first sheet in the workbook's order (not always sheet1.xml).
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wb = files.get('xl/workbook.xml')?.toString('utf8') ?? '';
  const rid = /<sheet\b[^>]*r:id="([^"]+)"/.exec(wb)?.[1];
  const rels = files.get('xl/_rels/workbook.xml.rels')?.toString('utf8') ?? '';
  const target = rid ? new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*Target="([^"]+)"`).exec(rels)?.[1] ?? new RegExp(`<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${rid}"`).exec(rels)?.[1] : undefined;
  if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
  const sheet = (files.get(sheetPath) ?? [...files.entries()].find(([k]) => k.startsWith('xl/worksheets/'))?.[1])?.toString('utf8');
  if (!sheet) throw new Error('no sheet');
  const col = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const rows: unknown[][] = [];
  for (const rm of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: unknown[] = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], inner = cm[2] ?? '';
      const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
      const t = /\bt="([^"]+)"/.exec(attrs)?.[1];
      const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      let val: unknown = '';
      if (t === 's' && v != null) val = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') val = xmlText(/<is>([\s\S]*?)<\/is>/.exec(inner)?.[1] ?? '');
      else if (t === 'str') val = xmlText(v ?? '');
      else if (v != null) val = Number.isFinite(Number(v)) ? Number(v) : xmlText(v);
      row[ref ? col(ref) : row.length] = val;
    }
    rows.push(Array.from(row, (c) => c ?? ''));
    if (rows.length > MAX_ROWS + 20) break;
  }
  return rows;
}
