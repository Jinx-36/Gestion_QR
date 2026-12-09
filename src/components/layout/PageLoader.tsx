import { Loader2 } from 'lucide-react'

interface PageLoaderProps {
  label: string
}

/**
 * Full-page loading state used while the session or profile is being resolved.
 * It prevents protected screens and the login form from flashing on startup.
 */
export function PageLoader({ label }: PageLoaderProps) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4">
      <div
        role="status"
        aria-live="polite"
        className="flex items-center gap-3 text-sm text-muted"
      >
        <Loader2
          aria-hidden="true"
          className="h-5 w-5 animate-spin text-accent"
          strokeWidth={1.75}
        />
        <span>{label}</span>
      </div>
    </div>
  )
}
