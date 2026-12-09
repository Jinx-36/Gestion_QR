import type { TicketStatus } from '../../types/database'

const STATUS_META: Record<
  TicketStatus,
  { label: string; badge: string; dot: string }
> = {
  valid: {
    label: 'Valide',
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    dot: 'bg-emerald-600',
  },
  used: {
    label: 'Utilisé',
    badge: 'border-line bg-surface text-muted',
    dot: 'bg-stone-400',
  },
  cancelled: {
    label: 'Annulé',
    badge: 'border-red-200 bg-red-50 text-red-700',
    dot: 'bg-red-500',
  },
}

/**
 * Scan-lifecycle badge shared by the ticket table and the per-owner detail
 * view, so `valid` / `used` / `cancelled` always read the same colour.
 */
export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  const meta = STATUS_META[status]

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-1.5 py-0.5 text-xs font-medium ${meta.badge}`}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 rounded-full ${meta.dot}`}
      />
      {meta.label}
    </span>
  )
}
