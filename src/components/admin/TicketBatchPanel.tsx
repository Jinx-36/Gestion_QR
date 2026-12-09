import { useMemo, useState, type FormEvent } from 'react'
import {
  CircleAlert,
  CopyPlus,
  Crown,
  FileDown,
  Hash,
  Loader2,
  Ticket,
  type LucideIcon,
} from 'lucide-react'
import { generateTicketsPdf } from '../../lib/pdfGenerator'
import { formatTicketNumber } from '../../lib/ticketFormat'
import { formatAriary } from '../../lib/currency'
import {
  generateTicketBatch,
  listValidTickets,
  MAX_TICKETS_PER_BATCH,
} from '../../lib/tickets'
import type { ToastTone } from '../../hooks/useToast'
import type {
  EventRecord,
  TicketRecord,
  TicketsPerPage,
  TicketType,
} from '../../types/database'

const DEFAULT_BATCH_SIZE = 50

const LAYOUT_OPTIONS: Array<{
  value: TicketsPerPage
  grid: string
}> = [
  { value: 6, grid: '2 colonnes x 3 lignes' },
  { value: 8, grid: '2 colonnes x 4 lignes' },
  { value: 10, grid: '2 colonnes x 5 lignes' },
]

const CATEGORY_META: Record<
  TicketType,
  { label: string; icon: LucideIcon }
> = {
  standard: { label: 'Standard', icon: Ticket },
  vip: { label: 'VIP', icon: Crown },
}

interface TicketBatchPanelProps {
  event: EventRecord
  tickets: TicketRecord[]
  isTicketsLoading: boolean
  /** True when the ticket list could not be loaded, so numbering is unknown. */
  hasTicketsError: boolean
  /** Sequential number the next generated ticket will receive. */
  nextTicketNumber: number
  onTicketsChanged: () => Promise<void>
  onNotify: (tone: ToastTone, text: string) => void
}

/** Returns a valid batch size, or null when the field is empty/invalid. */
function parseBatchSize(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) {
    return null
  }

  const parsed = Number(value)

  if (
    !Number.isInteger(parsed) ||
    parsed < 1 ||
    parsed > MAX_TICKETS_PER_BATCH
  ) {
    return null
  }

  return parsed
}

function pluralizeBillets(count: number): string {
  return `${count} billet${count > 1 ? 's' : ''}`
}

interface CategorySelectorProps {
  idPrefix: string
  value: TicketType
  disabled: boolean
  onChange: (value: TicketType) => void
  /** Optional per-category ticket count shown inside each chip. */
  counts?: Record<TicketType, number>
}

/**
 * Standard / VIP segmented control.
 *
 * The optional count makes the export block self-explanatory: the organizer
 * immediately sees how many valid tickets each category will produce.
 */
function CategorySelector({
  idPrefix,
  value,
  disabled,
  onChange,
  counts,
}: CategorySelectorProps) {
  return (
    <div
      role="radiogroup"
      aria-label="Catégorie des billets"
      className="mt-1.5 grid grid-cols-2 gap-1 rounded-md border border-line bg-canvas p-1"
    >
      {(Object.keys(CATEGORY_META) as TicketType[]).map((type) => {
        const meta = CATEGORY_META[type]
        const isSelected = value === type
        const Icon = meta.icon

        return (
          <label
            key={type}
            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded border px-2 py-2 text-sm transition-colors focus-within:ring-2 focus-within:ring-accent/30 ${
              isSelected
                ? 'border-accent bg-accent-soft font-medium text-accent'
                : 'border-transparent text-muted hover:bg-white/70'
            } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
          >
            <input
              type="radio"
              name={`${idPrefix}-category`}
              value={type}
              checked={isSelected}
              disabled={disabled}
              onChange={() => onChange(type)}
              className="sr-only"
            />
            <Icon aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>{meta.label}</span>
            {counts ? (
              <span className="font-mono text-xs tabular-nums text-stone-500">
                {counts[type]}
              </span>
            ) : null}
          </label>
        )
      })}
    </div>
  )
}

/**
 * Ticket workspace for one event: category-aware batch generation, PDF density
 * selector and per-category export. The parent owns the ticket list so the
 * table, counters and the next sequential number always stay in sync.
 */
export function TicketBatchPanel({
  event,
  tickets,
  isTicketsLoading,
  hasTicketsError,
  nextTicketNumber,
  onTicketsChanged,
  onNotify,
}: TicketBatchPanelProps) {
  const [generationType, setGenerationType] = useState<TicketType>('standard')
  const [batchSize, setBatchSize] = useState(String(DEFAULT_BATCH_SIZE))
  const [generateError, setGenerateError] = useState<string | null>(null)
  const [isGenerating, setIsGenerating] = useState(false)

  const [exportType, setExportType] = useState<TicketType>('standard')
  const [ticketsPerPage, setTicketsPerPage] = useState<TicketsPerPage>(8)
  const [isExporting, setIsExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exportProgress, setExportProgress] = useState<{
    completed: number
    total: number
  } | null>(null)

  const parsedBatchSize = parseBatchSize(batchSize)

  // Valid tickets are counted once per category; the export button and the
  // chip counters always agree because they read this same object.
  const validCounts = useMemo(() => {
    const counts: Record<TicketType, number> = { standard: 0, vip: 0 }

    for (const ticket of tickets) {
      if (ticket.status === 'valid') {
        counts[ticket.ticket_type] += 1
      }
    }

    return counts
  }, [tickets])

  const selectedValidCount = validCounts[exportType]

  const generationPrice =
    generationType === 'vip' ? event.vip_ticket_price : event.ticket_price

  const generationLabel = CATEGORY_META[generationType].label
  const exportLabel = CATEGORY_META[exportType].label

  async function handleGenerate(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()

    if (isGenerating) {
      return
    }

    if (parsedBatchSize === null) {
      setGenerateError(
        `Saisissez un nombre entier entre 1 et ${MAX_TICKETS_PER_BATCH}.`,
      )
      return
    }

    setGenerateError(null)
    setIsGenerating(true)

    try {
      const createdTickets = await generateTicketBatch(
        event.id,
        parsedBatchSize,
        generationType,
      )

      await onTicketsChanged()

      const firstNumber = createdTickets[0]?.ticket_number
      const lastNumber = createdTickets[createdTickets.length - 1]?.ticket_number
      const range =
        firstNumber !== undefined && lastNumber !== undefined
          ? ` (${formatTicketNumber(firstNumber)} à ${formatTicketNumber(lastNumber)})`
          : ''

      onNotify(
        'success',
        `${pluralizeBillets(createdTickets.length)} ${generationLabel} généré${
          createdTickets.length > 1 ? 's' : ''
        }${range}.`,
      )
    } catch {
      setGenerateError(
        "La génération des billets a échoué. Vérifiez votre connexion, puis réessayez.",
      )
    } finally {
      setIsGenerating(false)
    }
  }

  async function handleExport() {
    if (isExporting) {
      return
    }

    setExportError(null)
    setIsExporting(true)
    setExportProgress(null)

    try {
      // Re-read from the database right before exporting so a ticket cancelled
      // in another tab is never printed as valid.
      const validTickets = await listValidTickets(event.id, exportType)

      if (validTickets.length === 0) {
        setExportError(
          `Aucun billet ${exportLabel} valide à exporter. Générez un lot ${exportLabel} ou vérifiez l'état des billets.`,
        )
        return
      }

      await generateTicketsPdf({
        event,
        tickets: validTickets,
        ticketsPerPage,
        ticketType: exportType,
        onProgress: (completed, total) => {
          setExportProgress({ completed, total })
        },
      })

      onNotify(
        'success',
        `PDF ${exportLabel} généré avec ${pluralizeBillets(
          validTickets.length,
        )} valide${validTickets.length > 1 ? 's' : ''}.`,
      )
    } catch {
      setExportError(
        "L'export PDF a échoué. Vérifiez votre connexion, puis réessayez.",
      )
    } finally {
      setIsExporting(false)
      setExportProgress(null)
    }
  }

  const progressPercent = exportProgress
    ? Math.round((exportProgress.completed / exportProgress.total) * 100)
    : 0

  return (
    <section
      aria-labelledby="tickets-panel-heading"
      className="overflow-hidden rounded-lg border border-line bg-white"
    >
      <div className="flex flex-col gap-2 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <Ticket
            aria-hidden="true"
            className="h-4 w-4 text-accent"
            strokeWidth={1.75}
          />
          <h2
            id="tickets-panel-heading"
            className="text-base font-semibold text-ink"
          >
            Billets
          </h2>
        </div>

        <p className="text-sm text-muted">
          <span className="font-mono font-medium tabular-nums text-ink">
            {tickets.length.toLocaleString('fr-FR')}
          </span>{' '}
          {tickets.length > 1 ? 'billets générés' : 'billet généré'}
        </p>
      </div>

      <div className="grid divide-y divide-line lg:grid-cols-2 lg:divide-x lg:divide-y-0">
        {/* Batch generation */}
        <div className="p-5">
          <div className="flex items-center gap-2">
            <CopyPlus
              aria-hidden="true"
              className="h-4 w-4 text-stone-500"
              strokeWidth={1.75}
            />
            <h3 className="text-sm font-semibold text-ink">
              Générer un lot
            </h3>
          </div>
          <p className="mt-1 text-sm leading-6 text-muted">
            Ajoutez des billets à la suite de la numérotation existante. Chaque
            billet reçoit un QR code unique.
          </p>

          <fieldset className="mt-4" disabled={isGenerating}>
            <legend className="text-xs font-medium uppercase tracking-wider text-stone-500">
              Catégorie
            </legend>
            <CategorySelector
              idPrefix="generate"
              value={generationType}
              disabled={isGenerating}
              onChange={setGenerationType}
            />
          </fieldset>

          <p className="mt-2 flex flex-wrap items-baseline gap-x-1.5 text-xs text-muted">
            Tarif {generationLabel} appliqué
            <span aria-hidden="true">:</span>
            <span className="font-mono font-medium tabular-nums text-ink">
              {generationPrice > 0
                ? `${formatAriary(generationPrice)} / billet`
                : 'Gratuit'}
            </span>
          </p>

          <form
            onSubmit={(formEvent) => void handleGenerate(formEvent)}
            className="mt-4"
          >
            <label
              htmlFor="ticket-batch-size"
              className="block text-xs font-medium uppercase tracking-wider text-stone-500"
            >
              Nombre de billets
            </label>

            <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
              <div className="relative w-full sm:w-36">
                <input
                  id="ticket-batch-size"
                  name="ticket-batch-size"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_TICKETS_PER_BATCH}
                  step={1}
                  value={batchSize}
                  disabled={isGenerating}
                  aria-invalid={generateError !== null}
                  aria-describedby={
                    generateError ? 'ticket-batch-error' : undefined
                  }
                  onChange={(changeEvent) => {
                    setBatchSize(changeEvent.target.value)
                    setGenerateError(null)
                  }}
                  className={`h-10 w-full rounded-md border bg-white pl-3 pr-20 font-mono text-sm tabular-nums text-ink focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-canvas ${
                    generateError
                      ? 'border-red-300 focus:border-red-600 focus:ring-red-600/20'
                      : 'border-stone-300 focus:border-accent focus:ring-accent/20'
                  }`}
                />
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-stone-500">
                  max. {MAX_TICKETS_PER_BATCH}
                </span>
              </div>

              <button
                type="submit"
                disabled={isGenerating || isTicketsLoading || hasTicketsError}
                aria-busy={isGenerating}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-stone-400"
              >
                {isGenerating ? (
                  <Loader2
                    aria-hidden="true"
                    className="h-4 w-4 animate-spin"
                    strokeWidth={1.75}
                  />
                ) : (
                  <CopyPlus
                    aria-hidden="true"
                    className="h-4 w-4"
                    strokeWidth={1.75}
                  />
                )}
                {isGenerating
                  ? 'Génération...'
                  : parsedBatchSize !== null
                    ? `Générer ${pluralizeBillets(parsedBatchSize)}`
                    : 'Générer le lot'}
              </button>
            </div>

            <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
              <Hash
                aria-hidden="true"
                className="h-3.5 w-3.5 text-stone-400"
                strokeWidth={1.75}
              />
              Prochain numéro
              <span className="font-mono font-medium tabular-nums text-ink">
                {isTicketsLoading
                  ? '...'
                  : hasTicketsError
                    ? 'Indisponible'
                    : formatTicketNumber(nextTicketNumber)}
              </span>
            </p>

            {hasTicketsError && !isTicketsLoading ? (
              <p className="mt-1 text-xs text-red-700">
                Rechargez la liste des billets avant de générer un lot.
              </p>
            ) : null}

            {generateError ? (
              <p
                id="ticket-batch-error"
                role="alert"
                className="mt-3 flex items-start gap-1.5 text-sm text-red-700"
              >
                <CircleAlert
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.75}
                />
                {generateError}
              </p>
            ) : null}
          </form>
        </div>

        {/* PDF export */}
        <div className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileDown
                aria-hidden="true"
                className="h-4 w-4 text-stone-500"
                strokeWidth={1.75}
              />
              <h3 className="text-sm font-semibold text-ink">
                Exporter en PDF
              </h3>
            </div>

            <span
              className={`inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 text-xs font-medium ${
                selectedValidCount > 0
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-line bg-surface text-muted'
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  selectedValidCount > 0 ? 'bg-emerald-600' : 'bg-stone-400'
                }`}
              />
              <span className="font-mono tabular-nums">
                {selectedValidCount}
              </span>
              {exportLabel} valide{selectedValidCount > 1 ? 's' : ''}
            </span>
          </div>

          <p className="mt-1 text-sm leading-6 text-muted">
            Choisissez la catégorie et la densité de la planche A4. Seuls les
            billets valides de la catégorie sélectionnée sont imprimés.
          </p>

          <fieldset className="mt-4" disabled={isExporting}>
            <legend className="text-xs font-medium uppercase tracking-wider text-stone-500">
              Catégorie
            </legend>
            <CategorySelector
              idPrefix="export"
              value={exportType}
              disabled={isExporting}
              onChange={setExportType}
              counts={validCounts}
            />
          </fieldset>

          <fieldset className="mt-4" disabled={isExporting}>
            <legend className="text-xs font-medium uppercase tracking-wider text-stone-500">
              Billets par page
            </legend>

            <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-md border border-line bg-canvas p-1">
              {LAYOUT_OPTIONS.map((option) => {
                const isSelected = ticketsPerPage === option.value

                return (
                  <label
                    key={option.value}
                    title={option.grid}
                    className={`flex cursor-pointer flex-col items-center justify-center rounded border px-2 py-2 text-center transition-colors focus-within:ring-2 focus-within:ring-accent/30 ${
                      isSelected
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-transparent text-muted hover:bg-white/70'
                    } ${isExporting ? 'cursor-not-allowed opacity-60' : ''}`}
                  >
                    <input
                      type="radio"
                      name="tickets-per-page"
                      value={option.value}
                      checked={isSelected}
                      disabled={isExporting}
                      onChange={() => setTicketsPerPage(option.value)}
                      className="sr-only"
                    />
                    <span className="font-mono text-sm font-semibold tabular-nums">
                      {option.value}
                    </span>
                    <span className="text-[11px] leading-4 text-stone-500">
                      par page
                    </span>
                  </label>
                )
              })}
            </div>
          </fieldset>

          <button
            type="button"
            onClick={() => void handleExport()}
            disabled={isExporting || isTicketsLoading || selectedValidCount === 0}
            aria-busy={isExporting}
            className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-stone-400"
          >
            {isExporting ? (
              <Loader2
                aria-hidden="true"
                className="h-4 w-4 animate-spin"
                strokeWidth={1.75}
              />
            ) : (
              <FileDown
                aria-hidden="true"
                className="h-4 w-4"
                strokeWidth={1.75}
              />
            )}
            {isExporting
              ? 'Génération du PDF...'
              : `Exporter les billets ${exportLabel}`}
          </button>

          <p className="mt-2 text-xs leading-5 text-stone-500">
            {selectedValidCount === 0
              ? `Aucun billet ${exportLabel} valide à exporter.`
              : `${pluralizeBillets(selectedValidCount)} ${exportLabel} valide${
                  selectedValidCount > 1 ? 's' : ''
                } sur une planche A4 portrait, marge minimale de 5 mm.`}
          </p>

          {isExporting ? (
            <div className="mt-3" aria-live="polite">
              <div
                role="progressbar"
                aria-label="Progression de l'export PDF"
                aria-valuemin={0}
                aria-valuemax={exportProgress?.total ?? 1}
                aria-valuenow={exportProgress?.completed ?? 0}
                className="h-1.5 overflow-hidden rounded-full bg-surface"
              >
                <div
                  className="h-full bg-accent transition-[width] duration-200 motion-reduce:transition-none"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <p className="mt-1.5 font-mono text-xs tabular-nums text-stone-500">
                {exportProgress
                  ? `${exportProgress.completed} / ${exportProgress.total} billets`
                  : 'Préparation des billets...'}
              </p>
            </div>
          ) : null}

          {exportError ? (
            <p
              role="alert"
              className="mt-3 flex items-start gap-1.5 text-sm text-red-700"
            >
              <CircleAlert
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={1.75}
              />
              {exportError}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  )
}
