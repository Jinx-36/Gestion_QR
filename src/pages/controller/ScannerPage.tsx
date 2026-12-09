import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CalendarDays,
  CalendarX2,
  Camera,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  History,
  MapPin,
  RefreshCw,
  ScanLine,
  Square,
  Trash2,
  UserRound,
  XCircle,
} from 'lucide-react'
import { QrCameraScanner } from '../../components/scanner/QrCameraScanner'
import type { QrCameraStatus } from '../../components/scanner/QrCameraScanner'
import { ScanResultOverlay } from '../../components/scanner/ScanResultOverlay'
import { TicketTypeBadge } from '../../components/ui/TicketTypeBadge'
import { formatEventDateShort, formatScanTime } from '../../lib/dateTime'
import { listEvents } from '../../lib/events'
import {
  isValidQrToken,
  SCAN_FEEDBACK_LABELS,
  toScanFeedback,
  type ScanFeedback,
  type ScanFeedbackKind,
} from '../../lib/scanFeedback'
import { playScanFeedback, unlockAudioFeedback } from '../../lib/soundFeedback'
import { formatTicketNumber } from '../../lib/ticketFormat'
import { supabase } from '../../lib/supabase'
import type { EventRecord, ScanResult } from '../../types/database'

/** Enough context for the controller without pushing the viewfinder away. */
const HISTORY_LIMIT = 6

interface ScanHistoryEntry {
  id: string
  feedback: ScanFeedback
  /** Local timestamp of this session's scan, not the first scan time. */
  at: string
}

function createHistoryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  return `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

/** An event is considered current for 6 hours after its start. */
const ACTIVE_EVENT_WINDOW_MS = 6 * 60 * 60 * 1000

/**
 * Picks the event a controller most likely needs.
 *
 * Events are loaded in ascending date order. An event that started within the
 * last 6 hours wins (the controller is probably working it now), otherwise the
 * next upcoming event is used, with the most recent past event as fallback.
 */
function pickDefaultEventId(events: EventRecord[]): string {
  if (events.length === 0) {
    return ''
  }

  const now = Date.now()
  let currentEvent: EventRecord | null = null

  for (const event of events) {
    const start = new Date(event.event_date).getTime()

    if (start <= now && start >= now - ACTIVE_EVENT_WINDOW_MS) {
      currentEvent = event
    }
  }

  if (currentEvent) {
    return currentEvent.id
  }

  const upcoming = events.find(
    (event) => new Date(event.event_date).getTime() >= now,
  )

  return upcoming?.id ?? events[events.length - 1].id
}

const HISTORY_TONES: Record<
  ScanFeedbackKind,
  { icon: 'success' | 'duplicate' | 'warning'; text: string; box: string }
> = {
  valid: {
    icon: 'success',
    text: 'text-emerald-700',
    box: 'border-emerald-200 bg-emerald-50',
  },
  already_used: {
    icon: 'duplicate',
    text: 'text-red-700',
    box: 'border-red-200 bg-red-50',
  },
  wrong_event: {
    icon: 'warning',
    text: 'text-amber-700',
    box: 'border-amber-200 bg-amber-50',
  },
  cancelled: {
    icon: 'warning',
    text: 'text-amber-700',
    box: 'border-amber-200 bg-amber-50',
  },
  invalid: {
    icon: 'warning',
    text: 'text-amber-700',
    box: 'border-amber-200 bg-amber-50',
  },
}

function HistoryIcon({ icon }: { icon: 'success' | 'duplicate' | 'warning' }) {
  const className = 'h-4 w-4'
  const strokeWidth = 1.75

  if (icon === 'success') {
    return (
      <CheckCircle2
        aria-hidden="true"
        className={className}
        strokeWidth={strokeWidth}
      />
    )
  }

  if (icon === 'duplicate') {
    return (
      <XCircle
        aria-hidden="true"
        className={className}
        strokeWidth={strokeWidth}
      />
    )
  }

  return (
    <AlertTriangle
      aria-hidden="true"
      className={className}
      strokeWidth={strokeWidth}
    />
  )
}

const CAMERA_BADGE_STYLES = {
  idle: {
    label: 'En veille',
    badge: 'border-line bg-canvas text-muted',
    dot: 'bg-stone-400',
  },
  starting: {
    label: 'Ouverture...',
    badge: 'border-line bg-canvas text-muted',
    dot: 'bg-stone-400',
  },
  running: {
    label: 'Caméra active',
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    dot: 'bg-emerald-600',
  },
  error: {
    label: 'Caméra indisponible',
    badge: 'border-amber-200 bg-amber-50 text-amber-700',
    dot: 'bg-amber-500',
  },
} as const

function getCameraBadge(
  isCameraActive: boolean,
  status: QrCameraStatus,
): (typeof CAMERA_BADGE_STYLES)[keyof typeof CAMERA_BADGE_STYLES] {
  if (!isCameraActive) {
    return CAMERA_BADGE_STYLES.idle
  }

  return CAMERA_BADGE_STYLES[status]
}

/**
 * Entrance control screen.
 *
 * The controller selects an event, starts the rear camera and scans tickets.
 * Every detection calls the atomic `scan_ticket` RPC; the client never updates
 * a ticket row directly, so two controllers cannot admit the same ticket.
 */
export default function ScannerPage() {
  const [events, setEvents] = useState<EventRecord[]>([])
  const [isEventsLoading, setIsEventsLoading] = useState(true)
  const [eventsError, setEventsError] = useState<string | null>(null)
  const [eventsReloadToken, setEventsReloadToken] = useState(0)

  const [selectedEventId, setSelectedEventId] = useState('')
  const [isCameraActive, setIsCameraActive] = useState(false)
  const [cameraStatus, setCameraStatus] = useState<QrCameraStatus>('starting')

  const [feedback, setFeedback] = useState<ScanFeedback | null>(null)
  const [history, setHistory] = useState<ScanHistoryEntry[]>([])
  const [scanError, setScanError] = useState<string | null>(null)

  // Blocks a second RPC while the first one is unresolved.
  const isProcessingRef = useRef(false)

  useEffect(() => {
    let isCancelled = false

    async function load() {
      setIsEventsLoading(true)
      setEventsError(null)

      try {
        const rows = await listEvents()

        if (isCancelled) {
          return
        }

        setEvents(rows)
        setSelectedEventId((current) => {
          if (current && rows.some((event) => event.id === current)) {
            return current
          }

          return pickDefaultEventId(rows)
        })
      } catch {
        if (isCancelled) {
          return
        }

        setEventsError(
          'Impossible de charger les événements. Vérifiez votre connexion, puis réessayez.',
        )
      } finally {
        if (!isCancelled) {
          setIsEventsLoading(false)
        }
      }
    }

    void load()

    return () => {
      isCancelled = true
    }
  }, [eventsReloadToken])

  const selectedEvent = useMemo(
    () => events.find((event) => event.id === selectedEventId) ?? null,
    [events, selectedEventId],
  )

  const handleCameraStatus = useCallback((status: QrCameraStatus) => {
    setCameraStatus(status)
  }, [])

  const cameraBadge = getCameraBadge(isCameraActive, cameraStatus)

  const pushFeedback = useCallback((next: ScanFeedback) => {
    setFeedback(next)
    setScanError(null)
    setHistory((current) =>
      [
        { id: createHistoryId(), feedback: next, at: new Date().toISOString() },
        ...current,
      ].slice(0, HISTORY_LIMIT),
    )

    playScanFeedback(next.kind === 'valid' ? 'valid' : 'error')
  }, [])

  const handleScan = useCallback(
    async (decodedText: string) => {
      if (isProcessingRef.current) {
        return
      }

      const eventId = selectedEventId

      if (!eventId) {
        return
      }

      const token = decodedText.trim()

      // Reject malformed payloads locally: the RPC expects a UUID and we do
      // not want a PostgreSQL cast error to reach the controller.
      if (!isValidQrToken(token)) {
        isProcessingRef.current = true
        pushFeedback({ kind: 'invalid' })
        return
      }

      isProcessingRef.current = true
      setScanError(null)

      try {
        const { data, error } = await supabase.rpc('scan_ticket', {
          p_qr_token: token,
          p_event_id: eventId,
        })

        if (error) {
          throw error
        }

        pushFeedback(toScanFeedback(data as ScanResult | null))
      } catch {
        // A network/RPC failure is not a ticket verdict: keep the overlay free
        // of a misleading red or amber status and show an inline alert instead.
        isProcessingRef.current = false
        setScanError(
          'La vérification du billet a échoué. Vérifiez votre connexion, puis scannez à nouveau.',
        )
        playScanFeedback('error')
      }
    },
    [pushFeedback, selectedEventId],
  )

  const handleDismissFeedback = useCallback(() => {
    setFeedback(null)
    isProcessingRef.current = false
  }, [])

  function handleToggleCamera() {
    if (!selectedEventId) {
      return
    }

    if (isCameraActive) {
      setIsCameraActive(false)
      setFeedback(null)
      isProcessingRef.current = false
      return
    }

    // Resume the AudioContext inside the tap gesture (required by iOS Safari).
    void unlockAudioFeedback()
    setScanError(null)
    setFeedback(null)
    isProcessingRef.current = false
    setCameraStatus('starting')
    setIsCameraActive(true)
  }

  function handleEventChange(nextEventId: string) {
    if (nextEventId === selectedEventId) {
      return
    }

    setSelectedEventId(nextEventId)
    setFeedback(null)
    setHistory([])
    setScanError(null)
    isProcessingRef.current = false
  }

  return (
    <div>
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          Contrôle d'accès
        </h1>
        <p className="mt-1 text-sm leading-6 text-muted">
          Sélectionnez l'événement, puis scannez les billets à l'entrée.
        </p>
      </header>

      {isEventsLoading ? (
        <section
          role="status"
          aria-live="polite"
          className="mt-6 rounded-lg border border-line bg-white p-4"
        >
          <div aria-hidden="true" className="space-y-3">
            <div className="h-3 w-24 animate-pulse rounded bg-surface motion-reduce:animate-none" />
            <div className="h-12 w-full animate-pulse rounded-md bg-surface motion-reduce:animate-none" />
            <div className="h-4 w-2/3 animate-pulse rounded bg-surface motion-reduce:animate-none" />
          </div>
          <span className="sr-only">Chargement des événements...</span>
        </section>
      ) : eventsError ? (
        <section className="mt-6 rounded-lg border border-line bg-white p-4">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-red-200 bg-red-50">
              <CircleAlert
                aria-hidden="true"
                className="h-4 w-4 text-red-700"
                strokeWidth={1.75}
              />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">
                Événements indisponibles
              </p>
              <p className="mt-1 text-sm leading-6 text-muted">
                {eventsError}
              </p>
              <button
                type="button"
                onClick={() => setEventsReloadToken((token) => token + 1)}
                className="mt-3 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-stone-300 bg-white px-3 text-sm font-medium text-stone-700 transition-colors hover:bg-surface"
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
        <section className="mt-6 rounded-lg border border-line bg-white px-4 py-10 text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-md border border-line bg-canvas">
            <CalendarX2
              aria-hidden="true"
              className="h-4 w-4 text-stone-500"
              strokeWidth={1.75}
            />
          </div>
          <p className="mt-3 text-sm font-medium text-ink">
            Aucun événement disponible
          </p>
          <p className="mt-1 text-sm leading-6 text-muted">
            Demandez à un administrateur de créer un événement avant le contrôle
            des entrées.
          </p>
        </section>
      ) : (
        <section className="mt-6 rounded-lg border border-line bg-white p-4">
          <div className="flex items-center gap-2">
            <CalendarDays
              aria-hidden="true"
              className="h-4 w-4 text-accent"
              strokeWidth={1.75}
            />
            <h2 className="text-xs font-medium uppercase tracking-wider text-stone-500">
              Événement actif
            </h2>
          </div>

          <div className="relative mt-3">
            <label htmlFor="active-event" className="sr-only">
              Événement actif
            </label>
            <select
              id="active-event"
              name="active-event"
              value={selectedEventId}
              onChange={(changeEvent) =>
                handleEventChange(changeEvent.target.value)
              }
              disabled={isCameraActive}
              className="h-12 w-full appearance-none rounded-md border border-stone-300 bg-white pl-3 pr-10 text-base font-medium text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:bg-surface disabled:text-stone-500"
            >
              {events.map((event) => (
                <option key={event.id} value={event.id}>
                  {event.title}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500"
              strokeWidth={1.75}
            />
          </div>

          {selectedEvent ? (
            <div className="mt-2.5 flex flex-col gap-1 text-sm text-muted">
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-stone-400"
                  strokeWidth={1.75}
                />
                <time dateTime={selectedEvent.event_date}>
                  {formatEventDateShort(selectedEvent.event_date)}
                </time>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-stone-400"
                  strokeWidth={1.75}
                />
                {selectedEvent.location}
              </span>
            </div>
          ) : null}

          {isCameraActive ? (
            <p className="mt-3 text-xs leading-5 text-stone-500">
              Arrêtez la caméra pour changer d'événement.
            </p>
          ) : null}
        </section>
      )}

      <section className="mt-4 rounded-lg border border-line bg-white p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ScanLine
              aria-hidden="true"
              className="h-4 w-4 text-accent"
              strokeWidth={1.75}
            />
            <h2 className="text-base font-semibold text-ink">Scanner</h2>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-xs font-medium ${cameraBadge.badge}`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${cameraBadge.dot}`}
            />
            {cameraBadge.label}
          </span>
        </div>

        <div className="mt-3">
          <QrCameraScanner
            isActive={isCameraActive}
            onScan={handleScan}
            onStatusChange={handleCameraStatus}
          />
        </div>

        <button
          type="button"
          onClick={handleToggleCamera}
          disabled={!selectedEventId}
          className={`mt-3 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-md px-4 text-base font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            isCameraActive
              ? 'border border-red-200 bg-white text-red-700 hover:bg-red-50'
              : 'bg-ink text-white hover:bg-stone-800'
          }`}
        >
          {isCameraActive ? (
            <Square
              aria-hidden="true"
              className="h-4 w-4"
              strokeWidth={1.75}
            />
          ) : (
            <Camera
              aria-hidden="true"
              className="h-4 w-4"
              strokeWidth={1.75}
            />
          )}
          {isCameraActive ? 'Arrêter la caméra' : 'Démarrer la caméra'}
        </button>

        {!selectedEventId ? (
          <p className="mt-2 text-xs leading-5 text-stone-500">
            Sélectionnez un événement pour activer la caméra.
          </p>
        ) : null}

        {scanError ? (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-3 py-2.5"
          >
            <CircleAlert
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-red-700"
              strokeWidth={1.75}
            />
            <p className="text-sm leading-5 text-red-800">{scanError}</p>
          </div>
        ) : null}
      </section>

      <section
        aria-labelledby="scan-history-heading"
        className="mt-4 overflow-hidden rounded-lg border border-line bg-white"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div className="flex items-center gap-2">
            <History
              aria-hidden="true"
              className="h-4 w-4 text-accent"
              strokeWidth={1.75}
            />
            <h2
              id="scan-history-heading"
              className="text-base font-semibold text-ink"
            >
              Derniers scans
            </h2>
          </div>

          {history.length > 0 ? (
            <button
              type="button"
              onClick={() => setHistory([])}
              className="inline-flex min-h-[48px] items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted transition-colors hover:bg-surface hover:text-ink"
            >
              <Trash2
                aria-hidden="true"
                className="h-3.5 w-3.5"
                strokeWidth={1.75}
              />
              Effacer
            </button>
          ) : null}
        </div>

        {history.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <p className="text-sm font-medium text-ink">
              Aucun scan pour le moment
            </p>
            <p className="mt-1 text-sm leading-6 text-muted">
              Les billets contrôlés apparaîtront ici pendant la session.
            </p>
          </div>
        ) : (
          <ul aria-label="Derniers billets scannés" className="divide-y divide-line">
            {history.map((entry) => {
              const tone = HISTORY_TONES[entry.feedback.kind]
              const ticketNumber =
                entry.feedback.kind === 'invalid'
                  ? null
                  : entry.feedback.ticketNumber
              const ownerName =
                entry.feedback.kind === 'invalid'
                  ? null
                  : (entry.feedback.ownerName ?? null)
              const ticketType =
                entry.feedback.kind === 'invalid'
                  ? null
                  : entry.feedback.ticketType

              return (
                <li
                  key={entry.id}
                  className="flex items-center gap-3 px-4 py-3"
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${tone.box} ${tone.text}`}
                  >
                    <HistoryIcon icon={tone.icon} />
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="font-mono text-sm font-medium tabular-nums text-ink">
                        {ticketNumber !== null
                          ? formatTicketNumber(ticketNumber)
                          : '—'}
                      </span>
                      <span
                        className={`text-[11px] font-medium uppercase tracking-wide ${tone.text}`}
                      >
                        {SCAN_FEEDBACK_LABELS[entry.feedback.kind]}
                      </span>
                      {ticketType ? (
                        <TicketTypeBadge type={ticketType} />
                      ) : null}
                    </p>

                    {ownerName ? (
                      <p className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-muted">
                        <UserRound
                          aria-hidden="true"
                          className="h-3.5 w-3.5 shrink-0 text-stone-400"
                          strokeWidth={1.75}
                        />
                        <span className="truncate">{ownerName}</span>
                      </p>
                    ) : null}
                  </div>

                  <time
                    dateTime={entry.at}
                    className="shrink-0 font-mono text-xs tabular-nums text-stone-500"
                  >
                    {formatScanTime(entry.at)}
                  </time>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {feedback ? (
        <ScanResultOverlay
          feedback={feedback}
          onDismiss={handleDismissFeedback}
        />
      ) : null}
    </div>
  )
}
