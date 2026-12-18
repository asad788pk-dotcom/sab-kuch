/**
 * The pharmacy bill (quotation) sums, in one place for the partner panel and the API, so the total the
 * pharmacist sees is the total the customer gets.
 * - a removed line (action "rejected") is not on the bill at all;
 * - a "not available" line stays on the bill for the customer to see, but costs nothing;
 * - every other line costs quantity x price per unit.
 */
export interface RxBillLine {
  action?: 'confirmed' | 'edited' | 'rejected' | 'added' | 'pending';
  quantity: number;
  unit_price: number;
  is_available?: boolean;
}

export const rxRound2 = (n: number) => Math.round(n * 100) / 100;

/** What one line adds to the bill. */
export function rxLineTotal(l: RxBillLine): number {
  if (l.action === 'rejected' || l.action === 'pending' || l.is_available === false) return 0;
  return rxRound2(Math.max(0, Number(l.quantity) || 0) * Math.max(0, Number(l.unit_price) || 0));
}

export interface RxBill { subtotal: number; given: number; notGiven: number; removed: number }

export function rxBill(lines: RxBillLine[]): RxBill {
  let subtotal = 0, given = 0, notGiven = 0, removed = 0;
  for (const l of lines) {
    if (l.action === 'rejected') { removed++; continue; }
    if (l.action === 'pending') continue;
    if (l.is_available === false) { notGiven++; continue; }
    given++;
    subtotal += rxLineTotal(l);
  }
  return { subtotal: rxRound2(subtotal), given, notGiven, removed };
}

/** Most a pharmacy may take off a bill, in percent. */
export const RX_DISCOUNT_MAX_PCT = 50;

/**
 * The pharmacy's discount on the medicines, in whole rupees (cash can't carry paisa), rounded down so the
 * customer never sees more off than the percent says: Rs 1,234 at 10% -> Rs 123.
 */
export function rxDiscount(subtotal: number, pct: number): number {
  const p = Math.min(RX_DISCOUNT_MAX_PCT, Math.max(0, Number(pct) || 0));
  return Math.floor(Math.max(0, Number(subtotal) || 0) * p / 100 + 1e-9);
}

/** Words of a medicine name, lower case, without strength numbers or units: "Risek 20mg Cap" -> ["risek", "cap"]. */
const words = (s: string) => s.toLowerCase().replace(/[^a-z؀-ۿ]+/g, ' ').split(' ').filter((w) => w.length >= 3 && !/^(mg|ml|tab|tabs|tablet|tablets|cap|caps|capsule|capsules|syp|syrup|inj|injection|drops|cream|gel)$/.test(w));

/**
 * Is a name the pharmacist typed another medicine than the one the customer asked for? Used to mark a
 * line "Substitute" by itself when the pharmacist writes a new name. Same brand with another strength
 * or form ("Panadol" -> "Panadol Extra") is not a substitute; an empty name is not decided yet.
 */
export function rxIsOtherMedicine(asked: (string | null | undefined)[], typed: string): boolean {
  const t = words(typed);
  if (!t.length) return false;
  const a = asked.flatMap((x) => (x ? words(x) : []));
  if (!a.length) return false;
  return !t.some((w) => a.includes(w));
}
