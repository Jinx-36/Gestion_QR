import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ProfileUnavailable } from './components/auth/ProfileUnavailable'
import { ProtectedRoute } from './components/auth/ProtectedRoute'
import { AdminLayout } from './components/layout/AdminLayout'
import { ControllerLayout } from './components/layout/ControllerLayout'
import { PageLoader } from './components/layout/PageLoader'
import { AuthProvider, useAuth } from './context/AuthContext'
import LoginPage from './pages/LoginPage'
import AdminDashboardPage from './pages/admin/AdminDashboardPage'
import EventDetailPage from './pages/admin/EventDetailPage'
import UsersManagementPage from './pages/admin/UsersManagementPage'
import ScannerPage from './pages/controller/ScannerPage'

/**
 * Sends a visitor to the correct home based on the freshly loaded role.
 *
 * A signed-in account without a profile stops here on the dedicated error
 * screen. It deliberately does not redirect to /login, which would create an
 * infinite loop with an existing Supabase session.
 */
function RoleHomeRedirect() {
  const {
    session,
    profile,
    isLoading,
    profileError,
    isProfileMissing,
    refreshProfile,
    signOut,
  } = useAuth()

  if (isLoading) {
    return <PageLoader label="Chargement de votre espace..." />
  }

  if (!session) {
    return <Navigate to="/login" replace />
  }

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

  return (
    <Navigate to={profile.role === 'admin' ? '/admin' : '/scan'} replace />
  )
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<RoleHomeRedirect />} />
          <Route path="/login" element={<LoginPage />} />

          {/* Admin area: only the 'admin' role can reach these routes. */}
          <Route element={<ProtectedRoute allowedRole="admin" />}>
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<AdminDashboardPage />} />
              <Route path="events/:id" element={<EventDetailPage />} />
              <Route path="users" element={<UsersManagementPage />} />
            </Route>
          </Route>

          {/* Controller area: only the 'controller' role can reach /scan. */}
          <Route element={<ProtectedRoute allowedRole="controller" />}>
            <Route path="/scan" element={<ControllerLayout />}>
              <Route index element={<ScannerPage />} />
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
