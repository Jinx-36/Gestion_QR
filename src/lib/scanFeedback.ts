import type { ScanResult, TicketType } from '../types/database'

/**
 * Presentation model shared by the scanner page, its result overlay and the
 * recent-scan list.
 *
 * The database RPC returns `ScanResult`; this module narrows it into a small
 * UI-friendly union and keeps the French labels in one place so the overlay
 * and the history can never disagree.
 */

export type ScanFeedbackKind = ScanResult['result']

export type ScanFeedback =
  | {
      kind: 'valid'
      ticketNumber: number
      scannedAt: string
      ownerName?: string | null
      ticketType: TicketType | null
    }
  | {
      kind: 'already_used'
      ticketNumber: number
      scannedAt: string | null
      ownerName?: string | null
      ticketType: TicketType | null
    }
  | {
      kind: 'wrong_event'
      ticketNumber: number
      ownerName?: string | null
      ticketType: TicketType | null
    }
  | {
      kind: 'cancelled'
      ticketNumber: number
      ownerName?: string | null
      ticketType: TicketType | null
    }
  | { kind: 'invalid' }

export const SCAN_FEEDBACK_LABELS: Record<ScanFeedbackKind, string> = {
  valid: 'ENTRÉE VALIDE',
  already_used: 'DÉJÀ UTILISÉ',
  wrong_event: 'MAUVAIS ÉVÉNEMENT',
  cancelled: 'BILLET ANNULÉ',
  invalid: 'BILLET INVALIDE',
}

/**
 * Matches any RFC 4122 UUID. The RPC expects a `uuid` argument, so malformed
 * QR payloads are rejected locally instead of producing a PostgreSQL error.
 */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isValidQrToken(value: string): boolean {
  return UUID_PATTERN.test(value.trim())
}

/**
 * Converts the RPC payload into the UI model.
 *
 * A missing or malformed payload is treated as an invalid ticket: an overlay
 * with a clear French reason is always safer than a silent scanner.
 */
export function toScanFeedback(result: ScanResult | null | undefined): ScanFeedback {
  if (!result || typeof result.result !== 'string') {
    return { kind: 'invalid' }
  }

  switch (result.result) {
    case 'valid':
      return {
        kind: 'valid',
        ticketNumber: result.ticket_number,
        scannedAt: result.scanned_at,
        ownerName: result.owner_name ?? null,
        ticketType: result.ticket_type ?? null,
      }
    case 'already_used':
      return {
        kind: 'already_used',
        ticketNumber: result.ticket_number,
        scannedAt: result.scanned_at ?? null,
        ownerName: result.owner_name ?? null,
        ticketType: result.ticket_type ?? null,
      }
    case 'wrong_event':
      return {
        kind: 'wrong_event',
        ticketNumber: result.ticket_number,
        ownerName: result.owner_name ?? null,
        ticketType: result.ticket_type ?? null,
      }
    case 'cancelled':
      return {
        kind: 'cancelled',
        ticketNumber: result.ticket_number,
        ownerName: result.owner_name ?? null,
        ticketType: result.ticket_type ?? null,
      }
    case 'invalid':
    default:
      return { kind: 'invalid' }
  }
}
