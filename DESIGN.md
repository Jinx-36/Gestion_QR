# DESIGN.md — Visual System & UI Guidelines

> **MANDATORY SKILL ACTIVATION:** Before creating or styling any screen or component, invoke **`frontend-design`** and **`ui-taste`**, and strictly adhere to the tokens and rules below.

---

## 1. Aesthetic Direction: Warm Editorial Utility

PassCheck is a **precision operational tool** used by event organizers before and during live events. The aesthetic is inspired by Swiss editorial grids and warm print stationery rather than cold enterprise dashboards:
- **Warm paper surfaces** — an off-white canvas and pure-white cards laid out like a well-set programme.
- **Crisp 1px hairlines** instead of heavy drop shadows, with a restrained Bordeaux accent used like an ink stamp.
- **Deliberate whitespace** and a clear typographic hierarchy so numbers, dates, and statuses can be read in under 1 second.
- **Zero generic AI clichés:** no purple/indigo gradients, no glassmorphism, no floating blobs, no decorative shadows, no emoji.

---

## 2. Color System (Albâtre / Charbon chaud / Bordeaux-Grenat)

Use Tailwind CSS classes mapped to this strict palette. The custom tokens below are declared in `src/index.css` via `@theme`.

| Role | Color Name | Hex | Tailwind Token | Usage |
|---|---|---|---|---|
| **App Background** | Albâtre | `#FAF8F5` | `bg-canvas` | Main page canvas |
| **Card / Panel Surface** | Pure White | `#FFFFFF` | `bg-white` | Forms, tables, stat cards, dialogs |
| **Subtle Surface** | Sable clair | `#F3EFEA` | `bg-surface` | Table headers, secondary badges, hover rows, login side panel |
| **Primary Border** | Hairline chaude | `#E7E2DA` | `border-line` | Card outlines, dividers, table rules |
| **Input Border** | Greige | `#D6D3D1` | `border-stone-300` | Text inputs, selects, secondary buttons |
| **Primary Text** | Charbon chaud | `#1C1917` | `text-ink` | Headings, primary values, strong labels |
| **Secondary Text** | Écorce | `#57534E` | `text-muted` | Subtitles, metadata, helper text |
| **Primary Button** | Charbon chaud | `#1C1917` | `bg-ink` (`hover:bg-stone-800`) | Primary CTA buttons |
| **Accent** | Bordeaux-Grenat | `#881337` | `text-accent` / `bg-accent` / `ring-accent` | Active nav, focus rings, links, brand icons, micro labels, progress bars |
| **Accent Hover** | Grenat profond | `#9F1239` | `bg-accent-hover` | Hover state for solid accent controls |
| **Accent Tint** | Rose Albâtre | `#FFF1F2` | `bg-accent-soft` | Selected rows, soft accent badges |
| **Accent Tint Strong** | Rose pâle | `#FFE4E6` | `bg-accent-soft-strong` | Active badge background, selected chips |
| **Status: Valid / OK** | Signal Emerald | `#059669` | `bg-emerald-600` / `text-emerald-700` | Valid ticket scan, active status |
| **Status: Already Used** | Signal Crimson | `#DC2626` | `bg-red-600` / `text-red-700` | Duplicate scan alert, destructive actions |
| **Status: Invalid / Wrong Event** | Signal Amber | `#D97706` | `bg-amber-500` / `text-amber-700` | Unknown QR code or wrong event warning |

**Discipline:** Bordeaux-Grenat is the only saturated brand colour. Never use it for large fills on the admin screens; keep it to icons, active indicators, focus rings, small rules, and micro labels. Status colours stay semantic and must not be replaced by the accent.

---

## 3. Typography

- **Primary Sans-Serif:** `Inter` (loaded via Google Fonts in `index.html`, fallback `system-ui, sans-serif`).
- **Monospace (Data & Codes):** `JetBrains Mono` (fallback `ui-monospace, monospace`) — **mandatory** for:
  - Ticket numbers (e.g., `EVT-0042`)
  - Live attendance counters & percentages (`tabular-nums`)
  - Scan timestamps (`19:42:08`)
- **Scale & Weight Discipline:**
  - Page title: `text-2xl font-semibold tracking-tight text-ink`
  - Section title: `text-base font-semibold text-ink`
  - Table header / Micro label: `text-xs font-medium uppercase tracking-wider text-stone-500`
  - Body text: `text-sm text-stone-700` or `text-muted`
  - KPI stat number: `text-3xl font-semibold font-mono tabular-nums text-ink`

---

## 4. Iconography Rules (Strict)

- **Library:** `lucide-react` ONLY.
- **Stroke width:** `1.75` (clean and legible at small sizes).
- **Standard sizes:** `w-4 h-4` inside buttons/badges, `w-5 h-5` in navigation, `w-12 h-12` in scanner result overlays.
- **STRICT PROHIBITION:** **Zero emojis** anywhere in the application UI, placeholders, toast messages, or PDF exports.

---

## 5. Layout & Component Rules

### Admin Interface (Desktop-First, Responsive)
- Clean top navigation bar (`h-14`, `bg-white`, `border-b border-line`) with app wordmark on the left, concise navigation links, and user role badge + logout button on the right.
- Max container width: `max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8`.
- Cards: `bg-white border border-line rounded-lg` (no `shadow-lg`, maximum `shadow-xs` only on popovers/modals).
- Inputs: `h-10 rounded-md border border-stone-300 bg-white px-3 text-sm text-ink placeholder:text-stone-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20`.
- Buttons: Crisp `rounded-md text-sm font-medium h-10 px-4 inline-flex items-center gap-2 transition-colors`.
  - Primary: `bg-ink text-white hover:bg-stone-800`.
  - Secondary: `border border-stone-300 bg-white text-stone-700 hover:bg-surface`.
- Active nav indicator: a 2px `border-accent` underline plus `text-ink`; inactive links use `text-muted hover:text-ink`.
- Focus: a single global `2px solid #881337` outline plus `ring-accent` on interactive components.

### VIP / Standard Category Language
- **Standard is the neutral default.** Chip: `border-line bg-surface text-muted` with the `Ticket` icon.
- **VIP is the only category allowed to use Bordeaux as an identifier.** Chip: `border-accent/25 bg-accent-soft text-accent` with a `Crown` icon and the uppercase label `VIP`.
- Never tint a full card, row or table cell Bordeaux for a category; only the badge, the `VIP` micro label and the category word itself carry the accent.
- Price pairs (dashboard rows, event header, generation panel): a `text-[11px] font-medium uppercase tracking-wider` micro label (`Standard` in `text-stone-500`, `VIP` in `text-accent`) followed by the amount in `font-mono tabular-nums`, separated by a 1px `bg-line` rule. `formatAriary` renders `0` as `Gratuit`.
- Stats are a warm **ledger**, not six floating cards: a 6-cell KPI strip (created, scanned, not scanned, attendance rate, paid, unpaid) above two compact tables (`Présence par catégorie`, `Paiement et recettes`). Standard/VIP/Total rows are hairline-separated; the `Total` row uses `bg-canvas border-t border-line font-semibold`, and the collected-total amount is the only `text-accent` number.
- All counts and money use `tabular-nums` so columns stay aligned as values change live.

### Payment Language (Phase 14)
- Payment is **orthogonal** to the scan lifecycle: a paid ticket can be valid or used, and scanning never changes payment.
- `Payé` badge: `border-emerald-200 bg-emerald-50 text-emerald-700` with `BadgeCheck`, followed by `paid_at` in `font-mono text-[11px] tabular-nums text-stone-500` (date + time). Emerald `#059669` is the confirmed-money colour.
- `Non payé` badge: `border-amber-200 bg-amber-50 text-amber-700` with `Clock3`. Amber means money still expected; it is never red (nothing is broken) and never Bordeaux (reserved for VIP).
- Cancelled tickets keep their scan badge but their payment toggle is disabled with an explaining `title`; bulk actions silently exclude them and the selection bar states how many are ignored.
- Payment confirmations use `ConfirmDialog` with `tone="neutral"` (`bg-ink` confirm button, accent-soft icon tile), so a reversible payment change never looks like a destructive red action.
- Owner rows expose counters in the same ledger style (`X payés / Y`, `Z scannés / Y`, plus cancelled when non-zero) and a disclosure button (`aria-expanded` + `aria-controls`) revealing the owner's tickets with their ticket number, category, scan badge and payment badge.

### Controller Scanner Interface (Mobile-First, High-Speed)
- Built for one-handed smartphone operation at a busy venue entrance.
- Large touch targets (`min-h-[48px]`).
- Compact header with event switcher and logout button.
- Camera viewfinder centered with a crisp white corner-bracket target frame on a warm-black (`bg-ink`) backdrop.
- **Full-Screen High-Contrast Scan Result Overlay** (unmistakable in daylight or dim venues, auto-dismisses after 2 seconds or on tap):
  - **Valid (`valid`):** Full Emerald `#059669` banner/overlay, white `CheckCircle2` icon, `"ENTREE VALIDE"`, ticket number in large monospace.
  - **Already Used (`already_used`):** Full Crimson `#DC2626` banner/overlay, white `XCircle` icon, `"DEJA UTILISE"`, displays exact first scan time (`"Scanne a HH:MM:SS"`).
  - **Invalid / Wrong Event (`invalid` / `wrong_event`):** Full Amber `#D97706` banner/overlay, white `AlertTriangle` icon, clear French reason (`"BILLET INVALIDE"` or `"MAUVAIS EVENEMENT"`).
  - **Category cue:** every ticket-bearing result also shows `BILLET STANDARD` or `BILLET VIP`. On the coloured overlay, Standard is an outlined white chip and VIP flips to a solid white chip with a Bordeaux `Crown` and Bordeaux text, so an operator recognises a VIP admission instantly. The same chips appear in the recent-scan history.

---

## 6. Printable A4 PDF Ticket Design Rules

The sheet is built with **`jspdf` + `qrcode` only** — never `html2canvas`, and never a DOM screenshot. Every element is drawn as vector geometry or an embedded high-resolution bitmap.

- **Page format:** A4 Portrait (`210mm x 297mm`), minimal `5mm` printer-safe margin. Two columns, `3 / 4 / 5` rows for `6 / 8 / 10` tickets per page.
- **The banner dictates the ticket shape.** Each cell's width/height is computed from the imported banner's exact `naturalWidth / naturalHeight` ratio: the largest 2-column grid that fits the printable area, centred symmetrically. The banner is drawn full-bleed at that same ratio, so it is never stretched, never cropped (`cover` is forbidden) and never letterboxed — no white or beige band appears inside a ticket.
- **Ticket anatomy (same reading order at every density):**
  - Full-bleed event banner as the only background. No title, date, venue or logo text is printed over it.
  - **QR code:** sharp bitmap in a pure-white square, anchored `2.5mm` from the top-right corner. The white square itself is the quiet zone; the PNG is generated with `margin: 0`. On narrow cells the QR shrinks to fit instead of overflowing.
  - **Ticket number:** `#0001` in monospace, bottom-left, on a small white rounded cartouche so it stays readable over any artwork.
  - **Cut guides:** a single dashed warm-grey grid (`#A8A29E`, `0.2mm`, `1.6mm` dashes) drawn exactly on the real ticket boundaries. Shared edges are drawn once.
- **No banner:** the sheet falls back to the full 5 mm grid filled with Albâtre `#FAF8F5`, keeping the QR and number placement identical.
- **Resolution:** the banner is decoded at its natural size and redrawn at ~300 DPI for the final cell width, then embedded losslessly as PNG.
- **Image loading:** CORS-safe `fetch` -> blob -> `Image`, with a direct `Image` retry. If both fail, the Albâtre fallback keeps the export working. A broken visual must never block the export.
- **One file per category:** Standard and VIP tickets are exported separately (`billets-<slug>-standard-8-par-page.pdf`, `billets-<slug>-vip-10-par-page.pdf`) so each batch can be printed or handed over on its own.
- **Print safety:** all colours are warm neutrals plus Bordeaux; text remains black/ink on white for legibility on office printers.
