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

/** Hard limits for an uploaded .xlsx, so one crafted file cannot use up the shared server's memory or time. */
const XLSX_MAX_ENTRIES = 2_000; // files listed in the zip
const XLSX_MAX_PART = 8_000_000; // one unpacked XML part
const XLSX_MAX_TOTAL = 16_000_000; // all unpacked parts together
const XLSX_MAX_COLS = 256; // cells further right than column IV are ignored
const XLSX_MAX_ROW_TEXT = 200_000; // one <row> of XML

type ZipEntry = { name: string; method: number; size: number; raw: number; local: number };

/** The zip's central directory: the first entry for each name only, with sane bounds. */
function zipIndex(buf: Buffer): Map<string, ZipEntry> {
  const out = new Map<string, ZipEntry>();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66_000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip');
  const count = Math.min(buf.readUInt16LE(eocd + 10), XLSX_MAX_ENTRIES);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), raw = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    p += 46 + nl + xl + cl;
    if (!out.has(name)) out.set(name, { name, method, size, raw, local });
  }
  return out;
}

/** Unpacks the named parts only, once each, within the size budget. */
function unzip(buf: Buffer, names: string[]): Map<string, Buffer> {
  const index = zipIndex(buf);
  const out = new Map<string, Buffer>();
  const usedStreams = new Set<number>();
  let total = 0;
  for (const name of new Set(names)) {
    const e = index.get(name);
    if (!e || usedStreams.has(e.local)) continue; // two names on one stored stream: a crafted file
    if (e.local + 30 > buf.length || e.raw > XLSX_MAX_PART) continue;
    const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
    if (start > buf.length) continue;
    const budget = Math.min(XLSX_MAX_PART, XLSX_MAX_TOTAL - total);
    if (budget <= 0) break;
    const data = buf.subarray(start, start + e.size);
    let part: Buffer;
    if (e.method === 0) part = Buffer.from(data.subarray(0, budget));
    else if (e.method === 8) {
      try { part = inflateRawSync(data, { maxOutputLength: budget }); } catch { continue; } // larger than allowed, or broken
    } else continue;
    usedStreams.add(e.local);
    total += part.length;
    out.set(name, part);
  }
  return out;
}

const xmlText = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Each <tag ...>inner</tag> in order, found with indexOf (linear time even when a closing tag is missing). */
function* elements(xml: string, tag: string, maxInner = Infinity): Generator<{ attrs: string; inner: string }> {
  const open = '<' + tag, close = '</' + tag + '>';
  let i = 0;
  for (;;) {
    const s = xml.indexOf(open, i);
    if (s < 0) return;
    const next = xml[s + open.length];
    if (next !== '>' && next !== ' ' && next !== '/' && next !== '\t' && next !== '\n' && next !== '\r') { i = s + open.length; continue; }
    const gt = xml.indexOf('>', s);
    if (gt < 0) return;
    const attrs = xml.slice(s + open.length, gt);
    if (attrs.endsWith('/')) { yield { attrs: attrs.slice(0, -1), inner: '' }; i = gt + 1; continue; }
    const e = xml.indexOf(close, gt + 1);
    if (e < 0) return;
    if (e - gt - 1 <= maxInner) yield { attrs, inner: xml.slice(gt + 1, e) };
    i = e + close.length;
  }
}

const attr = (attrs: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1];

/** First sheet of an .xlsx as rows of cells. */
export function parseXlsx(buf: Buffer): unknown[][] {
  const meta = unzip(buf, ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels']);
  // The first sheet in the workbook's order (not always sheet1.xml).
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wb = meta.get('xl/workbook.xml')?.toString('utf8') ?? '';
  const firstSheet = elements(wb, 'sheet').next().value;
  const rid = firstSheet ? attr(firstSheet.attrs, 'r:id') : undefined;
  const rels = meta.get('xl/_rels/workbook.xml.rels')?.toString('utf8') ?? '';
  let target: string | undefined;
  if (rid) for (const r of elements(rels, 'Relationship')) if (attr(r.attrs, 'Id') === rid) { target = attr(r.attrs, 'Target'); break; }
  if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
  if (!/^xl\/worksheets\/[\w.-]+\.xml$/.test(sheetPath)) sheetPath = 'xl/worksheets/sheet1.xml';
  const index = zipIndex(buf);
  if (!index.has(sheetPath)) sheetPath = [...index.keys()].find((k) => /^xl\/worksheets\/[\w.-]+\.xml$/.test(k)) ?? sheetPath;
  const files = unzip(buf, [sheetPath, 'xl/sharedStrings.xml']);
  const sheet = files.get(sheetPath)?.toString('utf8');
  if (!sheet) throw new Error('no sheet');
  const sharedXml = files.get('xl/sharedStrings.xml')?.toString('utf8') ?? '';
  const shared: string[] = [];
  for (const si of elements(sharedXml, 'si')) shared.push(xmlText(si.inner));
  /** "AB12" -> 27; null for a reference past column IV. */
  const col = (letters: string) => {
    const n = [...letters].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    return n < XLSX_MAX_COLS ? n : null;
  };
  const rows: unknown[][] = [];
  for (const rm of elements(sheet, 'row', XLSX_MAX_ROW_TEXT)) {
    const row: unknown[] = [];
    for (const cm of elements(rm.inner, 'c')) {
      const attrs = cm.attrs, inner = cm.inner;
      const ref = /^([A-Z]{1,3})\d+$/.exec(attr(attrs, 'r') ?? '')?.[1];
      const at = ref ? col(ref) : row.length;
      if (at === null || at >= XLSX_MAX_COLS) continue;
      const t = attr(attrs, 't');
      const v = elements(inner, 'v').next().value?.inner;
      let val: unknown = '';
      if (t === 's' && v != null) val = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') val = xmlText(elements(inner, 'is').next().value?.inner ?? '');
      else if (t === 'str') val = xmlText(v ?? '');
      else if (v != null) val = Number.isFinite(Number(v)) ? Number(v) : xmlText(v);
      row[at] = val;
    }
    rows.push(Array.from(row, (c) => c ?? ''));
    if (rows.length > MAX_ROWS + 20) break;
  }
  return rows;
}
