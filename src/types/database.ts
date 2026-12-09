/**
 * Shared domain types mirroring the Supabase schema described in
 * ARCHITECTURE.md. These types are intentionally kept independent from the
 * generated Supabase client types so they can also be used by the PDF
 * generator and UI components.
 */

/** Organizer roles allowed to sign in. Attendees never have an account. */
export type ProfileRole = 'admin' | 'controller'

/** Lifecycle of a single ticket. */
export type TicketStatus = 'valid' | 'used' | 'cancelled'

/** Pricing category of a ticket. Added by migration 003. */
export type TicketType = 'standard' | 'vip'

/**
 * Payment state of a ticket. Added by migration 004.
 *
 * Kept strictly separate from `TicketStatus` (attendance): a ticket can be
 * paid but not yet scanned, or scanned but still unpaid.
 */
export type PaymentStatus = 'unpaid' | 'paid'

/** Supported A4 sheet densities (tickets per printed page). */
export type TicketsPerPage = 6 | 8 | 10

/** Organizer profile, linked 1:1 to an `auth.users` record. */
export interface Profile {
  id: string
  full_name: string
  role: ProfileRole
  created_at: string
}

/** Event created and managed by an admin. */
export interface EventRecord {
  id: string
  title: string
  event_date: string
  location: string
  /** Public URL in the `event-assets` bucket, or null when no logo is set. */
  logo_url: string | null
  /** Public URL in the `event-assets` bucket, or null when no banner is set. */
  banner_url: string | null
  /** Standard ticket price in Ariary (integer, always >= 0). 0 means free. */
  ticket_price: number
  /**
   * VIP ticket price in Ariary (integer, always >= 0). Added by migration 003;
   * `ticket_price` remains the Standard price for backward compatibility.
   */
  vip_ticket_price: number
  created_by: string | null
  created_at: string
}

/**
 * Owner of a contiguous range of tickets for one event.
 *
 * A "ticket owner" is an external person or group (e.g. a reseller) who
 * received tickets #0001 to #0050. Only admins can read or manage owners;
 * controllers only see the owner name returned by the `scan_ticket` RPC.
 */
export interface TicketOwnerRecord {
  id: string
  event_id: string
  full_name: string
  /** Free-text contact (phone, email, ...). Empty string when not provided. */
  contact: string
  created_at: string
}

/** Unique ticket belonging to one event. */
export interface TicketRecord {
  id: string
  event_id: string
  /** Sequential number within the event, starting at 1. */
  ticket_number: number
  /** Opaque token encoded in the QR code. Globally unique. */
  qr_token: string
  status: TicketStatus
  /** Standard or VIP category. Added by migration 003. */
  ticket_type: TicketType
  /** Payment state, independent from `status`. Added by migration 004. */
  payment_status: PaymentStatus
  /**
   * When the ticket last became paid, or null while unpaid.
   * Added by migration 004.
   */
  paid_at: string | null
  scanned_at: string | null
  scanned_by: string | null
  /**
   * Owner assigned to this ticket, or null when the ticket is outside any
   * assigned range. Added by migration 002.
   */
  owner_id: string | null
  created_at: string
}

/**
 * Discriminated union returned by the atomic `scan_ticket` RPC.
 *
 * The `result` field is the single source of truth for scanner feedback:
 * - `valid`: the ticket was admitted by this scan.
 * - `already_used`: the ticket had already been admitted.
 * - `wrong_event`: the ticket exists but belongs to another event.
 * - `cancelled`: the ticket was cancelled by an admin.
 * - `invalid`: no ticket matches the scanned token.
 */
export type ScanResult =
  | {
      result: 'valid'
      ticket_number: number
      scanned_at: string
      /** Owner full name, or null when the ticket has no assigned owner. */
      owner_name?: string | null
      /** Ticket category returned by migration 003. */
      ticket_type?: TicketType
      /** Payment state returned by migration 004. */
      payment_status?: PaymentStatus
    }
  | {
      result: 'already_used'
      ticket_number: number
      scanned_at: string
      owner_name?: string | null
      ticket_type?: TicketType
      payment_status?: PaymentStatus
    }
  | {
      result: 'wrong_event'
      ticket_number: number
      owner_name?: string | null
      ticket_type?: TicketType
      payment_status?: PaymentStatus
    }
  | {
      result: 'cancelled'
      ticket_number: number
      owner_name?: string | null
      ticket_type?: TicketType
      payment_status?: PaymentStatus
    }
  | { result: 'invalid' }
