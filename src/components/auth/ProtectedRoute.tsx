import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import type { ProfileRole } from '../../types/database'
import { PageLoader } from '../layout/PageLoader'
import { ProfileUnavailable } from './ProfileUnavailable'

interface ProtectedRouteProps {
  /** Only this organizer role may render the nested routes. */
  allowedRole: ProfileRole
}

/**
 * Client-side access guard.
 *
 * This component improves navigation; it is not the security boundary. The
 * Supabase RLS policies and the scan RPC remain the source of truth, because a
 * user can always call the API directly from the browser.
 */
export function ProtectedRoute({ allowedRole }: ProtectedRouteProps) {
  const {
    session,
    profile,
    isLoading,
    profileError,
    isProfileMissing,
    refreshProfile,
    signOut,
  } = useAuth()
  const location = useLocation()

  if (isLoading) {
    return <PageLoader label="Vérification de votre accès..." />
  }

  if (!session) {
    // Remember the requested path so the redirect context is explicit. The
    // login page still sends users to their role-specific home for safety.
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname }}
      />
    )
  }

  // An authenticated account without a profile must never be sent back to
  // /login: the session would immediately bounce it here again.
  if (!profile) {
    return (
      <ProfileUnavailable
        isMissing={isProfileMissing}
        message={profileError}
        onRetry={isProfileMissing ? undefined : refreshProfile}
        onSignOut={signOut}
      />
    )
  }

  if (profile.role !== allowedRole) {
    const roleHome = profile.role === 'admin' ? '/admin' : '/scan'
    return <Navigate to={roleHome} replace />
  }

  return <Outlet />
}
