-- ============================================================================
-- PassCheck — Migration 004: Ticket Payment Status
-- ============================================================================
--
-- WHAT THIS MIGRATION ADDS
--   1. public.tickets.payment_status: 'unpaid' (default) or 'paid'.
--      This is a PAYMENT state, deliberately kept separate from the attendance
--      state in public.tickets.status ('valid' / 'used' / 'cancelled').
--   2. public.tickets.paid_at: timestamptz, set when a ticket becomes paid and
--      reset to NULL when it goes back to unpaid.
--   3. Two composite indexes for payment counts and owner-level filtering:
--        (event_id, ticket_type, payment_status) and (event_id, owner_id).
--   4. public.assign_ticket_range(...) gains an optional p_payment_status
--      argument (default 'unpaid'), so a freshly assigned range can be created
--      as already paid without touching the attendance status.
--   5. public.update_tickets_payment_status(...): the single atomic write path
--      for marking tickets paid/unpaid, either by explicit ticket list or by
--      owner. Cancelled tickets are skipped and attendance is never modified.
--   6. public.scan_ticket(...) now returns payment_status in every
--      ticket-bearing branch, and never writes payment_status / paid_at.
--
-- WHY THE TWO STATES ARE SEPARATE
--   A ticket can be paid but not yet scanned (sold in advance) or scanned but
--   not paid (admitted on trust, money still owed). Merging both into a single
--   column would make one of those cases impossible to represent, so payment
--   and attendance are strictly orthogonal.
--
-- WHAT IT DELIBERATELY DOES NOT CHANGE
--   * No existing column, index, policy, grant or RPC is removed, except the
--     five-argument assign_ticket_range overload, which is replaced by the new
--     six-argument version. Because the new argument has a DEFAULT, the
--     historical five-argument call keeps working unchanged.
--   * public.tickets.status, scanned_at and scanned_by are untouched.
--   * UNIQUE (event_id, ticket_number) and the event-wide numbering stay as is.
--
-- PREREQUISITES
--   supabase/schema.sql, supabase/migrations/002_enhancements.sql and
--   supabase/migrations/003_vip_standard.sql must already be applied. This
--   migration replaces the scan_ticket definition from migration 003.
--
-- HOW TO RUN IT (Supabase SQL Editor)
--   1. Open your Supabase project dashboard.
--   2. Go to "SQL Editor" and click "New query".
--   3. Paste this entire file and click "Run".
--   4. Re-running the file is safe: columns and indexes are created only when
--      missing and every function is replaced with its latest definition.
-- ============================================================================


-- ============================================================================
-- 1. TICKETS: PAYMENT COLUMNS
-- ============================================================================
-- Existing tickets automatically become 'unpaid' with paid_at = NULL, which is
-- the truthful state: nothing was recorded as paid before this migration.
-- ----------------------------------------------------------------------------
alter table public.tickets
  add column if not exists payment_status text not null default 'unpaid'
  check (payment_status in ('unpaid', 'paid'));

alter table public.tickets
  add column if not exists paid_at timestamptz;

comment on column public.tickets.payment_status is
  'Payment state: unpaid or paid. Independent from status (valid/used/cancelled).';

comment on column public.tickets.paid_at is
  'Timestamp of the most recent transition to paid. NULL while unpaid.';


-- ============================================================================
-- 2. INDEXES: PAYMENT COUNTS AND OWNER FILTERING
-- ============================================================================
-- The first index backs per-category payment head-counts
-- (paid / unpaid per event and category). The second keeps owner-level payment
-- actions and the per-owner ticket view fast.
-- ----------------------------------------------------------------------------
create index if not exists tickets_event_id_type_payment_idx
  on public.tickets (event_id, ticket_type, payment_status);

create index if not exists tickets_event_id_owner_idx
  on public.tickets (event_id, owner_id);


-- ============================================================================
-- 3. ASSIGN RANGE RPC: OPTIONAL PAYMENT STATUS
-- ============================================================================
-- PostgreSQL identifies a function by its argument list, so DROP + CREATE is
-- required to replace the five-argument version: keeping both overloads would
-- make a five-argument call ambiguous ("function is not unique"). The new
-- six-argument version has a DEFAULT, so existing callers are unaffected.
--
-- Only the 'paid' branch writes payment data. Passing 'unpaid' (or omitting the
-- argument) leaves any existing payment state untouched, because assigning a
-- range must never silently un-pay tickets that were already settled.
-- ----------------------------------------------------------------------------
drop function if exists public.assign_ticket_range(
  uuid, text, text, integer, integer
);

create or replace function public.assign_ticket_range(
  p_event_id       uuid,
  p_full_name      text,
  p_contact        text,
  p_range_start    integer,
  p_range_end      integer,
  p_payment_status text default 'unpaid'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_full_name      text;
  v_contact        text;
  v_payment_status text;
  v_expected       integer;
  v_found          integer;
  v_conflict_num   integer;
  v_conflict_name  text;
  v_conflict_stat  text;
  v_owner_id       uuid;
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

  -- An explicit NULL is treated as the default so the function never stores an
  -- invalid payment state.
  v_payment_status := lower(btrim(coalesce(p_payment_status, 'unpaid')));

  if v_full_name = '' then
    raise exception 'Le nom du propriétaire est obligatoire.'
      using errcode = '22023';
  end if;

  if v_payment_status not in ('unpaid', 'paid') then
    raise exception 'Statut de paiement invalide : utilisez "unpaid" ou "paid".'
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

  -- The 'paid' branch also settles the range. coalesce() keeps the original
  -- payment date when a ticket was already paid earlier.
  update public.tickets
  set owner_id = v_owner_id,
      payment_status = case
        when v_payment_status = 'paid' then 'paid'
        else payment_status
      end,
      paid_at = case
        when v_payment_status = 'paid' then coalesce(paid_at, now())
        else paid_at
      end
  where event_id = p_event_id
    and ticket_number between p_range_start and p_range_end;

  return jsonb_build_object(
    'owner_id', v_owner_id,
    'full_name', v_full_name,
    'contact', v_contact,
    'range_start', p_range_start,
    'range_end', p_range_end,
    'ticket_count', v_expected,
    'payment_status', v_payment_status
  );
end;
$$;

revoke all on function public.assign_ticket_range(uuid, text, text, integer, integer, text) from public;
grant execute on function public.assign_ticket_range(uuid, text, text, integer, integer, text) to authenticated;


-- ============================================================================
-- 4. ATOMIC PAYMENT UPDATE RPC
-- ============================================================================
-- The only supported way to change payment state, so two admins clicking
-- "mark as paid" at the same time cannot interleave halfway through.
--
-- Targets:
--   * p_ticket_ids: an explicit list of ticket ids;
--   * p_owner_id:   every ticket of one owner.
--   * both:         their intersection (only this owner's listed tickets).
--
-- Invariants:
--   * cancelled tickets are never touched;
--   * status (valid / used) and scanned_at are preserved exactly, so paying a
--     ticket never changes attendance;
--   * 'paid' sets paid_at = coalesce(paid_at, now()) (idempotent re-marking
--     keeps the first payment date); 'unpaid' clears paid_at to NULL.
-- ----------------------------------------------------------------------------
create or replace function public.update_tickets_payment_status(
  p_event_id       uuid,
  p_payment_status text,
  p_ticket_ids     uuid[] default null,
  p_owner_id       uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment_status text;
  v_updated        integer := 0;
begin
  -- Database-level role check: payment management is admin-only.
  if auth.uid() is null
     or not exists (
       select 1
       from public.profiles
       where id = auth.uid()
         and role = 'admin'
     )
  then
    raise exception 'Seul un administrateur peut modifier le statut de paiement.'
      using errcode = '42501';
  end if;

  v_payment_status := lower(btrim(coalesce(p_payment_status, '')));

  if v_payment_status not in ('unpaid', 'paid') then
    raise exception 'Statut de paiement invalide : utilisez "unpaid" ou "paid".'
      using errcode = '22023';
  end if;

  if p_event_id is null then
    raise exception 'Événement introuvable.'
      using errcode = 'P0002';
  end if;

  -- Refuse a call that would silently target every ticket of the event.
  if coalesce(cardinality(p_ticket_ids), 0) = 0 and p_owner_id is null then
    raise exception 'Indiquez au moins un billet ou un propriétaire.'
      using errcode = '22023';
  end if;

  -- A single UPDATE is the atomic unit: no read-then-write race window.
  -- status and scanned_at are absent from the SET list on purpose.
  update public.tickets
  set payment_status = v_payment_status,
      paid_at = case
        when v_payment_status = 'paid' then coalesce(paid_at, now())
        else null
      end
  where event_id = p_event_id
    and status <> 'cancelled'
    and (
      coalesce(cardinality(p_ticket_ids), 0) = 0
      or id = any (p_ticket_ids)
    )
    and (
      p_owner_id is null
      or owner_id = p_owner_id
    );

  get diagnostics v_updated = row_count;

  return jsonb_build_object(
    'updated_count', v_updated,
    'payment_status', v_payment_status
  );
end;
$$;

revoke all on function public.update_tickets_payment_status(uuid, text, uuid[], uuid) from public;
grant execute on function public.update_tickets_payment_status(uuid, text, uuid[], uuid) to authenticated;


-- ============================================================================
-- 5. ATOMIC SCAN RPC: RETURN payment_status, NEVER WRITE IT
-- ============================================================================
-- Same single conditional UPDATE as migration 003 (anti-double admission).
-- The SET list still only touches status / scanned_at / scanned_by: a scan must
-- never change payment_status or paid_at, even if the ticket is unpaid.
-- JSON shapes:
--   { result: 'valid',        ticket_number, scanned_at, owner_name, ticket_type, payment_status }
--   { result: 'already_used', ticket_number, scanned_at, owner_name, ticket_type, payment_status }
--   { result: 'wrong_event',  ticket_number, owner_name, ticket_type, payment_status }
--   { result: 'cancelled',    ticket_number, owner_name, ticket_type, payment_status }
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
  v_ticket_type     text;
  v_payment_status  text;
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
  -- be moved to "used". payment_status and paid_at are intentionally left out
  -- of the SET list: admission and payment are independent.
  update public.tickets
  set status     = 'used',
      scanned_at = now(),
      scanned_by = auth.uid()
  where qr_token = p_qr_token
    and event_id = p_event_id
    and status = 'valid'
  returning ticket_number, scanned_at, owner_id, ticket_type, payment_status
  into v_ticket_number, v_scanned_at, v_owner_id, v_ticket_type, v_payment_status;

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
      'owner_name', v_owner_name,
      'ticket_type', v_ticket_type,
      'payment_status', v_payment_status
    );
  end if;

  -- The update matched nothing: find out why so the scanner can show a precise
  -- French message. qr_token is globally unique, hence the lookup by token only.
  -- The LEFT JOIN keeps tickets without an owner readable (owner_name = null).
  select t.event_id, t.ticket_number, t.status, t.scanned_at, t.ticket_type,
         t.payment_status, o.full_name
  into v_ticket_event_id, v_ticket_number, v_status, v_scanned_at, v_ticket_type,
       v_payment_status, v_owner_name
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
      'owner_name', v_owner_name,
      'ticket_type', v_ticket_type,
      'payment_status', v_payment_status
    );
  end if;

  if v_status = 'cancelled' then
    return jsonb_build_object(
      'result', 'cancelled',
      'ticket_number', v_ticket_number,
      'owner_name', v_owner_name,
      'ticket_type', v_ticket_type,
      'payment_status', v_payment_status
    );
  end if;

  if v_status = 'used' then
    -- scanned_at is always written by the update above, so it is not null for
    -- tickets admitted through this function.
    return jsonb_build_object(
      'result', 'already_used',
      'ticket_number', v_ticket_number,
      'scanned_at', v_scanned_at,
      'owner_name', v_owner_name,
      'ticket_type', v_ticket_type,
      'payment_status', v_payment_status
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
