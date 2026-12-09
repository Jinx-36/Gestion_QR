import { useMemo, useRef, useState, type FormEvent } from 'react'
import {
  BadgeCheck,
  ChevronDown,
  CircleAlert,
  Clock3,
  Hash,
  Loader2,
  ScanLine,
  Ticket,
  UserPlus,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react'
import { ConfirmDialog } from './ConfirmDialog'
import { PaymentStatusBadge } from '../ui/PaymentStatusBadge'
import { TicketStatusBadge } from '../ui/TicketStatusBadge'
import { TicketTypeBadge } from '../ui/TicketTypeBadge'
import {
  assignTicketRange,
  getRpcErrorMessage,
  updateTicketsPaymentStatus,
} from '../../lib/tickets'
import { formatTicketNumber } from '../../lib/ticketFormat'
import type { ToastTone } from '../../hooks/useToast'
import type {
  PaymentStatus,
  TicketOwnerRecord,
  TicketRecord,
} from '../../types/database'

const INPUT_CLASS =
  'mt-1.5 h-10 w-full rounded-md border bg-white px-3 text-sm text-ink placeholder:text-stone-400 focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-canvas'

const PAYMENT_META: Record<
  PaymentStatus,
  { label: string; icon: typeof BadgeCheck }
> = {
  unpaid: { label: 'Non payé', icon: Clock3 },
  paid: { label: 'Payé', icon: BadgeCheck },
}

interface TicketOwnersPanelProps {
  eventId: string
  tickets: TicketRecord[]
  owners: TicketOwnerRecord[]
  isLoading: boolean
  /** True when the ticket list could not be loaded, so ranges are unknown. */
  hasTicketsError: boolean
  /** Reloads tickets and owners after a successful assignment. */
  onChanged: () => Promise<void>
  onNotify: (tone: ToastTone, text: string) => void
}

interface OwnerRange {
  start: number
  end: number
  count: number
}

interface OwnerGroup {
  owner: TicketOwnerRecord
  ranges: OwnerRange[]
  /** Every ticket of the owner, sorted by number (cancelled included). */
  tickets: TicketRecord[]
  total: number
  /** Non-cancelled tickets: the denominator of the payment/scan counters. */
  active: number
  paid: number
  scanned: number
  cancelled: number
}

/** A pending owner-wide payment change, shown in a neutral dialog. */
interface OwnerPaymentPrompt {
  owner: TicketOwnerRecord
  paymentStatus: PaymentStatus
  ticketCount: number
}

/** Parses a positive whole ticket number, or returns null when invalid. */
function parseTicketNumberInput(value: string): number | null {
  const trimmed = value.trim()

  if (!/^\d+$/.test(trimmed)) {
    return null
  }

  const parsed = Number(trimmed)

  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return null
  }

  return parsed
}

function pluralizeBillets(count: number): string {
  return `${count} billet${count > 1 ? 's' : ''}`
}

/**
 * Groups the event's tickets by owner, merges consecutive numbers into readable
 * ranges (#0001 – #0010) and derives the payment/scan counters shown next to
 * each owner. The tickets are already fully loaded by the detail page, so no
 * extra query is needed.
 */
function buildOwnerGroups(
  owners: TicketOwnerRecord[],
  tickets: TicketRecord[],
): OwnerGroup[] {
  const ticketsByOwner = new Map<string, TicketRecord[]>()

  for (const ticket of tickets) {
    if (!ticket.owner_id) {
      continue
    }

    const owned = ticketsByOwner.get(ticket.owner_id) ?? []
    owned.push(ticket)
    ticketsByOwner.set(ticket.owner_id, owned)
  }

  return owners.map((owner) => {
    const owned = (ticketsByOwner.get(owner.id) ?? []).sort(
      (a, b) => a.ticket_number - b.ticket_number,
    )

    const ranges: OwnerRange[] = []

    for (const ticket of owned) {
      const lastRange = ranges[ranges.length - 1]

      if (lastRange && ticket.ticket_number === lastRange.end + 1) {
        lastRange.end = ticket.ticket_number
        lastRange.count += 1
      } else {
        ranges.push({
          start: ticket.ticket_number,
          end: ticket.ticket_number,
          count: 1,
        })
      }
    }

    const activeTickets = owned.filter(
      (ticket) => ticket.status !== 'cancelled',
    )

    return {
      owner,
      ranges,
      tickets: owned,
      total: owned.length,
      active: activeTickets.length,
      paid: activeTickets.filter(
        (ticket) => ticket.payment_status === 'paid',
      ).length,
      scanned: activeTickets.filter((ticket) => ticket.status === 'used')
        .length,
      cancelled: owned.length - activeTickets.length,
    }
  })
}

/** Standard / VIP segmented control, reused from the category language. */
function PaymentSelector({
  value,
  disabled,
  onChange,
}: {
  value: PaymentStatus
  disabled: boolean
  onChange: (next: PaymentStatus) => void
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Statut de paiement initial de la plage"
      className="mt-1.5 grid grid-cols-2 gap-1 rounded-md border border-line bg-canvas p-1"
    >
      {(Object.keys(PAYMENT_META) as PaymentStatus[]).map((status) => {
        const meta = PAYMENT_META[status]
        const isSelected = value === status
        const Icon = meta.icon

        return (
          <label
            key={status}
            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded border px-2 py-2 text-sm transition-colors focus-within:ring-2 focus-within:ring-accent/30 ${
              isSelected
                ? 'border-accent bg-accent-soft font-medium text-accent'
                : 'border-transparent text-muted hover:bg-white/70'
            } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
          >
            <input
              type="radio"
              name="owner-payment-status"
              value={status}
              checked={isSelected}
              disabled={disabled}
              onChange={() => onChange(status)}
              className="sr-only"
            />
            <Icon aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>{meta.label}</span>
          </label>
        )
      })}
    </div>
  )
}

/**
 * Admin-only owner assignment workspace.
 *
 * A range is always contiguous and is validated inside the atomic
 * `assign_ticket_range` RPC; this component only performs friendly client-side
 * checks before calling it and surfaces the PostgreSQL French error verbatim.
 *
 * Each owner can be settled in one click through
 * `update_tickets_payment_status`, and the disclosure lists every one of their
 * tickets with its scan status, payment status and payment date.
 */
export function TicketOwnersPanel({
  eventId,
  tickets,
  owners,
  isLoading,
  hasTicketsError,
  onChanged,
  onNotify,
}: TicketOwnersPanelProps) {
  const [fullName, setFullName] = useState('')
  const [contact, setContact] = useState('')
  const [rangeStart, setRangeStart] = useState('')
  const [rangeEnd, setRangeEnd] = useState('')
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('unpaid')
  const [formError, setFormError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  const [expandedOwnerId, setExpandedOwnerId] = useState<string | null>(null)
  const [paymentPrompt, setPaymentPrompt] =
    useState<OwnerPaymentPrompt | null>(null)
  const [isPaymentBusy, setIsPaymentBusy] = useState(false)
  const [paymentError, setPaymentError] = useState<string | null>(null)

  // Blocks a rapid double submit before React re-renders the disabled button.
  const isSavingRef = useRef(false)

  const ownerGroups = useMemo(
    () => buildOwnerGroups(owners, tickets),
    [owners, tickets],
  )

  const isFormDisabled = isSaving || isLoading || hasTicketsError

  async function handleSubmit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()

    if (isSavingRef.current) {
      return
    }

    const trimmedName = fullName.trim()
    const trimmedContact = contact.trim()
    const start = parseTicketNumberInput(rangeStart)
    const end = parseTicketNumberInput(rangeEnd)

    if (!trimmedName) {
      setFormError('Renseignez le nom complet du propriétaire.')
      return
    }

    if (start === null || end === null) {
      setFormError(
        'Saisissez des numéros de billet entiers supérieurs ou égaux à 1.',
      )
      return
    }

    if (start > end) {
      setFormError(
        'Le numéro de début doit être inférieur ou égal au numéro de fin.',
      )
      return
    }

    setFormError(null)
    isSavingRef.current = true
    setIsSaving(true)

    try {
      const assignment = await assignTicketRange(
        eventId,
        trimmedName,
        trimmedContact,
        start,
        end,
        paymentStatus,
      )

      await onChanged()

      onNotify(
        'success',
        `${pluralizeBillets(assignment.ticket_count)} attribué${
          assignment.ticket_count > 1 ? 's' : ''
        } à ${assignment.full_name} (${formatTicketNumber(
          assignment.range_start,
        )} – ${formatTicketNumber(assignment.range_end)}).${
          paymentStatus === 'paid' ? ' Paiement encaissé.' : ''
        }`,
      )

      setFullName('')
      setContact('')
      setRangeStart('')
      setRangeEnd('')
      setPaymentStatus('unpaid')
    } catch (error) {
      const message = getRpcErrorMessage(
        error,
        "L'attribution de la plage a échoué. Vérifiez votre connexion, puis réessayez.",
      )

      setFormError(message)
      onNotify('error', message)
    } finally {
      isSavingRef.current = false
      setIsSaving(false)
    }
  }

  function openOwnerPaymentPrompt(
    owner: TicketOwnerRecord,
    nextStatus: PaymentStatus,
    group: OwnerGroup,
  ) {
    if (group.active === 0) {
      return
    }

    setPaymentError(null)
    setPaymentPrompt({
      owner,
      paymentStatus: nextStatus,
      ticketCount: group.active,
    })
  }

  async function handleConfirmOwnerPayment() {
    if (!paymentPrompt || isPaymentBusy) {
      return
    }

    setIsPaymentBusy(true)
    setPaymentError(null)

    const { owner, paymentStatus: nextStatus } = paymentPrompt
    const paymentLabel = nextStatus === 'paid' ? 'payé' : 'non payé'

    try {
      const result = await updateTicketsPaymentStatus(
        eventId,
        nextStatus,
        { ownerId: owner.id },
      )

      await onChanged()

      if (result.updated_count === 0) {
        onNotify(
          'success',
          `Aucun billet actif à mettre à jour pour ${owner.full_name}.`,
        )
      } else {
        onNotify(
          'success',
          `${result.updated_count} billet${
            result.updated_count > 1 ? 's' : ''
          } de ${owner.full_name} marqué${
            result.updated_count > 1 ? 's' : ''
          } comme ${paymentLabel}.`,
        )
      }

      setPaymentPrompt(null)
    } catch (error) {
      setPaymentError(
        getRpcErrorMessage(
          error,
          'La mise à jour des paiements a échoué. Vérifiez votre connexion, puis réessayez.',
        ),
      )
    } finally {
      setIsPaymentBusy(false)
    }
  }

  return (
    <section
      aria-labelledby="ticket-owners-heading"
      className="overflow-hidden rounded-lg border border-line bg-white"
    >
      <header className="flex flex-col gap-1 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <Users
            aria-hidden="true"
            className="h-4 w-4 text-accent"
            strokeWidth={1.75}
          />
          <h2
            id="ticket-owners-heading"
            className="text-base font-semibold text-ink"
          >
            Propriétaires de billets
          </h2>
        </div>

        <p className="text-sm text-muted">
          <span className="font-mono font-medium tabular-nums text-ink">
            {ownerGroups.length.toLocaleString('fr-FR')}
          </span>{' '}
          {ownerGroups.length > 1 ? 'propriétaires' : 'propriétaire'}
        </p>
      </header>

      <div className="border-b border-line p-5">
        <p className="text-sm leading-6 text-muted">
          Attribuez une plage continue de billets existants à une personne ou à
          un revendeur. Chaque plage ne peut être attribuée qu'une seule fois.
        </p>

        <form
          onSubmit={(formEvent) => void handleSubmit(formEvent)}
          noValidate
          className="mt-4 grid gap-4 sm:grid-cols-2"
        >
          <div>
            <label
              htmlFor="owner-full-name"
              className="block text-sm font-medium text-stone-700"
            >
              Nom complet
            </label>
            <input
              id="owner-full-name"
              name="owner-full-name"
              type="text"
              required
              maxLength={120}
              autoComplete="off"
              value={fullName}
              disabled={isFormDisabled}
              onChange={(changeEvent) => {
                setFullName(changeEvent.target.value)
                setFormError(null)
              }}
              placeholder="Nom du propriétaire"
              className={`${INPUT_CLASS} ${
                formError && !fullName.trim()
                  ? 'border-red-300 focus:border-red-600 focus:ring-red-600/20'
                  : 'border-stone-300 focus:border-accent focus:ring-accent/20'
              }`}
            />
          </div>

          <div>
            <label
              htmlFor="owner-contact"
              className="block text-sm font-medium text-stone-700"
            >
              Coordonnées
              <span className="ml-1 text-xs font-normal text-stone-500">
                (optionnel)
              </span>
            </label>
            <input
              id="owner-contact"
              name="owner-contact"
              type="text"
              maxLength={160}
              autoComplete="off"
              value={contact}
              disabled={isFormDisabled}
              onChange={(changeEvent) => {
                setContact(changeEvent.target.value)
                setFormError(null)
              }}
              placeholder="Téléphone, e-mail..."
              className={`${INPUT_CLASS} border-stone-300 focus:border-accent focus:ring-accent/20`}
            />
          </div>

          <div>
            <label
              htmlFor="owner-range-start"
              className="block text-sm font-medium text-stone-700"
            >
              Du billet n°
            </label>
            <input
              id="owner-range-start"
              name="owner-range-start"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              required
              value={rangeStart}
              disabled={isFormDisabled}
              onChange={(changeEvent) => {
                setRangeStart(changeEvent.target.value)
                setFormError(null)
              }}
              placeholder="1"
              className={`${INPUT_CLASS} border-stone-300 font-mono tabular-nums focus:border-accent focus:ring-accent/20`}
            />
          </div>

          <div>
            <label
              htmlFor="owner-range-end"
              className="block text-sm font-medium text-stone-700"
            >
              Au billet n°
            </label>
            <input
              id="owner-range-end"
              name="owner-range-end"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              required
              value={rangeEnd}
              disabled={isFormDisabled}
              onChange={(changeEvent) => {
                setRangeEnd(changeEvent.target.value)
                setFormError(null)
              }}
              placeholder="10"
              className={`${INPUT_CLASS} border-stone-300 font-mono tabular-nums focus:border-accent focus:ring-accent/20`}
            />
          </div>

          <fieldset className="sm:col-span-2" disabled={isFormDisabled}>
            <legend className="block text-sm font-medium text-stone-700">
              Statut de paiement initial
            </legend>
            <PaymentSelector
              value={paymentStatus}
              disabled={isFormDisabled}
              onChange={setPaymentStatus}
            />
            <p className="mt-1.5 text-xs leading-5 text-stone-500">
              « Payé » marque immédiatement toute la plage comme encaissée.
              « Non payé » laisse le paiement à régler plus tard ; les billets
              déjà payés ne sont jamais démarqués.
            </p>
          </fieldset>

          <div className="sm:col-span-2">
            {formError ? (
              <p
                role="alert"
                className="mb-3 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm leading-5 text-red-800"
              >
                <CircleAlert
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-red-700"
                  strokeWidth={1.75}
                />
                {formError}
              </p>
            ) : null}

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-center gap-1.5 text-xs text-stone-500">
                <Hash
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-stone-400"
                  strokeWidth={1.75}
                />
                {tickets.length === 0
                  ? 'Générez des billets avant de créer une plage.'
                  : 'La plage doit exister en entier et ne contenir aucun billet utilisé ou annulé.'}
              </p>

              <button
                type="submit"
                disabled={isFormDisabled || tickets.length === 0}
                aria-busy={isSaving}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-stone-400"
              >
                {isSaving ? (
                  <Loader2
                    aria-hidden="true"
                    className="h-4 w-4 animate-spin"
                    strokeWidth={1.75}
                  />
                ) : (
                  <UserPlus
                    aria-hidden="true"
                    className="h-4 w-4"
                    strokeWidth={1.75}
                  />
                )}
                {isSaving ? 'Attribution...' : 'Attribuer la plage'}
              </button>
            </div>
          </div>
        </form>
      </div>

      {isLoading ? (
        <div role="status" aria-live="polite">
          <div aria-hidden="true" className="divide-y divide-line">
            {[0, 1].map((index) => (
              <div
                key={index}
                className="flex items-center gap-4 px-5 py-4"
              >
                <div className="h-4 w-1/3 animate-pulse rounded bg-surface motion-reduce:animate-none" />
                <div className="ml-auto h-5 w-32 animate-pulse rounded bg-surface motion-reduce:animate-none" />
              </div>
            ))}
          </div>
          <span className="sr-only">Chargement des propriétaires...</span>
        </div>
      ) : ownerGroups.length === 0 ? (
        <div className="px-6 py-10 text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-md border border-line bg-canvas">
            <UserRound
              aria-hidden="true"
              className="h-4 w-4 text-stone-500"
              strokeWidth={1.75}
            />
          </div>
          <p className="mt-3 text-sm font-medium text-ink">
            Aucune plage attribuée
          </p>
          <p className="mt-1 text-sm leading-6 text-muted">
            Attribuez un lot de billets à un propriétaire pour suivre sa
            distribution.
          </p>
        </div>
      ) : (
        <ul
          aria-label="Propriétaires et plages de billets"
          className="divide-y divide-line"
        >
          {ownerGroups.map((group) => {
            const { owner, ranges, total, active, paid, scanned, cancelled } =
              group
            const isExpanded = expandedOwnerId === owner.id
            const detailId = `owner-tickets-${owner.id}`
            const isAllPaid = active > 0 && paid === active
            const isNonePaid = paid === 0

            return (
              <li key={owner.id} className="px-5 py-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-sm font-medium text-ink">
                      <UserRound
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-stone-400"
                        strokeWidth={1.75}
                      />
                      <span className="truncate">{owner.full_name}</span>
                    </p>
                    <p className="mt-0.5 truncate text-xs text-muted">
                      {owner.contact || 'Aucune coordonnée'}
                    </p>

                    <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                      <span className="inline-flex items-center gap-1">
                        <BadgeCheck
                          aria-hidden="true"
                          className="h-3.5 w-3.5 text-emerald-600"
                          strokeWidth={1.75}
                        />
                        <span className="font-mono tabular-nums text-ink">
                          {paid}
                        </span>
                        payé{paid > 1 ? 's' : ''} / {active}
                      </span>
                      <span aria-hidden="true" className="h-3 w-px bg-line" />
                      <span className="inline-flex items-center gap-1">
                        <ScanLine
                          aria-hidden="true"
                          className="h-3.5 w-3.5 text-stone-400"
                          strokeWidth={1.75}
                        />
                        <span className="font-mono tabular-nums text-ink">
                          {scanned}
                        </span>
                        scanné{scanned > 1 ? 's' : ''} / {active}
                      </span>
                      {cancelled > 0 ? (
                        <>
                          <span
                            aria-hidden="true"
                            className="h-3 w-px bg-line"
                          />
                          <span>
                            <span className="font-mono tabular-nums text-ink">
                              {cancelled}
                            </span>{' '}
                            annulé{cancelled > 1 ? 's' : ''}
                          </span>
                        </>
                      ) : null}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {ranges.length > 0 ? (
                      ranges.map((range) => (
                        <span
                          key={`${range.start}-${range.end}`}
                          className="inline-flex items-center rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-xs font-medium tabular-nums text-stone-700"
                        >
                          {formatTicketNumber(range.start)} –{' '}
                          {formatTicketNumber(range.end)}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-stone-500">
                        Aucun billet attribué
                      </span>
                    )}

                    <span className="inline-flex items-center gap-1 rounded border border-line bg-white px-1.5 py-0.5 text-xs font-medium text-muted">
                      <Ticket
                        aria-hidden="true"
                        className="h-3.5 w-3.5 text-stone-400"
                        strokeWidth={1.75}
                      />
                      <span className="font-mono tabular-nums">{total}</span>
                      <span>{total > 1 ? 'billets' : 'billet'}</span>
                    </span>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      openOwnerPaymentPrompt(owner, 'paid', group)
                    }
                    disabled={active === 0 || isAllPaid}
                    title={
                      active === 0
                        ? 'Aucun billet actif pour ce propriétaire.'
                        : isAllPaid
                          ? 'Tous les billets actifs sont déjà payés.'
                          : undefined
                    }
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:border-line disabled:bg-canvas disabled:text-stone-400"
                  >
                    <Wallet
                      aria-hidden="true"
                      className="h-3.5 w-3.5"
                      strokeWidth={1.75}
                    />
                    Tout marquer payé
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      openOwnerPaymentPrompt(owner, 'unpaid', group)
                    }
                    disabled={active === 0 || isNonePaid}
                    title={
                      active === 0
                        ? 'Aucun billet actif pour ce propriétaire.'
                        : isNonePaid
                          ? 'Aucun billet payé à démarquer.'
                          : undefined
                    }
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 text-xs font-medium text-stone-700 transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:border-line disabled:bg-canvas disabled:text-stone-400"
                  >
                    <Wallet
                      aria-hidden="true"
                      className="h-3.5 w-3.5"
                      strokeWidth={1.75}
                    />
                    Marquer non payé
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedOwnerId(isExpanded ? null : owner.id)
                    }
                    aria-expanded={isExpanded}
                    aria-controls={detailId}
                    className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted transition-colors hover:bg-surface hover:text-ink"
                  >
                    {isExpanded ? 'Masquer les billets' : 'Voir les billets'}
                    <ChevronDown
                      aria-hidden="true"
                      className={`h-3.5 w-3.5 transition-transform ${
                        isExpanded ? 'rotate-180' : ''
                      }`}
                      strokeWidth={1.75}
                    />
                  </button>
                </div>

                {isExpanded ? (
                  <div
                    id={detailId}
                    className="mt-3 overflow-hidden rounded-md border border-line bg-canvas"
                  >
                    {group.tickets.length === 0 ? (
                      <p className="px-4 py-5 text-center text-sm text-muted">
                        Aucun billet attribué à ce propriétaire.
                      </p>
                    ) : (
                      <>
                        <div className="hidden border-b border-line px-4 py-2 text-[11px] font-medium uppercase tracking-wider text-stone-500 sm:grid sm:grid-cols-[4.5rem_7rem_6rem_minmax(0,1fr)] sm:items-center sm:gap-3">
                          <span>N° billet</span>
                          <span>Catégorie</span>
                          <span>Scan</span>
                          <span>Paiement</span>
                        </div>
                        <ul className="divide-y divide-line bg-white">
                          {group.tickets.map((ticket) => (
                            <li
                              key={ticket.id}
                              className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 sm:grid sm:grid-cols-[4.5rem_7rem_6rem_minmax(0,1fr)] sm:items-center sm:gap-3"
                            >
                              <span className="font-mono text-sm font-medium tabular-nums text-ink">
                                {formatTicketNumber(ticket.ticket_number)}
                              </span>
                              <TicketTypeBadge type={ticket.ticket_type} />
                              <TicketStatusBadge status={ticket.status} />
                              <PaymentStatusBadge
                                status={ticket.payment_status}
                                paidAt={ticket.paid_at}
                              />
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}

      {paymentPrompt ? (
        <ConfirmDialog
          title={
            paymentPrompt.paymentStatus === 'paid'
              ? 'Marquer tous les billets comme payés ?'
              : 'Marquer tous les billets comme non payés ?'
          }
          description={`${paymentPrompt.ticketCount} billet${
            paymentPrompt.ticketCount > 1 ? 's' : ''
          } actif${
            paymentPrompt.ticketCount > 1 ? 's' : ''
          } de ${paymentPrompt.owner.full_name} sera marqué${
            paymentPrompt.ticketCount > 1 ? 's' : ''
          } comme ${
            paymentPrompt.paymentStatus === 'paid' ? 'payé' : 'non payé'
          }. Les billets annulés sont ignorés et le statut de scan reste inchangé.`}
          confirmLabel={
            paymentPrompt.paymentStatus === 'paid'
              ? 'Tout marquer payé'
              : 'Tout marquer non payé'
          }
          cancelLabel="Retour"
          busyLabel="Mise à jour..."
          isBusy={isPaymentBusy}
          error={paymentError}
          tone="neutral"
          onConfirm={() => void handleConfirmOwnerPayment()}
          onCancel={() => {
            if (isPaymentBusy) {
              return
            }

            setPaymentPrompt(null)
            setPaymentError(null)
          }}
        />
      ) : null}
    </section>
  )
}
