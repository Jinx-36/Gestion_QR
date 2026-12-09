import { Crown, Ticket } from 'lucide-react'
import type { TicketType } from '../../types/database'

interface TicketTypeBadgeProps {
  type: TicketType
  /**
   * `light` is used on white admin surfaces. `overlay` is used on the scanner's
   * emerald/crimson/amber result screen, where the VIP chip flips to a solid
   * white badge with Bordeaux text so it stays unmistakable at arm's length.
   */
  tone?: 'light' | 'overlay'
  className?: string
}

/**
 * Distinctive Standard / VIP ticket badge.
 *
 * VIP is the only category that gets the Bordeaux accent plus a crown icon, so
 * organizers and controllers can recognise it instantly without reading.
 */
export function TicketTypeBadge({
  type,
  tone = 'light',
  className = '',
}: TicketTypeBadgeProps) {
  const isVip = type === 'vip'
  const Icon = isVip ? Crown : Ticket

  const palette =
    tone === 'overlay'
      ? isVip
        ? 'border-white bg-white text-accent'
        : 'border-white/30 bg-white/10 text-white'
      : isVip
        ? 'border-accent/25 bg-accent-soft text-accent'
        : 'border-line bg-surface text-muted'

  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] font-medium ${palette} ${className}`}
    >
      <Icon aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
      {isVip ? 'VIP' : 'Standard'}
    </span>
  )
}
