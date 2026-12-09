-- ============================================================================
-- PassCheck — Migration 002: Pricing, Ticket Owners & Range Assignment
-- ============================================================================
--
-- WHAT THIS MIGRATION ADDS
--   1. public.events.ticket_price: ticket price in Ariary (integer, >= 0).
--   2. public.ticket_owners: the person/group a range of tickets belongs to.
--   3. public.tickets.owner_id: links each ticket to its owner.
--   4. public.assign_ticket_range(...): atomically assigns a contiguous range
--      of existing tickets to a new owner.
--   5. public.reset_event_tickets(...): deletes every ticket and owner of an
--      event so numbering can restart cleanly at #0001.
--   6. public.scan_ticket(...): now also returns the owner name.
--
-- HOW TO RUN IT (Supabase SQL Editor)
--   1. Make sure supabase/schema.sql has already been applied: this migration
--      extends the base tables and replaces the scan_ticket function.
--   2. Open your Supabase project dashboard.
--   3. Go to "SQL Editor" and click "New query".
--   4. Paste this entire file and click "Run".
--   5. Re-running the file is safe: columns, tables, indexes and functions are
--      created only when missing or replaced with their latest definition.
--
-- DESIGN NOTES
--   * The two new RPCs are SECURITY DEFINER and check the caller role inside
--     PostgreSQL. Admin-only access is therefore enforced by the database, not
--     by the React UI.
--   * Range assignment locks the event row and every ticket of the range, so
--     two parallel assignments (or an assignment racing a reset) are serialized
--     and can never both succeed on the same tickets.
--   * Controllers keep zero direct access to tickets and ticket owners: the
--     scanner only goes through scan_ticket, which reads the owner internally.
-- ============================================================================


-- ============================================================================
-- 1. EVENTS: TICKET PRICE (ARIARY)
-- ============================================================================
-- Added with a default so existing events immediately have a valid price.
-- The CHECK constraint guarantees a negative price can never be stored.
-- "if not exists" makes the statement safe to replay.
-- ----------------------------------------------------------------------------
alter table public.events
  add column if not exists ticket_price integer not null default 0
  check (ticket_price >= 0);

comment on column public.events.ticket_price is
  'Ticket price in Ariary (integer). 0 means free admission.';


-- ============================================================================
-- 2. TICKET OWNERS
-- ============================================================================
-- An owner represents a person (or reseller/group) who received a contiguous
-- range of tickets for one event, e.g. tickets #0001 to #0050 for "Aina".
-- Rows are scoped to an event and removed automatically with it.
-- ----------------------------------------------------------------------------
create table if not exists public.ticket_owners (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.events (id) on delete cascade,
  full_name  text not null check (length(btrim(full_name)) > 0),
  -- Free-text contact (phone, email, ...). Empty string when not provided.
  contact    text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists ticket_owners_event_id_idx
  on public.ticket_owners (event_id);

comment on table public.ticket_owners is
  'Tickets ranges assigned to a named owner, per event. Admin-only.';


-- ============================================================================
-- 3. TICKETS: OWNER LINK
-- ============================================================================
-- Nullable on purpose: tickets outside any assigned range simply have no owner.
-- ON DELETE SET NULL keeps tickets valid if an owner row is removed directly.
-- The index speeds up "show all tickets of this owner" queries (Admin filter).
-- ----------------------------------------------------------------------------
alter table public.tickets
  add column if not exists owner_id uuid
  references public.ticket_owners (id) on delete set null;

create index if not exists tickets_owner_id_idx
  on public.tickets (owner_id);


-- ============================================================================
-- 4. ROW LEVEL SECURITY: TICKET OWNERS
-- ============================================================================
-- Strict admin-only table. Anonymous visitors get no privilege at all, and
-- controllers cannot read it directly; scan_ticket reads it through its
-- SECURITY DEFINER privileges to display the owner name.
-- ----------------------------------------------------------------------------
alter table public.ticket_owners enable row level security;

revoke all on public.ticket_owners from anon;
grant select, insert, update, delete on public.ticket_owners to authenticated;

drop policy if exists "Admins can read ticket owners" on public.ticket_owners;
create policy "Admins can read ticket owners"
  on public.ticket_owners
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Admins can create ticket owners" on public.ticket_owners;
create policy "Admins can create ticket owners"
  on public.ticket_owners
  for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "Admins can update ticket owners" on public.ticket_owners;
create policy "Admins can update ticket owners"
  on public.ticket_owners
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins can delete ticket owners" on public.ticket_owners;
create policy "Admins can delete ticket owners"
  on public.ticket_owners
  for delete
  to authenticated
  using (public.is_admin());


-- ============================================================================
-- 5. ATOMIC RANGE ASSIGNMENT RPC
-- ============================================================================
-- Assigns a contiguous range of already-generated tickets to a new owner.
--
-- WHY IT IS ATOMIC
--   1. The event row is locked first, which serializes every assignment and
--      reset for the same event (both functions use the same lock order).
--   2. Every ticket of the range is locked with FOR UPDATE before validation,
--      so a parallel assignment cannot slip between the checks and the update.
--
-- REFUSED CASES (explicit French messages, surfaced in the Admin UI)
--   * invalid range (start < 1 or start > end),
--   * empty owner name,
--   * event not found,
--   * missing ticket numbers in the range (a gap would create a false range),
--   * at least one ticket already owned by someone else (anti-overlap),
--   * at least one used or cancelled ticket (avoids numbering/attendance
--     conflicts and duplicate admissions).
-- ----------------------------------------------------------------------------
create or replace function public.assign_ticket_range(
  p_event_id    uuid,
  p_full_name   text,
  p_contact     text,
  p_range_start integer,
  p_range_end   integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_full_name     text;
  v_contact       text;
  v_expected      integer;
  v_found         integer;
  v_conflict_num  integer;
  v_conflict_name text;
  v_conflict_stat text;
  v_owner_id      uuid;
begin
  -- Database-level role check: never rely on the React guard alone.
  if auth.uid() is null
     or not exists (
       select 1
       from public.profiles
       where id = auth.uid()
         and role = 'admin'
     )
  then
    raise exception 'Seul un administrateur peut attribuer une plage de billets.'
      using errcode = '42501';
  end if;

  v_full_name := btrim(coalesce(p_full_name, ''));
  v_contact   := btrim(coalesce(p_contact, ''));

  if v_full_name = '' then
    raise exception 'Le nom du propriétaire est obligatoire.'
      using errcode = '22023';
  end if;

  if p_range_start is null
     or p_range_end is null
     or p_range_start < 1
     or p_range_start > p_range_end
  then
    raise exception 'Plage invalide : le début doit être supérieur ou égal à 1 et ne pas dépasser la fin.'
      using errcode = '22023';
  end if;

  -- Lock the event row. Concurrent assignments/resets on the same event now
  -- wait here instead of interleaving halfway through their validation.
  perform 1
  from public.events
  where id = p_event_id
  for update;

  if not found then
    raise exception 'Événement introuvable.'
      using errcode = 'P0002';
  end if;

  -- Lock every ticket of the range. This is what makes the checks below safe
  -- under parallel requests.
  perform 1
  from public.tickets
  where event_id = p_event_id
    and ticket_number between p_range_start and p_range_end
  for update;

  -- A full contiguous range must exist: count must equal the range size.
  -- Since (event_id, ticket_number) is unique, this also proves there is no
  -- hole between p_range_start and p_range_end.
  v_expected := p_range_end - p_range_start + 1;

  select count(*)
  into v_found
  from public.tickets
  where event_id = p_event_id
    and ticket_number between p_range_start and p_range_end;

  if v_found <> v_expected then
    raise exception 'La plage #% à #% est incomplète : % billet(s) trouvé(s) sur %. Générez les billets manquants avant de l''attribuer.',
      p_range_start, p_range_end, v_found, v_expected
      using errcode = 'P0001';
  end if;

  -- Anti-overlap: reject if any ticket of the range already belongs to an
  -- owner. Each call creates a brand-new owner, so any existing link is
  -- necessarily "another owner".
  select t.ticket_number, o.full_name
  into v_conflict_num, v_conflict_name
  from public.tickets t
  left join public.ticket_owners o on o.id = t.owner_id
  where t.event_id = p_event_id
    and t.ticket_number between p_range_start and p_range_end
    and t.owner_id is not null
  order by t.ticket_number
  limit 1;

  if found then
    raise exception 'La plage chevauche des billets déjà attribués : le billet #% appartient déjà à %.',
      v_conflict_num, coalesce(v_conflict_name, 'un autre propriétaire')
      using errcode = 'P0001';
  end if;

  -- A used ticket would duplicate an admission count; a cancelled ticket is
  -- permanently invalid. Both must stay out of new owner ranges.
  select ticket_number, status
  into v_conflict_num, v_conflict_stat
  from public.tickets
  where event_id = p_event_id
    and ticket_number between p_range_start and p_range_end
    and status in ('used', 'cancelled')
  order by ticket_number
  limit 1;

  if found then
    raise exception 'Le billet #% est déjà % et ne peut pas être attribué à une nouvelle plage.',
      v_conflict_num,
      case v_conflict_stat
        when 'used' then 'utilisé'
        else 'annulé'
      end
      using errcode = 'P0001';
  end if;

  -- All checks passed: create the owner and link the whole range in the same
  -- transaction. Any later failure rolls both writes back together.
  insert into public.ticket_owners (event_id, full_name, contact)
  values (p_event_id, v_full_name, v_contact)
  returning id into v_owner_id;

  update public.tickets
  set owner_id = v_owner_id
  where event_id = p_event_id
    and ticket_number between p_range_start and p_range_end;

  return jsonb_build_object(
    'owner_id', v_owner_id,
    'full_name', v_full_name,
    'contact', v_contact,
    'range_start', p_range_start,
    'range_end', p_range_end,
    'ticket_count', v_expected
  );
end;
$$;

revoke all on function public.assign_ticket_range(uuid, text, text, integer, integer) from public;
grant execute on function public.assign_ticket_range(uuid, text, text, integer, integer) to authenticated;


-- ============================================================================
-- 6. ATOMIC EVENT RESET RPC
-- ============================================================================
-- Deletes every ticket and every owner of an event. Ticket numbering is derived
-- from the current maximum number, so the next generated batch starts again at
-- #0001 without any extra counter to maintain.
--
-- Deletion order matters: tickets are removed first, then owners. Deleting
-- owners first would momentarily set owner_id to NULL (ON DELETE SET NULL)
-- before removing the tickets anyway.
-- ----------------------------------------------------------------------------
create or replace function public.reset_event_tickets(p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted_tickets integer;
  v_deleted_owners  integer;
begin
  if auth.uid() is null
     or not exists (
       select 1
       from public.profiles
       where id = auth.uid()
         and role = 'admin'
     )
  then
    raise exception 'Seul un administrateur peut réinitialiser les billets.'
      using errcode = '42501';
  end if;

  -- Same lock order as assign_ticket_range: event row first, then tickets.
  perform 1
  from public.events
  where id = p_event_id
  for update;

  if not found then
    raise exception 'Événement introuvable.'
      using errcode = 'P0002';
  end if;

  delete from public.tickets
  where event_id = p_event_id;
  get diagnostics v_deleted_tickets = row_count;

  delete from public.ticket_owners
  where event_id = p_event_id;
  get diagnostics v_deleted_owners = row_count;

  return jsonb_build_object(
    'deleted_tickets', v_deleted_tickets,
    'deleted_owners', v_deleted_owners
  );
end;
$$;

revoke all on function public.reset_event_tickets(uuid) from public;
grant execute on function public.reset_event_tickets(uuid) to authenticated;


-- ============================================================================
-- 7. SCAN RPC: RETURN THE OWNER NAME
-- ============================================================================
-- Same atomic UPDATE as Phase 2, plus owner_name in every ticket-related
-- response so the controller can see who the ticket belongs to.
--
-- The owner is looked up separately for the "valid" branch because the UPDATE
-- only knows owner_id, and with a LEFT JOIN for the diagnostic branches so a
-- ticket without an owner still returns owner_name = null.
--
-- Returned JSON always matches the ScanResult union in src/types/database.ts:
--   { result: 'valid',        ticket_number, scanned_at, owner_name }
--   { result: 'already_used', ticket_number, scanned_at, owner_name }
--   { result: 'wrong_event',  ticket_number, owner_name }
--   { result: 'cancelled',    ticket_number, owner_name }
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
  v_owner_id        uuid;
  v_owner_name      text;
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
  returning ticket_number, scanned_at, owner_id
  into v_ticket_number, v_scanned_at, v_owner_id;

  if found then
    -- The owner link is optional; tickets outside any assigned range have none.
    if v_owner_id is not null then
      select full_name
      into v_owner_name
      from public.ticket_owners
      where id = v_owner_id;
    end if;

    return jsonb_build_object(
      'result', 'valid',
      'ticket_number', v_ticket_number,
      'scanned_at', v_scanned_at,
      'owner_name', v_owner_name
    );
  end if;

  -- The update matched nothing: find out why so the scanner can show a precise
  -- French message. qr_token is globally unique, hence the lookup by token only.
  -- The LEFT JOIN keeps tickets without an owner readable (owner_name = null).
  select t.event_id, t.ticket_number, t.status, t.scanned_at, o.full_name
  into v_ticket_event_id, v_ticket_number, v_status, v_scanned_at, v_owner_name
  from public.tickets t
  left join public.ticket_owners o on o.id = t.owner_id
  where t.qr_token = p_qr_token;

  if not found then
    return jsonb_build_object('result', 'invalid');
  end if;

  -- A ticket from another event must never be admitted, even if still valid.
  if v_ticket_event_id <> p_event_id then
    return jsonb_build_object(
      'result', 'wrong_event',
      'ticket_number', v_ticket_number,
      'owner_name', v_owner_name
    );
  end if;

  if v_status = 'cancelled' then
    return jsonb_build_object(
      'result', 'cancelled',
      'ticket_number', v_ticket_number,
      'owner_name', v_owner_name
    );
  end if;

  if v_status = 'used' then
    -- scanned_at is always written by the update above, so it is not null for
    -- tickets admitted through this function.
    return jsonb_build_object(
      'result', 'already_used',
      'ticket_number', v_ticket_number,
      'scanned_at', v_scanned_at,
      'owner_name', v_owner_name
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
