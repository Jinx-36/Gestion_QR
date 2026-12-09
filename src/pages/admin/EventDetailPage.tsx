import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Banknote,
  CalendarDays,
  CalendarX2,
  CircleAlert,
  MapPin,
  Pencil,
  RefreshCw,
  RotateCcw,
} from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { ConfirmDialog } from '../../components/admin/ConfirmDialog'
import { EventFormModal } from '../../components/admin/EventFormModal'
import { EventStatsBar } from '../../components/admin/EventStatsBar'
import { TicketBatchPanel } from '../../components/admin/TicketBatchPanel'
import { TicketOwnersPanel } from '../../components/admin/TicketOwnersPanel'
import { TicketTable } from '../../components/admin/TicketTable'
import { Toast } from '../../components/ui/Toast'
import { useToast } from '../../hooks/useToast'
import { getEventById } from '../../lib/events'
import {
  getRpcErrorMessage,
  listEventTicketOwners,
  listEventTickets,
  resetEventTickets,
} from '../../lib/tickets'
import { formatEventDate } from '../../lib/dateTime'
import { formatAriary } from '../../lib/currency'
import type {
  EventRecord,
  TicketOwnerRecord,
  TicketRecord,
} from '../../types/database'

function EventDetailSkeleton() {
  return (
    <div role="status" aria-live="polite" className="mt-6">
      <div aria-hidden="true" className="space-y-5">
        <div className="aspect-[3/1] w-full animate-pulse rounded-lg border border-line bg-surface motion-reduce:animate-none" />

        <div className="space-y-3">
          <div className="h-7 w-2/5 animate-pulse rounded bg-surface motion-reduce:animate-none" />
          <div className="h-4 w-1/3 animate-pulse rounded bg-surface motion-reduce:animate-none" />
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="h-28 rounded-lg border border-line bg-white" />
          <div className="h-28 rounded-lg border border-line bg-white" />
        </div>
      </div>
      <span className="sr-only">Chargement de l'événement...</span>
    </div>
  )
}

/**
 * Single event workspace.
 *
 * Renders the event identity (title, date, venue, visuals), the live attendance
 * counters, the ticket generation/export workspace and the ticket table.
 */
export default function EventDetailPage() {
  const { id } = useParams<{ id: string }>()

  const [event, setEvent] = useState<EventRecord | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isNotFound, setIsNotFound] = useState(false)
  const [isEditOpen, setIsEditOpen] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)

  const [tickets, setTickets] = useState<TicketRecord[]>([])
  const [owners, setOwners] = useState<TicketOwnerRecord[]>([])
  const [isTicketsLoading, setIsTicketsLoading] = useState(true)
  const [ticketsError, setTicketsError] = useState<string | null>(null)

  const [isResetOpen, setIsResetOpen] = useState(false)
  const [isResetting, setIsResetting] = useState(false)
  const [resetError, setResetError] = useState<string | null>(null)

  // Incremented after a reset so the live counters reload even when Realtime
  // is unavailable.
  const [statsRefreshToken, setStatsRefreshToken] = useState(0)

  // Ignores an older ticket response that resolves after a newer refresh.
  const ticketsRequestRef = useRef(0)

  // Blocks a rapid double click before the reset button re-renders disabled.
  const isResettingRef = useRef(false)

  const { toast, showToast, dismissToast } = useToast()

  useEffect(() => {
    let isCancelled = false

    async function load() {
      if (!id) {
        setIsLoading(false)
        setIsNotFound(true)
        return
      }

      setIsLoading(true)
      setLoadError(null)
      setIsNotFound(false)

      try {
        const record = await getEventById(id)

        if (isCancelled) {
          return
        }

        if (record) {
          setEvent(record)
        } else {
          setEvent(null)
          setIsNotFound(true)
        }
      } catch {
        if (isCancelled) {
          return
        }

        setEvent(null)
        setLoadError(
          "Impossible de charger cet événement. Vérifiez votre connexion, puis réessayez.",
        )
      } finally {
        if (!isCancelled) {
          setIsLoading(false)
        }
      }
    }

    void load()

    return () => {
      isCancelled = true
    }
  }, [id, reloadToken])

  const loadTickets = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!id) {
        setTickets([])
        setIsTicketsLoading(false)
        return
      }

      const requestId = ++ticketsRequestRef.current

      if (!options?.silent) {
        setIsTicketsLoading(true)
        // Avoid briefly showing the previous event's tickets when navigating
        // between two event detail pages.
        setTickets([])
        setOwners([])
      }

      setTicketsError(null)

      try {
        const [rows, ownerRows] = await Promise.all([
          listEventTickets(id),
          listEventTicketOwners(id),
        ])

        if (requestId !== ticketsRequestRef.current) {
          return
        }

        setTickets(rows)
        setOwners(ownerRows)
      } catch {
        if (requestId !== ticketsRequestRef.current) {
          return
        }

        setTicketsError(
          'Impossible de charger les billets de cet événement. Vérifiez votre connexion, puis réessayez.',
        )
      } finally {
        if (requestId === ticketsRequestRef.current) {
          setIsTicketsLoading(false)
        }
      }
    },
    [id],
  )

  useEffect(() => {
    void loadTickets()
  }, [loadTickets])

  /** Refreshes quietly, keeping the current table on screen during the call. */
  const refreshTickets = useCallback(
    () => loadTickets({ silent: true }),
    [loadTickets],
  )

  const nextTicketNumber = useMemo(
    () =>
      tickets.reduce(
        (max, ticket) => Math.max(max, ticket.ticket_number),
        0,
      ) + 1,
    [tickets],
  )

  function handleSaved(savedEvent: EventRecord) {
    setEvent(savedEvent)
    setIsEditOpen(false)
    showToast('success', 'Événement mis à jour.')
  }

  function openResetDialog() {
    setResetError(null)
    setIsResetOpen(true)
  }

  function closeResetDialog() {
    if (isResettingRef.current) {
      return
    }

    setIsResetOpen(false)
    setResetError(null)
  }

  async function confirmReset() {
    if (!event || isResettingRef.current) {
      return
    }

    isResettingRef.current = true
    setIsResetting(true)
    setResetError(null)

    try {
      const result = await resetEventTickets(event.id)

      await loadTickets({ silent: true })
      setStatsRefreshToken((token) => token + 1)
      setIsResetOpen(false)

      showToast(
        'success',
        `Billets réinitialisés : ${result.deleted_tickets} billet${
          result.deleted_tickets > 1 ? 's' : ''
        } et ${result.deleted_owners} propriétaire${
          result.deleted_owners > 1 ? 's' : ''
        } supprimés.`,
      )
    } catch (error) {
      setResetError(
        getRpcErrorMessage(
          error,
          'La réinitialisation des billets a échoué. Vérifiez votre connexion, puis réessayez.',
        ),
      )
    } finally {
      isResettingRef.current = false
      setIsResetting(false)
    }
  }

  return (
    <div>
      <Link
        to="/admin"
        className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-muted transition-colors hover:text-ink"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
        Retour aux événements
      </Link>

      {isLoading ? (
        <EventDetailSkeleton />
      ) : loadError ? (
        <section className="mt-8 rounded-lg border border-line bg-white p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-red-200 bg-red-50">
              <CircleAlert
                aria-hidden="true"
                className="h-4 w-4 text-red-700"
                strokeWidth={1.75}
              />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-semibold text-ink">
                Événement indisponible
              </h1>
              <p className="mt-1 text-sm leading-6 text-muted">
                {loadError}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setReloadToken((token) => token + 1)}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-stone-300 bg-white px-4 text-sm font-medium text-stone-700 transition-colors hover:bg-surface"
                >
                  <RefreshCw
                    aria-hidden="true"
                    className="h-4 w-4"
                    strokeWidth={1.75}
                  />
                  Réessayer
                </button>
                <Link
                  to="/admin"
                  className="inline-flex h-10 items-center justify-center rounded-md bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-stone-800"
                >
                  Retour aux événements
                </Link>
              </div>
            </div>
          </div>
        </section>
      ) : isNotFound || !event ? (
        <section className="mt-8 rounded-lg border border-line bg-white p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-line bg-canvas">
              <CalendarX2
                aria-hidden="true"
                className="h-4 w-4 text-stone-500"
                strokeWidth={1.75}
              />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-semibold text-ink">
                Événement introuvable
              </h1>
              <p className="mt-1 text-sm leading-6 text-muted">
                Cet événement n'existe pas ou a été supprimé.
              </p>
              <Link
                to="/admin"
                className="mt-4 inline-flex h-10 items-center justify-center rounded-md bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-stone-800"
              >
                Retour aux événements
              </Link>
            </div>
          </div>
        </section>
      ) : (
        <>
          <header className="mt-6">
            {event.banner_url ? (
              <div className="overflow-hidden rounded-lg border border-line bg-surface">
                <img
                  src={event.banner_url}
                  alt=""
                  className="aspect-[3/1] w-full object-cover"
                />
              </div>
            ) : null}

            <div
              className={`flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between ${
                event.banner_url ? 'mt-5' : ''
              }`}
            >
              <div className="flex min-w-0 items-start gap-4">
                {event.logo_url ? (
                  <img
                    src={event.logo_url}
                    alt={`Logo de ${event.title}`}
                    className="h-16 w-16 shrink-0 rounded-md border border-line bg-white object-contain p-1"
                  />
                ) : null}

                <div className="min-w-0">
                  <h1 className="text-2xl font-semibold tracking-tight text-ink">
                    {event.title}
                  </h1>

                  <div className="mt-2 flex flex-col gap-1.5 text-sm text-muted sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5">
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarDays
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-stone-400"
                        strokeWidth={1.75}
                      />
                      <time dateTime={event.event_date}>
                        {formatEventDate(event.event_date)}
                      </time>
                    </span>

                    <span className="inline-flex items-center gap-1.5">
                      <MapPin
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-stone-400"
                        strokeWidth={1.75}
                      />
                      {event.location}
                    </span>

                    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Banknote
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-stone-400"
                        strokeWidth={1.75}
                      />
                      <span className="text-[11px] font-medium uppercase tracking-wider text-stone-500">
                        Standard
                      </span>
                      <span className="font-mono tabular-nums">
                        {formatAriary(event.ticket_price)}
                      </span>
                      <span
                        aria-hidden="true"
                        className="h-3 w-px bg-line"
                      />
                      <span className="text-[11px] font-medium uppercase tracking-wider text-accent">
                        VIP
                      </span>
                      <span className="font-mono tabular-nums">
                        {formatAriary(event.vip_ticket_price)}
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsEditOpen(true)}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-stone-800"
              >
                <Pencil
                  aria-hidden="true"
                  className="h-4 w-4"
                  strokeWidth={1.75}
                />
                Modifier
              </button>
            </div>
          </header>

          {/* Live attendance and revenue counters, refreshed via Realtime. */}
          <div className="mt-8">
            <EventStatsBar
              key={event.id}
              eventId={event.id}
              ticketPrice={event.ticket_price}
              vipTicketPrice={event.vip_ticket_price}
              refreshToken={statsRefreshToken}
            />
          </div>

          <div className="mt-6">
            <TicketBatchPanel
              event={event}
              tickets={tickets}
              isTicketsLoading={isTicketsLoading}
              hasTicketsError={ticketsError !== null}
              nextTicketNumber={nextTicketNumber}
              onTicketsChanged={refreshTickets}
              onNotify={showToast}
            />
          </div>

          <div className="mt-6">
            <TicketOwnersPanel
              key={event.id}
              eventId={event.id}
              tickets={tickets}
              owners={owners}
              isLoading={isTicketsLoading}
              hasTicketsError={ticketsError !== null}
              onChanged={refreshTickets}
              onNotify={showToast}
            />
          </div>

          <div className="mt-6">
            <TicketTable
              eventId={event.id}
              tickets={tickets}
              owners={owners}
              isLoading={isTicketsLoading}
              error={ticketsError}
              onRetry={() => void loadTickets()}
              onTicketsChanged={refreshTickets}
              onNotify={showToast}
            />
          </div>

          {/* Destructive maintenance action kept separate from the daily tools. */}
          <section
            aria-labelledby="reset-tickets-heading"
            className="mt-6 rounded-lg border border-line bg-white"
          >
            <div className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-red-200 bg-red-50">
                  <RotateCcw
                    aria-hidden="true"
                    className="h-4 w-4 text-red-700"
                    strokeWidth={1.75}
                  />
                </div>
                <div className="min-w-0">
                  <h2
                    id="reset-tickets-heading"
                    className="text-base font-semibold text-ink"
                  >
                    Réinitialiser les billets
                  </h2>
                  <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
                    Supprime définitivement tous les billets et leurs
                    propriétaires. La prochaine génération repartira au billet
                    #0001.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={openResetDialog}
                disabled={
                  isTicketsLoading ||
                  ticketsError !== null ||
                  tickets.length === 0
                }
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md border border-red-200 bg-white px-4 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:border-line disabled:text-stone-400 disabled:hover:bg-white"
              >
                <RotateCcw
                  aria-hidden="true"
                  className="h-4 w-4"
                  strokeWidth={1.75}
                />
                Réinitialiser les billets
              </button>
            </div>
          </section>
        </>
      )}

      {isEditOpen && event ? (
        <EventFormModal
          event={event}
          onClose={() => setIsEditOpen(false)}
          onSaved={handleSaved}
        />
      ) : null}

      {isResetOpen && event ? (
        <ConfirmDialog
          title="Réinitialiser tous les billets ?"
          description={`« ${event.title} » : ${tickets.length} billet${
            tickets.length > 1 ? 's' : ''
          } et tous leurs propriétaires seront supprimés définitivement. La numérotation repartira au billet #0001. Cette action est irréversible.`}
          confirmLabel="Réinitialiser les billets"
          cancelLabel="Annuler"
          busyLabel="Réinitialisation..."
          isBusy={isResetting}
          error={resetError}
          onConfirm={() => void confirmReset()}
          onCancel={closeResetDialog}
        />
      ) : null}

      {toast ? <Toast message={toast} onDismiss={dismissToast} /> : null}
    </div>
  )
}
