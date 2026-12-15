import { BadRequestException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { Response } from 'express';
import { DatabaseService } from '../../database/database.service';
import { t as tt } from '../../common/i18n';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Today in Pakistan time, as YYYY-MM-DD. */
export function pkToday(): string {
  return new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
}

/**
 * ?from=YYYY-MM-DD&to=YYYY-MM-DD (Pakistan dates, both days included). Default: the last 7 days.
 * At most 400 days at a time, so a sheet can't be asked to read years of data in one go.
 */
export function dayRange(from?: unknown, to?: unknown, defaultDays = 7): { from: string; to: string } {
  const t = typeof to === 'string' && DAY.test(to) ? to : pkToday();
  const f = typeof from === 'string' && DAY.test(from)
    ? from
    : new Date(Date.parse(t + 'T00:00:00Z') - (defaultDays - 1) * 86400_000).toISOString().slice(0, 10);
  const days = (Date.parse(t + 'T00:00:00Z') - Date.parse(f + 'T00:00:00Z')) / 86400_000;
  if (!Number.isFinite(days) || days < 0) throw new BadRequestException(tt('The "from" date must be before the "to" date.', '"سے" کی تاریخ "تک" سے پہلے ہونی چاہیے۔'));
  if (days > 400) throw new BadRequestException(tt('At most 400 days at a time.', 'ایک دفعہ میں زیادہ سے زیادہ 400 دن۔'));
  return { from: f, to: t };
}

/** SQL for "this timestamp falls on a Pakistan date between $a and $b". */
export const pkDateBetween = (col: string, a: number, b: number) =>
  `(${col} AT TIME ZONE 'Asia/Karachi')::date BETWEEN $${a}::date AND $${b}::date`;

/**
 * A CSV cell. A cell that starts with = + - @ (or a tab / line start) is made plain text, so a name like
 * "=HYPERLINK(...)" typed into the app can't turn into a formula when the sheet is opened in Excel.
 */
function cell(v: unknown): string {
  if (v == null) return '';
  let s = v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows -> CSV text with a BOM, so Excel shows Urdu and Rs amounts correctly. */
export function toCsv(rows: Record<string, unknown>[], columns?: string[]): string {
  const cols = columns ?? (rows[0] ? Object.keys(rows[0]) : []);
  const lines = [cols.map(cell).join(',')];
  for (const r of rows) lines.push(cols.map((c) => cell(r[c])).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}

export function sendCsv(res: Response, name: string, rows: Record<string, unknown>[], columns?: string[]) {
  const safe = name.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safe}.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(toCsv(rows, columns));
}

export async function audit(db: DatabaseService, c: PoolClient | null, actor: string, action: string, entityType: string,
                            entityId: string, before: unknown, after: unknown, ip?: string) {
  await db.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, before, after, ip) VALUES ($1,$2,$3,$4,$5,$6,$7::inet)`,
    [actor, action, entityType, entityId, before ?? null, after ?? null, ip ?? null], c ?? undefined);
}

export const r2 = (n: unknown) => Math.round(Number(n ?? 0) * 100) / 100;
