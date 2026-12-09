import { useCallback, useState } from 'react'

export type ToastTone = 'success' | 'error'

export interface ToastMessage {
  /** Changes on every notification so the auto-dismiss timer restarts. */
  id: number
  tone: ToastTone
  text: string
}

/**
 * Minimal single-notification state for admin feedback ("Événement créé.").
 * A single toast avoids stacking panels over the event list.
 */
export function useToast() {
  const [toast, setToast] = useState<ToastMessage | null>(null)

  const showToast = useCallback((tone: ToastTone, text: string) => {
    setToast({ id: Date.now(), tone, text })
  }, [])

  const dismissToast = useCallback(() => {
    setToast(null)
  }, [])

  return { toast, showToast, dismissToast }
}
