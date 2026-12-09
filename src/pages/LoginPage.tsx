import { useState, type FormEvent } from 'react'
import {
  CircleAlert,
  Eye,
  EyeOff,
  Loader2,
  LogIn,
  ShieldCheck,
  TicketCheck,
} from 'lucide-react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { PageLoader } from '../components/layout/PageLoader'

/**
 * Organizer login screen. There is intentionally no signup link: accounts are
 * created by an administrator from the Supabase dashboard.
 */
export default function LoginPage() {
  const { session, isLoading, signIn } = useAuth()
  const navigate = useNavigate()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (isSubmitting) {
      return
    }

    setError(null)

    if (!email.trim() || !password) {
      setError('Renseignez votre adresse email et votre mot de passe.')
      return
    }

    setIsSubmitting(true)
    const result = await signIn(email, password)
    setIsSubmitting(false)

    if (result.error) {
      setError(result.error)
      return
    }

    // The root route resolves the role once the auth listener has loaded the
    // profile, so the login page never needs to know where to send the user.
    navigate('/', { replace: true })
  }

  if (isLoading) {
    return <PageLoader label="Vérification de votre session..." />
  }

  // A signed-in visitor is always sent to the role resolver. If their profile
  // is missing, that route displays the dedicated error screen instead of
  // bouncing back here in a loop.
  if (session) {
    return <Navigate to="/" replace />
  }

  return (
    <div className="min-h-dvh bg-canvas lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(26rem,32rem)]">
      <aside className="hidden flex-col justify-between border-r border-line bg-surface px-10 py-10 lg:flex xl:px-16">
        <div className="flex items-center gap-2">
          <TicketCheck
            aria-hidden="true"
            className="h-5 w-5 text-accent"
            strokeWidth={1.75}
          />
          <span className="text-sm font-semibold tracking-tight text-ink">
            PassCheck
          </span>
        </div>

        <div className="max-w-lg">
          {/* A single bordeaux mark anchors the editorial headline without
              introducing another decorative surface. */}
          <span
            aria-hidden="true"
            className="mb-6 block h-1 w-12 rounded-full bg-accent"
          />
          <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight text-ink xl:text-5xl">
            Chaque billet.
            <br />
            Une seule entrée.
          </h1>
          <p className="mt-5 max-w-md text-sm leading-6 text-muted">
            Créez vos événements, imprimez vos billets et contrôlez les entrées
            en temps réel, depuis un seul outil.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-stone-500">
          <ShieldCheck
            aria-hidden="true"
            className="h-4 w-4 text-accent"
            strokeWidth={1.75}
          />
          Accès réservé aux organisateurs
        </div>
      </aside>

      <main className="flex min-h-dvh items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="flex items-center gap-2 lg:hidden">
            <TicketCheck
              aria-hidden="true"
              className="h-5 w-5 text-accent"
              strokeWidth={1.75}
            />
            <span className="text-sm font-semibold tracking-tight text-ink">
              PassCheck
            </span>
          </div>

          <div className="mt-10 lg:mt-0">
            <h2 className="text-2xl font-semibold tracking-tight text-ink">
              Connexion
            </h2>
            <p className="mt-2 text-sm leading-6 text-muted">
              Utilisez les identifiants fournis par votre administrateur.
            </p>
          </div>

          <form className="mt-8 space-y-5" onSubmit={handleSubmit} noValidate>
            <div>
              <label
                htmlFor="email"
                className="block text-sm font-medium text-stone-700"
              >
                Adresse email
              </label>
              <input
                id="email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoFocus
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={isSubmitting}
                placeholder="vous@organisateur.fr"
                className="mt-1.5 h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm text-ink placeholder:text-stone-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:bg-canvas"
              />
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-sm font-medium text-stone-700"
              >
                Mot de passe
              </label>
              <div className="relative mt-1.5">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={isSubmitting}
                  placeholder="Votre mot de passe"
                  className="h-10 w-full rounded-md border border-stone-300 bg-white px-3 pr-11 text-sm text-ink placeholder:text-stone-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:bg-canvas"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={
                    showPassword
                      ? 'Masquer le mot de passe'
                      : 'Afficher le mot de passe'
                  }
                  className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-stone-500 transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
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
            </div>

            {error ? (
              <div
                id="login-error"
                role="alert"
                className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
              >
                <CircleAlert
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.75}
                />
                <p>{error}</p>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={isSubmitting}
              aria-busy={isSubmitting}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-stone-700"
            >
              {isSubmitting ? (
                <Loader2
                  aria-hidden="true"
                  className="h-4 w-4 animate-spin"
                  strokeWidth={1.75}
                />
              ) : (
                <LogIn
                  aria-hidden="true"
                  className="h-4 w-4"
                  strokeWidth={1.75}
                />
              )}
              {isSubmitting ? 'Connexion en cours...' : 'Se connecter'}
            </button>
          </form>

          <p className="mt-10 border-t border-line pt-5 text-xs leading-5 text-stone-500">
            Les inscriptions publiques sont désactivées. Pour obtenir un accès,
            contactez un administrateur.
          </p>
        </div>
      </main>
    </div>
  )
}
