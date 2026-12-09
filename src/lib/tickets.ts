import { supabase } from './supabase'
import type {
  PaymentStatus,
  TicketOwnerRecord,
  TicketRecord,
  TicketStatus,
  TicketType,
} from '../types/database'

/**
 * Data access for the `tickets` table.
 *
 * Row Level Security is the real permission boundary: only admins may read or
 * write tickets directly, while controllers must go through the atomic
 * `scan_ticket` RPC (see ARCHITECTURE.md).
 */

const TICKETS_TABLE = 'tickets'
const TICKET_OWNERS_TABLE = 'ticket_owners'

/** PostgREST caps a single response at 1000 rows; walk the table in pages. */
const TICKETS_PAGE_SIZE = 1000

/** Upper bound for one generation batch, mirrored by the UI input. */
export const MAX_TICKETS_PER_BATCH = 500

/** Thrown when a ticket can no longer be cancelled (already used/cancelled). */
export class TicketNotCancellableError extends Error {
  constructor() {
    super('Ticket is no longer valid and cannot be cancelled.')
    this.name = 'TicketNotCancellableError'
  }
}

/**
 * Reads every ticket of an event, ordered by sequential number.
 *
 * The admin table filters and paginates client-side so a search always covers
 * the complete batch instead of only the current server page.
 */
export async function listEventTickets(
  eventId: string,
): Promise<TicketRecord[]> {
  return fetchEventTickets(eventId)
}

/**
 * Reads only valid tickets of one category, used by the PDF export.
 *
 * VIP and Standard are exported separately so each file only contains the
 * category the organizer wants to print or hand over.
 */
export async function listValidTickets(
  eventId: string,
  ticketType: TicketType,
): Promise<TicketRecord[]> {
  return fetchEventTickets(eventId, 'valid', ticketType)
}

/** Reads every ticket owner of an event, oldest first. Admin-only table. */
export async function listEventTicketOwners(
  eventId: string,
): Promise<TicketOwnerRecord[]> {
  const { data, error } = await supabase
    .from(TICKET_OWNERS_TABLE)
    .select('*')
    .eq('event_id', eventId)
    .order('created_at', { ascending: true })

  if (error) {
    throw error
  }

  return (data ?? []) as TicketOwnerRecord[]
}

/** JSON payload returned by the atomic `assign_ticket_range` RPC. */
export interface TicketRangeAssignment {
  owner_id: string
  full_name: string
  contact: string
  range_start: number
  range_end: number
  ticket_count: number
  /** Payment state applied to the range (migration 004, `unpaid` by default). */
  payment_status?: PaymentStatus
}

/**
 * Assigns a contiguous ticket range to a new owner.
 *
 * The RPC performs every validation inside one transaction (range completeness,
 * overlaps, used/cancelled tickets), so the client only has to surface the
 * French error message it returns.
 *
 * `paymentStatus` defaults to `'unpaid'`. Passing `'paid'` settles the whole
 * range at once; passing `'unpaid'` never un-pays tickets settled earlier.
 */
export async function assignTicketRange(
  eventId: string,
  fullName: string,
  contact: string,
  rangeStart: number,
  rangeEnd: number,
  paymentStatus: PaymentStatus = 'unpaid',
): Promise<TicketRangeAssignment> {
  const { data, error } = await supabase.rpc('assign_ticket_range', {
    p_event_id: eventId,
    p_full_name: fullName,
    p_contact: contact,
    p_range_start: rangeStart,
    p_range_end: rangeEnd,
    p_payment_status: paymentStatus,
  })

  if (error) {
    throw error
  }

  return data as TicketRangeAssignment
}

/** JSON payload returned by the atomic `update_tickets_payment_status` RPC. */
export interface TicketsPaymentUpdateResult {
  updated_count: number
  payment_status: PaymentStatus
}

/** Exactly one of the two targets must be provided to the payment RPC. */
export interface TicketsPaymentTarget {
  /** Explicit list of ticket ids (cancelled ids are ignored server-side). */
  ticketIds?: string[]
  /** Every non-cancelled ticket of this owner. */
  ownerId?: string
}

/**
 * Marks tickets paid or unpaid through the atomic RPC (migration 004).
 *
 * The function never touches `status` / `scanned_at`, skips cancelled tickets
 * and keeps the original `paid_at` when a ticket is already paid. Sending both
 * targets updates their intersection.
 */
export async function updateTicketsPaymentStatus(
  eventId: string,
  paymentStatus: PaymentStatus,
  target: TicketsPaymentTarget,
): Promise<TicketsPaymentUpdateResult> {
  const ticketIds = target.ticketIds ?? []
  const ownerId = target.ownerId ?? null

  if (ticketIds.length === 0 && !ownerId) {
    // Mirrors the PostgreSQL guard so the UI fails fast with the same wording.
    throw new Error('Indiquez au moins un billet ou un propriétaire.')
  }

  const { data, error } = await supabase.rpc(
    'update_tickets_payment_status',
    {
      p_event_id: eventId,
      p_payment_status: paymentStatus,
      // The RPC defaults both targets to NULL, so only send what was provided.
      ...(ticketIds.length > 0 ? { p_ticket_ids: ticketIds } : {}),
      ...(ownerId ? { p_owner_id: ownerId } : {}),
    },
  )

  if (error) {
    throw error
  }

  return data as TicketsPaymentUpdateResult
}

/** JSON payload returned by the atomic `reset_event_tickets` RPC. */
export interface ResetEventTicketsResult {
  deleted_tickets: number
  deleted_owners: number
}

/**
 * Deletes every ticket and owner of an event.
 *
 * Numbering is derived from the current maximum ticket number, so the next
 * generated batch starts again at #0001 without any counter to reset.
 */
export async function resetEventTickets(
  eventId: string,
): Promise<ResetEventTicketsResult> {
  const { data, error } = await supabase.rpc('reset_event_tickets', {
    p_event_id: eventId,
  })

  if (error) {
    throw error
  }

  return data as ResetEventTicketsResult
}

/**
 * Extracts the French message raised by a PostgreSQL RPC.
 *
 * Supabase puts the `RAISE EXCEPTION` text in `error.message`; keeping it lets
 * the admin see the exact conflict (overlap, used ticket, incomplete range)
 * instead of a generic network error.
 */
export function getRpcErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message

    if (typeof message === 'string' && message.trim()) {
      return message.trim()
    }
  }

  return fallback
}

async function fetchEventTickets(
  eventId: string,
  status?: TicketStatus,
  ticketType?: TicketType,
): Promise<TicketRecord[]> {
  const tickets: TicketRecord[] = []
  let from = 0

  for (;;) {
    let query = supabase
      .from(TICKETS_TABLE)
      .select('*')
      .eq('event_id', eventId)

    if (status) {
      query = query.eq('status', status)
    }

    if (ticketType) {
      query = query.eq('ticket_type', ticketType)
    }

    const { data, error } = await query
      // A stable order keeps pages from overlapping between requests.
      .order('ticket_number', { ascending: true })
      .range(from, from + TICKETS_PAGE_SIZE - 1)

    if (error) {
      throw error
    }

    const rows = (data ?? []) as TicketRecord[]

    if (rows.length === 0) {
      break
    }

    tickets.push(...rows)

    // Advance by the rows actually returned, so a lowered PostgREST max-rows
    // setting cannot skip part of the batch.
    from += rows.length
  }

  return tickets
}

/** Returns the next free sequential number for an event (1 when empty). */
export async function getNextTicketNumber(eventId: string): Promise<number> {
  const { data, error } = await supabase
    .from(TICKETS_TABLE)
    .select('ticket_number')
    .eq('event_id', eventId)
    .order('ticket_number', { ascending: false })
    .limit(1)

  if (error) {
    throw error
  }

  const lastNumber = (data?.[0] as { ticket_number?: number } | undefined)
    ?.ticket_number

  return typeof lastNumber === 'number' ? lastNumber + 1 : 1
}

/**
 * Generates `count` consecutive tickets of one category in a single insert.
 *
 * The whole batch is sent as a single INSERT so PostgreSQL applies it
 * atomically: either every number in the range is created or none is. VIP and
 * Standard batches share the same event-wide sequence because the number is
 * derived from the current maximum, not from a per-category counter.
 *
 * If two admins generate at the same time, the UNIQUE (event_id,
 * ticket_number) constraint rejects the losing batch and we retry once from
 * the new maximum.
 */
export async function generateTicketBatch(
  eventId: string,
  count: number,
  ticketType: TicketType,
): Promise<TicketRecord[]> {
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > MAX_TICKETS_PER_BATCH
  ) {
    throw new Error(
      `Batch size must be an integer between 1 and ${MAX_TICKETS_PER_BATCH}.`,
    )
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const startNumber = await getNextTicketNumber(eventId)

    const rows = Array.from({ length: count }, (_, index) => ({
      event_id: eventId,
      ticket_number: startNumber + index,
      qr_token: createQrToken(),
      ticket_type: ticketType,
    }))

    const { data, error } = await supabase
      .from(TICKETS_TABLE)
      .insert(rows)
      .select('*')

    if (!error) {
      return (data ?? []) as TicketRecord[]
    }

    if (attempt === 0 && isUniqueViolation(error)) {
      continue
    }

    throw error
  }

  // The loop always returns or throws; this keeps TypeScript exhaustive.
  throw new Error('Ticket batch generation failed.')
}

/**
 * Cancels a ticket that is still valid.
 *
 * The `status = 'valid'` filter makes the UPDATE conditional, so an already
 * scanned ticket can never be moved back out of the `used` state.
 */
export async function cancelTicketById(ticketId: string): Promise<void> {
  const { data, error } = await supabase
    .from(TICKETS_TABLE)
    .update({ status: 'cancelled' })
    .eq('id', ticketId)
    .eq('status', 'valid')
    .select('id')

  if (error) {
    throw error
  }

  if (!data || data.length === 0) {
    throw new TicketNotCancellableError()
  }
}

/** Narrows a Supabase/PostgREST error to the unique-violation code (23505). */
function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === '23505'
  )
}

/** Creates the opaque QR payload stored in each ticket. */
function createQrToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  // Fallback for older mobile browsers: RFC 4122 version 4 UUID.
  const bytes = new Uint8Array(16)

  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256)
    }
  }

  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'))

  return [
    hex.slice(0, 4).join(''),
    hex.slice(4, 6).join(''),
    hex.slice(6, 8).join(''),
    hex.slice(8, 10).join(''),
    hex.slice(10, 16).join(''),
  ].join('-')
}
