import { useRef, useState, type FormEvent } from 'react'
import {
  CircleAlert,
  Eye,
  EyeOff,
  Loader2,
  ScanLine,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react'
import { Modal } from '../ui/Modal'
import {
  createOrganizer,
  updateOrganizer,
  type OrganizerAccount,
} from '../../lib/users'
import type { ProfileRole } from '../../types/database'

const MIN_PASSWORD_LENGTH = 8
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const INPUT_CLASS =
  'h-10 w-full rounded-md border bg-white px-3 text-sm text-ink placeholder:text-stone-400 focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-canvas'

interface FieldErrors {
  fullName?: string
  email?: string
  password?: string
}

interface RoleOption {
  value: ProfileRole
  label: string
  description: string
  icon: LucideIcon
}

const ROLE_OPTIONS: RoleOption[] = [
  {
    value: 'admin',
    label: 'Administrateur',
    description: 'Gère les événements, les billets, les comptes et les exports.',
    icon: ShieldCheck,
  },
  {
    value: 'controller',
    label: 'Contrôleur',
    description: "Scanne les billets à l'entrée, sans accès à la gestion.",
    icon: ScanLine,
  },
]

interface UserFormModalProps {
  mode: 'create' | 'edit'
  /** Account being edited, or null when creating a new one. */
  account: OrganizerAccount | null
  /** True when the edited account is the signed-in administrator. */
  isSelf: boolean
  onClose: () => void
  onSaved: (mode: 'created' | 'updated') => void
}

/**
 * Create / edit dialog for organizer accounts.
 *
 * The email and password only exist in create mode: the Edge Function does not
 * change an existing address, and a password reset is out of scope for this
 * screen. Role changes for the signed-in account are blocked both here and in
 * the function so an administrator can never lock themselves out.
 */
export function UserFormModal({
  mode,
  account,
  isSelf,
  onClose,
  onSaved,
}: UserFormModalProps) {
  const isEditing = mode === 'edit'

  const [fullName, setFullName] = useState(account?.full_name ?? '')
  const [email, setEmail] = useState(account?.email ?? '')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [role, setRole] = useState<ProfileRole>(account?.role ?? 'controller')

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  // A ref guards against a double submit before React re-renders the button.
  const isSavingRef = useRef(false)

  function clearFieldError(field: keyof FieldErrors) {
    setFieldErrors((current) => {
      if (!current[field]) {
        return current
      }

      const next = { ...current }
      delete next[field]
      return next
    })
  }

  async function handleSubmit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()

    if (isSavingRef.current) {
      return
    }

    setSubmitError(null)

    const trimmedName = fullName.trim()
    const trimmedEmail = email.trim().toLowerCase()
    const nextErrors: FieldErrors = {}

    if (!trimmedName) {
      nextErrors.fullName = 'Renseignez le nom complet.'
    }

    if (!isEditing) {
      if (!trimmedEmail) {
        nextErrors.email = "Renseignez l'adresse e-mail."
      } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
        nextErrors.email = 'Adresse e-mail invalide.'
      }

      if (password.length < MIN_PASSWORD_LENGTH) {
        nextErrors.password = `Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.`
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors)
      return
    }

    isSavingRef.current = true
    setIsSaving(true)

    let succeeded = false

    try {
      if (isEditing && account) {
        await updateOrganizer({
          id: account.id,
          full_name: trimmedName,
          role,
        })
      } else {
        await createOrganizer({
          full_name: trimmedName,
          email: trimmedEmail,
          password,
          role,
        })
      }

      succeeded = true
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : "L'opération a échoué. Vérifiez votre connexion, puis réessayez.",
      )
    } finally {
      isSavingRef.current = false
      setIsSaving(false)
    }

    if (succeeded) {
      onSaved(isEditing ? 'updated' : 'created')
    }
  }

  return (
    <Modal
      title={isEditing ? 'Modifier le compte' : 'Nouveau compte'}
      description={
        isEditing
          ? "Mettez à jour le nom et le rôle de cet organisateur."
          : 'Créez un accès administrateur ou contrôleur à PassCheck.'
      }
      size="md"
      closeDisabled={isSaving}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <div>
          <label
            htmlFor="user-full-name"
            className="block text-sm font-medium text-stone-700"
          >
            Nom complet
          </label>
          <input
            id="user-full-name"
            name="full_name"
            type="text"
            required
            maxLength={120}
            autoComplete="off"
            data-autofocus
            value={fullName}
            disabled={isSaving}
            aria-invalid={Boolean(fieldErrors.fullName)}
            aria-describedby={
              fieldErrors.fullName ? 'user-full-name-error' : undefined
            }
            onChange={(changeEvent) => {
              setFullName(changeEvent.target.value)
              clearFieldError('fullName')
            }}
            placeholder="Prénom et nom de l'organisateur"
            className={`${INPUT_CLASS} mt-1.5 ${
              fieldErrors.fullName
                ? 'border-red-300 focus:border-red-600 focus:ring-red-600/20'
                : 'border-stone-300 focus:border-accent focus:ring-accent/20'
            }`}
          />
          {fieldErrors.fullName ? (
            <p
              id="user-full-name-error"
              className="mt-1.5 text-sm text-red-700"
            >
              {fieldErrors.fullName}
            </p>
          ) : null}
        </div>

        {isEditing ? (
          <div>
            <span className="block text-sm font-medium text-stone-700">
              Adresse e-mail
            </span>
            <p className="mt-1.5 flex h-10 items-center rounded-md border border-line bg-surface px-3 text-sm text-muted">
              {account?.email || 'Adresse inconnue'}
            </p>
            <p className="mt-1 text-xs text-muted">
              L'adresse e-mail ne peut pas être modifiée depuis cet écran.
            </p>
          </div>
        ) : (
          <>
            <div>
              <label
                htmlFor="user-email"
                className="block text-sm font-medium text-stone-700"
              >
                Adresse e-mail
              </label>
              <input
                id="user-email"
                name="email"
                type="email"
                required
                autoComplete="off"
                inputMode="email"
                value={email}
                disabled={isSaving}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={
                  fieldErrors.email ? 'user-email-error' : undefined
                }
                onChange={(changeEvent) => {
                  setEmail(changeEvent.target.value)
                  clearFieldError('email')
                }}
                placeholder="organisateur@exemple.mg"
                className={`${INPUT_CLASS} mt-1.5 ${
                  fieldErrors.email
                    ? 'border-red-300 focus:border-red-600 focus:ring-red-600/20'
                    : 'border-stone-300 focus:border-accent focus:ring-accent/20'
                }`}
              />
              {fieldErrors.email ? (
                <p id="user-email-error" className="mt-1.5 text-sm text-red-700">
                  {fieldErrors.email}
                </p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="user-password"
                className="block text-sm font-medium text-stone-700"
              >
                Mot de passe
              </label>
              <div className="relative mt-1.5">
                <input
                  id="user-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  autoComplete="new-password"
                  value={password}
                  disabled={isSaving}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={
                    fieldErrors.password
                      ? 'user-password-error'
                      : 'user-password-help'
                  }
                  onChange={(changeEvent) => {
                    setPassword(changeEvent.target.value)
                    clearFieldError('password')
                  }}
                  placeholder="Au moins 8 caractères"
                  className={`${INPUT_CLASS} pr-11 ${
                    fieldErrors.password
                      ? 'border-red-300 focus:border-red-600 focus:ring-red-600/20'
                      : 'border-stone-300 focus:border-accent focus:ring-accent/20'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((current) => !current)}
                  disabled={isSaving}
                  aria-label={
                    showPassword
                      ? 'Masquer le mot de passe'
                      : 'Afficher le mot de passe'
                  }
                  className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-stone-500 transition-colors hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {showPassword ? (
                    <EyeOff
                      aria-hidden="true"
                      className="h-4 w-4"
                      strokeWidth={1.75}
                    />
                  ) : (
                    <Eye
                      aria-hidden="true"
                      className="h-4 w-4"
                      strokeWidth={1.75}
                    />
                  )}
                </button>
              </div>
              {fieldErrors.password ? (
                <p
                  id="user-password-error"
                  className="mt-1.5 text-sm text-red-700"
                >
                  {fieldErrors.password}
                </p>
              ) : (
                <p
                  id="user-password-help"
                  className="mt-1.5 text-xs text-muted"
                >
                  Au moins {MIN_PASSWORD_LENGTH} caractères. Communiquez-le à
                  l'organisateur par un canal sûr.
                </p>
              )}
            </div>
          </>
        )}

        <fieldset>
          <legend className="block text-sm font-medium text-stone-700">
            Rôle
          </legend>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
            {ROLE_OPTIONS.map((option) => {
              const isChecked = role === option.value
              const Icon = option.icon

              return (
                <label
                  key={option.value}
                  className={`flex items-start gap-3 rounded-md border p-3 transition-colors ${
                    isChecked
                      ? 'border-accent bg-accent-soft'
                      : 'border-stone-300 bg-white hover:bg-surface'
                  } ${
                    isSelf
                      ? 'cursor-not-allowed opacity-70'
                      : 'cursor-pointer'
                  }`}
                >
                  <input
                    type="radio"
                    name="role"
                    value={option.value}
                    checked={isChecked}
                    disabled={isSaving || isSelf}
                    onChange={() => setRole(option.value)}
                    className="mt-0.5 h-4 w-4 accent-accent"
                  />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
                      <Icon
                        aria-hidden="true"
                        className={`h-4 w-4 shrink-0 ${
                          isChecked ? 'text-accent' : 'text-stone-500'
                        }`}
                        strokeWidth={1.75}
                      />
                      {option.label}
                    </span>
                    <span className="mt-0.5 block text-xs leading-5 text-muted">
                      {option.description}
                    </span>
                  </span>
                </label>
              )
            })}
          </div>
          {isSelf ? (
            <p className="mt-1.5 text-xs text-muted">
              Vous ne pouvez pas retirer vos propres droits administrateur.
            </p>
          ) : null}
        </fieldset>

        {submitError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
          >
            <CircleAlert
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0"
              strokeWidth={1.75}
            />
            <p>{submitError}</p>
          </div>
        ) : null}

        <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="inline-flex h-10 items-center justify-center rounded-md border border-stone-300 bg-white px-4 text-sm font-medium text-stone-700 transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-60"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={isSaving}
            aria-busy={isSaving}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-stone-700"
          >
            {isSaving ? (
              <Loader2
                aria-hidden="true"
                className="h-4 w-4 animate-spin"
                strokeWidth={1.75}
              />
            ) : null}
            {isSaving
              ? isEditing
                ? 'Enregistrement...'
                : 'Création...'
              : isEditing
                ? 'Enregistrer les modifications'
                : 'Créer le compte'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
