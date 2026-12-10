# Prescription OCR with pharmacist verification

Code: `apps/api/src/modules/prescriptions/` (`gemini-ocr.service.ts`, `prescriptions.service.ts`, `prescriptions.controller.ts`).

```
Customer app                API                         BullMQ "ocr" worker               Pharmacy panel
 photos (1-5) ──POST──▶ store privately, row=uploaded ──▶ Gemini Vision (JSON schema) 
                                                        zod validate, normalise, flag
                                                        ocr_done / ocr_failed
                         ◀── rx.status ──────────────── broadcast to pharmacies ≤3 km ──▶ rx.new_request
                                                                                         image + AI draft side by side
                                                                                         each line: confirm / edit / reject / add
                                                                                         map to catalog (pg_trgm suggestions)
                         ◀── rx.quotation_received ◀── POST .../quotation (pharmacist only) ◀┘
 compare quotes, accept ─▶ order created, others closed
```

## Safety rules built in
1. **AI is a draft, never a decision.** Customers see the AI list only as a preview. Nothing is priced or sold until a user who is a
   `store_staff.role = 'pharmacist'` (with `pharmacist_reg_no`) submits a quotation. The server rejects a quotation that leaves any AI line unanswered (`UNREVIEWED_LINES`).
2. **OCR failure doesn't block the order.** After 3 retries the request is still broadcast with the images; the pharmacist reads it manually.
   Only "not a prescription" stops the flow and asks the customer to retake the photo.
3. **Structured output**: `responseMimeType: application/json` + `responseSchema`, temperature 0, then validated again with zod.
4. **Prompt injection**: text inside the image is treated as document content, not instructions.
5. **Flags** shown in the pharmacist UI: `illegible`, `controlled_substance`, `old_prescription` (>180 days), `not_a_prescription`.
   A line gets `needs_review` when confidence < `OCR_MIN_CONFIDENCE` (0.6), strength is missing, or it looks controlled.
6. **Controlled drugs** (from `master_products.is_controlled`) cannot be put on a delivery quotation.
7. **Prices come from the DB**, not the client, when the line is mapped to a catalog variant.
8. **Learning loop**: every confirm/edit/reject/add is stored in `ocr_corrections`, so the admin panel can show accuracy per model
   and you can tune the prompt or switch `GEMINI_MODEL` with evidence.
9. Prescription images are medical data: private bucket, short-lived signed URLs, retention policy to agree with your legal advisor.

## Model
`GEMINI_MODEL` is an env var (default `gemini-3.8-flash`). Check the current vision-capable models at
https://ai.google.dev/gemini-api/docs/models and A/B them using `ocr_corrections` before switching.
