# SAB KUCH — Design (Figma)

Figma file (source of truth): https://www.figma.com/design/6kiitjky18aHTqhJ6UwQOD

Phase 1 (AI nuskha delivery, Multan). The PNGs below are preview exports of the Figma frames.
When a screen changes in Figma, re-export it here with the same file name.

## Design system (Figma page "Design System")

- **Colour variables:** brand `#E8461E` (primary), ink `#1E1B33` (rider/panel headers), success `#0F8A5F`,
  warning `#B7791F`, danger `#D92D20`, info `#2563EB`, plus text / surface / border tokens.
- **Spacing:** 4-pt grid (`space/4` … `space/32`). **Radius:** sm 8, md 12, lg 16, pill.
- **Type:** Inter — Display/Timer 32, H1 24, H2 20, H3 16, Body 14, Small 12, Button 15.
- **Components:** Button (Primary, Secondary, Success, Danger, Ghost × Default/Disabled), Status Chip,
  Timer Bar (Normal / Urgent / Waiting), Input Field (Default / Focus / Error / Remembered price),
  OTP Digit, Timeline Step, Trust Banner, Qty Stepper, 21 icons.

### Rules the screens follow

| Hifazat (security) | Hifazat (safety) | Aasaani (usability) |
|---|---|---|
| Customer number hidden from pharmacy and rider; calls go through the app | AI only helps; pharmacist confirms every medicine (AI % chip) | Timer bar at every step; red under 1 minute |
| Delivery OTP 4 digits, lock + support alert after 5 wrong tries | Warning banner when the customer typed the list themselves | One primary button per screen, 48 px touch targets |
| "SAB KUCH never asks for the code on phone/SMS" on every OTP screen | Sealed pack: rider never opens, customer checks before giving code | Status = text + colour, never colour alone |
| Prescription photos encrypted, auto-deleted after 30 days | Expiry check is part of the pharmacy pack checklist | Short Roman Urdu, big numbers, popup + sound on the panel |

## Customer app

| | | | |
|---|---|---|---|
| ![C1](screens/C1-home.png) **C1** Home — 3 ways to order | ![C2](screens/C2-nuskha-upload.png) **C2** Nuskha upload | ![C3](screens/C3-pharmacy-intezar-timer.png) **C3** Waiting for pharmacy (1 min each) | ![C4](screens/C4-bill-edit.png) **C4** Bill check + edit |
| ![C5](screens/C5-chat.png) **C5** Chat (text + voice) | ![C6](screens/C6-order-tracking.png) **C6** Tracking + timer | ![C7](screens/C7-delivery-code.png) **C7** Delivery code | |

## Pharmacy panel

| | |
|---|---|
| ![P1](screens/P1-naya-nuskha-popup.png) **P1** New nuskha popup (accept 3:00) | ![P2](screens/P2-qeemat-lagana.png) **P2** Pricing: price memory, AI %, chat, 10 min timer |
| ![P3](screens/P3-order-popup.png) **P3** Order popup (accept 3:00) | ![P4](screens/P4-pack-timer.png) **P4** Pack timer + rider handover |

## Rider app

R1 offer (accept timer), R2 pickup checklist, R3 to customer, R4 OTP keypad, R5 delivered —
designed in Figma (page "Mobile Apps"); PNG exports will be added on the next export.
