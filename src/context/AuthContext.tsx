import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import type { Profile, ProfileRole } from '../types/database'

const PROFILE_LOAD_ERROR =
  'Impossible de charger votre profil organisateur. Vérifiez votre connexion, puis réessayez.'
const PROFILE_MISSING_ERROR =
  "Votre compte est bien connecté, mais aucun profil organisateur n'y est associé. Demandez à un administrateur de créer votre profil, puis reconnectez-vous."
const SESSION_LOAD_ERROR =
  'Impossible de vérifier votre session. Rechargez la page, puis réessayez.'

interface SignInResult {
  error: string | null
}

interface AuthContextValue {
  session: Session | null
  profile: Profile | null
  /** True while the initial session or the matching profile is loading. */
  isLoading: boolean
  /** French message shown when the profile cannot be loaded or is missing. */
  profileError: string | null
  /** Distinguishes a missing profile row from a temporary query failure. */
  isProfileMissing: boolean
  signIn: (email: string, password: string) => Promise<SignInResult>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

function isProfileRole(value: unknown): value is ProfileRole {
  return value === 'admin' || value === 'controller'
}

/**
 * Runtime guard for the row returned by Supabase.
 *
 * The database CHECK constraint already restricts roles, but a malformed row
 * must never send the router into a redirect loop between protected routes.
 */
function isProfile(value: unknown): value is Profile {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const candidate = value as Record<string, unknown>

  return (
    typeof candidate.id === 'string' &&
    typeof candidate.full_name === 'string' &&
    isProfileRole(candidate.role) &&
    typeof candidate.created_at === 'string'
  )
}

/**
 * Converts Supabase auth errors into short, actionable French messages.
 * Supabase errors are always in English, which must never reach the UI.
 */
function getSignInErrorMessage(message: string): string {
  const normalized = message.toLowerCase()

  if (normalized.includes('invalid login credentials')) {
    return 'Adresse email ou mot de passe incorrect.'
  }

  if (normalized.includes('email not confirmed')) {
    return "Votre adresse email n'est pas encore confirmée. Contactez un administrateur."
  }

  if (
    normalized.includes('too many requests') ||
    normalized.includes('rate limit')
  ) {
    return 'Trop de tentatives de connexion. Patientez quelques instants avant de réessayer.'
  }

  if (normalized.includes('failed to fetch') || normalized.includes('network')) {
    return 'Connexion au service impossible. Vérifiez votre connexion internet.'
  }

  return 'Connexion impossible. Vérifiez vos identifiants, puis réessayez.'
}

/**
 * Owns the Supabase session and the organizer profile for the whole app.
 *
 * The session only proves that the person is authenticated; the profile row is
 * what provides the role used by ProtectedRoute. Both must be loaded before a
 * protected screen is rendered.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [profileError, setProfileError] = useState<string | null>(null)
  const [isProfileMissing, setIsProfileMissing] = useState(false)

  // These refs make sure a slow response cannot overwrite a newer auth state
  // or update React after the provider has been unmounted.
  const isMountedRef = useRef(true)
  const profileRequestRef = useRef(0)

  const loadProfile = useCallback(async (userId: string) => {
    const requestId = ++profileRequestRef.current

    setIsLoading(true)
    setProfileError(null)
    setIsProfileMissing(false)

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, role, created_at')
        .eq('id', userId)
        .maybeSingle()

      // Ignore responses that are no longer the latest request.
      if (!isMountedRef.current || requestId !== profileRequestRef.current) {
        return
      }

      if (error) {
        setProfile(null)
        setProfileError(PROFILE_LOAD_ERROR)
        return
      }

      if (data === null) {
        setProfile(null)
        setProfileError(PROFILE_MISSING_ERROR)
        setIsProfileMissing(true)
        return
      }

      if (!isProfile(data)) {
        // A malformed row is treated as a temporary error, not as a valid role.
        setProfile(null)
        setProfileError(PROFILE_LOAD_ERROR)
        return
      }

      setProfile(data)
      setProfileError(null)
    } catch {
      if (!isMountedRef.current || requestId !== profileRequestRef.current) {
        return
      }

      setProfile(null)
      setProfileError(PROFILE_LOAD_ERROR)
    } finally {
      if (isMountedRef.current && requestId === profileRequestRef.current) {
        setIsLoading(false)
      }
    }
  }, [])

  const clearAuthState = useCallback(() => {
    // Invalidate any profile request still in flight.
    profileRequestRef.current += 1
    setSession(null)
    setProfile(null)
    setProfileError(null)
    setIsProfileMissing(false)
    setIsLoading(false)
  }, [])

  const applySession = useCallback(
    (nextSession: Session | null) => {
      if (!isMountedRef.current) {
        return
      }

      if (!nextSession) {
        clearAuthState()
        return
      }

      setSession(nextSession)
      void loadProfile(nextSession.user.id)
    },
    [clearAuthState, loadProfile],
  )

  useEffect(() => {
    isMountedRef.current = true

    // Read the persisted session once on startup. Later changes are handled by
    // the auth listener below.
    const hydrateSession = async () => {
      try {
        const { data, error } = await supabase.auth.getSession()

        if (!isMountedRef.current) {
          return
        }

        if (error) {
          setProfileError(SESSION_LOAD_ERROR)
          setIsLoading(false)
          return
        }

        applySession(data.session)
      } catch {
        if (!isMountedRef.current) {
          return
        }

        setProfileError(SESSION_LOAD_ERROR)
        setIsLoading(false)
      }
    }

    void hydrateSession()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      // getSession() above already handles the initial hydration.
      if (event === 'INITIAL_SESSION') {
        return
      }

      // Supabase runs this callback while holding an auth lock. Deferring the
      // profile query avoids a deadlock with the Supabase client.
      window.setTimeout(() => {
        if (!isMountedRef.current) {
          return
        }

        if (event === 'SIGNED_OUT') {
          clearAuthState()
          return
        }

        // A refreshed token does not change the profile: avoid a full reload
        // and a loading flash every time the token rotates.
        if (event === 'TOKEN_REFRESHED') {
          if (nextSession) {
            setSession(nextSession)
          }
          return
        }

        applySession(nextSession)
      }, 0)
    })

    return () => {
      isMountedRef.current = false
      subscription.unsubscribe()
    }
  }, [applySession, clearAuthState])

  const signIn = useCallback(
    async (email: string, password: string): Promise<SignInResult> => {
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        })

        if (error) {
          return { error: getSignInErrorMessage(error.message) }
        }

        // Publish the session immediately. Otherwise navigating to "/" could
        // briefly render the login form again while the auth listener waits for
        // its deferred callback.
        applySession(data.session)

        return { error: null }
      } catch {
        return {
          error:
            'Connexion au service impossible. Vérifiez votre connexion internet, puis réessayez.',
        }
      }
    },
    [applySession],
  )

  const signOut = useCallback(async () => {
    try {
      await supabase.auth.signOut()
    } catch {
      // Clear local state even if the network request fails, otherwise the
      // user would stay stuck on the profile error screen.
    } finally {
      clearAuthState()
    }
  }, [clearAuthState])

  const refreshProfile = useCallback(async () => {
    if (!session) {
      return
    }

    await loadProfile(session.user.id)
  }, [loadProfile, session])

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      profile,
      isLoading,
      profileError,
      isProfileMissing,
      signIn,
      signOut,
      refreshProfile,
    }),
    [
      session,
      profile,
      isLoading,
      profileError,
      isProfileMissing,
      signIn,
      signOut,
      refreshProfile,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)

  if (!context) {
    throw new Error('useAuth must be used inside an AuthProvider.')
  }

  return context
}
