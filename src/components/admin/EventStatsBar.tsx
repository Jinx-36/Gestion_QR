import { useCallback, useEffect, useRef, useState } from 'react'
import { Activity, CircleAlert, RefreshCw } from 'lucide-react'
import { REALTIME_SUBSCRIBE_STATES } from '@supabase/supabase-js'
import { supabase } from '../../lib/supabase'
import { formatAriary } from '../../lib/currency'
import type { TicketType } from '../../types/database'

const TICKETS_TABLE = 'tickets'

/** Batches bursts of realtime events (a busy entrance scans every second). */
const REALTIME_DEBOUNCE_MS = 350

const PERCENT_FORMATTER = new Intl.NumberFormat('fr-FR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

const INTEGER_FORMATTER = new Intl.NumberFormat('fr-FR')

type LiveState = 'connecting' | 'live' | 'offline'

const TICKET_TYPES: TicketType[] = ['standard', 'vip']

interface CategoryStats {
  /** Every ticket of the category, including cancelled ones. */
  created: number
  /** Admitted tickets (`status = 'used'`). */
  scanned: number
  /** Tickets still waiting at the door (`status = 'valid'`). */
  unscanned: number
  /** Paid tickets, cancelled excluded. */
  paid: number
  /** Unpaid tickets, cancelled excluded. */
  unpaid: number
}

type StatsByType = Record<TicketType, CategoryStats>

interface TicketStats {
  total: CategoryStats
  byType: StatsByType
}

const EMPTY_CATEGORY_STATS: CategoryStats = {
  created: 0,
  scanned: 0,
  unscanned: 0,
  paid: 0,
  unpaid: 0,
}

/**
 * Counts are requested with `head: true` so PostgreSQL returns only the exact
 * count: the dashboard never downloads thousands of ticket rows for a handful
 * of numbers. Every ticket carries a non-null `ticket_type`, so the totals are
 * the sum of the two categories and need no extra request.
 *
 * Payment counters always exclude cancelled tickets, because a cancelled
 * ticket can neither be paid for nor admitted.
 */
async function fetchTicketStats(eventId: string): Promise<TicketStats> {
  const counts = await Promise.all(
    TICKET_TYPES.flatMap((type) => {
      const base = supabase
        .from(TICKETS_TABLE)
        .select('*', { count: 'exact', head: true })
        .eq('event_id', eventId)
        .eq('ticket_type', type)

      return [
        base,
        supabase
          .from(TICKETS_TABLE)
          .select('*', { count: 'exact', head: true })
          .eq('event_id', eventId)
          .eq('ticket_type', type)
          .eq('status', 'used'),
        supabase
          .from(TICKETS_TABLE)
          .select('*', { count: 'exact', head: true })
          .eq('event_id', eventId)
          .eq('ticket_type', type)
          .eq('status', 'valid'),
        supabase
          .from(TICKETS_TABLE)
          .select('*', { count: 'exact', head: true })
          .eq('event_id', eventId)
          .eq('ticket_type', type)
          .eq('payment_status', 'paid')
          .neq('status', 'cancelled'),
        supabase
          .from(TICKETS_TABLE)
          .select('*', { count: 'exact', head: true })
          .eq('event_id', eventId)
          .eq('ticket_type', type)
          .eq('payment_status', 'unpaid')
          .neq('status', 'cancelled'),
      ]
    }),
  )

  const firstError = counts.find((result) => result.error)?.error

  if (firstError) {
    throw firstError
  }

  const byType: StatsByType = {
    standard: { ...EMPTY_CATEGORY_STATS },
    vip: { ...EMPTY_CATEGORY_STATS },
  }

  TICKET_TYPES.forEach((type, index) => {
    const offset = index * 5

    byType[type] = {
      created: counts[offset]?.count ?? 0,
      scanned: counts[offset + 1]?.count ?? 0,
      unscanned: counts[offset + 2]?.count ?? 0,
      paid: counts[offset + 3]?.count ?? 0,
      unpaid: counts[offset + 4]?.count ?? 0,
    }
  })

  const total = TICKET_TYPES.reduce<CategoryStats>(
    (accumulator, type) => ({
      created: accumulator.created + byType[type].created,
      scanned: accumulator.scanned + byType[type].scanned,
      unscanned: accumulator.unscanned + byType[type].unscanned,
      paid: accumulator.paid + byType[type].paid,
      unpaid: accumulator.unpaid + byType[type].unpaid,
    }),
    { ...EMPTY_CATEGORY_STATS },
  )

  return { total, byType }
}

/**
 * Attendance is measured against active tickets only (scanned + unscanned).
 * Cancelled tickets never belong to the denominator, otherwise a cancelled
 * batch would mechanically lower the rate.
 */
function attendanceRate(stats: CategoryStats): number {
  const active = stats.scanned + stats.unscanned

  return active > 0 ? Math.min(100, (stats.scanned / active) * 100) : 0
}

interface Revenue {
  /** Paid, non-cancelled tickets: admitted or not. */
  collected: number
  /** Unpaid, non-cancelled tickets. */
  pending: number
  /** Collected + pending = every active ticket at its category tariff. */
  potential: number
}

/**
 * Revenue is payment-driven, never attendance-driven:
 * - collected = every paid, non-cancelled ticket, scanned or not, so a
 *   no-show who already paid stays fully counted;
 * - pending   = every unpaid, non-cancelled ticket;
 * - potential = active tickets (paid + unpaid) at the category tariff.
 */
function revenueFor(stats: CategoryStats, price: number): Revenue {
  return {
    collected: stats.paid * price,
    pending: stats.unpaid * price,
    potential: (stats.paid + stats.unpaid) * price,
  }
}

/** Money cells show `0 Ar` instead of `Gratuit`, which would read as a price. */
function formatMoney(amount: number): string {
  return amount > 0 ? formatAriary(amount) : '0 Ar'
}

function formatCount(value: number): string {
  return INTEGER_FORMATTER.format(value)
}

function categoryCaption(standard: number, vip: number): string {
  return `Standard ${formatCount(standard)} · VIP ${formatCount(vip)}`
}

const LIVE_META: Record<
  LiveState,
  { label: string; dot: string; badge: string }
> = {
  connecting: {
    label: 'Connexion...',
    dot: 'bg-stone-400',
    badge: 'border-line bg-canvas text-muted',
  },
  live: {
    label: 'En direct',
    dot: 'bg-emerald-600',
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
  offline: {
    label: 'Hors ligne',
    dot: 'bg-amber-500',
    badge: 'border-amber-200 bg-amber-50 text-amber-700',
  },
}

function StatCell({
  label,
  value,
  caption,
  isLoading,
  valueClassName = 'text-ink',
}: {
  label: string
  value: string
  caption: string
  isLoading: boolean
  valueClassName?: string
}) {
  return (
    <div className="bg-white px-4 py-4">
      <dt className="text-xs font-medium uppercase tracking-wider text-stone-500">
        {label}
      </dt>

      {isLoading ? (
        <dd className="mt-2" aria-hidden="true">
          <span className="block h-8 w-16 animate-pulse rounded bg-surface motion-reduce:animate-none" />
        </dd>
      ) : (
        <dd
          className={`mt-2 break-words font-mono text-2xl font-semibold tabular-nums ${valueClassName}`}
        >
          {value}
        </dd>
      )}

      <p className="mt-1 text-xs leading-5 text-stone-500">{caption}</p>
    </div>
  )
}

/** One line of the attendance table (Créés / Scannés / Non scannés / Taux). */
function AttendanceRow({
  label,
  stats,
  isLoading,
  emphasised = false,
  vip = false,
}: {
  label: string
  stats: CategoryStats
  isLoading: boolean
  emphasised?: boolean
  vip?: boolean
}) {
  const cells = [
    formatCount(stats.created),
    formatCount(stats.scanned),
    formatCount(stats.unscanned),
    `${PERCENT_FORMATTER.format(attendanceRate(stats))} %`,
  ]

  return (
    <tr
      className={
        emphasised
          ? 'border-t border-line bg-canvas font-semibold'
          : undefined
      }
    >
      <th
        scope="row"
        className={`whitespace-nowrap px-4 py-2.5 text-left text-sm ${
          vip ? 'text-accent' : 'text-ink'
        } ${emphasised ? 'font-semibold' : 'font-medium'}`}
      >
        {label}
      </th>
      {cells.map((value, index) => (
        <td
          key={index}
          className="px-4 py-2.5 text-right font-mono text-sm tabular-nums text-ink"
        >
          {isLoading ? '—' : value}
        </td>
      ))}
    </tr>
  )
}

/** One line of the payment/revenue table with the category's own tariff. */
function PaymentRow({
  label,
  stats,
  revenue,
  isLoading,
  emphasised = false,
  vip = false,
}: {
  label: string
  stats: CategoryStats
  revenue: Revenue
  isLoading: boolean
  emphasised?: boolean
  vip?: boolean
}) {
  const cells: Array<{ value: string; accent?: boolean }> = [
    { value: formatCount(stats.paid) },
    { value: formatMoney(revenue.collected), accent: emphasised },
    { value: formatCount(stats.unpaid) },
    { value: formatMoney(revenue.pending) },
    { value: formatMoney(revenue.potential) },
  ]

  return (
    <tr
      className={
        emphasised
          ? 'border-t border-line bg-canvas font-semibold'
          : undefined
      }
    >
      <th
        scope="row"
        className={`whitespace-nowrap px-4 py-2.5 text-left text-sm ${
          vip ? 'text-accent' : 'text-ink'
        } ${emphasised ? 'font-semibold' : 'font-medium'}`}
      >
        {label}
      </th>
      {cells.map((cell, index) => (
        <td
          key={index}
          className={`px-4 py-2.5 text-right font-mono text-sm tabular-nums ${
            cell.accent ? 'text-accent' : 'text-ink'
          }`}
        >
          {isLoading ? '—' : cell.value}
        </td>
      ))}
    </tr>
  )
}

interface EventStatsBarProps {
  eventId: string
  /** Standard ticket price in Ariary. */
  ticketPrice: number
  /** VIP ticket price in Ariary. */
  vipTicketPrice: number
  /** Changes when the parent resets the event, forcing a manual reload. */
  refreshToken?: number
}

/**
 * Live attendance, payment and revenue ledger for one event.
 *
 * A Supabase Realtime subscription refreshes the counts whenever a ticket row
 * of this event changes, and the manual button offers a fallback when Realtime
 * is unavailable (for example behind a restrictive network).
 */
export function EventStatsBar({
  eventId,
  ticketPrice,
  vipTicketPrice,
  refreshToken = 0,
}: EventStatsBarProps) {
  const [stats, setStats] = useState<TicketStats | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [liveState, setLiveState] = useState<LiveState>('connecting')

  // Ignores a slower response that resolves after a newer one.
  const requestRef = useRef(0)
  const refreshTimerRef = useRef<number | null>(null)

  const loadStats = useCallback(
    async (options?: { silent?: boolean }) => {
      const requestId = ++requestRef.current

      if (!options?.silent) {
        setIsLoading(true)
      }

      setError(null)

      try {
        const nextStats = await fetchTicketStats(eventId)

        if (requestId !== requestRef.current) {
          return
        }

        setStats(nextStats)
      } catch {
        if (requestId !== requestRef.current) {
          return
        }

        setError(
          'Impossible de mettre à jour les statistiques. Vérifiez votre connexion, puis réessayez.',
        )
      } finally {
        if (requestId === requestRef.current) {
          setIsLoading(false)
        }
      }
    },
    [eventId],
  )

  useEffect(() => {
    // Show the skeleton instead of the previous event's numbers when the
    // detail page moves to another event.
    setStats(null)
    setIsLoading(true)
    setError(null)
    void loadStats()
  }, [loadStats])

  useEffect(() => {
    // The parent increments the token after a ticket reset. Realtime usually
    // catches the deletion too, but this guarantees a refresh when it is down.
    if (refreshToken === 0) {
      return
    }

    void loadStats({ silent: true })
  }, [refreshToken, loadStats])

  const scheduleRefresh = useCallback(() => {
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current)
    }

    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null
      void loadStats({ silent: true })
    }, REALTIME_DEBOUNCE_MS)
  }, [loadStats])

  useEffect(() => {
    let isCancelled = false

    setLiveState('connecting')

    const channel = supabase
      .channel(
        `event-stats-${eventId}-${Math.random().toString(36).slice(2, 8)}`,
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: TICKETS_TABLE,
          // Only this event's rows matter; filtering server-side saves traffic.
          filter: `event_id=eq.${eventId}`,
        },
        () => {
          scheduleRefresh()
        },
      )
      .subscribe((status) => {
        if (isCancelled) {
          return
        }

        if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) {
          setLiveState('live')
        } else if (
          status === REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR ||
          status === REALTIME_SUBSCRIBE_STATES.TIMED_OUT ||
          status === REALTIME_SUBSCRIBE_STATES.CLOSED
        ) {
          setLiveState('offline')
        }
      })

    return () => {
      isCancelled = true

      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current)
        refreshTimerRef.current = null
      }

      void supabase.removeChannel(channel)
    }
  }, [eventId, scheduleRefresh])

  // Every displayed value is derived from the same live stats object; when it
  // has not loaded yet the cells show a dash instead of a misleading zero.
  const hasStats = stats !== null
  const standardStats = stats?.byType.standard ?? EMPTY_CATEGORY_STATS
  const vipStats = stats?.byType.vip ?? EMPTY_CATEGORY_STATS
  const total = stats?.total ?? EMPTY_CATEGORY_STATS

  const isSkeleton = isLoading && !stats
  const liveMeta = LIVE_META[liveState]

  const standardRevenue = revenueFor(standardStats, ticketPrice)
  const vipRevenue = revenueFor(vipStats, vipTicketPrice)

  // The total is the sum of both category revenues, because Standard and VIP
  // use different tariffs; it cannot be derived from a single price.
  const totalRevenue: Revenue = {
    collected: standardRevenue.collected + vipRevenue.collected,
    pending: standardRevenue.pending + vipRevenue.pending,
    potential: standardRevenue.potential + vipRevenue.potential,
  }

  return (
    <section
      aria-labelledby="event-stats-heading"
      className="overflow-hidden rounded-lg border border-line bg-white"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <Activity
            aria-hidden="true"
            className="h-4 w-4 text-accent"
            strokeWidth={1.75}
          />
          <h2
            id="event-stats-heading"
            className="text-base font-semibold text-ink"
          >
            Fréquentation et recettes
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <span
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-xs font-medium ${liveMeta.badge}`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${liveMeta.dot}`}
            />
            {liveMeta.label}
          </span>

          <button
            type="button"
            onClick={() => void loadStats()}
            disabled={isLoading}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 text-xs font-medium text-stone-700 transition-colors hover:bg-surface disabled:cursor-wait disabled:opacity-60"
          >
            <RefreshCw
              aria-hidden="true"
              className={`h-3.5 w-3.5 ${
                isLoading ? 'animate-spin motion-reduce:animate-none' : ''
              }`}
              strokeWidth={1.75}
            />
            Actualiser
          </button>
        </div>
      </header>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 border-b border-red-200 bg-red-50 px-4 py-3"
        >
          <CircleAlert
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 text-red-700"
            strokeWidth={1.75}
          />
          <p className="text-sm leading-5 text-red-800">{error}</p>
        </div>
      ) : null}

      {/* `gap-px` over the hairline colour draws all dividers at once. */}
      <dl className="grid grid-cols-2 gap-px border-b border-line bg-line sm:grid-cols-3 lg:grid-cols-6">
        <StatCell
          label="Billets créés"
          value={hasStats ? formatCount(total.created) : '—'}
          caption={
            hasStats
              ? categoryCaption(standardStats.created, vipStats.created)
              : 'toutes catégories'
          }
          isLoading={isSkeleton}
        />
        <StatCell
          label="Scannés"
          value={hasStats ? formatCount(total.scanned) : '—'}
          caption={
            hasStats
              ? categoryCaption(standardStats.scanned, vipStats.scanned)
              : 'entrées validées'
          }
          isLoading={isSkeleton}
          valueClassName="text-emerald-700"
        />
        <StatCell
          label="Non scannés"
          value={hasStats ? formatCount(total.unscanned) : '—'}
          caption={
            hasStats
              ? categoryCaption(standardStats.unscanned, vipStats.unscanned)
              : 'billets valides'
          }
          isLoading={isSkeleton}
        />
        <StatCell
          label="Taux de présence"
          value={
            hasStats
              ? `${PERCENT_FORMATTER.format(attendanceRate(total))} %`
              : '—'
          }
          caption="hors billets annulés"
          isLoading={isSkeleton}
        />
        <StatCell
          label="Payés"
          value={hasStats ? formatCount(total.paid) : '—'}
          caption={
            hasStats
              ? categoryCaption(standardStats.paid, vipStats.paid)
              : 'hors annulés'
          }
          isLoading={isSkeleton}
          valueClassName="text-emerald-700"
        />
        <StatCell
          label="Non payés"
          value={hasStats ? formatCount(total.unpaid) : '—'}
          caption={
            hasStats
              ? categoryCaption(standardStats.unpaid, vipStats.unpaid)
              : 'hors annulés'
          }
          isLoading={isSkeleton}
          valueClassName="text-amber-700"
        />
      </dl>

      <div className="p-4 sm:p-5">
        {/* Attendance per category */}
        <h3 className="text-xs font-medium uppercase tracking-wider text-stone-500">
          Présence par catégorie
        </h3>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[28rem] border-collapse text-left">
            <thead>
              <tr className="text-xs text-stone-500">
                <th scope="col" className="px-4 py-2 font-medium">
                  Catégorie
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Créés
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Scannés
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Non scannés
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Présence
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              <AttendanceRow
                label="Standard"
                stats={standardStats}
                isLoading={isSkeleton}
              />
              <AttendanceRow
                label="VIP"
                vip
                stats={vipStats}
                isLoading={isSkeleton}
              />
              <AttendanceRow
                label="Total"
                emphasised
                stats={total}
                isLoading={isSkeleton}
              />
            </tbody>
          </table>
        </div>

        {/* Payment + revenue per category */}
        <h3 className="mt-6 text-xs font-medium uppercase tracking-wider text-stone-500">
          Paiement et recettes
        </h3>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[44rem] border-collapse text-left">
            <thead>
              <tr className="text-xs text-stone-500">
                <th scope="col" className="px-4 py-2 font-medium">
                  Catégorie
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Payés
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Encaissées
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Non payés
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  En attente
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Potentielles
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              <PaymentRow
                label="Standard"
                stats={standardStats}
                revenue={standardRevenue}
                isLoading={isSkeleton}
              />
              <PaymentRow
                label="VIP"
                vip
                stats={vipStats}
                revenue={vipRevenue}
                isLoading={isSkeleton}
              />
              <PaymentRow
                label="Total"
                emphasised
                stats={total}
                revenue={totalRevenue}
                isLoading={isSkeleton}
              />
            </tbody>
          </table>
        </div>

        <p className="mt-3 max-w-3xl text-xs leading-5 text-stone-500">
          <span className="font-medium text-stone-700">
            Encaissées : tous les billets payés non annulés
          </span>
          , scannés ou non — un visiteur payé qui ne se présente pas reste
          comptabilisé. En attente : billets non payés non annulés.
          Potentielles : payés + non payés actifs. Les billets annulés sont
          exclus des compteurs de paiement et des recettes.
        </p>
      </div>
    </section>
  )
}
