import { LogOut, ShieldCheck, TicketCheck } from 'lucide-react'
import { Outlet } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'

/**
 * Mobile-first shell for the entrance controller.
 *
 * It keeps the header compact and gives the logout action a 44px touch target,
 * which is the minimum comfortable size for one-handed use at a venue.
 */
export function ControllerLayout() {
  const { signOut } = useAuth()

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="sticky top-0 z-10 border-b border-line bg-white">
        <div className="mx-auto flex h-14 max-w-md items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-2">
            <TicketCheck
              aria-hidden="true"
              className="h-5 w-5 shrink-0 text-accent"
              strokeWidth={1.75}
            />
            <span className="text-sm font-semibold tracking-tight text-ink">
              PassCheck
            </span>
            <span className="inline-flex items-center gap-1 rounded-md border border-accent-soft-strong bg-accent-soft px-1.5 py-1 text-xs font-medium text-stone-700">
              <ShieldCheck
                aria-hidden="true"
                className="h-3.5 w-3.5 text-accent"
                strokeWidth={1.75}
              />
              Contrôleur
            </span>
          </div>

          <button
            type="button"
            onClick={() => void signOut()}
            aria-label="Se déconnecter"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-line bg-white text-stone-700 transition-colors hover:bg-surface"
          >
            <LogOut
              aria-hidden="true"
              className="h-4 w-4"
              strokeWidth={1.75}
            />
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-md px-4 py-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <Outlet />
      </main>
    </div>
  )
}
