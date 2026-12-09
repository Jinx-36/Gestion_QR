import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

type ModalSize = 'sm' | 'md' | 'lg'

interface ModalProps {
  title: string
  description?: string
  size?: ModalSize
  /** Blocks Escape, backdrop clicks and the close button while a task runs. */
  closeDisabled?: boolean
  onClose: () => void
  children: ReactNode
}

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Accessible dialog shell shared by the event form and the delete confirmation.
 *
 * It is rendered in a portal so it always sits above the sticky admin header.
 * Keyboard handling covers Escape, focus containment and focus restoration,
 * and the body scroll is locked while the dialog is open.
 */
export function Modal({
  title,
  description,
  size = 'md',
  closeDisabled = false,
  onClose,
  children,
}: ModalProps) {
  const titleId = useId()
  const descriptionId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  const closeDisabledRef = useRef(closeDisabled)

  // Keep the latest callbacks without re-running the mount-only effect below.
  useEffect(() => {
    onCloseRef.current = onClose
    closeDisabledRef.current = closeDisabled
  }, [onClose, closeDisabled])

  function requestClose() {
    if (!closeDisabledRef.current) {
      onCloseRef.current()
    }
  }

  useEffect(() => {
    const panel = panelRef.current
    const appRoot = document.getElementById('root')
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    const previousOverflow = document.body.style.overflow
    const wasRootInert = appRoot?.hasAttribute('inert') ?? false

    document.body.style.overflow = 'hidden'

    // The dialog is portaled to <body>, so making #root inert hides the page
    // behind it from screen readers and keyboard navigation without blocking
    // the dialog itself.
    appRoot?.setAttribute('inert', '')

    // Prefer an explicit target (e.g. the title field) over the close button.
    const autoFocusTarget =
      panel?.querySelector<HTMLElement>('[data-autofocus]')
    const firstFocusable =
      panel?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)

    ;(autoFocusTarget ?? firstFocusable ?? panel)?.focus()

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        requestClose()
        return
      }

      if (event.key !== 'Tab' || !panel) {
        return
      }

      const focusableElements = Array.from(
        panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      )

      if (focusableElements.length === 0) {
        event.preventDefault()
        panel.focus()
        return
      }

      const first = focusableElements[0]
      const last = focusableElements[focusableElements.length - 1]
      const active = document.activeElement

      if (event.shiftKey && (active === first || !panel.contains(active))) {
        event.preventDefault()
        last.focus()
      } else if (
        !event.shiftKey &&
        (active === last || !panel.contains(active))
      ) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow

      if (appRoot && !wasRootInert) {
        appRoot.removeAttribute('inert')
      }

      previouslyFocused?.focus()
    }
  }, [])

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          requestClose()
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={`flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-lg border border-line bg-white shadow-xs outline-none sm:rounded-lg ${SIZE_CLASSES[size]}`}
      >
        <div className="flex items-start gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2
              id={titleId}
              className="text-base font-semibold tracking-tight text-ink"
            >
              {title}
            </h2>
            {description ? (
              <p id={descriptionId} className="mt-1 text-sm leading-5 text-muted">
                {description}
              </p>
            ) : null}
          </div>

          <button
            type="button"
            onClick={requestClose}
            disabled={closeDisabled}
            aria-label="Fermer"
            className="-mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-stone-500 transition-colors hover:bg-surface hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  )
}
