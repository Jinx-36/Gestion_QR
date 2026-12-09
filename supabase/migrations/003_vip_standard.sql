-- ============================================================================
-- PassCheck — Migration 003: VIP / Standard Ticket Categories
-- ============================================================================
--
-- WHAT THIS MIGRATION ADDS
--   1. public.events.vip_ticket_price: VIP price in Ariary (integer, >= 0).
--      The existing public.events.ticket_price stays the Standard price, so
--      older events, payloads and clients keep working unchanged.
--   2. public.tickets.ticket_type: 'standard' (default) or 'vip'.
--   3. A composite index (event_id, ticket_type, status) so per-category
--      attendance and revenue counters stay fast.
--   4. public.scan_ticket(...) now returns ticket_type in every ticket-bearing
--      branch, alongside the existing fields (owner_name, ticket_number,
--      scanned_at).
--
-- WHAT IT DELIBERATELY DOES NOT CHANGE
--   * UNIQUE (event_id, ticket_number) is left untouched on purpose. Numbering
--     stays GLOBAL per event: VIP and Standard tickets share the same sequence,
--     so two categories can never collide and assign_ticket_range keeps working
--     on contiguous ranges. A guard below fails loudly if that constraint is
--     missing, so this invariant cannot be lost silently.
--   * No existing column, policy, grant or RPC is removed.
--
-- PREREQUISITES
--   supabase/schema.sql and supabase/migrations/002_enhancements.sql must
--   already be applied. This migration replaces the scan_ticket definition from
--   migration 002.
--
-- HOW TO RUN IT (Supabase SQL Editor)
--   1. Open your Supabase project dashboard.
--   2. Go to "SQL Editor" and click "New query".
--   3. Paste this entire file and click "Run".
--   4. Re-running the file is safe: columns and indexes are created only when
--      missing and the function is replaced with its latest definition.
-- ============================================================================


-- ============================================================================
-- 1. EVENTS: VIP PRICE (ARIARY)
-- ============================================================================
-- Default 0 means "no VIP price configured yet". ticket_price remains the
-- Standard price, so no existing row needs to be updated.
-- ----------------------------------------------------------------------------
alter table public.events
  add column if not exists vip_ticket_price integer not null default 0
  check (vip_ticket_price >= 0);

comment on column public.events.vip_ticket_price is
  'VIP ticket price in Ariary (integer). 0 means no VIP price configured.';


-- ============================================================================
-- 2. TICKETS: CATEGORY
-- ============================================================================
-- Existing tickets automatically become 'standard', which preserves the
-- behaviour of every batch generated before this migration.
-- ----------------------------------------------------------------------------
alter table public.tickets
  add column if not exists ticket_type text not null default 'standard'
  check (ticket_type in ('standard', 'vip'));

comment on column public.tickets.ticket_type is
  'Ticket category: standard or vip. Numbering stays event-wide.';


-- ============================================================================
-- 3. INDEX: COUNTS PER EVENT / CATEGORY / STATUS
-- ============================================================================
-- Backs the VIP/Standard attendance and revenue counters without scanning the
-- whole ticket table.
-- ----------------------------------------------------------------------------
create index if not exists tickets_event_id_type_status_idx
  on public.tickets (event_id, ticket_type, status);


-- ============================================================================
-- 4. NUMBERING INTEGRITY GUARD
-- ============================================================================
-- VIP and Standard tickets must keep sharing one event-wide sequence. Rather
-- than redefining the constraint (which could fail on legacy duplicates), this
-- block refuses to continue if UNIQUE (event_id, ticket_number) is missing.
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'tickets'
      and c.contype = 'u'
      and (
        -- attname is of type `name`, so cast to text before comparing arrays.
        select array_agg(a.attname::text order by a.attname)
        from unnest(c.conkey) as k(attnum)
        join pg_attribute a
          on a.attrelid = c.conrelid
         and a.attnum = k.attnum
      ) = array['event_id', 'ticket_number']::text[]
  ) then
    raise exception
      'Migration 003 requires UNIQUE (event_id, ticket_number) on public.tickets.';
  end if;
end;
$$;


-- ============================================================================
-- 5. ATOMIC SCAN RPC: ADD ticket_type
-- ============================================================================
-- Same single conditional UPDATE as migration 002 (anti-double admission), now
-- returning the category so the scanner can display a VIP/Standard badge.
-- JSON shapes:
--   { result: 'valid',        ticket_number, scanned_at, owner_name, ticket_type }
--   { result: 'already_used', ticket_number, scanned_at, owner_name, ticket_type }
--   { result: 'wrong_event',  ticket_number, owner_name, ticket_type }
--   { result: 'cancelled',    ticket_number, owner_name, ticket_type }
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
  -- be moved to "used". RETURNING gives us the data needed for the response,
  -- including the category added by this migration.
  update public.tickets
  set status     = 'used',
      scanned_at = now(),
      scanned_by = auth.uid()
  where qr_token = p_qr_token
    and event_id = p_event_id
    and status = 'valid'
  returning ticket_number, scanned_at, owner_id, ticket_type
  into v_ticket_number, v_scanned_at, v_owner_id, v_ticket_type;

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
      'ticket_type', v_ticket_type
    );
  end if;

  -- The update matched nothing: find out why so the scanner can show a precise
  -- French message. qr_token is globally unique, hence the lookup by token only.
  -- The LEFT JOIN keeps tickets without an owner readable (owner_name = null).
  select t.event_id, t.ticket_number, t.status, t.scanned_at, t.ticket_type,
         o.full_name
  into v_ticket_event_id, v_ticket_number, v_status, v_scanned_at, v_ticket_type,
       v_owner_name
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
      'ticket_type', v_ticket_type
    );
  end if;

  if v_status = 'cancelled' then
    return jsonb_build_object(
      'result', 'cancelled',
      'ticket_number', v_ticket_number,
      'owner_name', v_owner_name,
      'ticket_type', v_ticket_type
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
      'ticket_type', v_ticket_type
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
