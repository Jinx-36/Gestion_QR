# TASKS.md — Step-by-Step Implementation Plan & Work Log

> **AGENT RULE:** Work on **ONE Phase at a time**. Never start the next Phase until the user validates the current one. Before checking off any item (`[x]`), run `npx tsc --noEmit` and `npm run build` and verify both pass with zero errors. Always append an entry to the `## Work Log` at the bottom of this file.

---

## Phase 1: Project Initialization & Base Setup
- [x] Verify Vite + React + TypeScript project setup with `npm`
- [x] Install required dependencies (`@supabase/supabase-js`, `react-router-dom`, `lucide-react`, `jspdf`, `qrcode`, `@types/qrcode`, `html5-qrcode`) and configure Tailwind CSS
- [x] Configure `index.html` (`lang="fr"`, page title `PassCheck`, Google Fonts `Inter` and `JetBrains Mono`)
- [x] Create `.env.example` with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`
- [x] Create `src/lib/supabase.ts` with clear error handling if env vars are missing
- [x] Create `src/types/database.ts` with TypeScript interfaces for `Profile`, `EventRecord`, `TicketRecord`, `TicketsPerPage` (`6 | 8 | 10`), and `ScanResult`
- [x] Run `npx tsc --noEmit` and `npm run build` and log completion

## Phase 2: Supabase Database Schema, RLS & Atomic RPC
- [x] Create `supabase/schema.sql` containing:
  - [x] Tables `profiles`, `events`, `tickets` with constraints and indexes
  - [x] Trigger or helper notes for creating organizer profiles (`admin` / `controller`)
  - [x] Helper function `public.is_admin()` and strict RLS policies on all 3 tables
  - [x] Storage bucket `event-assets` and storage policies (public read, admin write/delete)
  - [x] Atomic RPC function `public.scan_ticket(p_qr_token uuid, p_event_id uuid)`
- [x] Add concise setup instructions in comments at the top of `supabase/schema.sql` for running in the Supabase SQL Editor
- [x] Run `npx tsc --noEmit` and `npm run build` and log completion

## Phase 3: Authentication & Role-Based Routing
*(Invoke `frontend-design` and `ui-taste` skills before building UI)*
- [x] Create `src/context/AuthContext.tsx` (session listener, profile/role lookup, `signIn`, `signOut`, loading state)
- [x] Create `src/components/auth/ProtectedRoute.tsx` (redirects unauthenticated users to `/login`, enforces allowed role)
- [x] Build `src/pages/LoginPage.tsx` (minimalist utilitarian design in French, email + password only, clear error messages, zero emojis)
- [x] Build `src/components/layout/AdminLayout.tsx` (desktop-first header, navigation, role badge, logout)
- [x] Build `src/components/layout/ControllerLayout.tsx` (mobile-first header, role badge, logout)
- [x] Configure `src/App.tsx` with routes (`/login`, `/admin`, `/admin/events/:id`, `/scan`) and automatic role-based redirect from `/`
- [x] Run `npx tsc --noEmit` and `npm run build` and log completion

## Phase 4: Admin Event Management & Custom Visuals
*(Invoke `frontend-design` and `ui-taste` skills before building UI)*
- [x] Build `src/pages/admin/AdminDashboardPage.tsx` listing all events (title, French date, location, quick ticket summary, open/edit/delete actions)
- [x] Build `src/components/admin/EventFormModal.tsx` to create/edit an event with title, date/time, location, and optional Logo / Banner upload to Supabase Storage (`event-assets`)
- [x] Build `src/pages/admin/EventDetailPage.tsx` header displaying event details, preview of custom logo/banner, and back navigation
- [x] Handle loading, empty, and error states cleanly in French
- [x] Run `npx tsc --noEmit` and `npm run build` and log completion

## Phase 5: Batch Ticket Generation & Configurable A4 PDF Export
*(Invoke `frontend-design` and `ui-taste` skills before building UI)*
- [x] Build `src/components/admin/TicketBatchPanel.tsx`:
  - [x] Input to generate `N` unique tickets in batch (sequential `ticket_number`, unique UUID `qr_token`)
  - [x] Selector for A4 PDF layout: **6**, **8**, or **10 billets par page**
  - [x] Export button with loading indicator while generating the PDF
- [x] Implement `src/lib/pdfGenerator.ts` using `jspdf` + `qrcode`:
  - [x] Support 6 (2x3), 8 (2x4), and 10 (2x5) grid layouts on A4 Portrait
  - [x] Draw dashed cut lines, custom logo/banner, event title, French date, location, monospace ticket number, and crisp QR code
- [x] Build `src/components/admin/TicketTable.tsx` showing ticket number, status badge (`Valide`, `Utilise`, `Annule`), scan timestamp, and ability to cancel a ticket
- [x] Run `npx tsc --noEmit` and `npm run build` and log completion

## Phase 6: Mobile QR Scanner & Live Attendance Statistics
*(Invoke `frontend-design` and `ui-taste` skills before building UI)*
- [x] Implement `src/lib/soundFeedback.ts` (Web Audio API distinct tones for valid vs error + safe `navigator.vibrate`)
- [x] Build `src/components/scanner/QrCameraScanner.tsx` using `html5-qrcode`:
  - [x] Auto-select rear camera (`facingMode: "environment"`)
  - [x] 2-second anti-bounce cooldown after each scan
  - [x] Proper cleanup on unmount and graceful permission-denied message in French
- [x] Build `src/components/scanner/ScanResultOverlay.tsx` (full-contrast Green / Red / Amber feedback in French with Lucide icons, ticket number, and first scan time if duplicate)
- [x] Build `src/pages/controller/ScannerPage.tsx` (select active event, start/stop camera, call `supabase.rpc('scan_ticket', ...)`, display immediate feedback)
- [x] Build `src/components/admin/EventStatsBar.tsx` on `EventDetailPage.tsx`:
  - [x] Display: `Billets crees`, `Billets scannes`, `Restants`, and `Taux de presence (%)` in `font-mono tabular-nums`
  - [x] Support live updates via Supabase Realtime subscription + manual refresh button
- [x] Run final `npx tsc --noEmit` and `npm run build` verification and log completion

## Phase 7: Supabase Migration — Pricing, Ticket Owners & Range RPCs
> **Prerequisite:** `supabase/schema.sql` must already be applied. The migration is replay-safe.
- [x] Create `supabase/migrations/002_enhancements.sql` (idempotent, English comments, SQL Editor guide in the header):
  - [x] Add `ticket_price integer NOT NULL DEFAULT 0 CHECK (ticket_price >= 0)` to `public.events`
  - [x] Create `public.ticket_owners` (`id`, `event_id`, `full_name`, `contact`, `created_at`) with strict admin-only RLS
  - [x] Add `owner_id uuid REFERENCES public.ticket_owners(id) ON DELETE SET NULL` to `public.tickets` + index
  - [x] Create atomic `public.assign_ticket_range(p_event_id, p_full_name, p_contact, p_range_start, p_range_end)` (admin-only):
    - [x] Validate `p_range_start >= 1` and `p_range_start <= p_range_end`
    - [x] Validate the whole range exists for the event (no gaps)
    - [x] Reject ranges overlapping an existing owner, or containing `used` / `cancelled` tickets, with explicit French errors
    - [x] Create the owner and link the whole range atomically
  - [x] Create `public.reset_event_tickets(p_event_id)` (admin-only) deleting tickets + owners so numbering restarts at `#0001`
  - [x] Update `public.scan_ticket(p_qr_token, p_event_id)` to return nullable `owner_name` in `valid`, `already_used`, `wrong_event` and `cancelled`
- [x] Update `src/types/database.ts` for full compatibility:
  - [x] Add `ticket_price` to `EventRecord`
  - [x] Add `TicketOwnerRecord`
  - [x] Add `owner_id` to `TicketRecord`
  - [x] Add optional `owner_name?: string | null` to `ScanResult`
- [x] Run `npx tsc --noEmit` and `npm run build` and log completion

## Phase 8: Albâtre Palette & A4 PDF Layout Refinement
*(Invoke `frontend-design` and `ui-taste` skills before changing any visual component)*
- [x] Update `DESIGN.md` with the new tokens: Albâtre canvas `#FAF8F5`, Charbon chaud `#1C1917`, Bordeaux/Grenat accent `#881337`
- [x] Replace the current slate/white/teal palette across layouts, auth pages, dashboard, forms, modals, tables, toasts and scanner UI
- [x] Update the shared Tailwind/CSS theme tokens, focus rings and badges to the Albâtre palette
- [x] Refine the A4 PDF ticket layout in `src/lib/pdfGenerator.ts`:
  - [x] Display logo/banner images cleanly with preserved aspect ratio and no stretched pixels
  - [x] Remove the dead whitespace in the center of each ticket cell and redistribute the content
  - [x] Keep dashed cut lines, ticket number, French date/time and QR quiet zones correct for 6 / 8 / 10 per page
- [x] Re-verify PDF rendering for 6, 8 and 10 tickets per page (vector-only jsPDF output, no html2canvas)
- [x] Run `npx tsc --noEmit` and `npm run build` and log completion

## Phase 9: Pricing, Revenue, Reset & Owner Assignment UI
*(Invoke `frontend-design` and `ui-taste` skills before building UI)*
- [x] Add the `ticket_price` (Ar) input to `EventFormModal`, validation and display on event cards / detail page
- [x] Extend `EventStatsBar` with real-time `Recettes encaissées` and `Recettes potentielles`
- [x] Add a `Réinitialiser les billets` admin action on `EventDetailPage` (confirmation dialog) calling `reset_event_tickets`, restarting numbering at `#0001`
- [x] Build the ticket-range assignment form/panel (owner full name, contact, range start/end) calling `assign_ticket_range`, with explicit French error toasts
- [x] List assigned owners on the event detail page and filter the ticket table by owner (Admin only)
- [x] Display `owner_name` on the controller scan overlay and in the recent-scan history
- [x] Run `npx tsc --noEmit` and `npm run build` and log completion

## Phase 10: Admin & Controller Account Management via Secure Edge Function
- [x] Create a Supabase Edge Function (e.g. `supabase/functions/manage-users/index.ts`) that:
  - [x] Verifies the caller's JWT and rejects non-`admin` callers
  - [x] Keeps the service-role key server-side only (never in the React bundle)
  - [x] Lists organizer accounts with their roles
  - [x] Creates `admin` / `controller` accounts (no public signup)
  - [x] Updates an account's full name and role
  - [x] Deletes or disables an account safely
- [x] Build the Admin account-management UI (list, create, edit role, delete with confirmation) in French with Lucide icons
- [x] Handle Edge Function loading, validation, duplicate-email and forbidden-access errors in French
- [x] Document the Edge Function deployment and required secrets in `ARCHITECTURE.md`
- [x] Run `npx tsc --noEmit` and `npm run build` and log completion

## Phase 11: Supabase VIP / Standard Categories (Migration 003)
> **Prerequisite:** `supabase/schema.sql` and `supabase/migrations/002_enhancements.sql` must already be applied. The migration is replay-safe.
- [x] Create `supabase/migrations/003_vip_standard.sql` (idempotent, English comments, SQL Editor guide in the header):
  - [x] Add `vip_ticket_price integer NOT NULL DEFAULT 0 CHECK (vip_ticket_price >= 0)` to `public.events`; `ticket_price` remains the Standard price for backward compatibility
  - [x] Add `ticket_type text NOT NULL DEFAULT 'standard' CHECK (ticket_type IN ('standard', 'vip'))` to `public.tickets`
  - [x] Add the composite index `(event_id, ticket_type, status)` for fast per-category counts
  - [x] Keep `UNIQUE (event_id, ticket_number)` untouched (event-wide numbering, `assign_ticket_range` stays coherent) and guard it inside the script
  - [x] Update `public.scan_ticket(p_qr_token, p_event_id)` to return `ticket_type` in `valid`, `already_used`, `wrong_event` and `cancelled`, preserving `owner_name`, `ticket_number` and `scanned_at`
- [x] Update `src/types/database.ts`:
  - [x] Add `TicketType = 'standard' | 'vip'`
  - [x] Add `vip_ticket_price: number` to `EventRecord`
  - [x] Add `ticket_type: TicketType` to `TicketRecord`
  - [x] Add optional `ticket_type?: TicketType` to the concerned `ScanResult` variants
- [x] Adjust only the minimal selections/payloads in `src/lib/events.ts` / `src/lib/tickets.ts` if the type-check requires it (no UI or PDF changes)
- [x] Validate the migration replay-safely against PostgreSQL (schema + 002 + 003 applied twice, scan JSON includes `ticket_type`)
- [x] Run `npx tsc --noEmit` and `npm run build` and log completion

## Phase 12: VIP / Standard Pricing, Generation, Stats & Banner-Proportioned PDF
*(Invoke `frontend-design` and `ui-taste` skills before building UI)*
- [x] Event form: add the VIP price field (`vip_ticket_price`, Ariary integer `>= 0`) next to the Standard price, with French validation/helper text and display on the event header and dashboard rows
- [x] Update `EventPayload`, `createEvent` and `updateEvent` in `src/lib/events.ts` to persist `vip_ticket_price`
- [x] Ticket generation: add a category selector (Standard **or** VIP) to `TicketBatchPanel`, passing `ticket_type` to `generateTicketBatch`; VIP and Standard batches keep the shared event-wide numbering
- [x] Ticket export: separate PDF exports per category (valid tickets filtered by `ticket_type`), with the category in the downloaded file name, and adapt ticket cell dimensions to the imported banner's exact aspect ratio (no crop, no stretch) while keeping 6/8/10 per page, margins and cut guides
- [x] `EventStatsBar`: split created/scanned/remaining counts, attendance rate, `Recettes encaissées` and `Recettes potentielles` into VIP and Standard (using `vip_ticket_price` and `ticket_price`) with live Realtime refresh
- [x] `TicketTable`: add a `Catégorie` column (VIP / Standard) and a category filter
- [x] Scanner: surface `ticket_type` from `ScanResult` on the result overlay and in the recent-scan history (VIP badge)
- [x] Update `ARCHITECTURE.md` and `DESIGN.md` for the category model, revenue maths and PDF banner-proportion rules
- [x] Re-verify PDF rendering for 6/8/10 per page with square, wide and vertical banners
- [x] Run `npx tsc --noEmit` and `npm run build` and log completion

## Phase 13: Supabase Payment Status (Migration 004)
> **Prerequisite:** `supabase/schema.sql`, `supabase/migrations/002_enhancements.sql` and `supabase/migrations/003_vip_standard.sql` must already be applied. The migration is replay-safe.
- [x] Create `supabase/migrations/004_payment_status.sql` (idempotent, English comments, SQL Editor guide in the header):
  - [x] Add `payment_status text NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid'))` and `paid_at timestamptz NULL` to `public.tickets`
  - [x] Add the composite indexes `(event_id, ticket_type, payment_status)` and `(event_id, owner_id)` for fast payment counts and owner filtering
  - [x] Update `public.assign_ticket_range(p_event_id, p_full_name, p_contact, p_range_start, p_range_end, p_payment_status text DEFAULT 'unpaid')` (admin-only):
    - [x] Keep the 5-argument call valid (100 % backward compatible) by replacing the old overload
    - [x] Validate `p_payment_status IN ('unpaid', 'paid')`
    - [x] When `'paid'`, set `payment_status = 'paid'` and `paid_at = COALESCE(paid_at, now())` on the assigned range, never touching `status` / `scanned_at`
  - [x] Create the atomic `public.update_tickets_payment_status(p_event_id, p_payment_status, p_ticket_ids uuid[] DEFAULT NULL, p_owner_id uuid DEFAULT NULL)` (admin-only):
    - [x] Target either an explicit ticket list or every non-cancelled ticket of one owner
    - [x] Ignore `cancelled` tickets and preserve `status` (`valid` / `used`) and `scanned_at`
    - [x] Set `paid_at = COALESCE(paid_at, now())` when marking paid; reset it to `NULL` when marking unpaid
    - [x] Return `{ updated_count, payment_status }`
  - [x] Update `public.scan_ticket(p_qr_token, p_event_id)` so a scan never writes `payment_status` / `paid_at`, and return `payment_status` in `valid`, `already_used`, `wrong_event` and `cancelled` while preserving `ticket_type`, `owner_name`, `ticket_number` and `scanned_at`
- [x] Update `src/types/database.ts`:
  - [x] Add `PaymentStatus = 'unpaid' | 'paid'`
  - [x] Add `payment_status: PaymentStatus` and `paid_at: string | null` to `TicketRecord`
  - [x] Add optional `payment_status?: PaymentStatus` to the concerned `ScanResult` variants
- [x] Adjust only the minimal selections/payloads in `src/lib/tickets.ts` if the type-check requires it (no UI changes)
- [x] Validate the migration replay-safely against PostgreSQL (004 applied twice; a paid + valid ticket stays paid after a scan; `update_tickets_payment_status` works by ticket list and by owner)
- [x] Run `npx tsc --noEmit` and `npm run build` and log completion

## Phase 14: Admin Payment Management UI, Payment-Aware Stats & Owner Ticket View
*(Invoke `frontend-design` and `ui-taste` skills before building UI)*
- [x] `src/lib/tickets.ts`: add typed wrappers/result types for `update_tickets_payment_status` and extend `assignTicketRange` with `p_payment_status` (French errors surfaced through `getRpcErrorMessage`)
- [x] `EventStatsBar`: separate `Payés` / `Non payés` and `Scannés` / `Non scannés` counters (Standard / VIP / Total) with live Realtime refresh and a manual refresh button
- [x] `EventStatsBar`: compute `Recettes encaissées` = **every paid, non-cancelled ticket** × category tariff (scanned or not, so a no-show who paid stays counted), `Recettes en attente` = unpaid, non-cancelled tickets × tariff, and `Recettes potentielles` = paid + unpaid active tickets × tariff, split Standard / VIP / Total with each event tariff. Revenue is never reduced because a ticket was not scanned.
- [x] `TicketTable`: add a `Paiement` column with a `Payé` / `Non payé` badge and `paid_at`, plus a `Tous / Payés / Non payés` filter
- [x] `TicketTable`: per-ticket payment toggle calling `update_tickets_payment_status` with confirmation, loading state and French success/error toast (disabled for cancelled tickets)
- [x] `TicketTable`: ticket selection (checkboxes) and bulk `Marquer payés` / `Marquer non payés` actions for the selected tickets (cancelled rows excluded)
- [x] `TicketOwnersPanel`: add a `Payé` / `Non payé` choice to the range assignment form and pass `p_payment_status` to `assign_ticket_range`
- [x] `TicketOwnersPanel`: owner-level bulk payment action (`p_owner_id`) for all non-cancelled tickets, with confirmation dialog and French toast
- [x] Owner detail view: expandable per-owner ticket list (number, category, scan status, payment status, `paid_at`) with per-owner counters and empty states
- [x] Update `ARCHITECTURE.md` and `DESIGN.md` for the payment model, badge colours, bulk-action patterns and revenue semantics
- [x] Run `npx tsc --noEmit` and `npm run build` and log completion

---

## Work Log

> *Agents: Append a new dated entry below after completing each Phase. Do not delete previous entries.*

### 2026-12-04 — Phase 1: Project Initialization & Base Setup
- **Files created:** `.env.example`, `src/lib/supabase.ts`, `src/types/database.ts`, `src/vite-env.d.ts`.
- **Files modified:** `package.json` / `package-lock.json` (dependencies), `vite.config.ts` (Tailwind v4 plugin), `index.html` (`lang="fr"`, title, fonts, French meta description), `src/index.css` (Tailwind v4 entry + theme tokens), `src/App.tsx` (temporary placeholder shell), `public/favicon.svg`, `.gitignore` (local env files ignored).
- **Files removed:** unused Vite starter assets (`src/App.css`, `src/assets/*`, `public/icons.svg`).
- **Key notes:**
  - Installed `@supabase/supabase-js`, `react-router-dom`, `lucide-react`, `jspdf`, `qrcode`, `html5-qrcode`, plus `@types/qrcode`, `tailwindcss` and `@tailwindcss/vite` with npm only.
  - Tailwind CSS v4 is wired through the official Vite plugin; theme tokens live in `src/index.css` (`font-sans` → Inter, `font-mono` → JetBrains Mono) with no separate `tailwind.config.js`.
  - `src/lib/supabase.ts` validates both env variables at startup and throws an actionable error naming any missing variable; the client persists and auto-refreshes auth sessions.
  - `src/types/database.ts` defines `Profile`, `EventRecord`, `TicketRecord`, `TicketsPerPage` and the `ScanResult` discriminated union matching the `scan_ticket` RPC contract.
  - The placeholder `App.tsx` uses Lucide icons only, French UI copy and the DESIGN.md tokens; no routing or auth logic was added (Phase 3).
- **Verification:** `npx tsc --noEmit` passed (exit code 0) and `npm run build` passed (exit code 0, 2207 modules transformed).

### 2026-12-04 — Phase 2: Supabase Database Schema, RLS & Atomic RPC
- **Files created:** `supabase/schema.sql`.
- **Key notes:**
  - Script is idempotent (`if not exists`, `create or replace`, `drop policy if exists`, catalogue check before adding to the Realtime publication) and heavily commented in English for beginners.
  - Added `profiles`, `events` and `tickets` with all ARCHITECTURE.md constraints, a `ticket_number > 0` check, per-event uniqueness, and indexes on `event_date`, `event_id` and `(event_id, status)`.
  - Added the `public.handle_new_user()` trigger `on_auth_user_created` on `auth.users`: profiles default to `controller`, accept `admin` from `raw_user_meta_data->>'role'`, and normalize any invalid role to `controller`.
  - Added `public.is_admin()` and `public.is_organizer()` (`SECURITY DEFINER`, empty `search_path`). RLS is enabled on all tables with strict policies: anon has no table privileges, controllers read events only, admins manage events/tickets, users read their own profile.
  - Added the public `event-assets` bucket (PNG/JPEG/WebP, 5 MB limit) with public read and admin-only insert/update/delete policies.
  - Added the atomic `scan_ticket(p_qr_token, p_event_id)` RPC using a single conditional `UPDATE ... RETURNING`, with the exact JSON shapes required by `ScanResult` and an authorization check against `public.profiles`.
  - Added `public.tickets` to the `supabase_realtime` publication for Phase 6 live statistics.
  - Top-of-file guide covers running the script in the SQL Editor, creating accounts with metadata, and promoting an existing account to `admin`.
- **Validation:** schema executed twice in a throwaway PostgreSQL 17 instance with Supabase stubs (auth/storage schemas, roles, publication); all assertions passed for idempotency, trigger roles, RLS isolation, all five RPC branches, anonymous denial, Storage policies and Realtime membership.
- **Verification:** `npx tsc --noEmit` passed (exit code 0) and `npm run build` passed (exit code 0, 2207 modules transformed).

### 2026-12-04 — Phase 3: Authentication & Role-Based Routing
- **Files created:** `src/context/AuthContext.tsx`, `src/components/auth/ProtectedRoute.tsx`, `src/components/auth/ProfileUnavailable.tsx`, `src/components/layout/PageLoader.tsx`, `src/components/layout/AdminLayout.tsx`, `src/components/layout/ControllerLayout.tsx`, `src/pages/LoginPage.tsx`, `src/pages/admin/AdminDashboardPage.tsx`, `src/pages/admin/EventDetailPage.tsx`, `src/pages/controller/ScannerPage.tsx`.
- **Files modified:** `src/App.tsx` (router, root role resolver, protected route groups), `TASKS.md`.
- **Key notes:**
  - `frontend-design` and `ui-taste` applied with the strict DESIGN.md tokens: `bg-slate-50`, white surfaces, hairline `slate-200` borders, Inter/JetBrains Mono, Lucide icons only and zero emojis.
  - `AuthContext` hydrates the persisted session once, listens to `onAuthStateChange`, and defers profile queries out of the Supabase auth lock to avoid deadlocks. Stale requests are ignored with a request counter, and `TOKEN_REFRESHED` does not trigger a loading flash.
  - The profile lookup is runtime-validated. A signed-in account without a profile gets a dedicated French screen (missing vs. temporary load error) with logout, plus retry for transient errors. The root resolver and `/login` never bounce such a user in a loop.
  - `ProtectedRoute` redirects unauthenticated visitors to `/login` and enforces `admin`/`controller` roles; role mismatch redirects to the user's own home. RLS remains the real security boundary.
  - Login supports email/password only, no public signup, French validation and Supabase error translation, password visibility toggle, and immediate session propagation after a successful sign-in.
  - `/admin`, `/admin/events/:id` and `/scan` contain clean minimal placeholders inside their layouts; no Phase 4–6 features were implemented.
  - Auth pages are responsive and mobile-safe, with 44px minimum controller controls and `safe-area-inset-bottom` padding.
- **Visual validation:** rendered with headless Firefox at 1440×900, 1024×768, 390×844 and 320×700. The login layout was inspected at all widths; unauthenticated visits to `/admin` and `/scan` correctly rendered the login screen. Protected admin/controller layouts were not visually exercised because no test credentials were available; their guard and role logic was verified by review and type-checking.
- **Verification:** `npx tsc --noEmit` passed (exit code 0) and `npm run build` passed (exit code 0, 2268 modules transformed; only a non-blocking chunk-size warning).

### 2026-12-05 — Phase 4: Admin Event Management & Custom Visuals
- **Files created:** `src/components/admin/EventFormModal.tsx`, `src/components/admin/ConfirmDialog.tsx`, `src/components/ui/Modal.tsx`, `src/components/ui/Toast.tsx`, `src/hooks/useToast.ts`, `src/lib/events.ts`, `src/lib/dateTime.ts`.
- **Files modified:** `src/pages/admin/AdminDashboardPage.tsx`, `src/pages/admin/EventDetailPage.tsx`, `TASKS.md`.
- **Key notes:**
  - `frontend-design` and `ui-taste` applied within the strict DESIGN.md tokens: `bg-slate-50`, white surfaces, hairline `slate-200` borders, Inter + JetBrains Mono for dates/counters, Lucide icons at `strokeWidth={1.75}`, French UI copy and zero emojis.
  - The dashboard sorts upcoming events first (soonest at the top) and past events after (most recent first). Each row shows the title, compact French date, venue, created/scanned ticket counts (`0 / 0` when no tickets exist), and Ouvrir / Modifier / Supprimer actions. Deletion uses a dedicated confirmation dialog.
  - Ticket summaries are aggregated client-side from paginated `tickets` rows (`event_id`, `status`) so counts stay exact beyond PostgREST's 1000-row cap without adding a database object outside this phase.
  - `EventFormModal` validates the title, date/time and venue in French, accepts optional PNG/JPEG/WebP images up to 5 MB, and previews the selection locally before upload. Images are uploaded only on submit; a failed row write removes the fresh uploads, and replaced/removed images are deleted from `event-assets` only after the row points to the new URLs. Removing an image clears the corresponding `logo_url` / `banner_url`.
  - The detail page loads the event by `:id` with loading, not-found and retryable error states, shows the banner and logo when present, opens the same edit modal, and keeps only two clean placeholder slots for Phase 5 tickets and Phase 6 statistics.
  - Shared `Modal` renders through a portal with Escape handling, focus containment/restoration, body scroll lock, and a disabled-close state while saving. A small toast confirms create/update/delete actions.
  - No Phase 5 or Phase 6 functionality was implemented.
- **Visual validation:** the production build and type-check were verified; the protected admin screens were not rendered in a browser because no admin test credentials were available in this environment.
- **Verification:** `npx tsc --noEmit` passed (exit code 0) and `npm run build` passed (exit code 0, 2275 modules transformed; only the existing non-blocking chunk-size warning).

### 2026-12-05 — Phase 5: Batch Ticket Generation & Configurable A4 PDF Export
- **Files created:** `src/components/admin/TicketBatchPanel.tsx`, `src/components/admin/TicketTable.tsx`, `src/lib/pdfGenerator.ts`, `src/lib/tickets.ts`, `src/lib/ticketFormat.ts`.
- **Files modified:** `src/pages/admin/EventDetailPage.tsx` (ticket loading state, ticket panel/table integration, Phase 6 placeholder), `src/lib/dateTime.ts` (ticket date, scan time, short date formatters), `src/components/admin/ConfirmDialog.tsx` (configurable busy label), `TASKS.md`.
- **Key notes:**
  - `frontend-design` and `ui-taste` applied inside the strict DESIGN.md tokens: `bg-slate-50` canvas, white bordered cards, Inter + JetBrains Mono for numbers/times, Lucide icons at `strokeWidth={1.75}`, French UI copy, zero emojis.
  - `TicketBatchPanel` generates 1–500 tickets in a single INSERT. Sequential numbers continue from the event's current maximum and each row gets a client-generated UUID `qr_token`; a concurrent batch that hits `UNIQUE (event_id, ticket_number)` is retried once from the new maximum. Export re-reads only `status = 'valid'` rows first, exposes a 6/8/10 density selector (8 by default), disables the action when no valid ticket exists, and shows a determinate progress bar while QR codes are rendered.
  - `pdfGenerator` draws everything with jsPDF vectors and embedded bitmaps (no html2canvas). A4 portrait geometry is exact: 10 mm margins, 95 × 92.33 mm, 95 × 69.25 mm and 95 × 55.40 mm cells. Each ticket shows a dashed `#94A3B8` cut frame, optional aspect-preserved logo/banner (fetched via CORS-safe blob → canvas PNG, with silent fallback and an 8 s timeout), trimmed event title, French date/time, venue, `#0001`-style Courier number, and a 512 px QR bitmap inside a white quiet zone (25 mm minimum in 10/page mode). Files download as `billets-<event-slug>-<6|8|10>-par-page.pdf`.
  - `TicketTable` provides client-side search that accepts `1`, `#0001` or `0001`, a status filter (Tous / Valide / Utilisé / Annulé), 20-row pagination, monospace scan times, status badges, and a confirmation dialog before cancelling a valid ticket. The UPDATE is conditional on `status = 'valid'`, so a scanned ticket can never be un-used.
  - `EventDetailPage` loads tickets alongside the event with stale-response protection and a silent refresh after generation/cancellation. The Phase 6 slot remains a minimal dashed placeholder; no scanner, sound feedback or realtime statistics were added.
- **PDF validation:** `createTicketsPdf` was exercised in Node with 12 tickets per density (2 pages each for 6 and 10 per page), converted with `pdftoppm` and inspected: grids, cut frames, truncation, ticket numbers and QR quiet zones render correctly.
- **Visual validation:** temporary mock-data harnesses rendered at 1280×1400 and 390×1700 in headless Firefox; the batch/export card, table toolbar, status badges, desktop columns, mobile rows and pagination were inspected. Live Supabase generation/cancel calls were not executed because no test organizer credentials were available.
- **Verification:** `npx tsc --noEmit` passed (exit code 0) and `npm run build` passed (exit code 0, 2508 modules transformed; only the existing non-blocking chunk-size warning).

### 2026-12-05 — Phase 6: Mobile QR Scanner & Live Attendance Statistics
- **Files created:** `src/lib/soundFeedback.ts`, `src/lib/scanFeedback.ts`, `src/components/scanner/QrCameraScanner.tsx`, `src/components/scanner/ScanResultOverlay.tsx`, `src/components/admin/EventStatsBar.tsx`.
- **Files modified:** `src/pages/controller/ScannerPage.tsx` (Phase 3 placeholder replaced by the live scanner), `src/pages/admin/EventDetailPage.tsx` (Phase 6 placeholder replaced by `EventStatsBar`, keyed by event id), `TASKS.md`.
- **Key notes:**
  - `frontend-design` and `ui-taste` applied inside the strict DESIGN.md tokens: `bg-slate-50` canvas, white bordered cards, Inter + JetBrains Mono `tabular-nums`, Lucide icons at `strokeWidth={1.75}`, French UI copy, zero emojis, no decorative shadows or gradients.
  - `soundFeedback` lazily creates one shared `AudioContext` (including the legacy `webkitAudioContext` path) and resumes it from the start-button gesture with a near-silent priming pulse for iOS Safari. A valid scan plays a two-note sine rise (880 → 1318.5 Hz); every refusal plays a lower descending sawtooth pair (320 → 240/190 Hz). Exponential gain envelopes prevent clicks. `navigator.vibrate` is feature-checked (absent on iOS): one 60 ms pulse for valid, `[90, 70, 90]` for errors. Every audio/vibration failure is swallowed so it can never block a scan.
  - `QrCameraScanner` starts only after an explicit user action, requests the rear camera with `facingMode: "environment"`, scans QR codes only, and prefers the native `BarcodeDetector` when available. A 2-second cooldown blocks repeated detections of the same code. Cleanup awaits an in-flight `start()` before calling `stop()` and `clear()`, which keeps the stream from staying open after fast unmounts. The viewer draws crisp white corner brackets over the video. `window.isSecureContext` plus French mappings for permission, missing camera, busy camera and over-constrained errors cover every startup failure; the error panel tells the controller to stop then restart, and the parent badge switches to `Ouverture...`, `Caméra active` or `Caméra indisponible` accordingly.
  - `ScanResultOverlay` uses the exact `#059669` / `#DC2626` / `#D97706` full-screen backgrounds, `CheckCircle2` / `XCircle` / `AlertTriangle`, the ticket number in monospace, and the first scan time (`Scanné à HH:MM:SS`) for duplicates. It dismisses after 2 seconds, on tap, on Escape/Enter/Space, and restarts its timer when a new scan replaces the result.
  - `ScannerPage` loads events, preselects the event that started within the last 6 hours (the one likely being worked now), otherwise the next upcoming event, and locks the selector while the camera is running. Non-UUID payloads are rejected locally as `BILLET INVALIDE` without touching PostgreSQL. Valid UUIDs call the atomic `scan_ticket` RPC; a network/RPC failure shows an inline French alert instead of a misleading ticket verdict. The session keeps the last 6 scans with per-result icons, monospace times and a clear action. All controls are at least 48 px tall for one-handed use.
  - `EventStatsBar` reads exact `head` counts for all tickets, `used` tickets and still-`valid` tickets, so it never downloads ticket rows. It shows `Billets créés`, `Billets scannés`, `Restants` (valid, not scanned) and `Taux de présence` (scanned ÷ created, capped at 100, one French decimal) in `font-mono tabular-nums`. A Realtime `postgres_changes` subscription filtered by `event_id` refreshes silently with a 350 ms debounce; the header shows `En direct` / `Connexion...` / `Hors ligne`, and a manual `Actualiser` button remains available. Stale responses are ignored, event changes reset the counters, and RPC/network failures keep the existing numbers visible with an inline error.
- **Visual validation:** a temporary mocked-Supabase harness (removed before the final build) rendered the controller scanner at 390×844, the stats bar at 1280×700 and 390×700, the valid / duplicate / invalid overlays (the wrong-event and cancelled variants share the amber layout), a fake rear-camera stream and the camera-denied state in headless Firefox. Layout, touch sizes, bracket centering, hairline separators, French copy and the exact overlay colours were inspected. A real camera stream and live Supabase scans could not be exercised because no controller test credentials or physical camera were available; those paths were verified by review and type-checking.
- **Verification:** `npx tsc --noEmit` passed (exit code 0) and `npm run build` passed (exit code 0, 2537 modules transformed; only the existing non-blocking chunk-size warning).

### 2026-12-05 — Phase 7: Supabase Migration — Pricing, Ticket Owners & Range RPCs
- **Files created:** `supabase/migrations/002_enhancements.sql`.
- **Files modified:** `src/types/database.ts`, `ARCHITECTURE.md`, `TASKS.md`.
- **Key notes:**
  - `002_enhancements.sql` is idempotent (`add column if not exists`, `create table/index if not exists`, `create or replace function`, `drop policy if exists` before each create) and starts with an English SQL Editor guide explaining that `supabase/schema.sql` must run first and that replaying the migration is safe.
  - `public.events.ticket_price` is `integer NOT NULL DEFAULT 0 CHECK (ticket_price >= 0)`, so existing events become free (`0`) until an admin sets an Ariary price.
  - `public.ticket_owners` is scoped to an event (`ON DELETE CASCADE`) with a non-blank `full_name`, a free-text `contact` defaulting to `''`, and strict admin-only RLS + table grants. `public.tickets.owner_id` uses `ON DELETE SET NULL` and has `tickets_owner_id_idx`.
  - `assign_ticket_range` is `SECURITY DEFINER`, revokes `PUBLIC` and grants `authenticated` only, then checks the caller's profile role is `admin` inside PostgreSQL. It locks the event row and every ticket of the range with `FOR UPDATE` (same lock order as reset), so parallel assignments/resets are serialized. It rejects invalid ranges, empty names, missing ticket numbers (count must equal the range size), overlaps with an existing owner, and `used`/`cancelled` tickets with explicit French messages. Owner creation and `owner_id` linking happen in one transaction and the RPC returns `owner_id`, `full_name`, `contact`, `range_start`, `range_end` and `ticket_count`.
  - `reset_event_tickets` is admin-only, uses the same event lock, deletes tickets then owners (tickets first because of `ON DELETE SET NULL`) and returns `deleted_tickets` / `deleted_owners`. Because generation derives the next number from the current maximum, the next batch restarts at `#0001`.
  - `scan_ticket` keeps its single conditional `UPDATE ... RETURNING` (anti-double admission) and now returns the nullable `owner_name` in `valid`, `already_used`, `wrong_event` and `cancelled`. The valid branch reads `owner_id` from `RETURNING`; diagnostic branches use a `LEFT JOIN public.ticket_owners`, so unowned tickets return JSON `owner_name: null`. `invalid` is unchanged.
  - `EventRecord.ticket_price`, `TicketOwnerRecord`, `TicketRecord.owner_id` and optional `ScanResult.owner_name?: string | null` were added. `owner_name` is optional so existing scanner code and older RPC payloads keep compiling; no existing component behaviour was changed (Phase 9 will display it).
  - `ARCHITECTURE.md` now documents the migration order, the new column/table/index, `ticket_owners` RLS, the two new RPC contracts and the updated scan JSON shapes.
- **SQL validation:** the stubs (`auth.uid()`, `auth.users`, roles, Storage tables) + `supabase/schema.sql` + `supabase/migrations/002_enhancements.sql` were applied **twice** to a throwaway PostgreSQL 17 (Docker) with `wal_level=logical`. Automated DO-block assertions passed for: trigger roles, `ticket_price` default/negative rejection, controller denial on assign/reset, invalid/reversed/empty-name/incomplete ranges, successful 5–10 assignment, overlap rejection, used and cancelled rejection, scan `valid`/`already_used`/`wrong_event`/`cancelled` owner names, unowned scan `owner_name=null`, `invalid` token, controller seeing zero `ticket_owners` rows, anon denial, full reset counts with event isolation and numbering restart at `1`, and intact Realtime membership.
- **Verification:** `npx tsc --noEmit` passed (exit code 0) and `npm run build` passed (exit code 0, 2537 modules transformed; only the existing non-blocking chunk-size warning).

### 2026-12-06 — Phase 8: Albâtre Palette & A4 PDF Layout Refinement
- **Files modified:** `DESIGN.md` (full Albâtre colour system, typography, layout and PDF rules), `src/index.css` (custom `canvas` / `surface` / `line` / `ink` / `muted` / `accent` / `accent-hover` / `accent-soft` tokens, warm body background, Bordeaux focus ring and selection), `src/lib/pdfGenerator.ts` (layout and image-loading refactor), `TASKS.md`.
- **UI files restyled:** `src/pages/LoginPage.tsx`, `src/pages/admin/AdminDashboardPage.tsx`, `src/pages/admin/EventDetailPage.tsx`, `src/pages/controller/ScannerPage.tsx`, `src/components/layout/AdminLayout.tsx`, `src/components/layout/ControllerLayout.tsx`, `src/components/layout/PageLoader.tsx`, `src/components/ui/Modal.tsx`, `src/components/ui/Toast.tsx`, `src/components/auth/ProfileUnavailable.tsx`, `src/components/admin/EventFormModal.tsx`, `src/components/admin/TicketBatchPanel.tsx`, `src/components/admin/TicketTable.tsx`, `src/components/admin/EventStatsBar.tsx`, `src/components/admin/ConfirmDialog.tsx`, `src/components/scanner/QrCameraScanner.tsx`.
- **Palette notes:**
  - Every `slate`/`teal` utility was removed. The canvas is `bg-canvas` (`#FAF8F5`), cards stay `bg-white`, secondary surfaces use `bg-surface` (`#F3EFEA`), hairlines use `border-line` (`#E7E2DA`), primary text/buttons use `text-ink` / `bg-ink` (`#1C1917`), and secondary text uses `text-muted` (`#57534E`).
  - Bordeaux `#881337` is now the only saturated brand colour: brand icons, active nav underlines, focus rings, input focus borders, the PDF progress bar, micro labels and selected-density chips. Light `accent-soft` / `accent-soft-strong` tints back the admin/controller role badges, the active admin nav item and the selected PDF-density option.
  - Semantic scan colours were preserved exactly: valid `#059669`, used/error `#DC2626`, warning `#D97706`. The login aside now uses the warm secondary surface with one short Bordeaux rule above the headline.
  - The shared `:focus-visible` outline and `::selection` were moved from teal to Bordeaux, so every control keeps one consistent keyboard treatment.
- **PDF notes:**
  - Each cell still uses an exact A4 portrait grid with 10 mm margins: `95 x 92.33 mm` at 6/page, `95 x 69.25 mm` at 8/page and `95 x 55.40 mm` at 10/page, with a dashed warm-grey `#A8A29E` cut frame.
  - The old layout floated a QR code in the middle and pushed the title/number to the edges. The new anatomy is: optional top band (banner on a `#F3EFEA` surface and/or logo in a white rounded square, both drawn with `drawImageContain` so aspect ratios never distort), a wider left column for the title, a short Bordeaux rule, French date/time and venue, and a right-aligned QR block sized to fill the body height.
  - Date/venue are vertically distributed between the title and the bottom-anchored monospace ticket number instead of leaving a dead centre. Micro labels `DATE`, `LIEU` and `BILLET` appear at 6 and 8 per page; they are hidden at 10 per page to preserve air.
  - When no banner or logo exists, a thin Bordeaux rule at the top of the cell keeps the ticket branded without reserving an empty image band.
  - QR bitmaps are `28 mm` at 6/page, `24 mm` at 8/page and `22 mm` at 10/page, each inside a `2–2.5 mm` pure-white quiet zone with a hairline border around the block.
  - Image loading uses a CORS-safe blob fetch first, normalises to PNG through a capped 1400 px canvas, then retries a direct `Image` load if the fetch fails; any failure (offline, timeout, CORS, tainted canvas, corrupt image) silently falls back to the text-only ticket. QR images are embedded without fast compression to keep print edges sharp.
- **PDF validation:** a temporary Node harness generated a 1200×300 banner and a 400×400 logo with `pngjs`, stubbed the browser image/canvas pipeline, and produced real PDFs for 12 tickets at 6/page, 16 at 8/page and 20 at 10/page. Each was converted with `pdftoppm` at 110 dpi and inspected: 6/8/10 grids, dashed cut frames, fully wrapped titles, banner and logo proportions, French dates, venue wrapping, ticket numbers, QR quiet zones and the no-image accent-rule fallback all render correctly across two pages per density.
- **Visual validation:** the login screen was rendered in headless Firefox at 1440×900: warm secondary side panel, Bordeaux rule, readable form hierarchy and ink primary action were confirmed. Protected admin/controller screens were verified by source review and the production build because no test credentials were available; all their old slate/teal classes are gone.
- **Verification:** `npx tsc --noEmit` passed (exit code 0) and `npm run build` passed (exit code 0, 2537 modules transformed; only the existing non-blocking chunk-size warning). No Phase 9 pricing, revenue, reset or owner UI was added.

### 2026-12-06 — Phase 9: Pricing, Revenue, Reset & Owner Assignment UI
- **Files created:** `src/lib/currency.ts` (Ariary formatter), `src/components/admin/TicketOwnersPanel.tsx` (range assignment form + owner list).
- **Files modified:** `src/lib/events.ts`, `src/lib/tickets.ts`, `src/components/admin/EventFormModal.tsx`, `src/pages/admin/AdminDashboardPage.tsx`, `src/pages/admin/EventDetailPage.tsx`, `src/components/admin/EventStatsBar.tsx`, `src/components/admin/TicketTable.tsx`, `src/lib/scanFeedback.ts`, `src/components/scanner/ScanResultOverlay.tsx`, `src/pages/controller/ScannerPage.tsx`, `TASKS.md`.
- **Pricing notes:**
  - `formatAriary` formats integer Ariary amounts with French grouping (`15 000 Ar`) and returns `Gratuit` for `0`; narrow/no-break spaces are normalised to regular spaces.
  - `EventFormModal` now has a required « Prix du billet (Ar) » integer field (`>= 0`, default `0`), a live helper showing `Gratuit` or the formatted amount, French validation, and sends `ticket_price` through `EventPayload`.
  - The unit price is displayed on each dashboard row (under the ticket counters) and in the event detail header with a Lucide `Banknote` icon.
- **Revenue notes:**
  - `EventStatsBar` now receives `ticketPrice` and renders six counters in a 2/3-column hairline grid. `Recettes encaissées` = scanned × price (caption « Billets scannés »); `Recettes potentielles` = (valid + scanned) × price (caption « Total billets actifs, hors annulés »).
  - Realtime ticket changes still refresh the counters; a new `refreshToken` prop forces a silent reload after a reset even when Realtime is unavailable. Editing the event updates the price prop immediately without another query.
- **Reset notes:**
  - `EventDetailPage` has a separate « Réinitialiser les billets » maintenance card, disabled while tickets are loading, on error, or when no tickets exist.
  - The strict `ConfirmDialog` explains that every ticket and owner is deleted, numbering restarts at `#0001`, and the action is irreversible. It calls `reset_event_tickets`, then reloads tickets + owners and bumps the stats refresh token. PostgreSQL French errors are shown inside the dialog.
- **Owner notes:**
  - `TicketOwnersPanel` validates the required full name, optional contact and positive start/end numbers client-side, then calls the atomic `assign_ticket_range` RPC. PostgreSQL errors (overlap, incomplete range, used/cancelled ticket, permission) are surfaced verbatim inline and through an error toast; successful assignments clear the form and refresh the page data.
  - Owners are listed with name, contact, merged contiguous ranges (`#0001 – #0010`) and ticket count. `TicketTable` gained a `Propriétaire` column (`Non attribué` fallback) and a `Tous / Non attribués / owner` filter.
  - `ScanFeedback` now carries optional `ownerName`; the full-screen scan overlay and the recent-scan history display it only when the RPC returned a non-null owner, leaving unowned scans visually unchanged.
- **Verification:** `npx tsc --noEmit` passed (exit code 0) and `npm run build` passed (exit code 0, 2539 modules transformed; only the existing non-blocking chunk-size warning). No Phase 10 work was started.

### 2026-12-06 — Phase 10: Secure Account Management via Edge Function
- **Files created:**
  - `supabase/functions/manage-users/index.ts` — Deno Edge Function handling CORS, JWT verification, admin role check and the `list` / `create` / `update` / `delete` actions with the service-role client.
  - `src/lib/users.ts` — typed `supabase.functions.invoke('manage-users', ...)` client with French translations for HTTP, relay, network, authorization, undeployed-function and duplicate-email errors.
  - `src/components/admin/UserFormModal.tsx` — shared create/edit dialog (full name, email, password with show/hide, role radio cards, self-demotion lock).
  - `src/pages/admin/UsersManagementPage.tsx` — account list, role badges, creation date, edit/delete actions, self badge and release-safe confirmations.
- **Files modified:** `src/App.tsx` (new `/admin/users` route under the admin guard), `src/components/layout/AdminLayout.tsx` (« Comptes » navigation link, icon-only on small screens), `ARCHITECTURE.md` (function tree + full deployment/secret section), `TASKS.md`.
- **Edge Function notes:**
  - `OPTIONS` is handled explicitly and every response carries `Access-Control-Allow-Origin`, `Access-Control-Allow-Headers` (`authorization, x-client-info, apikey, content-type`) and `Access-Control-Allow-Methods`.
  - The JWT is read from `Authorization`, verified with the anon Auth client, then `public.profiles.role` is checked with the service-role client; callers that are not `admin` receive HTTP `401` / `403` before any privileged call.
  - `list` merges `public.profiles` with `auth.admin.listUsers` to expose emails. `create` calls `auth.admin.createUser({ email_confirm: true, user_metadata })` then upserts the profile and rolls the auth user back if the profile write fails. `update` writes the profile and refreshes auth metadata, refuses self-demotion and refuses to demote the last administrator. `delete` refuses to delete the caller's own account.
  - Errors use `{ "error": "…" }` with French messages and appropriate statuses (`400`, `401`, `403`, `404`, `409`, `500`), so the client never exposes raw Supabase wording.
- **UI / client notes:**
  - The page follows the Albâtre/Charbon/Bordeaux system with hairline cards, `Inter`/`JetBrains Mono`, Lucide `ShieldCheck` / `ScanLine` / `UserPlus` icons and no emoji. Loading, error, empty and success states mirror the existing admin screens.
  - The signed-in administrator is marked « Vous », the delete action is replaced by a neutral « Compte actuel » chip, and the role radios are disabled in their edit dialog. Server-side checks repeat both rules, so the client is not the security boundary.
  - `ARCHITECTURE.md` documents the deployment flow (`npm install --global supabase`, `supabase login`, `supabase link --project-ref …`, `supabase functions deploy manage-users`) and the automatically injected `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`.
  - The Deno function lives outside the `src` include of `tsconfig.app.json`, so `npx tsc --noEmit` and the Vite build ignore it cleanly; the service-role key never enters the React bundle.
- **Verification:** `npx tsc --noEmit` passed (exit code 0) and `npm run build` passed (exit code 0, 2542 modules transformed; only the existing non-blocking chunk-size warning). The Deno file was also parsed separately with `tsc --ignoreConfig`; the only diagnostics left are the expected `Deno` global and `https://esm.sh` module resolution notices provided by the Supabase/Deno runtime. No Phase 11 work was started.

### 2026-12-06 — PDF Tickets: Artist Poster Column Refonte
- **Files modified:** `src/lib/pdfGenerator.ts`, `TASKS.md`.
- **Layout notes:** the top banner band was removed. Each ticket now starts with an optional artist poster column on the left (`banner_url`), sized to `34 %` of the inner ticket width and spanning the full inner height at 6, 8 and 10 tickets per page. The right column stacks the square `contain` logo next to the wrapped title, a short Bordeaux `#881337` rule, the French date/time and venue, then anchors the monospace `#0001` number bottom-left and the QR block bottom-right. The QR keeps a pure-white quiet zone of `2.5 mm` at 6/8 and `2 mm` at 10 per page, with bitmap sides of `28 / 24 / 20 mm` (the 10/page value is the required 20 mm floor).
- **Fallback notes:** when `banner_url` is absent, fails to load, times out or taints the canvas, no column is reserved: the ticket uses its full inner width and a thin `#881337` rule marks the top edge.
- **Image pipeline:** `loadImage` now accepts a target aspect ratio and `rasterizeImage` performs a centred `cover` crop in the canvas before the 1400 px downscale, so the poster fills its frame with no stretch and no warm `#F3EFEA` letterbox band. The CORS-safe blob fetch, direct `Image` retry and null fallbacks are unchanged.
- **PDF validation:** the temporary Node harness (stubbed canvas, `pngjs`, real QR generation) produced A4 PDFs for 6/page with a vertical poster, 8/page with a square poster, 10/page with a vertical poster, 10/page without a poster, 10/page with an over-long title/venue and 6/page without a logo. `pdftoppm` renders at 110 and 300 dpi were inspected: full-height cover crops without distortion, no beige bands, legible wrapped titles, no metadata/QR collisions, QR quiet zones and the no-poster accent rule all render correctly, including the TARIF badge already present in the file.
- **Verification:** `npx tsc --noEmit` and `npm run build` both passed (exit code 0, 2542 modules transformed; only the existing non-blocking chunk-size warning). No new phase was started.

### 2026-12-06 — PDF Tickets: Proportional Top Banner Restored
- **Files modified:** `src/lib/pdfGenerator.ts`, `TASKS.md`.
- **Layout notes:** the left poster column was replaced by a proportional top band. The banner (`banner_url`) is now fitted with a `contain` scale derived from its natural `width / height` ratio and a per-density height cap (`30 / 20 / 16 mm` for `6 / 8 / 10` tickets per page), so a square, wide or vertical poster keeps its real proportions with no crop and no stretch. The frame hairline is drawn exactly on the rendered bitmap bounds, so no empty `#F3EFEA` side bands are ever reserved.
- **Logo notes:** when a logo exists it is drawn as a white rounded square with a `contain` image and forms a single lockup with the banner, centred as a whole for equal side margins. A logo-only ticket keeps the logo flush left with a thin Bordeaux rule filling the remaining width. With no image at all, only the `1.1 mm` `#881337` rule is drawn and the body starts immediately below it.
- **Body notes:** the title, short Bordeaux rule, French date/venue, optional `TARIF` badge and bottom-anchored monospace `#0001` now start under the band. The sharp QR block is vertically centred in the remaining body, with quiet zones of `2.5 / 2.5 / 2 mm`. The paid badge stays on the ticket-number row, right-aligned against the QR gap, and a free event still draws nothing.
- **Image pipeline:** `loadImage` no longer accepts a cover ratio and `rasterizeImage` keeps full natural pixels (longest side capped at `1400 px`), so jsPDF receives the true proportions.
- **PDF validation:** the Node harness (stubbed canvas, `pngjs`, real QR generation) produced 6/8/10 tickets per page for square `600x600`, wide `1200x400`, vertical `400x700`, ultra-tall `300x1200`, logo-only, no-image, free, paid and long-title/long-venue events. `pdftoppm` and `pdftotext -bbox` checks confirmed preserved bitmap dimensions in the PDF, no crop, balanced lockup margins, no text/QR collisions, `TARIF` only at 6 and 8 per page, and zero price output on free tickets.
- **Verification:** `npx tsc -b --force` and `npm run build` both passed (exit code 0, 2542 modules transformed; only the existing non-blocking chunk-size warning).

### 2026-12-06 — PDF Tickets: Full-Bleed Banner + Top-Right QR
- **Files modified:** `src/lib/pdfGenerator.ts`, `TASKS.md`.
- **Sheet geometry:** outer margin reduced to `5 mm` (usable `200 x 287 mm`); cells stay flush for `6` (`100 x 95.67 mm`), `8` (`100 x 71.75 mm`) and `10` (`100 x 57.40 mm`) tickets per page. Each cell keeps a `0.25 mm` dashed `#A8A29E` cut frame inset `0.4 mm`.
- **Full-bleed banner:** the event `banner_url` now fills 100 % of every cell. `rasterizeImage` centre-crops the bitmap to the exact cell ratio and draws it at ~300 DPI (`1181 x 1130 / 847 / 678 px` for 6/8/10), so jsPDF places a ready-made PNG with zero stretch, zero crop at draw time and no warm/white side band. Missing or broken banners fall back to a flat `#FAF8F5` Albâtre fill.
- **Removed event copy:** no title, date/time, location, price, `logo_url`, field labels or `TARIF` badge are drawn any more; `formatAriary` / `formatTicketDate` imports and the text helpers were dropped. `logo_url` is no longer fetched (verified: the PDF contains only the banner and QR images).
- **QR placement:** QR codes are generated at `512 px` with `margin: 0` and drawn in a pure-white square whose `1.5 mm` padding is the quiet zone, anchored `2.5 mm` from the cell's top and right edges. Bitmap sides are `26 / 23 / 20 mm`, i.e. ~500 / 565 / 650 PPI in the PDF.
- **Ticket number:** unchanged `#0001` format, Courier bold and bottom-left position (original `11 / 9.5 / 8 pt` and `6 / 4.5 / 4 mm` insets). A small white rounded cartouche (`#FFFFFF`, radius `1 mm`) is drawn behind it for contrast over any banner; the text sits exactly where it did before.
- **PDF validation:** the Node harness (stubbed canvas with a synthetic 3-band poster, `pngjs`, real QR generation) produced 6/8/10-page sheets for square `600x600`, wide `1200x400`, vertical `400x700` and no-banner events. `pdftoppm` renders at 200/400 DPI confirmed full-bleed coverage up to the cell corners, centred cover crops, sharp QR modules with pure-white quiet zones, readable cartouches and dashed cut lines; `pdfimages` confirmed the `1181 x …` 300 DPI banner and `512 px` QR; `pdftotext` returned only the ticket numbers.
- **Verification:** `npx tsc --noEmit`, `npx tsc -b --force` and `npm run build` all passed (exit code 0, 2542 modules transformed; only the existing non-blocking chunk-size warning).

### 2026-12-06 — Phase 11: Supabase VIP / Standard Categories (Migration 003)
- **Files created:** `supabase/migrations/003_vip_standard.sql`.
- **Files modified:** `src/types/database.ts`, `ARCHITECTURE.md`, `TASKS.md`.
- **Schema notes:**
  - `public.events.vip_ticket_price` is an `integer NOT NULL DEFAULT 0 CHECK (>= 0)`; `ticket_price` stays the Standard price, so existing events and payloads keep working with no data migration.
  - `public.tickets.ticket_type` is `text NOT NULL DEFAULT 'standard' CHECK (IN ('standard', 'vip'))`, so every previously generated ticket is automatically Standard.
  - A composite index `tickets_event_id_type_status_idx (event_id, ticket_type, status)` backs per-category counts.
  - `UNIQUE (event_id, ticket_number)` was left untouched on purpose: numbering stays event-wide, so VIP and Standard tickets share one sequence and `assign_ticket_range` keeps working across mixed categories. A catalog guard in the migration raises if that constraint ever disappears.
- **RPC notes:** `scan_ticket` was replaced additively. The single conditional `UPDATE ... RETURNING` still performs the atomic admission, and `ticket_type` was added to `RETURNING` and to the `valid`, `already_used`, `wrong_event` and `cancelled` JSON payloads. `owner_name`, `ticket_number` and `scanned_at` are unchanged; the `invalid` branch stays `{ "result": "invalid" }`. EXECUTE stays restricted to `authenticated`.
- **Type notes:** `TicketType`, `EventRecord.vip_ticket_price`, `TicketRecord.ticket_type` and an optional `ScanResult.ticket_type` were added. No `src/lib` change was required: inserts omit the new columns and PostgreSQL applies the defaults, while existing selects/casts remain valid (verified by the type-check).
- **SQL validation:** a disposable PostgreSQL 17 (Docker) was loaded with Supabase stubs + `schema.sql` + `002_enhancements.sql`, then `003_vip_standard.sql` was applied **twice**. Assertions confirmed defaults, both CHECK constraints, index and unique constraint presence, shared numbering (a VIP duplicate number is rejected), `assign_ticket_range` over mixed categories, all five `scan_ticket` branches including `ticket_type`, and anonymous rejection. All assertions passed.
- **Verification:** `npx tsc --noEmit` and `npm run build` both passed (exit code 0, 2542 modules transformed; only the existing non-blocking chunk-size warning). Phase 12 was not started.

### 2026-12-06 — Phase 12: VIP / Standard Pricing, Generation, Stats & Banner-Proportioned PDF
- **Files created:** `src/components/ui/TicketTypeBadge.tsx`.
- **Files modified:** `src/lib/events.ts`, `src/lib/tickets.ts`, `src/lib/pdfGenerator.ts`, `src/lib/scanFeedback.ts`, `src/components/admin/EventFormModal.tsx`, `src/components/admin/TicketBatchPanel.tsx`, `src/components/admin/EventStatsBar.tsx`, `src/components/admin/TicketTable.tsx`, `src/components/scanner/ScanResultOverlay.tsx`, `src/pages/admin/AdminDashboardPage.tsx`, `src/pages/admin/EventDetailPage.tsx`, `src/pages/controller/ScannerPage.tsx`, `ARCHITECTURE.md`, `DESIGN.md`, `TASKS.md`.
- **Pricing:** `EventFormModal` now has two Ariary `PriceField`s (« Prix du billet Standard (Ar) » / « Prix du billet VIP (Ar) »), each validated as a whole integer `>= 0` with a French error and a live `formatAriary` preview (`Gratuit` at 0). `EventPayload` and `createEvent`/`updateEvent` persist `vip_ticket_price`; the dashboard rows and the event detail header show a Standard/VIP price pair with the VIP label in Bordeaux.
- **Generation:** `generateTicketBatch(eventId, count, ticketType)` inserts one category per batch while deriving the start number from the event-wide `MAX(ticket_number) + 1`, so the shared `#0001…` sequence stays gap-free. `TicketBatchPanel` exposes a segmented Standard/VIP selector, shows the matching read-only tariff, and names the created range in the French success toast.
- **Export:** `listValidTickets(eventId, ticketType)` re-reads only valid tickets of the selected category before printing. `TicketBatchPanel` has a second category selector with live per-category valid counts and exports one file per category, e.g. `billets-<slug>-vip-8-par-page.pdf`.
- **PDF geometry:** `pdfGenerator.ts` no longer crop-fits the banner into A4 cells. The banner's `naturalWidth / naturalHeight` defines the ticket ratio; `computeSheetGeometry` picks the largest 2-column grid that fits `200 x 287 mm`, centres it, and `rasterizeBanner` redraws the bitmap at ~300 DPI using that same ratio (source-crop arguments removed). Densities remain 6/8/10 per page, cells keep a `2.5 mm` inset QR in its white quiet zone, the bottom-left numbered cartouche and one dashed cut grid exactly on the ticket boundaries; the banner-less fallback keeps the 5 mm Albâtre grid.
- **Stats:** `EventStatsBar` now issues six `head` counts (created / scanned / remaining per category), sums them into the total, and renders a 4-cell KPI strip plus a `Répartition par catégorie` table (créés, scannés, restants, présence) and a `Recettes` table (encaissées, potentielles) with Standard/VIP/Total rows. Revenue uses each category's own tariff: collected = `scanned × price`, potential = `(scanned + valid) × price`. Realtime subscription and manual refresh are unchanged.
- **Table & scanner:** `TicketTable` gains a `Catégorie` column (shared `TicketTypeBadge`), a `Toutes / Standard / VIP` filter, and a mobile badge line. `scanFeedback` carries `ticketType`; the result overlay prints `BILLET STANDARD` / `BILLET VIP` (VIP = solid white chip + Bordeaux `Crown`), and the recent-scan history shows the same badge.
- **PDF validation:** a Node harness at `/tmp/opencode/pdf-check4` (stubbed canvas, synthetic banner with black source edges + saturated bands, `pngjs`) generated 6/8/10 sheets for square `600x600`, wide `1200x400`, vertical `400x700` and no-banner events. `pdftoppm` at 200 DPI was analysed programmatically: all 12 cases passed — content bbox matches the ratio-derived grid within 3 px, margins are symmetric, the source frame is present on all four edges of every cell (no crop/stretch), no pale band appears 3 mm inside any cell (no letterbox), and the dashed cut grid sits on the ticket boundaries. Visual contact sheets confirmed circular discs (no distortion) for every banner shape.
- **Verification:** `npx tsc --noEmit` exited 0 and `npm run build` passed (exit code 0, 2543 modules transformed; only the existing non-blocking chunk-size warning).

### 2026-12-06 — Phase 13: Supabase Payment Status (Migration 004)
- **Files created:** `supabase/migrations/004_payment_status.sql`.
- **Files modified:** `src/types/database.ts`, `ARCHITECTURE.md`, `TASKS.md`.
- **Model:** `tickets.payment_status` (`unpaid` default / `paid`) and `tickets.paid_at` are strictly orthogonal to `tickets.status` (`valid` / `used` / `cancelled`). A ticket can be paid but not yet scanned, or scanned but still unpaid; neither state overwrites the other.
- **Indexes:** `tickets_event_id_type_payment_idx (event_id, ticket_type, payment_status)` for per-category payment counts and `tickets_event_id_owner_idx (event_id, owner_id)` for owner-level actions and the per-owner view.
- **`assign_ticket_range`:** the five-argument overload is dropped and replaced by a six-argument version (`p_payment_status text DEFAULT 'unpaid'`). Keeping both would have made a five-argument call ambiguous in PostgreSQL, so the old call sites keep working through the default. `'paid'` sets `payment_status = 'paid'` and `paid_at = COALESCE(paid_at, now())` on the range and returns `payment_status`; `'unpaid'` (or the default) only links the range and deliberately leaves an existing payment state untouched, so assigning a range can never silently un-pay settled tickets. The scan `status` and `scanned_at` are never written by this RPC.
- **`update_tickets_payment_status`:** new admin-only `SECURITY DEFINER` RPC performing one atomic `UPDATE` (no read-then-write race). Targets an explicit `p_ticket_ids` list, every non-cancelled ticket of `p_owner_id`, or their intersection when both are supplied; an empty target is rejected. `cancelled` tickets are skipped, `status` / `scanned_at` are absent from the `SET` list, `'paid'` uses `COALESCE(paid_at, now())` (re-marking keeps the first date) and `'unpaid'` resets `paid_at` to `NULL`. Returns `{ "updated_count", "payment_status" }`.
- **`scan_ticket`:** same single conditional `UPDATE` as 003, still only writing `status` / `scanned_at` / `scanned_by`, so a scan can never change `payment_status` or `paid_at`. `payment_status` is added to the `RETURNING`/fallback `SELECT` and to the `valid`, `already_used`, `wrong_event` and `cancelled` payloads while `ticket_type`, `owner_name`, `ticket_number` and `scanned_at` are preserved; `invalid` stays `{ result: 'invalid' }`.
- **TypeScript:** added `PaymentStatus = 'unpaid' | 'paid'`, `TicketRecord.payment_status`, `TicketRecord.paid_at` and optional `payment_status` on the four ticket-bearing `ScanResult` variants. `src/lib/tickets.ts` already selects `*`, so no query or payload change was required; no UI component was touched (reserved for Phase 14).
- **SQL validation:** a PostgreSQL 17 harness at `/tmp/opencode/sql-check004` applied `stubs.sql`, `schema.sql`, `002`, `003`, then `004` **twice in a row** without errors. Assertions covered: column/type/default/`CHECK` (invalid `payment_status` rejected), both indexes, new tickets defaulting to `unpaid` with `paid_at = NULL`, the five-argument `assign_ticket_range` call, paid assignment settling only payment while leaving `status = 'valid'` and `scanned_at = NULL`, unpaid assignment preserving an earlier `paid_at`, owner bulk paid/unpaid (cancelled ticket skipped, used ticket keeps `status` and `scanned_at`, re-marking keeps the first `paid_at`), ticket-list paid/unpaid, cancelled-only and other-event lists updating nothing, invalid/empty target validation, controller and anonymous callers rejected with `42501`, a paid + valid ticket remaining `paid` after a scan (same `paid_at`), scanning an unpaid ticket admitting it without paying it, and `already_used` / `wrong_event` / `cancelled` payloads carrying `payment_status`. Harness output: `ALL 004 CHECKS PASSED`.
- **Docs:** `ARCHITECTURE.md` now lists `004_payment_status.sql` in the tree and migration order, documents the new ticket columns/indexes, the payment model, the updated `assign_ticket_range`, `update_tickets_payment_status`, the `scan_ticket` payloads and the paid-only revenue semantics planned for Phase 14. Phase 13 and 14 checklists were added to `TASKS.md` without changing Phases 1–12.
- **Verification:** `npx tsc --noEmit` exited 0 and `npm run build` exited 0 (only the pre-existing chunk-size warning). Phase 14 was not started.

### 2026-12-07 — Phase 14: Admin Payment Management UI, Payment-Aware Stats & Owner Ticket View
- **Files created:** `src/components/ui/PaymentStatusBadge.tsx` (shared `Payé` / `Non payé` badge with optional `paid_at`), `src/components/ui/TicketStatusBadge.tsx` (shared scan badge extracted from the table).
- **Files modified:** `src/lib/tickets.ts`, `src/components/admin/EventStatsBar.tsx`, `src/components/admin/TicketTable.tsx`, `src/components/admin/TicketOwnersPanel.tsx`, `src/components/admin/ConfirmDialog.tsx` (new `tone="neutral"`), `src/pages/admin/EventDetailPage.tsx` (`eventId` prop to the table), `ARCHITECTURE.md`, `DESIGN.md`, `TASKS.md`.
- **Key notes:**
  - `src/lib/tickets.ts` adds `updateTicketsPaymentStatus(eventId, paymentStatus, { ticketIds?, ownerId? })` with result/target types, fast-fails with a French message when no target is given, and accepts an optional `paymentStatus` on `assignTicketRange` (forwarded as `p_payment_status`, omitted means `unpaid` server-side). RPC failures flow through `getRpcErrorMessage`.
  - `EventStatsBar` now issues five `head: true` counts per category (created, used, valid, paid non-cancelled, unpaid non-cancelled), keeping Realtime plus the manual refresh. The KPI strip shows created / scanned / not scanned / attendance rate / paid / unpaid, and the two hairline tables split Standard, VIP and Total.
  - Revenue is payment-only: collected = every paid non-cancelled ticket × its category tariff (scanned or not, so no-shows stay counted), pending = unpaid non-cancelled × tariff, potential = paid + unpaid active × tariff. The Total row sums the two category revenues because the tariffs differ, and the footnote states the rule explicitly; cancelled tickets are excluded everywhere and revenue is never reduced by a missing scan.
  - `TicketTable` gains the `Paiement` badge + `paid_at`, the `Paiement : tous / Payés / Non payés` filter, a per-row toggle disabled for cancelled tickets, and checkbox selection with bulk `Marquer payés` / `Marquer non payés`. Bulk selection is page-scoped for the header checkbox, deselects on filter changes, excludes cancelled tickets and reports how many were ignored. Payment confirmations use the new neutral dialog so the action does not read as destructive.
  - `TicketOwnersPanel` adds the initial `Non payé` / `Payé` choice (passed to `assign_ticket_range`), per-owner counters (`X payés / Y`, `Z scannés / Y`, cancelled when non-zero), owner-wide paid/unpaid actions via `p_owner_id` behind a neutral confirmation, and an accessible disclosure (`aria-expanded` / `aria-controls`) listing every ticket with number, category, scan status, payment status and payment date, including empty states.
  - `ARCHITECTURE.md` revenue semantics were rewritten to the paid-non-cancelled formula, and `DESIGN.md` gained a Payment Language subsection (emerald paid, amber unpaid, neutral confirmations, owner disclosure).
- **Verification:** `npx tsc --noEmit` exited 0 and `npm run build` exited 0 (only the pre-existing chunk-size warning). Only Phase 14 was modified.

### 2026-12-07 — PDF Ticket Sheet Refactor: Visual Zone + Dedicated QR/Number Footer
- **Files modified:** `src/lib/pdfGenerator.ts`, `TASKS.md`. No other source file, `DESIGN.md` or `ARCHITECTURE.md` change was needed for this layout refactor.
- **Two stacked zones:** each ticket is now a banner zone plus a dedicated footer, so nothing is ever printed on the poster. The banner is drawn at its exact `naturalWidth / naturalHeight` ratio (never cropped, stretched or letterboxed) and carries no title, date, place, price, logo, number or QR. A missing or unreadable banner falls back to a full-width `#FAF8F5` Albâtre panel at 16:9; a tainted bitmap recomputes the sheet for that same fallback instead of aborting the export.
- **Footer:** pure-white `#FFFFFF` band, exactly as wide as the banner (`ticketWidth`), separated from the visual by a `0.15 mm` `#E7E2DA` hairline whose stroke starts *below* the banner edge so no source pixel is shaved. Height is 16–21 mm (`18 %` of the slot height, clamped). The number sits on the left, vertically centred (Courier bold, `#1C1917`, 8–11 pt scaled from the band, width-capped by the free space) and the QR on the right, vertically centred (512 px PNG, `margin: 0`, lossless `addImage 'SLOW'`, `1.2 mm` explicit quiet zone, 13.5–18.5 mm and at most 45 % of `ticketWidth`).
- **Layout optimisation:** `computeSheetGeometry` probes portrait `210 × 297` and landscape `297 × 210` against the two matching grids (`2×3/3×2`, `2×4/4×2`, `2×5/5×2`), deducts the footer from the slot before fitting the visual, and keeps the combination that maximises the printed banner surface while preferring a layout whose QR stays in the scannability window. The jointive grid is centred (`originX/originY`); dashed `0.2 mm` `#A8A29E` guides are stroked exactly on the real `ticketWidth × ticketHeight` contours.
- **Partial sheets:** cut guides are now drawn per printed ticket and shared edges are stroked once, so a half-filled last page is outlined only around the tickets that exist (no phantom frame around empty slots).
- **Degenerate ratios:** extremely narrow tickets (e.g. 1:10 posters) cap the QR at 45 % of the ticket width instead of overflowing, shrink the number insets, and omit the number when Courier would fall under 5 pt rather than print an unreadable overlap.
- **Validation:** a disposable Node harness (stubbed canvas/Image/fetch, synthetic posters) generated 15 PDFs — 6/8/10 per page × vertical ~2:3, square 1:1, wide 3:1, no banner and broken URL — two pages each. All 30 pages rendered at 300 DPI passed programmatic checks: poster zone untouched (no white/beige overlay), footer width/height/hairline, QR square and inside the band (first QR pixel-identical to the `qrcode` source), number present without touching the QR, cut guides on the measured contours with symmetric margins. Edge cases also passed: last pages holding 1, 2, 3 or 6 tickets (no phantom guides), a 6-digit number, and 1:10 / 10:1 posters. Visual inspection confirmed the stacked anatomy, the clean seam under the banner and the sharp QR/number alignment.
- **Verification:** `npx tsc --noEmit` exited 0 and `npm run build` exited 0 (2545 modules transformed; only the pre-existing chunk-size warning).

