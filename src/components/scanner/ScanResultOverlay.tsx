import { useEffect } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Crown,
  MousePointerClick,
  Ticket,
  UserRound,
  XCircle,
} from 'lucide-react'
import { formatScanTime } from '../../lib/dateTime'
import { formatTicketNumber } from '../../lib/ticketFormat'
import {
  SCAN_FEEDBACK_LABELS,
  type ScanFeedback,
  type ScanFeedbackKind,
} from '../../lib/scanFeedback'

/** DESIGN.md: the overlay auto-dismisses after 2 seconds. */
const AUTO_DISMISS_MS = 2000

/** Exact status colours from DESIGN.md, used as full-screen backgrounds. */
const FEEDBACK_BACKGROUND: Record<ScanFeedbackKind, string> = {
  valid: 'bg-[#059669]',
  already_used: 'bg-[#DC2626]',
  wrong_event: 'bg-[#D97706]',
  cancelled: 'bg-[#D97706]',
  invalid: 'bg-[#D97706]',
}

function FeedbackIcon({ kind }: { kind: ScanFeedbackKind }) {
  const className = 'h-16 w-16'
  const strokeWidth = 1.75

  if (kind === 'valid') {
    return (
      <CheckCircle2
        aria-hidden="true"
        className={className}
        strokeWidth={strokeWidth}
      />
    )
  }

  if (kind === 'already_used') {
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

/** French explanation shown under the ticket number. */
function getSecondaryText(feedback: ScanFeedback): string {
  switch (feedback.kind) {
    case 'valid':
      return "Billet admis à l'entrée."
    case 'already_used': {
      const time = feedback.scannedAt
        ? formatScanTime(feedback.scannedAt)
        : ''

      return time
        ? `Scanné à ${time}`
        : 'Heure du premier scan indisponible.'
    }
    case 'wrong_event':
      return "Ce billet appartient à un autre événement."
    case 'cancelled':
      return 'Ce billet a été annulé par un administrateur.'
    case 'invalid':
      return "Ce code ne correspond à aucun billet."
  }
}

interface ScanResultOverlayProps {
  feedback: ScanFeedback
  /** Called after the 2 second delay, on tap or on keyboard dismissal. */
  onDismiss: () => void
}

/**
 * Full-screen, high-contrast scan result.
 *
 * The entire surface is dismissible because controllers watch the phone from
 * arm's length; a small close button would be missed at a busy entrance.
 */
export function ScanResultOverlay({
  feedback,
  onDismiss,
}: ScanResultOverlayProps) {
  // Restart the timer whenever a new scan replaces the current result.
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, AUTO_DISMISS_MS)

    return () => window.clearTimeout(timer)
  }, [feedback, onDismiss])

  // Keyboard users can dismiss with Escape, Enter or Space.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        onDismiss()
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onDismiss])

  const title = SCAN_FEEDBACK_LABELS[feedback.kind]
  const ticketNumber =
    feedback.kind === 'invalid' ? null : feedback.ticketNumber
  const ownerName =
    feedback.kind === 'invalid' ? null : (feedback.ownerName ?? null)
  const ticketType = feedback.kind === 'invalid' ? null : feedback.ticketType
  const secondaryText = getSecondaryText(feedback)

  return (
    <div
      role="alert"
      aria-live="assertive"
      aria-atomic="true"
      tabIndex={0}
      onClick={onDismiss}
      className={`fixed inset-0 z-50 flex cursor-pointer select-none flex-col items-center justify-center px-6 text-center text-white ${FEEDBACK_BACKGROUND[feedback.kind]}`}
    >
      <FeedbackIcon kind={feedback.kind} />

      <p className="mt-6 text-3xl font-semibold uppercase tracking-wide sm:text-4xl">
        {title}
      </p>

      {ticketNumber !== null ? (
        <p className="mt-3 font-mono text-4xl font-semibold tabular-nums sm:text-5xl">
          {formatTicketNumber(ticketNumber)}
        </p>
      ) : null}

      {/*
        Category badge. VIP gets a solid white chip with a Bordeaux crown so it
        reads as VIP at arm's length even on the red "already used" screen,
        where a discreet outline would disappear.
      */}
      {ticketType ? (
        <p
          className={`mt-3 inline-flex items-center gap-2 rounded border px-3 py-1.5 text-sm font-semibold uppercase tracking-wide ${
            ticketType === 'vip'
              ? 'border-white bg-white text-accent'
              : 'border-white/40 bg-white/10 text-white'
          }`}
        >
          {ticketType === 'vip' ? (
            <Crown aria-hidden="true" className="h-4 w-4" strokeWidth={2} />
          ) : (
            <Ticket aria-hidden="true" className="h-4 w-4" strokeWidth={2} />
          )}
          {ticketType === 'vip' ? 'Billet VIP' : 'Billet Standard'}
        </p>
      ) : null}

      {ownerName ? (
        <p className="mt-3 inline-flex max-w-full items-center gap-2 rounded border border-white/25 bg-white/10 px-3 py-1.5 text-sm font-medium text-white">
          <UserRound
            aria-hidden="true"
            className="h-4 w-4 shrink-0"
            strokeWidth={1.75}
          />
          <span className="truncate">{ownerName}</span>
        </p>
      ) : null}

      <p className="mt-4 max-w-sm text-base font-medium leading-6 text-white/90">
        {secondaryText}
      </p>

      <span className="mt-10 inline-flex items-center gap-2 text-sm text-white/80">
        <MousePointerClick
          aria-hidden="true"
          className="h-4 w-4"
          strokeWidth={1.75}
        />
        Touchez l'écran pour continuer
      </span>
    </div>
  )
}
