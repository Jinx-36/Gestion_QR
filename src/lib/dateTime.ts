/**
 * French date helpers shared by the admin screens.
 *
 * Supabase stores `event_date` as a `timestamptz` string. The UI displays it in
 * the organizer's local timezone, and `<input type="datetime-local">` works with
 * local wall-clock values, so conversions happen in both directions here.
 */

const EVENT_DATE_FORMATTER = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** Compact variant used inside dense dashboard rows. */
const SHORT_EVENT_DATE_FORMATTER = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** Compact date + time printed on tickets and used in PDF exports. */
const TICKET_DATE_FORMATTER = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** Date only, shown under the scan time in the ticket table. */
const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
})

/** Scan clock, shown in monospace as required by DESIGN.md. */
const SCAN_TIME_FORMATTER = new Intl.DateTimeFormat('fr-FR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

/** Formats an ISO timestamp as "samedi 5 décembre 2026 à 20:00". */
export function formatEventDate(isoDate: string): string {
  const date = new Date(isoDate)

  if (Number.isNaN(date.getTime())) {
    return 'Date inconnue'
  }

  return EVENT_DATE_FORMATTER.format(date)
}

/** Formats an ISO timestamp as "05 déc. 2026, 20:00" for compact lists. */
export function formatEventDateShort(isoDate: string): string {
  const date = new Date(isoDate)

  if (Number.isNaN(date.getTime())) {
    return 'Date inconnue'
  }

  return SHORT_EVENT_DATE_FORMATTER.format(date)
}

/**
 * Formats an ISO timestamp as "05 déc. 2026 à 20:00".
 * Used on printed tickets where a compact, unambiguous label is required.
 */
export function formatTicketDate(isoDate: string): string {
  const date = new Date(isoDate)

  if (Number.isNaN(date.getTime())) {
    return 'Date inconnue'
  }

  return TICKET_DATE_FORMATTER.format(date).replace(', ', ' à ')
}

/** Formats the date part of a scan timestamp as "05 déc. 2026". */
export function formatShortDate(isoDate: string): string {
  const date = new Date(isoDate)

  if (Number.isNaN(date.getTime())) {
    return ''
  }

  return SHORT_DATE_FORMATTER.format(date)
}

/** Formats a scan timestamp as "21:04:08" (monospace in the UI). */
export function formatScanTime(isoDate: string): string {
  const date = new Date(isoDate)

  if (Number.isNaN(date.getTime())) {
    return ''
  }

  return SCAN_TIME_FORMATTER.format(date)
}

/** Converts an ISO timestamp to the local value expected by datetime-local. */
export function toDateTimeInputValue(isoDate: string): string {
  const date = new Date(isoDate)

  if (Number.isNaN(date.getTime())) {
    return ''
  }

  const pad = (value: number) => String(value).padStart(2, '0')

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * Converts a datetime-local value to an ISO timestamp.
 * Returns null for an empty or malformed value so callers can show a French
 * validation message instead of sending an invalid date to Supabase.
 */
export function parseDateTimeInputValue(value: string): string | null {
  if (!value) {
    return null
  }

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return null
  }

  return date.toISOString()
}

/** True when the event date is strictly before now. */
export function isPastEventDate(isoDate: string): boolean {
  const date = new Date(isoDate)

  return !Number.isNaN(date.getTime()) && date.getTime() < Date.now()
}
