-- ============================================================================
-- PassCheck — Database schema, Row Level Security, Storage and Scan RPC
-- ============================================================================
--
-- WHAT THIS FILE CONTAINS
--   1. The three application tables: profiles, events and tickets.
--   2. An auth trigger that creates a profile for every new Supabase user.
--   3. Helper functions and Row Level Security (RLS) policies.
--   4. The public `event-assets` Storage bucket and its access policies.
--   5. The atomic `scan_ticket` function used by the QR scanner.
--   6. Realtime publication for the tickets table (live attendance counters).
--
-- HOW TO RUN IT
--   1. Open your Supabase project dashboard.
--   2. Go to "SQL Editor" and click "New query".
--   3. Paste this entire file and click "Run".
--   4. Re-running the file is safe: tables, indexes, functions and policies are
--      created only when missing or replaced with their latest definition.
--
-- HOW TO CREATE ORGANIZER ACCOUNTS
--   Use Dashboard > Authentication > Users > "Add user" (email + password).
--   Keep "Auto Confirm User" enabled. The trigger below automatically creates
--   a matching row in public.profiles with the "controller" role.
--   To create an admin directly, put this JSON in the user's "User Metadata":
--       { "full_name": "Ada Lovelace", "role": "admin" }
--   The "role" metadata value is read only once, when the account is created.
--
-- HOW TO PROMOTE AN EXISTING ACCOUNT TO ADMIN
--   Run this query in the SQL Editor, replacing the email address:
--       update public.profiles
--       set role = 'admin'
--       where id = (select id from auth.users where email = 'you@example.com');
--
-- IMPORTANT SECURITY NOTE
--   Public sign-ups must stay disabled in Supabase Auth. The app is for
--   organizers only; the trigger trusts the "role" metadata of newly created
--   accounts, which is safe while only admins can create users.
-- ============================================================================


-- ============================================================================
-- 1. TABLES
-- ============================================================================

-- ----------------------------------------------------------------------------
-- public.profiles
-- One row per organizer account. It is linked 1:1 to Supabase's internal
-- auth.users table. "role" decides what the account is allowed to do.
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  full_name  text not null default '',
  role       text not null default 'controller'
             check (role in ('admin', 'controller')),
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- public.events
-- Events are created by admins. logo_url and banner_url point to public files
-- stored in the "event-assets" bucket (see section 4).
-- ----------------------------------------------------------------------------
create table if not exists public.events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  event_date  timestamptz not null,
  location    text not null,
  logo_url    text,
  banner_url  text,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- public.tickets
-- Each row is one unique ticket. qr_token is the random UUID encoded in the
-- QR code; it must never be guessed or reused.
--   - ticket_number is sequential inside a single event (1, 2, 3, ...).
--   - status is the ticket lifecycle.
--   - scanned_at / scanned_by are filled by the scan_ticket function.
-- ----------------------------------------------------------------------------
create table if not exists public.tickets (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.events (id) on delete cascade,
  ticket_number integer not null check (ticket_number > 0),
  qr_token      uuid not null unique default gen_random_uuid(),
  status        text not null default 'valid'
                check (status in ('valid', 'used', 'cancelled')),
  scanned_at    timestamptz,
  scanned_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  -- A ticket number can only appear once per event.
  unique (event_id, ticket_number)
);

-- ----------------------------------------------------------------------------
-- Indexes
-- The UNIQUE constraint on qr_token already creates an index used by every
-- scan lookup. The indexes below speed up the remaining common queries.
-- ----------------------------------------------------------------------------
create index if not exists events_event_date_idx
  on public.events (event_date);

create index if not exists tickets_event_id_idx
  on public.tickets (event_id);

-- Used by the attendance statistics (count valid/used tickets per event).
create index if not exists tickets_event_id_status_idx
  on public.tickets (event_id, status);


-- ============================================================================
-- 2. AUTOMATIC PROFILE CREATION
-- ============================================================================
-- Supabase stores accounts in auth.users, but the application needs a public
-- profile with a role. This trigger creates that profile automatically, which
-- makes account creation possible directly from the Supabase dashboard.
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role      text;
  v_full_name text;
begin
  -- Prefer the role sent in the account metadata, but never trust an invalid
  -- value: anything other than "admin" falls back to the safe "controller".
  v_role := coalesce(new.raw_user_meta_data ->> 'role', 'controller');
  if v_role not in ('admin', 'controller') then
    v_role := 'controller';
  end if;

  v_full_name := coalesce(new.raw_user_meta_data ->> 'full_name', '');

  insert into public.profiles (id, full_name, role)
  values (new.id, v_full_name, v_role)
  on conflict (id) do nothing;

  return new;
end;
$$;

-- Only the trigger needs to run this function; API clients must not call it.
revoke all on function public.handle_new_user() from public;

-- Drop and recreate the trigger so this script can be run again safely.
drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();


-- ============================================================================
-- 3. HELPER FUNCTIONS
-- ============================================================================
-- RLS policies cannot safely query public.profiles from inside a policy on
-- public.profiles itself (it would recurse). These SECURITY DEFINER helpers
-- run with the privileges of the script owner and bypass RLS internally.
-- The empty search_path prevents malicious schema shadowing.
-- ----------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

-- True for both organizers. It also guarantees that the account has a profile,
-- so an authenticated user without a profile gets no access at all.
create or replace function public.is_organizer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role in ('admin', 'controller')
  );
$$;

-- Revoke default PUBLIC access, then allow signed-in users only. RLS policies
-- are executed as the querying role, so that role needs EXECUTE permission.
revoke all on function public.is_admin() from public;
revoke all on function public.is_organizer() from public;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_organizer() to authenticated;


-- ============================================================================
-- 4. ROW LEVEL SECURITY (RLS)
-- ============================================================================
-- RLS is the real security boundary: even someone who bypasses the React
-- router cannot read or write data their role does not allow.
-- With RLS enabled and no policy for "anon", unauthenticated visitors get
-- zero access to every table below.
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.events   enable row level security;
alter table public.tickets  enable row level security;

-- Table privileges must exist for the API roles, but RLS still filters rows.
revoke all on public.profiles from anon;
revoke all on public.events   from anon;
revoke all on public.tickets  from anon;

grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.events to authenticated;
grant select, insert, update, delete on public.tickets to authenticated;

-- ----------------------------------------------------------------------------
-- policies: public.profiles
-- Every organizer can read their own profile (needed after login to learn
-- their role). Admins can list all organizer profiles.
-- No INSERT/UPDATE/DELETE policy is defined: profiles are managed by the auth
-- trigger or by an administrator from the Supabase dashboard / SQL Editor.
-- ----------------------------------------------------------------------------
drop policy if exists "Users can read their own profile" on public.profiles;
create policy "Users can read their own profile"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "Admins can read all profiles" on public.profiles;
create policy "Admins can read all profiles"
  on public.profiles
  for select
  to authenticated
  using (public.is_admin());

-- ----------------------------------------------------------------------------
-- policies: public.events
-- Admins and controllers may read events. Only admins may manage them.
-- ----------------------------------------------------------------------------
drop policy if exists "Organizers can read events" on public.events;
create policy "Organizers can read events"
  on public.events
  for select
  to authenticated
  using (public.is_organizer());

drop policy if exists "Admins can create events" on public.events;
create policy "Admins can create events"
  on public.events
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "Admins can update events" on public.events;
create policy "Admins can update events"
  on public.events
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins can delete events" on public.events;
create policy "Admins can delete events"
  on public.events
  for delete
  to authenticated
  using (public.is_admin());

-- ----------------------------------------------------------------------------
-- policies: public.tickets
-- Only admins have direct access (to generate, list and cancel tickets).
-- Controllers never update this table directly: every scan goes through the
-- atomic scan_ticket RPC in section 6, which prevents double admissions.
-- ----------------------------------------------------------------------------
drop policy if exists "Admins can read tickets" on public.tickets;
create policy "Admins can read tickets"
  on public.tickets
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Admins can create tickets" on public.tickets;
create policy "Admins can create tickets"
  on public.tickets
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "Admins can update tickets" on public.tickets;
create policy "Admins can update tickets"
  on public.tickets
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins can delete tickets" on public.tickets;
create policy "Admins can delete tickets"
  on public.tickets
  for delete
  to authenticated
  using (public.is_admin());


-- ============================================================================
-- 5. STORAGE: event-assets bucket
-- ============================================================================
-- The bucket is public so the PDF generator can download logos/banners
-- without authentication. Only admins may upload, replace or delete files.
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'event-assets',
  'event-assets',
  true,
  5242880, -- 5 MB per image
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Anyone may read files (needed by printed PDFs and image previews).
drop policy if exists "Public read access for event assets" on storage.objects;
create policy "Public read access for event assets"
  on storage.objects
  for select
  to public
  using (bucket_id = 'event-assets');

-- Only admins may write. "with check" validates the new row, "using" validates
-- the existing row being updated or deleted.
drop policy if exists "Admins can upload event assets" on storage.objects;
create policy "Admins can upload event assets"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'event-assets' and public.is_admin());

drop policy if exists "Admins can update event assets" on storage.objects;
create policy "Admins can update event assets"
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'event-assets' and public.is_admin())
  with check (bucket_id = 'event-assets' and public.is_admin());

drop policy if exists "Admins can delete event assets" on storage.objects;
create policy "Admins can delete event assets"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'event-assets' and public.is_admin());


-- ============================================================================
-- 6. ATOMIC TICKET SCAN RPC
-- ============================================================================
-- The single UPDATE below is the anti-duplicate guarantee. Under concurrent
-- scans, PostgreSQL locks the matching row: the first transaction changes
-- status from 'valid' to 'used', all later transactions find no row to update
-- and fall through to the "already used" branch. Never replace this with a
-- client-side SELECT followed by an UPDATE.
--
-- Returned JSON always matches the ScanResult union in src/types/database.ts:
--   { result: 'valid',        ticket_number, scanned_at }
--   { result: 'already_used', ticket_number, scanned_at }
--   { result: 'wrong_event',  ticket_number }
--   { result: 'cancelled',    ticket_number }
--   { result: 'invalid' }
-- ----------------------------------------------------------------------------
create or replace function public.scan_ticket(
  p_qr_token uuid,
  p_event_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket_number   integer;
  v_scanned_at      timestamptz;
  v_ticket_event_id uuid;
  v_status          text;
begin
  -- Only signed-in organizers with a profile may scan. Controllers never need
  -- direct table access because this function is SECURITY DEFINER.
  if auth.uid() is null
     or not exists (select 1 from public.profiles where id = auth.uid())
  then
    raise exception 'Only authenticated organizers can scan tickets.'
      using errcode = '42501';
  end if;

  -- Atomic admission: only a currently valid ticket of the selected event can
  -- be moved to "used". RETURNING gives us the data needed for the response.
  update public.tickets
  set status     = 'used',
      scanned_at = now(),
      scanned_by = auth.uid()
  where qr_token = p_qr_token
    and event_id = p_event_id
    and status = 'valid'
  returning ticket_number, scanned_at
  into v_ticket_number, v_scanned_at;

  if found then
    return jsonb_build_object(
      'result', 'valid',
      'ticket_number', v_ticket_number,
      'scanned_at', v_scanned_at
    );
  end if;

  -- The update matched nothing: find out why so the scanner can show a precise
  -- French message. qr_token is globally unique, hence the lookup by token only.
  select event_id, ticket_number, status, scanned_at
  into v_ticket_event_id, v_ticket_number, v_status, v_scanned_at
  from public.tickets
  where qr_token = p_qr_token;

  if not found then
    return jsonb_build_object('result', 'invalid');
  end if;

  -- A ticket from another event must never be admitted, even if still valid.
  if v_ticket_event_id <> p_event_id then
    return jsonb_build_object(
      'result', 'wrong_event',
      'ticket_number', v_ticket_number
    );
  end if;

  if v_status = 'cancelled' then
    return jsonb_build_object(
      'result', 'cancelled',
      'ticket_number', v_ticket_number
    );
  end if;

  if v_status = 'used' then
    -- scanned_at is always written by the update above, so it is not null for
    -- tickets admitted through this function.
    return jsonb_build_object(
      'result', 'already_used',
      'ticket_number', v_ticket_number,
      'scanned_at', v_scanned_at
    );
  end if;

  -- Defensive fallback: a row was deleted or changed between both statements.
  return jsonb_build_object('result', 'invalid');
end;
$$;

-- API clients must not execute anything else, and anonymous visitors must not
-- call the scan function at all.
revoke all on function public.scan_ticket(uuid, uuid) from public;
grant execute on function public.scan_ticket(uuid, uuid) to authenticated;


-- ============================================================================
-- 7. REALTIME
-- ============================================================================
-- Phase 6 subscribes to ticket changes to refresh attendance statistics live.
-- Adding the table to the Realtime publication is idempotent thanks to the
-- catalog check: running this block twice does not raise an error.
-- ----------------------------------------------------------------------------
do $$
begin
  -- The publication normally already exists in every Supabase project.
  if not exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) then
    create publication supabase_realtime;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname   = 'supabase_realtime'
      and schemaname = 'public'
      and tablename  = 'tickets'
  ) then
    alter publication supabase_realtime add table public.tickets;
  end if;
end;
$$;
