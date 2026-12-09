import { BadgeCheck, Clock3 } from 'lucide-react'
import { formatTicketDate } from '../../lib/dateTime'
import type { PaymentStatus } from '../../types/database'

interface PaymentStatusBadgeProps {
  status: PaymentStatus
  /**
   * Payment timestamp. Only rendered for paid tickets, below the badge, so the
   * table and the owner detail view share the exact same presentation.
   */
  paidAt?: string | null
  className?: string
}

/**
 * Payment badge, deliberately distinct from the scan status.
 *
 * Paid uses the semantic emerald reserved for confirmed operations; unpaid is
 * a soft amber (money still expected), never Bordeaux, which belongs to VIP.
 */
export function PaymentStatusBadge({
  status,
  paidAt = null,
  className = '',
}: PaymentStatusBadgeProps) {
  const isPaid = status === 'paid'
  const Icon = isPaid ? BadgeCheck : Clock3

  return (
    <span
      className={`inline-flex flex-col items-start gap-0.5 ${className}`}
    >
      <span
        className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-xs font-medium ${
          isPaid
            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
            : 'border-amber-200 bg-amber-50 text-amber-700'
        }`}
      >
        <Icon aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
        {isPaid ? 'Payé' : 'Non payé'}
      </span>

      {isPaid && paidAt ? (
        <span className="font-mono text-[11px] leading-4 tabular-nums text-stone-500">
          {formatTicketDate(paidAt)}
        </span>
      ) : null}
    </span>
  )
}
