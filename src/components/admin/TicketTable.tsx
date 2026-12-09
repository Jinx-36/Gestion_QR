import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Ban,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ListFilter,
  RefreshCw,
  Search,
  Ticket,
  UserRound,
  Wallet,
  X,
} from 'lucide-react'
import { ConfirmDialog } from './ConfirmDialog'
import { PaymentStatusBadge } from '../ui/PaymentStatusBadge'
import { TicketStatusBadge } from '../ui/TicketStatusBadge'
import { TicketTypeBadge } from '../ui/TicketTypeBadge'
import {
  cancelTicketById,
  getRpcErrorMessage,
  TicketNotCancellableError,
  updateTicketsPaymentStatus,
} from '../../lib/tickets'
import { formatScanTime, formatShortDate } from '../../lib/dateTime'
import { formatTicketNumber } from '../../lib/ticketFormat'
import type { ToastTone } from '../../hooks/useToast'
import type {
  PaymentStatus,
  TicketOwnerRecord,
  TicketRecord,
  TicketStatus,
  TicketType,
} from '../../types/database'

/** Dense enough for a 500-ticket batch, short enough to stay scannable. */
const PAGE_SIZE = 20

type StatusFilter = 'all' | TicketStatus
type CategoryFilter = 'all' | TicketType
type PaymentFilter = 'all' | PaymentStatus

/** A pending payment change, shown in a neutral confirmation dialog. */
interface PaymentPrompt {
  paymentStatus: PaymentStatus
  ticketIds: string[]
  /** Set for a single-row action so the dialog can name the ticket. */
  ticketNumber?: number
}

/** Owner name badge, or a discreet "Non attribué" when no range covers it. */
function OwnerBadge({ owner }: { owner: TicketOwnerRecord | null }) {
  if (!owner) {
    return <span className="text-xs text-stone-400">Non attribué</span>
  }

  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded border border-line bg-surface px-1.5 py-0.5 text-xs font-medium text-stone-700">
      <UserRound
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0 text-stone-400"
        strokeWidth={1.75}
      />
      <span className="truncate">{owner.full_name}</span>
    </span>
  )
}

const CHECKBOX_CLASS =
  'h-4 w-4 shrink-0 accent-accent disabled:cursor-not-allowed disabled:opacity-40'

interface TicketTableProps {
  eventId: string
  tickets: TicketRecord[]
  owners: TicketOwnerRecord[]
  isLoading: boolean
  error: string | null
  onRetry: () => void
  onTicketsChanged: () => Promise<void>
  onNotify: (tone: ToastTone, text: string) => void
}

/**
 * Searchable, filterable ticket list for one event.
 *
 * Filtering and pagination happen client-side because the full batch is
 * already loaded: a search for "#0420" must work even when the ticket sits
 * beyond the first server page.
 */
export function TicketTable({
  eventId,
  tickets,
  owners,
  isLoading,
  error,
  onRetry,
  onTicketsChanged,
  onNotify,
}: TicketTableProps) {
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all')
  const [ownerFilter, setOwnerFilter] = useState('all')
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('all')
  const [page, setPage] = useState(1)

  const [selectedIds, setSelectedIds] = useState<string[]>([])

  const [ticketToCancel, setTicketToCancel] = useState<TicketRecord | null>(null)
  const [isCancelling, setIsCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)

  const [paymentPrompt, setPaymentPrompt] = useState<PaymentPrompt | null>(null)
  const [isPaymentBusy, setIsPaymentBusy] = useState(false)
  const [paymentError, setPaymentError] = useState<string | null>(null)

  const headerCheckboxRef = useRef<HTMLInputElement>(null)

  const ownerById = useMemo(
    () => new Map(owners.map((owner) => [owner.id, owner])),
    [owners],
  )

  // "0001", "#0001" and "1" all search for ticket 1.
  const digits = query.replace(/\D/g, '').replace(/^0+(?=\d)/, '')
  const hasQuery = query.trim().length > 0

  const filteredTickets = useMemo(() => {
    return tickets.filter((ticket) => {
      if (statusFilter !== 'all' && ticket.status !== statusFilter) {
        return false
      }

      if (
        categoryFilter !== 'all' &&
        ticket.ticket_type !== categoryFilter
      ) {
        return false
      }

      if (
        paymentFilter !== 'all' &&
        ticket.payment_status !== paymentFilter
      ) {
        return false
      }

      if (ownerFilter === 'unassigned' && ticket.owner_id !== null) {
        return false
      }

      if (
        ownerFilter !== 'all' &&
        ownerFilter !== 'unassigned' &&
        ticket.owner_id !== ownerFilter
      ) {
        return false
      }

      if (!hasQuery) {
        return true
      }

      if (!digits) {
        return false
      }

      return String(ticket.ticket_number).includes(digits)
    })
  }, [
    tickets,
    statusFilter,
    categoryFilter,
    paymentFilter,
    ownerFilter,
    hasQuery,
    digits,
  ])

  const pageCount = Math.max(1, Math.ceil(filteredTickets.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const rangeStart = (currentPage - 1) * PAGE_SIZE
  const visibleTickets = filteredTickets.slice(
    rangeStart,
    rangeStart + PAGE_SIZE,
  )

  // Cancelled tickets are never selectable: the RPC would ignore them anyway,
  // so the UI avoids promising an update that cannot happen.
  const selectableVisibleIds = visibleTickets
    .filter((ticket) => ticket.status !== 'cancelled')
    .map((ticket) => ticket.id)

  const allVisibleSelected =
    selectableVisibleIds.length > 0 &&
    selectableVisibleIds.every((id) => selectedIds.includes(id))
  const someVisibleSelected =
    !allVisibleSelected &&
    selectableVisibleIds.some((id) => selectedIds.includes(id))

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const selectedTickets = tickets.filter((ticket) => selectedSet.has(ticket.id))
  const selectableSelectedTickets = selectedTickets.filter(
    (ticket) => ticket.status !== 'cancelled',
  )

  useEffect(() => {
    if (headerCheckboxRef.current) {
      headerCheckboxRef.current.indeterminate = someVisibleSelected
    }
  }, [someVisibleSelected])

  function resetPageAndSelection() {
    setPage(1)
    setSelectedIds([])
  }

  function toggleTicketSelection(ticket: TicketRecord) {
    if (ticket.status === 'cancelled') {
      return
    }

    setSelectedIds((ids) =>
      ids.includes(ticket.id)
        ? ids.filter((id) => id !== ticket.id)
        : [...ids, ticket.id],
    )
  }

  function toggleVisibleSelection() {
    if (allVisibleSelected) {
      setSelectedIds((ids) =>
        ids.filter((id) => !selectableVisibleIds.includes(id)),
      )
      return
    }

    setSelectedIds((ids) =>
      Array.from(new Set([...ids, ...selectableVisibleIds])),
    )
  }

  function resetFilters() {
    setQuery('')
    setStatusFilter('all')
    setCategoryFilter('all')
    setOwnerFilter('all')
    setPaymentFilter('all')
    setPage(1)
    setSelectedIds([])
  }

  function openPaymentPrompt(
    paymentStatus: PaymentStatus,
    targetTickets: TicketRecord[],
  ) {
    const activeTickets = targetTickets.filter(
      (ticket) => ticket.status !== 'cancelled',
    )

    if (activeTickets.length === 0) {
      return
    }

    setPaymentError(null)
    setPaymentPrompt({
      paymentStatus,
      ticketIds: activeTickets.map((ticket) => ticket.id),
      ticketNumber:
        activeTickets.length === 1
          ? activeTickets[0].ticket_number
          : undefined,
    })
  }

  async function handleConfirmPayment() {
    if (!paymentPrompt || isPaymentBusy) {
      return
    }

    setIsPaymentBusy(true)
    setPaymentError(null)

    const { paymentStatus, ticketIds, ticketNumber } = paymentPrompt
    const paymentLabel = paymentStatus === 'paid' ? 'payé' : 'non payé'

    try {
      const result = await updateTicketsPaymentStatus(
        eventId,
        paymentStatus,
        { ticketIds },
      )

      await onTicketsChanged()

      if (result.updated_count === 0) {
        onNotify(
          'success',
          'Aucun billet à mettre à jour : les billets annulés sont ignorés.',
        )
      } else if (ticketNumber !== undefined) {
        onNotify(
          'success',
          `Billet ${formatTicketNumber(ticketNumber)} marqué comme ${paymentLabel}.`,
        )
      } else {
        onNotify(
          'success',
          `${result.updated_count} billet${
            result.updated_count > 1 ? 's' : ''
          } marqué${result.updated_count > 1 ? 's' : ''} comme ${paymentLabel}.`,
        )
      }

      setPaymentPrompt(null)
      setSelectedIds([])
    } catch (paymentFailure) {
      setPaymentError(
        getRpcErrorMessage(
          paymentFailure,
          'La mise à jour du paiement a échoué. Vérifiez votre connexion, puis réessayez.',
        ),
      )
    } finally {
      setIsPaymentBusy(false)
    }
  }

  async function handleConfirmCancel() {
    if (!ticketToCancel || isCancelling) {
      return
    }

    setIsCancelling(true)
    setCancelError(null)

    try {
      await cancelTicketById(ticketToCancel.id)
      await onTicketsChanged()
      onNotify(
        'success',
        `Billet ${formatTicketNumber(ticketToCancel.ticket_number)} annulé.`,
      )
      setTicketToCancel(null)
      setSelectedIds((ids) => ids.filter((id) => id !== ticketToCancel.id))
    } catch (cancelFailure) {
      setCancelError(
        cancelFailure instanceof TicketNotCancellableError
          ? "Ce billet n'est plus valide. Actualisez la liste pour voir son statut."
          : "L'annulation du billet a échoué. Vérifiez votre connexion, puis réessayez.",
      )
    } finally {
      setIsCancelling(false)
    }
  }

  const isPaymentPromptPaid = paymentPrompt?.paymentStatus === 'paid'
  const paymentPromptActiveCount = paymentPrompt?.ticketIds.length ?? 0
  const isSinglePaymentPrompt = paymentPrompt?.ticketNumber !== undefined

  return (
    <section
      aria-labelledby="ticket-table-heading"
      className="overflow-hidden rounded-lg border border-line bg-white"
    >
      <div className="flex flex-col gap-3 border-b border-line px-5 py-4">
        <div className="flex flex-col gap-1 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <ListFilter
                aria-hidden="true"
                className="h-4 w-4 text-accent"
                strokeWidth={1.75}
              />
              <h2
                id="ticket-table-heading"
                className="text-base font-semibold text-ink"
              >
                Billets générés
              </h2>
            </div>
            <p className="mt-1 text-sm text-muted">
              <span className="font-mono font-medium tabular-nums text-ink">
                {tickets.length.toLocaleString('fr-FR')}
              </span>{' '}
              {tickets.length > 1 ? 'billets au total' : 'billet au total'}.
              Suivez le scan et le paiement, puis annulez un billet si
              nécessaire.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <div className="relative w-full sm:w-52">
            <label htmlFor="ticket-search" className="sr-only">
              Rechercher un numéro de billet
            </label>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400"
              strokeWidth={1.75}
            />
            <input
              id="ticket-search"
              name="ticket-search"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={query}
              onChange={(changeEvent) => {
                setQuery(changeEvent.target.value)
                resetPageAndSelection()
              }}
              placeholder="Rechercher un numéro"
              className="h-9 w-full rounded-md border border-stone-300 bg-white pl-8 pr-8 text-sm text-ink placeholder:text-stone-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
            {query ? (
              <button
                type="button"
                onClick={() => {
                  setQuery('')
                  resetPageAndSelection()
                }}
                aria-label="Effacer la recherche"
                className="absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-stone-400 transition-colors hover:bg-surface hover:text-ink"
              >
                <X aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
              </button>
            ) : null}
          </div>

          <div className="relative w-full sm:w-44">
            <label htmlFor="ticket-owner" className="sr-only">
              Filtrer par propriétaire
            </label>
            <select
              id="ticket-owner"
              name="ticket-owner"
              value={ownerFilter}
              onChange={(changeEvent) => {
                setOwnerFilter(changeEvent.target.value)
                resetPageAndSelection()
              }}
              className="h-9 w-full appearance-none rounded-md border border-stone-300 bg-white pl-3 pr-8 text-sm text-stone-700 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            >
              <option value="all">Tous</option>
              <option value="unassigned">Non attribués</option>
              {owners.map((owner) => (
                <option key={owner.id} value={owner.id}>
                  {owner.full_name}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500"
              strokeWidth={1.75}
            />
          </div>

          <div className="relative w-full sm:w-32">
            <label htmlFor="ticket-category" className="sr-only">
              Filtrer par catégorie
            </label>
            <select
              id="ticket-category"
              name="ticket-category"
              value={categoryFilter}
              onChange={(changeEvent) => {
                setCategoryFilter(changeEvent.target.value as CategoryFilter)
                resetPageAndSelection()
              }}
              className="h-9 w-full appearance-none rounded-md border border-stone-300 bg-white pl-3 pr-8 text-sm text-stone-700 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            >
              <option value="all">Toutes</option>
              <option value="standard">Standard</option>
              <option value="vip">VIP</option>
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500"
              strokeWidth={1.75}
            />
          </div>

          <div className="relative w-full sm:w-32">
            <label htmlFor="ticket-status" className="sr-only">
              Filtrer par statut de scan
            </label>
            <select
              id="ticket-status"
              name="ticket-status"
              value={statusFilter}
              onChange={(changeEvent) => {
                setStatusFilter(changeEvent.target.value as StatusFilter)
                resetPageAndSelection()
              }}
              className="h-9 w-full appearance-none rounded-md border border-stone-300 bg-white pl-3 pr-8 text-sm text-stone-700 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            >
              <option value="all">Scan : tous</option>
              <option value="valid">Valide</option>
              <option value="used">Utilisé</option>
              <option value="cancelled">Annulé</option>
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500"
              strokeWidth={1.75}
            />
          </div>

          <div className="relative w-full sm:w-36">
            <label htmlFor="ticket-payment" className="sr-only">
              Filtrer par paiement
            </label>
            <select
              id="ticket-payment"
              name="ticket-payment"
              value={paymentFilter}
              onChange={(changeEvent) => {
                setPaymentFilter(changeEvent.target.value as PaymentFilter)
                resetPageAndSelection()
              }}
              className="h-9 w-full appearance-none rounded-md border border-stone-300 bg-white pl-3 pr-8 text-sm text-stone-700 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            >
              <option value="all">Paiement : tous</option>
              <option value="paid">Payés</option>
              <option value="unpaid">Non payés</option>
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500"
              strokeWidth={1.75}
            />
          </div>
        </div>
      </div>

      {/* Bulk payment bar appears only when rows are selected. */}
      {selectedIds.length > 0 ? (
        <div className="flex flex-col gap-2 border-b border-line bg-canvas px-5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted">
            <span className="font-mono font-medium tabular-nums text-ink">
              {selectedTickets.length}
            </span>{' '}
            {selectedTickets.length > 1 ? 'billets sélectionnés' : 'billet sélectionné'}
            {selectedTickets.length !== selectableSelectedTickets.length ? (
              <span className="text-stone-500">
                {' '}
                (dont{' '}
                {selectedTickets.length - selectableSelectedTickets.length}{' '}
                annulé
                {selectedTickets.length - selectableSelectedTickets.length > 1
                  ? 's'
                  : ''}
                , ignoré
                {selectedTickets.length - selectableSelectedTickets.length > 1
                  ? 's'
                  : ''}
                )
              </span>
            ) : null}
          </p>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                openPaymentPrompt('paid', selectableSelectedTickets)
              }
              disabled={selectableSelectedTickets.length === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Wallet
                aria-hidden="true"
                className="h-3.5 w-3.5"
                strokeWidth={1.75}
              />
              Marquer payés
            </button>
            <button
              type="button"
              onClick={() =>
                openPaymentPrompt('unpaid', selectableSelectedTickets)
              }
              disabled={selectableSelectedTickets.length === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 text-xs font-medium text-stone-700 transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Wallet
                aria-hidden="true"
                className="h-3.5 w-3.5"
                strokeWidth={1.75}
              />
              Marquer non payés
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="inline-flex h-8 items-center rounded-md px-2 text-xs font-medium text-muted transition-colors hover:bg-surface hover:text-ink"
            >
              Tout désélectionner
            </button>
          </div>
        </div>
      ) : null}

      {isLoading ? (
        <div role="status" aria-live="polite">
          <div aria-hidden="true" className="divide-y divide-line">
            {[0, 1, 2, 3].map((index) => (
              <div
                key={index}
                className="flex items-center gap-4 px-5 py-4"
              >
                <div className="h-4 w-14 animate-pulse rounded bg-surface motion-reduce:animate-none" />
                <div className="h-5 w-16 animate-pulse rounded bg-surface motion-reduce:animate-none" />
                <div className="ml-auto h-4 w-28 animate-pulse rounded bg-surface motion-reduce:animate-none" />
              </div>
            ))}
          </div>
          <span className="sr-only">Chargement des billets...</span>
        </div>
      ) : error ? (
        <div className="flex items-start gap-3 px-5 py-6">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-red-200 bg-red-50">
            <CircleAlert
              aria-hidden="true"
              className="h-4 w-4 text-red-700"
              strokeWidth={1.75}
            />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-ink">
              Impossible de charger les billets
            </p>
            <p className="mt-1 text-sm leading-6 text-muted">{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex h-9 items-center gap-2 rounded-md border border-stone-300 bg-white px-3 text-sm font-medium text-stone-700 transition-colors hover:bg-surface"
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
      ) : tickets.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-md border border-line bg-canvas">
            <Ticket
              aria-hidden="true"
              className="h-4 w-4 text-stone-500"
              strokeWidth={1.75}
            />
          </div>
          <p className="mt-3 text-sm font-medium text-ink">
            Aucun billet pour le moment
          </p>
          <p className="mt-1 text-sm leading-6 text-muted">
            Générez un lot ci-dessus pour créer les premiers billets.
          </p>
        </div>
      ) : filteredTickets.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-md border border-line bg-canvas">
            <Search
              aria-hidden="true"
              className="h-4 w-4 text-stone-500"
              strokeWidth={1.75}
            />
          </div>
          <p className="mt-3 text-sm font-medium text-ink">
            Aucun billet ne correspond
          </p>
          <p className="mt-1 text-sm leading-6 text-muted">
            Ajustez la recherche ou les filtres.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-4 inline-flex h-9 items-center justify-center rounded-md border border-stone-300 bg-white px-3 text-sm font-medium text-stone-700 transition-colors hover:bg-surface"
          >
            Réinitialiser les filtres
          </button>
        </div>
      ) : (
        <>
          <div className="hidden border-b border-line bg-surface px-5 py-2.5 text-xs font-medium uppercase tracking-wider text-stone-500 lg:grid lg:grid-cols-[2rem_5rem_6.5rem_6rem_minmax(0,1fr)_5.5rem_8.5rem_auto] lg:items-center lg:gap-4">
            <span className="flex items-center">
              <input
                ref={headerCheckboxRef}
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleVisibleSelection}
                aria-label="Sélectionner les billets de cette page"
                className={CHECKBOX_CLASS}
              />
            </span>
            <span>N° billet</span>
            <span>Catégorie</span>
            <span>Statut</span>
            <span>Propriétaire</span>
            <span>Scan</span>
            <span>Paiement</span>
            <span className="text-right">Actions</span>
          </div>

          <ul aria-label="Liste des billets" className="divide-y divide-line">
            {visibleTickets.map((ticket) => {
              const isSelected = selectedSet.has(ticket.id)
              const isCancelled = ticket.status === 'cancelled'
              // The toggle flips the current state, so the label names the
              // state the ticket will move to.
              const nextPaymentStatus: PaymentStatus =
                ticket.payment_status === 'paid' ? 'unpaid' : 'paid'
              const paymentActionLabel =
                nextPaymentStatus === 'paid'
                  ? 'Marquer payé'
                  : 'Marquer non payé'

              return (
                <li
                  key={ticket.id}
                  className={`flex items-start justify-between gap-3 px-5 py-3.5 lg:grid lg:grid-cols-[2rem_5rem_6.5rem_6rem_minmax(0,1fr)_5.5rem_8.5rem_auto] lg:items-center lg:gap-4 ${
                    isSelected ? 'bg-accent-soft/40' : ''
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-3 lg:contents">
                    <div className="flex pt-0.5 lg:pt-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleTicketSelection(ticket)}
                        disabled={isCancelled}
                        aria-label={`Sélectionner le billet ${formatTicketNumber(
                          ticket.ticket_number,
                        )}`}
                        className={CHECKBOX_CLASS}
                      />
                    </div>

                    <div className="flex min-w-0 flex-wrap items-center gap-2 lg:contents">
                      <span className="font-mono text-sm font-medium tabular-nums text-ink">
                        {formatTicketNumber(ticket.ticket_number)}
                      </span>
                      <span className="lg:hidden">
                        <TicketTypeBadge type={ticket.ticket_type} />
                      </span>
                      <span className="lg:hidden">
                        <TicketStatusBadge status={ticket.status} />
                      </span>

                      <span className="hidden lg:block">
                        <TicketTypeBadge type={ticket.ticket_type} />
                      </span>

                      <span className="hidden lg:block">
                        <TicketStatusBadge status={ticket.status} />
                      </span>

                      <div className="mt-1.5 min-w-0 lg:mt-0">
                        <OwnerBadge
                          owner={
                            ticket.owner_id
                              ? (ownerById.get(ticket.owner_id) ?? null)
                              : null
                          }
                        />
                      </div>

                      <div
                        className={
                          ticket.status === 'used' && ticket.scanned_at
                            ? 'mt-1.5 flex min-w-0 items-baseline gap-2 lg:mt-0'
                            : 'hidden lg:block'
                        }
                      >
                        {ticket.status === 'used' && ticket.scanned_at ? (
                          <>
                            <time
                              dateTime={ticket.scanned_at}
                              title={`${formatShortDate(ticket.scanned_at)} ${formatScanTime(ticket.scanned_at)}`}
                              className="font-mono text-sm tabular-nums text-stone-700"
                            >
                              {formatScanTime(ticket.scanned_at)}
                            </time>
                            <span className="hidden text-xs text-stone-500 lg:inline">
                              {formatShortDate(ticket.scanned_at)}
                            </span>
                          </>
                        ) : (
                          <span className="text-sm text-stone-400">—</span>
                        )}
                      </div>

                      <div className="mt-1.5 lg:mt-0">
                        <PaymentStatusBadge
                          status={ticket.payment_status}
                          paidAt={ticket.paid_at}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1 lg:justify-self-end">
                    <button
                      type="button"
                      onClick={() => openPaymentPrompt(nextPaymentStatus, [ticket])}
                      disabled={isCancelled}
                      title={
                        isCancelled
                          ? 'Un billet annulé ne peut pas changer de statut de paiement.'
                          : paymentActionLabel
                      }
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-stone-300 bg-white px-2 text-xs font-medium text-stone-700 transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:border-line disabled:text-stone-400 disabled:hover:bg-white"
                    >
                      <Wallet
                        aria-hidden="true"
                        className="h-3.5 w-3.5"
                        strokeWidth={1.75}
                      />
                      {paymentActionLabel}
                    </button>

                    {ticket.status === 'valid' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setCancelError(null)
                          setTicketToCancel(ticket)
                        }}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-stone-300 bg-white px-2 text-xs font-medium text-red-700 transition-colors hover:border-red-200 hover:bg-red-50"
                      >
                        <Ban
                          aria-hidden="true"
                          className="h-3.5 w-3.5"
                          strokeWidth={1.75}
                        />
                        Annuler
                      </button>
                    ) : (
                      <span className="hidden text-xs text-stone-400 lg:inline">
                        —
                      </span>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3">
            <p className="text-xs text-muted">
              <span className="font-mono tabular-nums text-ink">
                {rangeStart + 1}–{rangeStart + visibleTickets.length}
              </span>{' '}
              sur{' '}
              <span className="font-mono tabular-nums text-ink">
                {filteredTickets.length}
              </span>
              {filteredTickets.length !== tickets.length
                ? ` (${tickets.length} au total)`
                : ''}
            </p>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPage(Math.max(1, currentPage - 1))}
                disabled={currentPage <= 1}
                aria-label="Page précédente"
                className="inline-flex h-8 items-center gap-1 rounded-md border border-stone-300 bg-white px-2.5 text-xs font-medium text-stone-700 transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ChevronLeft
                  aria-hidden="true"
                  className="h-3.5 w-3.5"
                  strokeWidth={1.75}
                />
                <span className="hidden sm:inline">Précédent</span>
              </button>

              <span className="px-1 font-mono text-xs tabular-nums text-muted">
                Page {currentPage} / {pageCount}
              </span>

              <button
                type="button"
                onClick={() => setPage(Math.min(pageCount, currentPage + 1))}
                disabled={currentPage >= pageCount}
                aria-label="Page suivante"
                className="inline-flex h-8 items-center gap-1 rounded-md border border-stone-300 bg-white px-2.5 text-xs font-medium text-stone-700 transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="hidden sm:inline">Suivant</span>
                <ChevronRight
                  aria-hidden="true"
                  className="h-3.5 w-3.5"
                  strokeWidth={1.75}
                />
              </button>
            </div>
          </div>
        </>
      )}

      {ticketToCancel ? (
        <ConfirmDialog
          title="Annuler ce billet ?"
          description={`Le billet ${formatTicketNumber(ticketToCancel.ticket_number)} ne pourra plus être scanné à l'entrée. Cette action est définitive.`}
          confirmLabel="Annuler le billet"
          cancelLabel="Retour"
          busyLabel="Annulation..."
          isBusy={isCancelling}
          error={cancelError}
          onConfirm={() => void handleConfirmCancel()}
          onCancel={() => {
            if (isCancelling) {
              return
            }

            setTicketToCancel(null)
            setCancelError(null)
          }}
        />
      ) : null}

      {paymentPrompt ? (
        <ConfirmDialog
          title={
            isPaymentPromptPaid
              ? 'Marquer comme payé ?'
              : 'Marquer comme non payé ?'
          }
          description={
            isSinglePaymentPrompt
              ? `Le billet ${formatTicketNumber(
                  paymentPrompt.ticketNumber ?? 0,
                )} sera marqué comme ${
                  isPaymentPromptPaid ? 'payé' : 'non payé'
                }. Le statut de scan (valide / utilisé) reste inchangé${
                  isPaymentPromptPaid
                    ? ' et la date de paiement est enregistrée.'
                    : ' et la date de paiement est effacée.'
                }`
              : `${paymentPromptActiveCount} billet${
                  paymentPromptActiveCount > 1 ? 's' : ''
                } actif${
                  paymentPromptActiveCount > 1 ? 's' : ''
                } sera marqué${
                  paymentPromptActiveCount > 1 ? 's' : ''
                } comme ${isPaymentPromptPaid ? 'payé' : 'non payé'}. Les billets annulés sont ignorés et le statut de scan reste inchangé.`
          }
          confirmLabel={
            isPaymentPromptPaid ? 'Marquer payé' : 'Marquer non payé'
          }
          cancelLabel="Retour"
          busyLabel="Mise à jour..."
          isBusy={isPaymentBusy}
          error={paymentError}
          tone="neutral"
          onConfirm={() => void handleConfirmPayment()}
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
