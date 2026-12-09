import {
  CalendarDays,
  LogOut,
  ShieldCheck,
  TicketCheck,
  Users,
} from 'lucide-react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'

/**
 * Desktop-first shell for administrator screens.
 *
 * The header stays visually quiet: the event and account navigation, the
 * organizer's identity, a role badge and one logout action.
 */
export function AdminLayout() {
  const { profile, signOut } = useAuth()
  const displayName = profile?.full_name.trim() || 'Organisateur'

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="sticky top-0 z-10 border-b border-line bg-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 sm:gap-6 sm:px-6 lg:px-8">
          <Link
            to="/admin"
            className="flex shrink-0 items-center gap-2 rounded-md text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
          >
            <TicketCheck
              aria-hidden="true"
              className="h-5 w-5 text-accent"
              strokeWidth={1.75}
            />
            <span className="text-sm font-semibold tracking-tight">
              PassCheck
            </span>
          </Link>

          <nav aria-label="Navigation principale" className="flex h-full">
            <NavLink
              to="/admin"
              end
              aria-label="Événements"
              className={({ isActive }) =>
                `inline-flex h-14 items-center gap-2 border-b-2 px-2 text-sm font-medium transition-colors sm:px-1 ${
                  isActive
                    ? 'border-accent bg-accent-soft text-ink'
                    : 'border-transparent text-muted hover:border-stone-300 hover:bg-surface hover:text-ink'
                }`
              }
            >
              <CalendarDays
                aria-hidden="true"
                className="h-4 w-4"
                strokeWidth={1.75}
              />
              <span className="hidden sm:inline">Événements</span>
            </NavLink>

            <NavLink
              to="/admin/users"
              aria-label="Comptes"
              className={({ isActive }) =>
                `inline-flex h-14 items-center gap-2 border-b-2 px-2 text-sm font-medium transition-colors sm:px-1 ${
                  isActive
                    ? 'border-accent bg-accent-soft text-ink'
                    : 'border-transparent text-muted hover:border-stone-300 hover:bg-surface hover:text-ink'
                }`
              }
            >
              <Users
                aria-hidden="true"
                className="h-4 w-4"
                strokeWidth={1.75}
              />
              <span className="hidden sm:inline">Comptes</span>
            </NavLink>
          </nav>

          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <span className="hidden max-w-[12rem] truncate text-sm text-muted lg:block">
              {displayName}
            </span>

            <span className="inline-flex items-center gap-1.5 rounded-md border border-accent-soft-strong bg-accent-soft px-1.5 py-1 text-xs font-medium text-stone-700 sm:px-2">
              <ShieldCheck
                aria-hidden="true"
                className="h-4 w-4 text-accent"
                strokeWidth={1.75}
              />
              <span className="hidden sm:inline">Administrateur</span>
              <span className="sr-only sm:hidden">Administrateur</span>
            </span>

            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex h-9 items-center gap-2 rounded-md border border-line bg-white px-2.5 text-sm font-medium text-stone-700 transition-colors hover:bg-surface sm:px-3"
            >
              <LogOut
                aria-hidden="true"
                className="h-4 w-4"
                strokeWidth={1.75}
              />
              <span className="hidden md:inline">Déconnexion</span>
              <span className="sr-only md:hidden">Se déconnecter</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <Outlet />
      </main>
    </div>
  )
}
