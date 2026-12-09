/**
 * Display helper for human-readable ticket numbers.
 *
 * The database stores plain sequential integers (1, 2, 3...), but printed
 * tickets and the admin table show them zero-padded (e.g. `#0001`) so they
 * line up in monospace and cannot be misread.
 */
export function formatTicketNumber(ticketNumber: number): string {
  return `#${String(ticketNumber).padStart(4, '0')}`
}
