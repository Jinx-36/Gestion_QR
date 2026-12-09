import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  CalendarPlus,
  CircleAlert,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { ConfirmDialog } from '../../components/admin/ConfirmDialog'
import { EventFormModal } from '../../components/admin/EventFormModal'
import { Toast } from '../../components/ui/Toast'
import { useToast } from '../../hooks/useToast'
import {
  deleteEventAssets,
  deleteEventById,
  fetchTicketSummaries,
  listEvents,
  type TicketSummary,
} from '../../lib/events'
import {
  formatEventDateShort,
  isPastEventDate,
} from '../../lib/dateTime'
import { formatAriary } from '../../lib/currency'
import type { EventRecord } from '../../types/database'

const EMPTY_SUMMARY: TicketSummary = { created: 0, scanned: 0 }

/**
 * Upcoming events come first (soonest at the top), followed by past events
 * (most recent first). This keeps the next event to run immediately visible
 * even when the organizer has a long archive.
 */
function sortEventsByDate(events: EventRecord[]): EventRecord[] {
  const now = Date.now()
  const toTime = (event: EventRecord) => new Date(event.event_date).getTime()

  const upcoming = events
    .filter((event) => toTime(event) >= now)
    .sort((a, b) => toTime(a) - toTime(b))

  const past = events
    .filter((event) => toTime(event) < now)
    .sort((a, b) => toTime(b) - toTime(a))

  return [...upcoming, ...past]
}

function EventListSkeleton() {
  return (
    <div role="status" aria-live="polite" className="mt-8">
      <div
        aria-hidden="true"
        className="overflow-hidden rounded-lg border border-line bg-white"
      >
        {[0, 1, 2].map((index) => (
          <div
            key={index}
            className={`flex flex-col gap-3 p-5 sm:flex-row sm:items-center ${
              index > 0 ? 'border-t border-line' : ''
            }`}
          >
            <div className="flex-1 space-y-2">
              <div className="h-4 w-2/5 animate-pulse rounded bg-surface motion-reduce:animate-none" />
              <div className="h-3 w-1/4 animate-pulse rounded bg-surface motion-reduce:animate-none" />
            </div>
            <div className="h-3 w-36 animate-pulse rounded bg-surface motion-reduce:animate-none" />
            <div className="h-3 w-24 animate-pulse rounded bg-surface motion-reduce:animate-none" />
            <div className="h-9 w-24 animate-pulse rounded bg-surface motion-reduce:animate-none" />
          </div>
        ))}
      </div>
      <span className="sr-only">Chargement des événements...</span>
    </div>
  )
}

/**
 * Admin home: every event with its date, venue and ticket counters.
 * Creation and editing happen in EventFormModal; deletion asks for confirmation.
 */
export default function AdminDashboardPage() {
  const [events, setEvents] = useState<EventRecord[]>([])
  const [ticketSummaries, setTicketSummaries] = useState<
    Map<string, TicketSummary>
  >(new Map())
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingEvent, setEditingEvent] = useState<EventRecord | null>(null)
  const [deletingEvent, setDeletingEvent] = useState<EventRecord | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  // Prevents a double click from firing two delete requests before re-render.
  const isDeletingRef = useRef(false)

  // Ignores a slow, outdated response if a newer refresh has already started.
  const loadRequestRef = useRef(0)

  const { toast, showToast, dismissToast } = useToast()

  const loadData = useCallback(async (options?: { silent?: boolean }) => {
    const requestId = ++loadRequestRef.current

    if (!options?.silent) {
      setIsLoading(true)
    }
    setLoadError(null)

    try {
      const [loadedEvents, summaries] = await Promise.all([
        listEvents(),
        fetchTicketSummaries(),
      ])

      if (requestId !== loadRequestRef.current) {
        return
      }

      setEvents(sortEventsByDate(loadedEvents))
      setTicketSummaries(summaries)
    } catch {
      if (requestId !== loadRequestRef.current) {
        return
      }

      setLoadError(
        'Impossible de charger vos événements. Vérifiez votre connexion, puis réessayez.',
      )
    } finally {
      if (requestId === loadRequestRef.current) {
        setIsLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  function openCreateForm() {
    setEditingEvent(null)
    setIsFormOpen(true)
  }

  function openEditForm(event: EventRecord) {
    setEditingEvent(event)
    setIsFormOpen(true)
  }

  function closeForm() {
    setIsFormOpen(false)
    setEditingEvent(null)
  }

  function handleSaved(_savedEvent: EventRecord, mode: 'created' | 'updated') {
    closeForm()
    showToast(
      'success',
      mode === 'created' ? 'Événement créé.' : 'Événement mis à jour.',
    )
    void loadData({ silent: true })
  }

  function requestDelete(event: EventRecord) {
    setDeleteError(null)
    setDeletingEvent(event)
  }

  function cancelDelete() {
    if (isDeletingRef.current) {
      return
    }
    setDeletingEvent(null)
    setDeleteError(null)
  }

  async function confirmDelete() {
    if (!deletingEvent || isDeletingRef.current) {
      return
    }

    isDeletingRef.current = true
    setIsDeleting(true)
    setDeleteError(null)

    try {
      await deleteEventById(deletingEvent.id)

      // Remove the event's visuals once the row is gone. This is best-effort
      // and never blocks the deletion itself.
      await deleteEventAssets([deletingEvent.logo_url, deletingEvent.banner_url])

      setDeletingEvent(null)
      showToast('success', 'Événement supprimé.')
      await loadData({ silent: true })
    } catch {
      setDeleteError(
        "La suppression de l'événement a échoué. Vérifiez votre connexion, puis réessayez.",
      )
    } finally {
      isDeletingRef.current = false
      setIsDeleting(false)
    }
  }

  return (
    <div>
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            Événements
          </h1>
          <p className="mt-1 text-sm text-muted">
            Créez vos événements et préparez les billets pour chaque entrée.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-stone-800"
        >
          <Plus aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
          Nouvel événement
        </button>
      </header>

      {isLoading ? (
        <EventListSkeleton />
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
              <h2 className="text-base font-semibold text-ink">
                Impossible de charger les événements
              </h2>
              <p className="mt-1 text-sm leading-6 text-muted">
                {loadError}
              </p>
              <button
                type="button"
                onClick={() => void loadData()}
                className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-md border border-stone-300 bg-white px-4 text-sm font-medium text-stone-700 transition-colors hover:bg-surface"
              >
                <RefreshCw
                  aria-hidden="true"
                  className="h-4 w-4"
                  strokeWidth={1.75}
                />
                Réessayer
              </button>
            </div>
          </div>
        </section>
      ) : events.length === 0 ? (
        <section className="mt-8 rounded-lg border border-dashed border-stone-300 bg-white px-6 py-14 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-md border border-line bg-canvas">
            <CalendarPlus
              aria-hidden="true"
              className="h-5 w-5 text-accent"
              strokeWidth={1.75}
            />
          </div>
          <h2 className="mt-4 text-base font-semibold text-ink">
            Aucun événement pour le moment
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-muted">
            Créez votre premier événement pour préparer ses billets et contrôler
            les entrées.
          </p>
          <button
            type="button"
            onClick={openCreateForm}
            className="mt-5 inline-flex h-10 items-center justify-center gap-2 rounded-md bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-stone-800"
          >
            <Plus aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
            Nouvel événement
          </button>
        </section>
      ) : (
        <section aria-label="Liste des événements" className="mt-8">
          <div className="overflow-hidden rounded-lg border border-line bg-white">
            <div className="hidden border-b border-line bg-surface px-5 py-2.5 text-xs font-medium uppercase tracking-wider text-stone-500 lg:grid lg:grid-cols-[minmax(0,1fr)_14rem_10rem_auto] lg:items-center lg:gap-4">
              <span>Événement</span>
              <span>Date</span>
              <span>Billets</span>
              <span className="text-right">Actions</span>
            </div>

            <ul className="divide-y divide-line">
              {events.map((event) => {
                const summary =
                  ticketSummaries.get(event.id) ?? EMPTY_SUMMARY
                const isPast = isPastEventDate(event.event_date)

                return (
                  <li
                    key={event.id}
                    className="grid gap-4 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_14rem_10rem_auto] lg:items-center lg:gap-4"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      {event.logo_url ? (
                        <img
                          src={event.logo_url}
                          alt=""
                          className="h-9 w-9 shrink-0 rounded border border-line bg-white object-contain p-0.5"
                        />
                      ) : null}

                      <div className="min-w-0">
                        <Link
                          to={`/admin/events/${event.id}`}
                          className="block truncate text-sm font-medium text-ink transition-colors hover:text-accent"
                        >
                          {event.title}
                        </Link>
                        <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">
                          <MapPin
                            aria-hidden="true"
                            className="h-4 w-4 shrink-0 text-stone-400"
                            strokeWidth={1.75}
                          />
                          <span className="truncate">{event.location}</span>
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 lg:contents">
                      <div>
                        <span className="text-xs font-medium uppercase tracking-wider text-stone-500 lg:hidden">
                          Date
                        </span>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2">
                          <time
                            dateTime={event.event_date}
                            className="text-sm text-stone-700"
                          >
                            {formatEventDateShort(event.event_date)}
                          </time>
                          {isPast ? (
                            <span className="inline-flex items-center rounded border border-line bg-surface px-1.5 py-0.5 text-xs font-medium text-muted">
                              Passé
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div>
                        <span className="text-xs font-medium uppercase tracking-wider text-stone-500 lg:hidden">
                          Billets
                        </span>
                        <p className="mt-0.5 flex items-baseline gap-1.5 font-mono text-sm tabular-nums">
                          <span className="text-ink">
                            {summary.created.toLocaleString('fr-FR')}
                          </span>
                          <span className="font-sans text-xs text-stone-500">
                            créés
                          </span>
                          <span className="text-stone-300">/</span>
                          <span className="text-ink">
                            {summary.scanned.toLocaleString('fr-FR')}
                          </span>
                          <span className="font-sans text-xs text-stone-500">
                            scannés
                          </span>
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                          <span className="inline-flex items-baseline gap-1">
                            <span className="text-[10px] font-medium uppercase tracking-wider text-stone-500">
                              Standard
                            </span>
                            <span className="font-mono tabular-nums text-stone-700">
                              {formatAriary(event.ticket_price)}
                            </span>
                          </span>
                          <span
                            aria-hidden="true"
                            className="h-3 w-px bg-line"
                          />
                          <span className="inline-flex items-baseline gap-1">
                            <span className="text-[10px] font-medium uppercase tracking-wider text-accent">
                              VIP
                            </span>
                            <span className="font-mono tabular-nums text-stone-700">
                              {formatAriary(event.vip_ticket_price)}
                            </span>
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-1.5 lg:justify-end">
                      <Link
                        to={`/admin/events/${event.id}`}
                        className="inline-flex h-9 items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 text-sm font-medium text-stone-700 transition-colors hover:bg-surface"
                      >
                        <ArrowUpRight
                          aria-hidden="true"
                          className="h-4 w-4"
                          strokeWidth={1.75}
                        />
                        Ouvrir
                      </Link>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditForm(event)}
                          aria-label={`Modifier « ${event.title} »`}
                          title="Modifier"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-transparent text-stone-500 transition-colors hover:border-line hover:bg-surface hover:text-ink"
                        >
                          <Pencil
                            aria-hidden="true"
                            className="h-4 w-4"
                            strokeWidth={1.75}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => requestDelete(event)}
                          aria-label={`Supprimer « ${event.title} »`}
                          title="Supprimer"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-transparent text-stone-500 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2
                            aria-hidden="true"
                            className="h-4 w-4"
                            strokeWidth={1.75}
                          />
                        </button>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        </section>
      )}

      {isFormOpen ? (
        <EventFormModal
          event={editingEvent}
          onClose={closeForm}
          onSaved={handleSaved}
        />
      ) : null}

      {deletingEvent ? (
        <ConfirmDialog
          title="Supprimer cet événement ?"
          description={`« ${deletingEvent.title} » sera supprimé définitivement, ainsi que ses billets et ses visuels.`}
          confirmLabel="Supprimer"
          isBusy={isDeleting}
          error={deleteError}
          onConfirm={() => void confirmDelete()}
          onCancel={cancelDelete}
        />
      ) : null}

      {toast ? <Toast message={toast} onDismiss={dismissToast} /> : null}
    </div>
  )
}
