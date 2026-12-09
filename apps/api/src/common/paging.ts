/** ?page= from a query string: a whole number from 1 to 1000 (anything else is page 1). */
export function pageNo(v: unknown): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, 1000) : 1;
}
