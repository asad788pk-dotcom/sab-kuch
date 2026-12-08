/* Sample data for demo mode (NEXT_PUBLIC_DEMO=true). Nothing here talks to a server. */
import type { PrescriptionExtraction } from '@sab/shared';
import type { CatalogSuggestion, InboxRow, QuoteInput, RxDetail } from './rx';

export const DEMO_SESSION = { accessToken: 'demo', storeId: 'store-ali', isPharmacist: true, phone: '+923001234567' };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const inMin = (m: number) => new Date(Date.now() + m * 60_000).toISOString();
const loaded = Date.now();

function rxImage(lines: string[], doctor: string) {
  const body = lines
    .map((l, i) => `<text x="40" y="${200 + i * 58}" font-size="30" fill="#24335f" font-family="Segoe Script,Comic Sans MS,cursive" transform="rotate(${(i % 2 ? -1 : 1) * 1.2} 40 ${200 + i * 58})">${l}</text>`)
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="780" viewBox="0 0 600 780"><rect width="600" height="780" fill="#fffdf4"/><rect x="0" y="0" width="600" height="96" fill="#e9f1fb"/><text x="40" y="52" font-size="28" font-weight="700" fill="#1d3b70" font-family="Georgia,serif">${doctor}</text><text x="40" y="80" font-size="16" fill="#1d3b70" font-family="Georgia,serif">MBBS, FCPS · Nishtar Road, Multan</text><text x="40" y="150" font-size="44" fill="#24335f" font-family="Georgia,serif" font-style="italic">Rx</text>${body}<path d="M380 700 q30 -40 60 0 t60 -10" stroke="#24335f" stroke-width="3" fill="none"/></svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

const med = (i: number, brand: string | null, generic: string | null, strength: string | null, form: string, dose: string, freq: string, days: number | null, qty: number | null, conf: number, raw: string, controlled = false) => ({
  line_index: i, raw_text: raw, brand_name: brand, generic_name: generic, strength, dosage_form: form, dose, frequency: freq,
  duration_days: days, quantity_suggested: qty, confidence: conf, is_controlled_suspected: controlled, needs_review: conf < 0.8 || controlled,
});

const extraction = (doctor: string, meds: ReturnType<typeof med>[], legibility: 'clear' | 'partial' | 'illegible', flags: string[] = []): PrescriptionExtraction => ({
  is_prescription: true, doctor_name: doctor, clinic_name: null, patient_name: null, prescription_date: null,
  medicines: meds, overall_confidence: meds.reduce((a, m) => a + m.confidence, 0) / Math.max(1, meds.length), legibility, flags,
});

const sug = (id: string, name: string, label: string, price: number, stock: number, score = 0.9): CatalogSuggestion => ({ variant_id: id, name, label, price, stock_quantity: stock, score });

interface DemoRx { detail: RxDetail; quoted: string | null; declined: boolean; appearsAfterSec: number; created: number }

const db: DemoRx[] = [
  {
    appearsAfterSec: 0, created: 2, quoted: null, declined: false,
    detail: {
      id: 'RX-1042', status: 'broadcasted', expires_at: inMin(26), distance_m: 1800, ai_flags: [], customer_note: 'Ammi ke liye hai, jaldi chahiye',
      image_urls: [rxImage(['Augmentin 625   1 x 2   x 5d', 'Panadol 500   SOS', 'Risek 20   1 OD  a/c'], 'Dr. Imran Qureshi')],
      ai_extracted_data: extraction('Dr. Imran Qureshi', [
        med(0, 'Augmentin', 'Amoxicillin + Clavulanic acid', '625mg', 'tablet', '1 goli', 'din mein 2 dafa', 5, 10, 0.96, 'Augmentin 625 1x2 x5d'),
        med(1, 'Panadol', 'Paracetamol', '500mg', 'tablet', '1 goli', 'bukhar ho to', null, 10, 0.98, 'Panadol 500 SOS'),
        med(2, 'Risek', 'Omeprazole', '20mg', 'capsule', '1 capsule', 'nashtay se pehle', 14, 14, 0.71, 'Risek 20 1 OD a/c'),
      ], 'partial'),
      suggestions: {
        '0': [sug('v-aug', 'Augmentin 625mg', 'goli', 62, 140)],
        '1': [sug('v-pan', 'Panadol 500mg', 'goli', 3.5, 900)],
        '2': [sug('v-risek', 'Risek 20mg', 'capsule', 47.2, 0, 0.82), sug('v-omep', 'Omeprazole 20mg (Getz)', 'capsule', 36.5, 220, 0.64)],
      },
    },
  },
  {
    appearsAfterSec: 0, created: 7, quoted: null, declined: false,
    detail: {
      id: 'RX-1041', status: 'broadcasted', expires_at: inMin(19), distance_m: 2600, ai_flags: [], customer_note: null,
      image_urls: [rxImage(['Glucophage 500   1 + 0 + 1', 'Concor 5   1 OD', 'Lipiget 10   0 + 0 + 1'], 'Dr. Sana Malik')],
      ai_extracted_data: extraction('Dr. Sana Malik', [
        med(0, 'Glucophage', 'Metformin', '500mg', 'tablet', '1 goli', 'subah sham', 30, 60, 0.94, 'Glucophage 500 1+0+1'),
        med(1, 'Concor', 'Bisoprolol', '5mg', 'tablet', '1 goli', 'roz 1 dafa', 30, 30, 0.9, 'Concor 5 1 OD'),
        med(2, 'Lipiget', 'Atorvastatin', '10mg', 'tablet', '1 goli', 'raat ko', 30, 30, 0.88, 'Lipiget 10 0+0+1'),
      ], 'clear'),
      suggestions: {
        '0': [sug('v-glu', 'Glucophage 500mg', 'goli', 6.2, 600)],
        '1': [sug('v-con', 'Concor 5mg', 'goli', 19.8, 300)],
        '2': [sug('v-lip', 'Lipiget 10mg', 'goli', 24, 180)],
      },
    },
  },
  {
    appearsAfterSec: 0, created: 12, quoted: null, declined: false,
    detail: {
      id: 'RX-1039', status: 'ocr_failed', expires_at: inMin(14), distance_m: 900, ai_flags: ['illegible'], customer_note: 'Photo thori dhundli hai, maaf kijiye',
      image_urls: [rxImage(['Cap. Amoxil 500   1 x 3', 'Syp. Brufen   5ml  x 3', '.....'], 'Dr. A. Rehman')],
      ai_extracted_data: null,
      suggestions: {},
    },
  },
  {
    appearsAfterSec: 25, created: 0, quoted: null, declined: false,
    detail: {
      id: 'RX-1043', status: 'broadcasted', expires_at: inMin(30), distance_m: 1200, ai_flags: ['controlled_substance'], customer_note: null,
      image_urls: [rxImage(['Xanax 0.5   HS', 'Inderal 10   1 x 2'], 'Dr. Farhan Ali')],
      ai_extracted_data: extraction('Dr. Farhan Ali', [
        med(0, 'Xanax', 'Alprazolam', '0.5mg', 'tablet', '1 goli', 'raat ko', 14, 14, 0.93, 'Xanax 0.5 HS', true),
        med(1, 'Inderal', 'Propranolol', '10mg', 'tablet', '1 goli', 'din mein 2 dafa', 14, 28, 0.91, 'Inderal 10 1x2'),
      ], 'clear', ['controlled_substance']),
      suggestions: { '1': [sug('v-ind', 'Inderal 10mg', 'goli', 4.1, 250)] },
    },
  },
];

const visible = () => {
  const s = (Date.now() - loaded) / 1000;
  return db.filter((r) => !r.declined && s >= r.appearsAfterSec);
};

export async function inbox(): Promise<InboxRow[]> {
  await wait(250);
  return visible()
    .map((r) => ({
      id: r.detail.id,
      status: r.quoted ? 'quoted' : r.detail.status,
      ai_flags: r.detail.ai_flags,
      ai_overall_confidence: r.detail.ai_extracted_data?.overall_confidence ?? null,
      expires_at: r.detail.expires_at,
      distance_m: r.detail.distance_m,
      seen_at: null,
      my_quotation_id: r.quoted,
      my_quotation_status: r.quoted ? 'sent' : null,
      ai_line_count: r.detail.ai_extracted_data?.medicines.length ?? 0,
      accepted_at: new Date(loaded).toISOString(),
      accept_by: new Date(loaded + 180_000).toISOString(),
      quote_by: new Date(loaded + 30 * 60_000).toISOString(),
    }))
    .sort((a, b) => (a.my_quotation_id ? 1 : 0) - (b.my_quotation_id ? 1 : 0));
}

export async function view(id: string): Promise<RxDetail> {
  await wait(300);
  const r = db.find((x) => x.detail.id === id);
  if (!r) throw new Error('Nuskha nahi mila');
  return r.detail;
}

export async function quote(id: string, q: QuoteInput) {
  await wait(700);
  const r = db.find((x) => x.detail.id === id)!;
  const aiCount = r.detail.ai_extracted_data?.medicines.length ?? 0;
  const answered = new Set(q.lines.filter((l) => l.ai_line_index !== null).map((l) => l.ai_line_index));
  if (answered.size < aiCount) throw new Error('Har AI line par faisla zaroori hai');
  r.quoted = 'Q-' + id.slice(3);
  const total = q.lines.filter((l) => l.action !== 'rejected' && l.is_available !== false).reduce((a, l) => a + l.quantity * l.unit_price, 0);
  return { quotationId: r.quoted, total: total + 100 };
}

export async function decline(id: string) {
  await wait(300);
  db.find((x) => x.detail.id === id)!.declined = true;
  return { ok: true as const };
}
