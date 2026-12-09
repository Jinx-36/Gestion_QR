import { CircleAlert, Loader2 } from 'lucide-react'
import { Modal } from '../ui/Modal'

interface ConfirmDialogProps {
  title: string
  description: string
  confirmLabel: string
  cancelLabel?: string
  /** Label shown while `isBusy` is true, e.g. "Annulation...". */
  busyLabel?: string
  /** Disables both actions and shows a spinner while the action runs. */
  isBusy?: boolean
  error?: string | null
  /**
   * `danger` (default) is used for irreversible deletions. `neutral` is used
   * for reversible operations such as payment toggles, so a paid action never
   * looks like a destructive red button.
   */
  tone?: 'danger' | 'neutral'
  onConfirm: () => void
  onCancel: () => void
}

/**
 * Small destructive-action dialog used before deleting an event.
 * The cancel action receives the initial focus so a stray Enter cannot delete.
 */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel = 'Annuler',
  busyLabel = 'Suppression...',
  isBusy = false,
  error,
  tone = 'danger',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const isDanger = tone === 'danger'

  return (
    <Modal
      title={title}
      size="sm"
      closeDisabled={isBusy}
      onClose={onCancel}
    >
      <div className="flex items-start gap-3">
        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md border ${
            isDanger
              ? 'border-red-200 bg-red-50'
              : 'border-accent/20 bg-accent-soft'
          }`}
        >
          <CircleAlert
            aria-hidden="true"
            className={`h-4 w-4 ${
              isDanger ? 'text-red-700' : 'text-accent'
            }`}
            strokeWidth={1.75}
          />
        </div>
        <p className="text-sm leading-6 text-muted">{description}</p>
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onCancel}
          disabled={isBusy}
          data-autofocus
          className="inline-flex h-10 items-center justify-center rounded-md border border-stone-300 bg-white px-4 text-sm font-medium text-stone-700 transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-60"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={isBusy}
          aria-busy={isBusy}
          className={`inline-flex h-10 items-center justify-center gap-2 rounded-md px-4 text-sm font-medium text-white transition-colors disabled:cursor-not-allowed ${
            isDanger
              ? 'bg-red-600 hover:bg-red-700 disabled:bg-red-500'
              : 'bg-ink hover:bg-stone-800 disabled:bg-stone-400'
          }`}
        >
          {isBusy ? (
            <Loader2
              aria-hidden="true"
              className="h-4 w-4 animate-spin"
              strokeWidth={1.75}
            />
          ) : null}
          {isBusy ? busyLabel : confirmLabel}
        </button>
      </div>
    </Modal>
  )
}
