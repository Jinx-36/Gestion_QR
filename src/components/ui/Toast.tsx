import { useEffect } from 'react'
import { CheckCircle2, CircleAlert, X } from 'lucide-react'
import type { ToastMessage } from '../../hooks/useToast'

interface ToastProps {
  message: ToastMessage
  onDismiss: () => void
}

const AUTO_DISMISS_DELAY = 4500

/**
 * Bottom-corner confirmation for a completed admin action.
 * The tone only changes the icon and border colour so the message stays calm.
 */
export function Toast({ message, onDismiss }: ToastProps) {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, AUTO_DISMISS_DELAY)

    return () => window.clearTimeout(timer)
  }, [message.id, onDismiss])

  const isSuccess = message.tone === 'success'

  return (
    <div
      role={isSuccess ? 'status' : 'alert'}
      aria-live={isSuccess ? 'polite' : 'assertive'}
      className="fixed inset-x-4 bottom-4 z-40 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-full sm:max-w-sm"
    >
      <div
        className={`flex items-start gap-2.5 rounded-lg border bg-white px-4 py-3 shadow-xs ${
          isSuccess ? 'border-emerald-200' : 'border-red-200'
        }`}
      >
        {isSuccess ? (
          <CheckCircle2
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
            strokeWidth={1.75}
          />
        ) : (
          <CircleAlert
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 text-red-700"
            strokeWidth={1.75}
          />
        )}

        <p className="flex-1 text-sm leading-5 text-stone-700">{message.text}</p>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Fermer la notification"
          className="-mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-stone-500 transition-colors hover:bg-surface hover:text-ink"
        >
          <X aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>
    </div>
  )
}
