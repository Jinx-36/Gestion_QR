# ARCHITECTURE.md — Folder Structure, Database Schema & Contracts

---

## 1. Directory & File Structure

```text
passcheck/
├── AGENTS.md                       # Master rules for AI agents
├── ARCHITECTURE.md                 # This file (structure & technical contracts)
├── DESIGN.md                       # Visual system & UI rules
├── TASKS.md                        # Step-by-step checklist + work log
├── .env.example                    # Required Supabase environment variables
├── index.html                      # Loads Inter & JetBrains Mono fonts, lang="fr"
├── package.json
├── tailwind.config.js (or v4 CSS)
├── tsconfig.json
├── vite.config.ts
├── supabase/
│   ├── schema.sql                  # Base SQL: tables, RLS, storage bucket, RPC
│   ├── migrations/
│   │   ├── 002_enhancements.sql    # Pricing, ticket owners, range/reset RPCs
│   │   ├── 003_vip_standard.sql    # VIP price, ticket categories, scan_ticket update
│   │   └── 004_payment_status.sql  # Payment status/paid_at, payment RPCs, scan_ticket update
│   └── functions/
│       └── manage-users/
│           └── index.ts            # Secure admin account CRUD (service role, JWT check)
└── src/
    ├── main.tsx                    # React root entry
    ├── App.tsx                     # Router & role-based route guards
    ├── index.css                   # Tailwind imports & base styles
    ├── lib/
    │   ├── supabase.ts             # Typed Supabase client initialization
    │   ├── users.ts                # manage-users Edge Function client + French errors
    │   ├── pdfGenerator.ts         # jsPDF + qrcode banner-proportioned A4 sheet builder (6/8/10)
    │   ├── scanFeedback.ts         # ScanResult -> French overlay/history model (incl. category)
    │   ├── tickets.ts              # Category-aware batch generation, listing, cancel, export source
    │   ├── events.ts               # Event CRUD, uploads, ticket summaries
    │   └── soundFeedback.ts        # Web Audio API beep + navigator.vibrate feedback
    ├── types/
    │   └── database.ts             # TypeScript types matching Supabase schema & RPC results
    ├── context/
    │   └── AuthContext.tsx         # Session state, profile/role fetching, signIn/signOut
    ├── components/
    │   ├── layout/
    │   │   ├── AdminLayout.tsx     # Desktop-first shell for Admin views
    │   │   └── ControllerLayout.tsx# Mobile-first shell for Controller scanner
    │   ├── auth/
    │   │   └── ProtectedRoute.tsx  # Role-based access guard ('admin' | 'controller')
    │   ├── admin/
    │   │   ├── EventFormModal.tsx  # Create/Edit event, Standard + VIP prices, logo/banner
    │   │   ├── EventStatsBar.tsx   # Standard/VIP/Total attendance + revenue ledger
    │   │   ├── TicketBatchPanel.tsx# Category-aware generation + per-category PDF export
    │   │   ├── TicketTable.tsx     # Searchable/filterable list with category column/filter
    │   │   └── UserFormModal.tsx   # Create/Edit organizer account dialog
    │   ├── ui/
    │   │   └── TicketTypeBadge.tsx # Shared Standard / VIP badge (Bordeaux + Crown for VIP)
    │   └── scanner/
    │       ├── QrCameraScanner.tsx # html5-qrcode wrapper with 2s anti-bounce cooldown
    │       └── ScanResultOverlay.tsx# High-contrast Green/Red/Amber result feedback
    └── pages/
        ├── LoginPage.tsx           # Email + password login (no public signup)
        ├── admin/
        │   ├── AdminDashboardPage.tsx # Event list & creation entry point
        │   ├── EventDetailPage.tsx    # Single event stats, ticket batch, PDF export, list
        │   └── UsersManagementPage.tsx# Organizer account list, create/edit/delete
        └── controller/
            └── ScannerPage.tsx     # Event selector + live mobile QR scanner
```

---

## 2. Supabase Database Schema (`supabase/schema.sql` + migrations)

> **Migration order:** run `supabase/schema.sql` first, then
> `supabase/migrations/002_enhancements.sql`, then
> `supabase/migrations/003_vip_standard.sql`, then
> `supabase/migrations/004_payment_status.sql`. All files are idempotent and must
> be executed in the Supabase SQL Editor.

### Tables

1. **`public.profiles`** (linked 1:1 to `auth.users`)
   - `id` `uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`
   - `full_name` `text NOT NULL DEFAULT ''`
   - `role` `text NOT NULL CHECK (role IN ('admin', 'controller'))`
   - `created_at` `timestamptz NOT NULL DEFAULT now()`

2. **`public.events`**
   - `id` `uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `title` `text NOT NULL`
   - `event_date` `timestamptz NOT NULL`
   - `location` `text NOT NULL`
   - `logo_url` `text` (nullable, public URL from `event-assets` bucket)
   - `banner_url` `text` (nullable, public URL from `event-assets` bucket)
   - `ticket_price` `integer NOT NULL DEFAULT 0 CHECK (ticket_price >= 0)` (Ariary, migration 002) — **Standard** price
   - `vip_ticket_price` `integer NOT NULL DEFAULT 0 CHECK (vip_ticket_price >= 0)` (Ariary, migration 003)
   - `created_by` `uuid REFERENCES public.profiles(id) ON DELETE SET NULL`
   - `created_at` `timestamptz NOT NULL DEFAULT now()`

3. **`public.tickets`**
   - `id` `uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `event_id` `uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE`
   - `ticket_number` `integer NOT NULL` (sequential per event: 1, 2, 3...)
   - `qr_token` `uuid NOT NULL UNIQUE DEFAULT gen_random_uuid()`
   - `status` `text NOT NULL DEFAULT 'valid' CHECK (status IN ('valid', 'used', 'cancelled'))`
   - `ticket_type` `text NOT NULL DEFAULT 'standard' CHECK (ticket_type IN ('standard', 'vip'))` (migration 003)
   - `payment_status` `text NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid'))` (migration 004) — **payment** state, fully independent from `status`
   - `paid_at` `timestamptz` (nullable, migration 004; `NULL` while `unpaid`)
   - `scanned_at` `timestamptz` (nullable)
   - `scanned_by` `uuid REFERENCES public.profiles(id) ON DELETE SET NULL` (nullable)
   - `owner_id` `uuid REFERENCES public.ticket_owners(id) ON DELETE SET NULL` (nullable, migration 002)
   - `created_at` `timestamptz NOT NULL DEFAULT now()`
   - `UNIQUE (event_id, ticket_number)` — **event-wide**, shared by VIP and Standard tickets
   - Index on `qr_token`, `event_id`, `(event_id, status)`, `owner_id`, `(event_id, ticket_type, status)` (migration 003), `(event_id, ticket_type, payment_status)` and `(event_id, owner_id)` (migration 004).

4. **`public.ticket_owners`** (migration 002)
   - `id` `uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `event_id` `uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE`
   - `full_name` `text NOT NULL CHECK (length(btrim(full_name)) > 0)`
   - `contact` `text NOT NULL DEFAULT ''` (free text: phone, email, ...)
   - `created_at` `timestamptz NOT NULL DEFAULT now()`
   - Index `ticket_owners_event_id_idx` on `event_id`.
   - One row per assigned contiguous ticket range; `tickets.owner_id` links the
     range to its owner. Deleting an event cascades both tables.

### Storage Bucket
- Bucket name: **`event-assets`** (public read for PDF image embedding, authenticated `admin` write/delete).

### VIP / Standard Ticket Categories (migration 003)

Migration `003_vip_standard.sql` is idempotent and must run after `schema.sql`
and `002_enhancements.sql`.

- `public.events.vip_ticket_price` holds the VIP price in Ariary (integer,
  `>= 0`, default `0`). The existing `ticket_price` column remains the Standard
  price, so older events and clients keep working without a data migration.
- `public.tickets.ticket_type` is `'standard'` (default) or `'vip'`, protected by
  a `CHECK` constraint. A composite index `(event_id, ticket_type, status)`
  backs per-category attendance and revenue counts.
- **Numbering stays event-wide.** `UNIQUE (event_id, ticket_number)` is left
  untouched, so VIP and Standard tickets share one sequence (`#0001`, `#0002`,
  ...) with no duplication or numbering conflict. `assign_ticket_range` therefore
  keeps working on contiguous ranges regardless of category.
- `public.scan_ticket` returns `ticket_type` in every ticket-bearing branch
  (`valid`, `already_used`, `wrong_event`, `cancelled`) without removing any
  existing field (`owner_name`, `ticket_number`, `scanned_at`).
- `src/types/database.ts` mirrors the migration with `TicketType`,
  `EventRecord.vip_ticket_price`, `TicketRecord.ticket_type` and an optional
  `ticket_type` on the matching `ScanResult` variants (optional so older RPC
  payloads stay compatible).
- **Application contract (Phase 12):**
  - `EventPayload` and `createEvent`/`updateEvent` persist both
    `ticket_price` (Standard) and `vip_ticket_price` (VIP).
  - `generateTicketBatch(eventId, count, ticketType)` inserts `count` rows of
    one category in a single `INSERT`; the start number is still derived from
    `MAX(ticket_number) + 1`, so the sequence stays shared and gap-free across
    categories.
  - `listEventTickets`/`fetchEventTickets` accept an optional `ticketType`
    filter, and `listValidTickets(eventId, ticketType)` is the export source.
  - `EventStatsBar` sums Standard and VIP head-counts into the event total and
    prices each category with its own tariff:
    collected = `scanned × price`, potential = `(scanned + valid) × price`.
  - `TicketTypeBadge` (Bordeaux + `Crown` for VIP, neutral + `Ticket` for
    Standard) is the single shared category indicator across the admin table,
    the scanner overlay and the recent-scan history.

### Payment Status (migration 004)

Migration `004_payment_status.sql` is idempotent and must run after `schema.sql`,
`002_enhancements.sql` and `003_vip_standard.sql`.

**Two orthogonal states.** `tickets.status` (`valid` / `used` / `cancelled`)
says whether a ticket may enter the venue. `tickets.payment_status`
(`unpaid` / `paid`) says whether it was paid for. They never overwrite each
other: a ticket can be `paid` + `valid` (sold, not yet scanned) or `unpaid` +
`used` (admitted, still owed). `paid_at` is set when the ticket becomes `paid`
and reset to `NULL` when it returns to `unpaid`.

- `public.tickets.payment_status`: `text NOT NULL DEFAULT 'unpaid'`, `CHECK
  (payment_status IN ('unpaid', 'paid'))`. The default keeps every existing
  ticket unpaid and every older client compatible.
- `public.tickets.paid_at`: `timestamptz NULL`.
- Composite indexes `(event_id, ticket_type, payment_status)` for payment
  head-counts per category and `(event_id, owner_id)` for owner-level payment
  actions.
- `public.assign_ticket_range(...)` gains a sixth optional argument
  `p_payment_status text DEFAULT 'unpaid'`. The five-argument signature keeps
  working (the old overload is replaced by this one), `'paid'` sets
  `payment_status = 'paid'` and `paid_at = COALESCE(paid_at, now())` on the
  assigned range, and `status` / `scanned_at` are never touched.
- `public.update_tickets_payment_status(p_event_id uuid, p_payment_status text,
  p_ticket_ids uuid[] DEFAULT NULL, p_owner_id uuid DEFAULT NULL)` is the only
  payment write path. It targets either an explicit ticket list or every
  non-cancelled ticket of one owner, ignores `cancelled` rows, preserves
  `status` and `scanned_at`, and returns
  `{ "updated_count": 12, "payment_status": "paid" }`.
- `public.scan_ticket` never writes `payment_status` / `paid_at`; it only adds
  `payment_status` to the `valid`, `already_used`, `wrong_event` and `cancelled`
  payloads.
- `src/types/database.ts` mirrors this with `PaymentStatus`,
  `TicketRecord.payment_status`, `TicketRecord.paid_at` and an optional
  `payment_status` on the matching `ScanResult` variants.
- **Revenue semantics (Phase 14):** payment and attendance are orthogonal, so
  revenue never depends on a scan.
  - `Recettes encaissées` = **every paid, non-cancelled ticket**
    (`payment_status = 'paid' AND status <> 'cancelled'`) × the category
    tariff, **scanned or not**. A no-show who already paid therefore stays
    fully counted, and no amount is ever subtracted because a ticket was not
    scanned.
  - `Recettes en attente` = every unpaid, non-cancelled ticket
    (`payment_status = 'unpaid' AND status <> 'cancelled'`) × the category
    tariff.
  - `Recettes potentielles` = paid + unpaid active tickets × the category
    tariff (collected + pending), explicitly labelled in the UI.
  - Each ticket is priced with its own category tariff (`ticket_price` for
    Standard, `vip_ticket_price` for VIP); the Total row sums both categories,
    so it is never derived from a single price. Cancelled tickets are excluded
    from every payment counter and every revenue figure.
  - The client computes this from `head: true` count queries (five per
    category) and refreshes through Realtime plus a manual button.

---

## 3. Row Level Security (RLS) Contract

- **RLS MUST be enabled** on `profiles`, `events`, `tickets`, and `ticket_owners`.
- Helper SQL function `public.is_admin()` (`SECURITY DEFINER`) checks whether `auth.uid()` has `role = 'admin'` in `public.profiles`.
- **Unauthenticated users (`anon`):** Zero read/write permissions on all tables.
- **`profiles`:**
  - Authenticated users can `SELECT` their own profile (`id = auth.uid()`).
  - Admins can `SELECT` all profiles.
  - No `INSERT`/`UPDATE`/`DELETE` policy exists: account management goes
    through the `manage-users` Edge Function, which verifies the caller is an
    admin and then uses the service-role key (see section 8).
- **`events`:**
  - Authenticated users (`admin` and `controller`) can `SELECT` events.
  - Only `admin` can `INSERT`, `UPDATE`, `DELETE`.
- **`tickets`:**
  - Only `admin` can `SELECT`, `INSERT`, `UPDATE`, `DELETE` directly.
  - `controller` does **NOT** need direct `UPDATE` rights on `tickets` — all scans go through the atomic `scan_ticket` RPC function.
- **`ticket_owners`:**
  - Only `admin` can `SELECT`, `INSERT`, `UPDATE`, `DELETE`.
  - `controller` has **zero** direct access; the owner name is read inside the
    `SECURITY DEFINER` `scan_ticket` RPC.

---

## 4. Atomic Scan RPC Contract (`scan_ticket`)

```sql
scan_ticket(p_qr_token uuid, p_event_id uuid) RETURNS jsonb
```

- Defined with `SECURITY DEFINER` so authenticated `controller` and `admin` users can validate tickets without exposing raw table write access.
- Verifies `auth.uid()` exists in `public.profiles`.
- Performs a single atomic `UPDATE`:
  ```sql
  UPDATE public.tickets
  SET status = 'used', scanned_at = now(), scanned_by = auth.uid()
  WHERE qr_token = p_qr_token
    AND event_id = p_event_id
    AND status = 'valid'
  RETURNING ticket_number, scanned_at, owner_id;
  ```
- Migration 002 adds `owner_id` to `RETURNING` so the owner name can be looked up
  for the `valid` branch.
- Migration 003 adds `ticket_type` (`'standard'` or `'vip'`) to every
  ticket-bearing branch. `RETURNING` now also reads `ticket_type`.
- Migration 004 adds `payment_status` to the same branches. The scan `UPDATE`
  only touches `status`, `scanned_at` and `scanned_by` — `payment_status` and
  `paid_at` are read-only for the scanner and are never modified by a scan.
- **Return JSON shapes** (`owner_name`, `ticket_type` and `payment_status` are
  nullable in the TypeScript types for backward compatibility):
  - Success: `{ "result": "valid", "ticket_number": 42, "scanned_at": "...", "owner_name": "Aina", "ticket_type": "vip", "payment_status": "paid" }`
  - Already used: `{ "result": "already_used", "ticket_number": 42, "scanned_at": "...", "owner_name": "Aina", "ticket_type": "standard", "payment_status": "unpaid" }`
  - Wrong event: `{ "result": "wrong_event", "ticket_number": 42, "owner_name": "Aina", "ticket_type": "vip", "payment_status": "paid" }`
  - Cancelled: `{ "result": "cancelled", "ticket_number": 42, "owner_name": "Aina", "ticket_type": "standard", "payment_status": "unpaid" }`
  - Unknown token: `{ "result": "invalid" }`
  - `owner_name` is looked up with a `LEFT JOIN public.ticket_owners` and is
    `null` when the ticket has no assigned owner.
- `owner_name` is optional in the `ScanResult` TypeScript union so older RPC
  payloads (without the field) remain compatible.

---

## 5. Ticket Owner, Range & Payment RPC Contracts (Migrations 002 & 004)

All functions are `SECURITY DEFINER`, revoke `PUBLIC` execute and grant
`authenticated` only. Each one verifies `auth.uid()` has `role = 'admin'`
inside PostgreSQL before doing anything.

### `assign_ticket_range`

```sql
assign_ticket_range(
  p_event_id uuid,
  p_full_name text,
  p_contact text,
  p_range_start integer,
  p_range_end integer,
  p_payment_status text DEFAULT 'unpaid'   -- migration 004
) RETURNS jsonb
```

- Rejects `p_range_start < 1` and `p_range_start > p_range_end`.
- Locks the event row (`FOR UPDATE`) then every ticket of the range, so parallel
  assignments and resets are serialized per event.
- Requires the whole range to exist: `count(tickets in range)` must equal
  `p_range_end - p_range_start + 1` (no gaps).
- Rejects the range if any ticket already has an `owner_id` (anti-overlap) or if
  any ticket is `used` / `cancelled`; each refusal raises an explicit French
  error message.
- Creates the owner row and sets `owner_id` on the whole range atomically.
- Migration 004 adds `p_payment_status` (default `'unpaid'`, so the historical
  five-argument call is unchanged). Only `'unpaid'` and `'paid'` are accepted;
  `'paid'` additionally sets `payment_status = 'paid'` and
  `paid_at = COALESCE(paid_at, now())` while leaving `status` / `scanned_at`
  untouched.
- Returns `{ "owner_id", "full_name", "contact", "range_start", "range_end", "ticket_count" }`.

### `update_tickets_payment_status` (Migration 004)

```sql
update_tickets_payment_status(
  p_event_id uuid,
  p_payment_status text,
  p_ticket_ids uuid[] DEFAULT NULL,
  p_owner_id uuid DEFAULT NULL
) RETURNS jsonb
```

- Admin-only `SECURITY DEFINER` function; rejects anything but `'unpaid'` /
  `'paid'` and requires at least one of `p_ticket_ids` / `p_owner_id`.
- Locks the targeted ticket rows (`FOR UPDATE`) inside a single statement, so
  parallel "mark as paid" clicks cannot interleave.
- `cancelled` tickets are skipped. `status` (`valid` / `used`) and `scanned_at`
  are preserved exactly, so payment never alters attendance.
- `'paid'` sets `payment_status = 'paid'` and
  `paid_at = COALESCE(paid_at, now())` (re-marking an already paid ticket keeps
  its original date). `'unpaid'` sets `payment_status = 'unpaid'` and
  `paid_at = NULL`.
- Returns `{ "updated_count": 12, "payment_status": "paid" }`.

### `reset_event_tickets`

```sql
reset_event_tickets(p_event_id uuid) RETURNS jsonb
```

- Admin-only and locks the event row with the same order as
  `assign_ticket_range`.
- Deletes all tickets of the event, then all its owners (tickets first because
  `tickets.owner_id` uses `ON DELETE SET NULL`).
- Returns `{ "deleted_tickets": 120, "deleted_owners": 3 }`.
- Ticket generation reads the current maximum `ticket_number`, so the next batch
  restarts at `#0001` with no counter to maintain.

---

## 6. Configurable A4 PDF Export Contract (`src/lib/pdfGenerator.ts`)

- Accepts:
  - `event: EventRecord`
  - `tickets: TicketRecord[]` — already filtered to one category by the caller
  - `ticketsPerPage: 6 | 8 | 10`
  - `ticketType: 'standard' | 'vip'` — printed in the file name
  - `onProgress?: (completed, total) => void`
- **Cell geometry follows the banner, not the page.** The banner's natural
  `width / height` ratio defines the ticket ratio. The generator computes the
  largest 2-column grid that fits the A4 printable area (`200mm x 287mm`, 5 mm
  printer-safe margin), centres it, and draws each banner at that exact ratio.
  Nothing is stretched, nothing is cropped, and no letterbox band is reserved
  inside a ticket. Rows stay 3 / 4 / 5 for 6 / 8 / 10 tickets per page. A
  banner-less event falls back to the full 5 mm grid filled with `#FAF8F5`.
- **Ticket anatomy:** full-bleed banner; QR code in a pure-white square anchored
  2.5 mm from the top-right corner (bitmap generated with `margin: 0` so the
  quiet zone is drawn by jsPDF, not baked into the PNG); ticket number in a
  small white cartouche at the bottom-left; one dashed warm-grey cut grid per
  page drawn exactly on the ticket boundaries (`#A8A29E`, shared edges drawn
  once).
- **QR generation:** `qrcode.toDataURL(ticket.qr_token, { margin: 0, width: 512,
  errorCorrectionLevel: 'M' })`, one at a time and yielding every 20 tickets so
  long exports do not freeze the UI.
- **Banner rasterisation:** CORS-safe `fetch` -> blob -> `Image` (direct
  `Image` retry as fallback), decoded at its natural size then redrawn on a
  canvas at ~300 DPI for the final cell width; the canvas height is derived
  from the same natural ratio, never from a crop. A missing or unreadable
  banner never blocks the export.
- **Downloads:** `billets-<event-slug>-<standard|vip>-<ticketsPerPage>-par-page.pdf`.
- `listValidTickets(eventId, ticketType)` re-reads valid tickets of the selected
  category right before export, so a ticket cancelled in another tab is never
  printed as valid. Standard and VIP are always exported as separate files.


---

## 7. Environment Variables (`.env.example`)

```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key
```

The service-role key is never stored in `.env.example` and never used by the
React app. It is only available inside the `manage-users` Edge Function runtime.

---

## 8. Organizer Account Management Edge Function (`manage-users`)

Creating, updating and deleting Supabase Auth users requires the service-role
key. It must never be shipped to the browser, so PassCheck exposes one Edge
Function at `supabase/functions/manage-users/index.ts` and calls it from
`src/lib/users.ts` through `supabase.functions.invoke('manage-users', ...)`.

### Security flow

1. The browser sends the signed-in user's JWT in `Authorization`.
2. The function verifies the JWT with the anon client (`auth.getUser`).
3. It reads `public.profiles` with the service-role client and rejects any
   caller whose `role` is not `admin` (`401` unauthenticated, `403` forbidden).
4. Only then does it use `SUPABASE_SERVICE_ROLE_KEY` for `auth.admin.*` calls.

CORS is handled explicitly for `OPTIONS` and for the response headers
(`Access-Control-Allow-Origin`, `Access-Control-Allow-Headers`,
`Access-Control-Allow-Methods`).

### Request contract

All calls are `POST` with a JSON body containing `action`.

| Action | Body fields | Success response |
|---|---|---|
| `list` | — | `{ "users": [{ id, email, full_name, role, created_at }] }` |
| `create` | `full_name`, `email`, `password`, `role` | `{ "user": { ... } }` (201) |
| `update` | `id`, `full_name`, `role` | `{ "user": { ... } }` |
| `delete` | `id` | `{ "deleted": true, "id": "..." }` |

`role` is `admin` or `controller`. `create` uses
`auth.admin.createUser({ email, password, email_confirm: true, user_metadata })`
and then upserts `public.profiles` with the same name and role. Duplicate emails
return `409` with a French message. `update` refuses to remove the caller's own
admin role and refuses to demote the last administrator. `delete` refuses to
delete the caller's own account.

Errors always use the shape `{ "error": "Message en français" }` with an
appropriate HTTP status, so the client can display the message directly.

### Deployment (Debian / Linux)

Install the Supabase CLI, then link the project and deploy the function:

```bash
# Install the CLI globally (npm is the only package manager used by PassCheck)
npm install --global supabase

supabase login
supabase link --project-ref <your-project-ref>
supabase functions deploy manage-users
```

`<your-project-ref>` is the project id from the Supabase dashboard URL
(`https://supabase.com/dashboard/project/<project-ref>`).

Supabase automatically injects these variables into the function runtime; they
must **not** be added to `.env.example` or to the Vite bundle:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

No extra secret is required. If the function is not deployed, the UI shows a
clear French message instead of a raw network error.

### TypeScript scope

`tsconfig.app.json` only includes `src`, and `tsconfig.node.json` only includes
`vite.config.ts`. The Deno function is therefore excluded from `npx tsc --noEmit`
and `npm run build`; it is type-checked by the Supabase CLI / Deno runtime at
deploy time.
