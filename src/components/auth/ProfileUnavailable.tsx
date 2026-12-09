import { useState } from 'react'
import { Loader2, LogOut, RefreshCw, ShieldAlert, UserRoundX } from 'lucide-react'

interface ProfileUnavailableProps {
  /** True when the account exists but has no row in public.profiles. */
  isMissing: boolean
  message: string | null
  onRetry?: () => Promise<void> | void
  onSignOut: () => Promise<void> | void
}

/**
 * Dedicated screen for an authenticated user who cannot access the app because
 * their organizer profile is missing or could not be loaded.
 *
 * It deliberately offers a logout action and never redirects back to /login on
 * its own, which avoids an infinite redirect loop with an existing session.
 */
export function ProfileUnavailable({
  isMissing,
  message,
  onRetry,
  onSignOut,
}: ProfileUnavailableProps) {
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [isRetrying, setIsRetrying] = useState(false)

  const Icon = isMissing ? UserRoundX : ShieldAlert
  const title = isMissing
    ? 'Profil organisateur introuvable'
    : 'Profil organisateur indisponible'
  const fallbackMessage = isMissing
    ? "Votre compte est bien connecté, mais aucun profil organisateur n'y est associé. Demandez à un administrateur de créer votre profil, puis reconnectez-vous."
    : 'Impossible de charger votre profil organisateur. Vérifiez votre connexion, puis réessayez.'

  async function handleRetry() {
    if (!onRetry) {
      return
    }

    setIsRetrying(true)
    try {
      await onRetry()
    } finally {
      setIsRetrying(false)
    }
  }

  async function handleSignOut() {
    setIsSigningOut(true)
    try {
      await onSignOut()
    } finally {
      setIsSigningOut(false)
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-12">
      <div className="w-full max-w-md rounded-lg border border-line bg-white p-6 sm:p-8">
        <div className="flex h-11 w-11 items-center justify-center rounded-md border border-amber-200 bg-amber-50">
          <Icon
            aria-hidden="true"
            className="h-5 w-5 text-amber-700"
            strokeWidth={1.75}
          />
        </div>

        <h1 className="mt-5 text-xl font-semibold tracking-tight text-ink">
          {title}
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          {message ?? fallbackMessage}
        </p>

        <div className="mt-6 space-y-2">
          {onRetry ? (
            <button
              type="button"
              onClick={() => void handleRetry()}
              disabled={isRetrying || isSigningOut}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md border border-stone-300 bg-white px-4 text-sm font-medium text-stone-700 transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isRetrying ? (
                <Loader2
                  aria-hidden="true"
                  className="h-4 w-4 animate-spin"
                  strokeWidth={1.75}
                />
              ) : (
                <RefreshCw
                  aria-hidden="true"
                  className="h-4 w-4"
                  strokeWidth={1.75}
                />
              )}
              {isRetrying ? 'Nouvelle tentative...' : 'Réessayer'}
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={isSigningOut || isRetrying}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-stone-700"
          >
            {isSigningOut ? (
              <Loader2
                aria-hidden="true"
                className="h-4 w-4 animate-spin"
                strokeWidth={1.75}
              />
            ) : (
              <LogOut
                aria-hidden="true"
                className="h-4 w-4"
                strokeWidth={1.75}
              />
            )}
            {isSigningOut ? 'Déconnexion...' : 'Se déconnecter'}
          </button>
        </div>

        <p className="mt-5 border-t border-line pt-4 text-xs leading-5 text-stone-500">
          Si le problème persiste, contactez votre administrateur.
        </p>
      </div>
    </div>
  )
}
