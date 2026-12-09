# AGENTS.md — Master Instructions for AI Coding Agents

> **MANDATORY RULE:** Every agent (regardless of the underlying LLM model) **MUST** read this file in full before taking any action, creating any file, or running any command.

---

## 1. Project Context

**Project Name:** PassCheck (Event Ticketing & Entry Control Web App)  
**Purpose:** An organizer-only web application to create events, generate batches of unique QR-code tickets, export customizable printable A4 PDF ticket sheets (6, 8, or 10 per page), scan tickets in parallel at the entrance using smartphone cameras to prevent duplicate entry, and view real-time attendance statistics.

**Strict Access Boundary:** Visitors/attendees **never** have access to this platform. Only authenticated organizers (`admin` and `controller` roles) can log in.

**Technical Stack:**
- **Frontend:** React + Vite + TypeScript
- **Styling:** Tailwind CSS + `lucide-react` icons
- **Backend / Database / Auth / Storage:** Supabase (PostgreSQL, Auth, Row Level Security, Storage, Realtime) — **No custom backend server.**
- **QR Scanning:** `html5-qrcode`
- **PDF Generation:** `jspdf` + `qrcode`
- **Environment:** Debian Linux, `npm` package manager
- **Deployment Target:** Vercel or Netlify (HTTPS required for mobile camera access)

---

## 2. Language Conventions

- **User Interface (UI) & Printable Tickets:** Strictly in **French** (all labels, headings, buttons, placeholders, validation messages, toast notifications, scanner feedback, and PDF text).
- **Codebase & Documentation:** Strictly in **English** (file names, component names, TypeScript types/interfaces, database columns, variable names, and inline comments).

---

## 3. Mandatory Boot Sequence (Every Session / Every Prompt)

Before writing a single line of code, you **MUST** execute this checklist in order:

1. Read `AGENTS.md` (this file).
2. Read `ARCHITECTURE.md` to verify folder structure, naming conventions, and Supabase contracts.
3. Read `DESIGN.md` before creating or modifying any visual component.
4. Read `TASKS.md`:
   - Check the `## Work Log` at the bottom to understand what previous sessions/models already built.
   - Identify the **single next unchecked Phase/Step** to work on.

---

## 4. Required Skills Usage

Whenever you create, edit, or refactor any UI component, layout, form, table, or page, you **MUST** invoke and follow these installed skills:
- **`frontend-design`** — for cohesive layout hierarchy, deliberate spacing, and production-grade interface craft.
- **`ui-taste`** — to avoid generic AI templates (no generic purple gradients, no excessive shadows, no cluttered cards).

Always combine these skills with the strict visual tokens defined in `DESIGN.md`.

---

## 5. Non-Negotiable Discipline Rules

1. **One Step at a Time (No Working Ahead):**
   - Complete **ONLY** the current requested Phase/Step in `TASKS.md`.
   - **STRICTLY FORBIDDEN:** Do not anticipate, scaffold, or implement files belonging to the next Phase without explicit user approval.
2. **Clear, Readable, Well-Commented Code:**
   - Prioritize clarity and simplicity over clever abstractions.
   - Add concise, plain-English comments explaining *why* non-obvious logic exists (especially around Supabase RLS/RPC calls, camera lifecycle cleanup, and PDF coordinate math).
   - Keep components focused and modular according to `ARCHITECTURE.md`.
3. **Lucide Icons Only — Zero Emojis:**
   - Use `lucide-react` for all UI icons.
   - **NEVER** use Unicode emojis (e.g., ✅, ❌, 🎟️, 📊) anywhere in the UI, buttons, headings, or PDF output.
4. **Package Manager Discipline:**
   - Use **`npm`** exclusively (`npm install`, `npm run dev`, `npm run build`). Never generate `yarn.lock`, `pnpm-lock.yaml`, or `bun.lockb`.
5. **Mandatory Build Verification Before Checking Off Any Task:**
   - Before marking any subtask or phase as `[x]` in `TASKS.md`, you **MUST** run both:
     ```bash
     npx tsc --noEmit
     npm run build
     ```
   - Both commands must exit with code `0` (zero TypeScript errors, zero Vite build errors). If an error occurs, fix it first.
6. **Mandatory `TASKS.md` Update & Work Log:**
   - After passing build verification, check off (`[x]`) completed items in `TASKS.md`.
   - Append a concise entry to the `## Work Log` section at the bottom of `TASKS.md` recording:
     - Date & Phase completed
     - Files created or modified
     - Key implementation notes / edge cases handled
     - Confirmation that `npx tsc --noEmit` and `npm run build` passed.
   - Stop and ask the user for validation before proceeding to the next Phase.

---

## 6. Critical Technical Guardrails

- **Anti-Duplicate Ticket Scanning:** Never validate a ticket using a client-side `SELECT` followed by an `UPDATE`. Always call the atomic PostgreSQL RPC function `scan_ticket(p_qr_token, p_event_id)` so parallel controller scans cannot double-admit the same ticket.
- **Role Security:** Never trust client-side route guards alone. All tables must have PostgreSQL Row Level Security (RLS) enabled so `controller` accounts cannot create/delete events or export tickets, and unauthenticated users have zero access.
- **PDF Performance:** Never use `html2canvas` for A4 ticket sheets. Draw vector text, dashed cut lines, images, and high-resolution QR codes directly using `jspdf` + `qrcode`.
- **Camera Cleanup:** Always stop the `html5-qrcode` camera stream cleanly in React `useEffect` cleanup to avoid locked cameras on mobile browsers.
