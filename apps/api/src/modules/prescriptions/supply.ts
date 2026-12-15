import { t as tt } from '../../common/i18n';
/**
 * "Kitne din ki dawai": the customer picks how many days of medicine they want when sending a prescription
 * (1, 3, 7, 30, 60 days, any number of days, or the full course = null). For a limited number of days
 * every medicine on the bill is capped: units <= ceil(days x per_day / per_unit).
 */
export const SUPPLY_MAX_DAYS = 365;

/** "3 din ki dawai" / "1 mahine ki dawai" / "Nuskhay ke mutabiq poori dawai". */
export function supplyLabel(days: number | null | undefined): string {
  if (!days) return tt('Full course as per prescription', 'نسخے کے مطابق پوری دوا');
  if (days % 30 === 0) return days === 30 ? tt('Medicine for 1 month', '1 مہینے کی دوا') : tt(`Medicine for ${days / 30} months`, `${days / 30} مہینے کی دوا`);
  return tt(`Medicine for ${days} days`, `${days} دن کی دوا`);
}

/** Most units of one medicine for `days` days: e.g. 2 goli a day, strip of 10, 7 days -> 2 strips. */
export function maxUnits(days: number, perDay: number, perUnit: number): number {
  // The small slack keeps 3 x 0.33 from turning into 1.0000001 -> 2.
  return Math.max(1, Math.ceil((days * perDay) / perUnit - 1e-6));
}

export interface SupplyLine {
  medicine_name: string;
  quantity: number;
  per_day?: number | null;
  per_unit?: number | null;
  is_available?: boolean;
}

export interface SupplyProblem { medicine_name: string; quantity: number; max: number | null; reason: 'dose_missing' | 'over_supply' }

/** Lines that break the cap (empty list = bill is fine). Out-of-stock lines are not billed, so they are skipped. */
export function supplyProblems(days: number, lines: SupplyLine[]): SupplyProblem[] {
  const out: SupplyProblem[] = [];
  for (const l of lines) {
    if (l.is_available === false) continue;
    const perDay = Number(l.per_day);
    const perUnit = Number(l.per_unit);
    if (!(perDay > 0) || !(perUnit >= 1)) {
      out.push({ medicine_name: l.medicine_name, quantity: l.quantity, max: null, reason: 'dose_missing' });
      continue;
    }
    const max = maxUnits(days, perDay, perUnit);
    if (l.quantity > max) out.push({ medicine_name: l.medicine_name, quantity: l.quantity, max, reason: 'over_supply' });
  }
  return out;
}

/** One clear sentence for the pharmacist naming every line that is wrong. */
export function supplyMessage(days: number, problems: SupplyProblem[]): string {
  const missing = problems.filter((p) => p.reason === 'dose_missing').map((p) => p.medicine_name);
  const over = problems.filter((p) => p.reason === 'over_supply').map((p) => `${p.medicine_name} (${p.quantity}, ${tt('limit', 'حد')} ${p.max})`);
  const parts = [];
  if (missing.length) parts.push(tt(`Enter "per day" and "per unit" for these medicines: ${missing.join(', ')}.`, `ان دواؤں کا "روزانہ کتنی" اور "ایک یونٹ میں کتنی" لکھیں: ${missing.join('، ')}۔`));
  if (over.length) parts.push(tt(`The customer asked for only ${supplyLabel(days)}; you cannot send more than that: ${over.join(', ')}.`, `کسٹمر نے صرف ${supplyLabel(days)} مانگی ہے، اس سے زیادہ نہیں بھیج سکتے: ${over.join('، ')}۔`));
  return parts.join(' ');
}
