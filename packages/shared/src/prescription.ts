/** Normalised output of the Gemini Vision prescription reader. */
export interface ExtractedMedicine {
  line_index: number;
  raw_text: string;              // exactly as read from the image
  brand_name: string | null;     // 'Augmentin'
  generic_name: string | null;   // 'Amoxicillin + Clavulanic acid'
  strength: string | null;       // '625mg'
  dosage_form: string | null;    // 'tablet' | 'syrup' | ...
  dose: string | null;           // '1 tab'
  frequency: string | null;      // 'BD' / '1+0+1'
  duration_days: number | null;
  quantity_suggested: number | null;
  confidence: number;            // 0..1
  is_controlled_suspected: boolean;
  needs_review: boolean;         // confidence < threshold OR controlled OR missing strength
  /** Where the line came from: AI read of a prescription / of a medicine pack, or typed by the customer. */
  source?: 'prescription' | 'pack_photo' | 'customer_typed';
  unit?: string | null;          // customer_typed: 'strip' | 'box' | 'bottle' | ...
}

export interface PrescriptionExtraction {
  is_prescription: boolean;
  doctor_name: string | null;
  clinic_name: string | null;
  patient_name: string | null;
  prescription_date: string | null; // YYYY-MM-DD
  medicines: ExtractedMedicine[];
  overall_confidence: number;
  legibility: 'clear' | 'partial' | 'illegible';
  flags: string[];               // 'illegible','controlled_substance','not_a_prescription','old_prescription','no_prescription'
  /** prescription = doctor's slip; medicine_list = typed by customer; medicine_photo = photos of packs/strips. */
  kind?: 'prescription' | 'medicine_list' | 'medicine_photo';
}

/** One pharmacist decision on an AI line when building a quotation. */
export interface VerifiedLine {
  ai_line_index: number | null;  // null => pharmacist added a line the AI missed
  action: 'confirmed' | 'edited' | 'rejected' | 'added';
  medicine_name: string;
  strength?: string | null;
  dosage_form?: string | null;
  variant_id?: string | null;    // store catalog item, if stocked
  quantity: number;
  unit_label: string;
  unit_price: number;
  is_substitute?: boolean;
  is_available?: boolean;
  note?: string;
  /** Limited-days prescriptions only: doses per day and doses in one unit; the API caps quantity with them. */
  per_day?: number | null;
  per_unit?: number | null;
}
