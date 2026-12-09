import { useCallback, useEffect, useRef, useState } from 'react'
import {
  CalendarDays,
  CircleAlert,
  Mail,
  Pencil,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react'
import { ConfirmDialog } from '../../components/admin/ConfirmDialog'
import { UserFormModal } from '../../components/admin/UserFormModal'
import { Toast } from '../../components/ui/Toast'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../hooks/useToast'
import { formatShortDate } from '../../lib/dateTime'
import {
  deleteOrganizer,
  listOrganizers,
  type OrganizerAccount,
} from '../../lib/users'
import type { ProfileRole } from '../../types/database'

/** Compact role chip shared by the account list. */
function RoleBadge({ role }: { role: ProfileRole }) {
  const isAdmin = role === 'admin'
  const Icon = isAdmin ? ShieldCheck : ScanLine

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-xs font-medium ${
        isAdmin
          ? 'border-accent-soft-strong bg-accent-soft text-accent'
          : 'border-line bg-surface text-muted'
      }`}
    >
      <Icon
        aria-hidden="true"
        className="h-4 w-4"
        strokeWidth={1.75}
      />
      {isAdmin ? 'Administrateur' : 'Contrôleur'}
    </span>
  )
}

function AccountListSkeleton() {
  return (
    <div role="status" aria-live="polite" className="mt-8">
      <div
        aria-hidden="true"
        className="overflow-hidden rounded-lg border border-line bg-white"
      >
        {[0, 1, 2].map((index) => (
          <div
            key={index}
            className={`flex flex-col gap-3 p-5 sm:flex-row sm:items-center ${
              index > 0 ? 'border-t border-line' : ''
            }`}
          >
            <div className="flex-1 space-y-2">
              <div className="h-4 w-2/5 animate-pulse rounded bg-surface motion-reduce:animate-none" />
              <div className="h-3 w-1/3 animate-pulse rounded bg-surface motion-reduce:animate-none" />
            </div>
            <div className="h-6 w-28 animate-pulse rounded bg-surface motion-reduce:animate-none" />
            <div className="h-3 w-24 animate-pulse rounded bg-surface motion-reduce:animate-none" />
            <div className="h-9 w-20 animate-pulse rounded bg-surface motion-reduce:animate-none" />
          </div>
        ))}
      </div>
      <span className="sr-only">Chargement des comptes...</span>
    </div>
  )
}

/**
 * Admin-only account management.
 *
 * Every mutation goes through the `manage-users` Edge Function, which verifies
 * the caller's JWT and admin role before using the service-role key. The UI
 * only mirrors those rules for clarity: it is not the security boundary.
 */
export default function UsersManagementPage() {
  const { profile } = useAuth()
  const currentUserId = profile?.id ?? null

  const [accounts, setAccounts] = useState<OrganizerAccount[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [editingAccount, setEditingAccount] = useState<OrganizerAccount | null>(
    null,
  )
  const [deletingAccount, setDeletingAccount] =
    useState<OrganizerAccount | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  // Prevents a double click from firing two delete requests before re-render.
  const isDeletingRef = useRef(false)

  // Ignores a slow, outdated response if a newer refresh has already started.
  const loadRequestRef = useRef(0)

  const { toast, showToast, dismissToast } = useToast()

  const loadAccounts = useCallback(async (options?: { silent?: boolean }) => {
    const requestId = ++loadRequestRef.current

    if (!options?.silent) {
      setIsLoading(true)
    }
    setLoadError(null)

    try {
      const loadedAccounts = await listOrganizers()

      if (requestId !== loadRequestRef.current) {
        return
      }

      setAccounts(loadedAccounts)
    } catch (error) {
      if (requestId !== loadRequestRef.current) {
        return
      }

      setLoadError(
        error instanceof Error
          ? error.message
          : 'Impossible de charger les comptes. Vérifiez votre connexion, puis réessayez.',
      )
    } finally {
      if (requestId === loadRequestRef.current) {
        setIsLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    void loadAccounts()
  }, [loadAccounts])

  function handleSaved(mode: 'created' | 'updated') {
    setIsCreateOpen(false)
    setEditingAccount(null)
    showToast('success', mode === 'created' ? 'Compte créé.' : 'Compte mis à jour.')
    void loadAccounts({ silent: true })
  }

  function requestDelete(account: OrganizerAccount) {
    if (account.id === currentUserId) {
      return
    }

    setDeleteError(null)
    setDeletingAccount(account)
  }

  function cancelDelete() {
    if (isDeletingRef.current) {
      return
    }

    setDeletingAccount(null)
    setDeleteError(null)
  }

  async function confirmDelete() {
    if (!deletingAccount || isDeletingRef.current) {
      return
    }

    isDeletingRef.current = true
    setIsDeleting(true)
    setDeleteError(null)

    try {
      await deleteOrganizer(deletingAccount.id)

      setDeletingAccount(null)
      showToast('success', 'Compte supprimé.')
      await loadAccounts({ silent: true })
    } catch (error) {
      setDeleteError(
        error instanceof Error
          ? error.message
          : 'La suppression du compte a échoué. Réessayez.',
      )
    } finally {
      isDeletingRef.current = false
      setIsDeleting(false)
    }
  }

  return (
    <div>
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            Comptes
          </h1>
          <p className="mt-1 text-sm text-muted">
            Gérez les accès administrateurs et contrôleurs à PassCheck.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsCreateOpen(true)}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-stone-800"
        >
          <UserPlus
            aria-hidden="true"
            className="h-4 w-4"
            strokeWidth={1.75}
          />
          Nouveau compte
        </button>
      </header>

      {isLoading ? (
        <AccountListSkeleton />
      ) : loadError ? (
        <section className="mt-8 rounded-lg border border-line bg-white p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-red-200 bg-red-50">
              <CircleAlert
                aria-hidden="true"
                className="h-4 w-4 text-red-700"
                strokeWidth={1.75}
              />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-ink">
                Impossible de charger les comptes
              </h2>
              <p className="mt-1 text-sm leading-6 text-muted">{loadError}</p>
              <button
                type="button"
                onClick={() => void loadAccounts()}
                className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-md border border-stone-300 bg-white px-4 text-sm font-medium text-stone-700 transition-colors hover:bg-surface"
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
        </section>
      ) : accounts.length === 0 ? (
        <section className="mt-8 rounded-lg border border-dashed border-stone-300 bg-white px-6 py-14 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-md border border-line bg-canvas">
            <Users
              aria-hidden="true"
              className="h-5 w-5 text-accent"
              strokeWidth={1.75}
            />
          </div>
          <h2 className="mt-4 text-base font-semibold text-ink">
            Aucun compte organisateur
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-muted">
            Créez un premier accès pour permettre à votre équipe de gérer les
            événements ou de contrôler les entrées.
          </p>
          <button
            type="button"
            onClick={() => setIsCreateOpen(true)}
            className="mt-5 inline-flex h-10 items-center justify-center gap-2 rounded-md bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-stone-800"
          >
            <UserPlus
              aria-hidden="true"
              className="h-4 w-4"
              strokeWidth={1.75}
            />
            Nouveau compte
          </button>
        </section>
      ) : (
        <section aria-label="Liste des comptes" className="mt-8">
          <div className="mb-2 flex items-center justify-between gap-3">
            <p className="text-xs font-medium uppercase tracking-wider text-stone-500">
              {accounts.length} compte{accounts.length > 1 ? 's' : ''}
            </p>
            <p className="text-xs text-muted">
              Les contrôleurs accèdent uniquement au scanner.
            </p>
          </div>

          <div className="overflow-hidden rounded-lg border border-line bg-white">
            <div className="hidden border-b border-line bg-surface px-5 py-2.5 text-xs font-medium uppercase tracking-wider text-stone-500 md:grid md:grid-cols-[minmax(0,1fr)_11rem_9rem_auto] md:items-center md:gap-4">
              <span>Organisateur</span>
              <span>Rôle</span>
              <span>Créé le</span>
              <span className="text-right">Actions</span>
            </div>

            <ul className="divide-y divide-line">
              {accounts.map((account) => {
                const isSelf = account.id === currentUserId
                const displayName = account.full_name || 'Sans nom'

                return (
                  <li
                    key={account.id}
                    className="grid gap-3 px-5 py-4 md:grid-cols-[minmax(0,1fr)_11rem_9rem_auto] md:items-center md:gap-4"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-ink">
                          {displayName}
                        </span>
                        {isSelf ? (
                          <span className="inline-flex items-center rounded border border-accent-soft-strong bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent">
                            Vous
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                        <Mail
                          aria-hidden="true"
                          className="h-4 w-4 shrink-0 text-stone-400"
                          strokeWidth={1.75}
                        />
                        <span className="truncate">
                          {account.email || 'Adresse inconnue'}
                        </span>
                      </p>
                    </div>

                    <div className="flex items-center gap-2 md:block">
                      <span className="text-xs font-medium uppercase tracking-wider text-stone-500 md:hidden">
                        Rôle
                      </span>
                      <RoleBadge role={account.role} />
                    </div>

                    <div>
                      <span className="text-xs font-medium uppercase tracking-wider text-stone-500 md:hidden">
                        Créé le
                      </span>
                      <p className="mt-0.5 flex items-center gap-1.5 text-sm text-stone-700">
                        <CalendarDays
                          aria-hidden="true"
                          className="h-4 w-4 shrink-0 text-stone-400"
                          strokeWidth={1.75}
                        />
                        {formatShortDate(account.created_at) || '—'}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-1.5 md:justify-end">
                      <button
                        type="button"
                        onClick={() => setEditingAccount(account)}
                        aria-label={`Modifier le compte de ${displayName}`}
                        title="Modifier"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-transparent text-stone-500 transition-colors hover:border-line hover:bg-surface hover:text-ink"
                      >
                        <Pencil
                          aria-hidden="true"
                          className="h-4 w-4"
                          strokeWidth={1.75}
                        />
                      </button>

                      {isSelf ? (
                        <span className="inline-flex h-9 items-center rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-muted">
                          Compte actuel
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => requestDelete(account)}
                          aria-label={`Supprimer le compte de ${displayName}`}
                          title="Supprimer"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-transparent text-stone-500 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2
                            aria-hidden="true"
                            className="h-4 w-4"
                            strokeWidth={1.75}
                          />
                        </button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        </section>
      )}

      {isCreateOpen ? (
        <UserFormModal
          mode="create"
          account={null}
          isSelf={false}
          onClose={() => setIsCreateOpen(false)}
          onSaved={handleSaved}
        />
      ) : null}

      {editingAccount ? (
        <UserFormModal
          mode="edit"
          account={editingAccount}
          isSelf={editingAccount.id === currentUserId}
          onClose={() => setEditingAccount(null)}
          onSaved={handleSaved}
        />
      ) : null}

      {deletingAccount ? (
        <ConfirmDialog
          title="Supprimer ce compte ?"
          description={`Le compte de « ${
            deletingAccount.full_name || deletingAccount.email || 'cet organisateur'
          } » (${deletingAccount.email || 'adresse inconnue'}) sera supprimé définitivement et ne pourra plus se connecter à PassCheck.`}
          confirmLabel="Supprimer le compte"
          busyLabel="Suppression..."
          isBusy={isDeleting}
          error={deleteError}
          onConfirm={() => void confirmDelete()}
          onCancel={cancelDelete}
        />
      ) : null}

      {toast ? <Toast message={toast} onDismiss={dismissToast} /> : null}
    </div>
  )
}
