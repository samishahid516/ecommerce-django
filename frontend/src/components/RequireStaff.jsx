import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

export default function RequireStaff({ children }) {
  const { user, status } = useAuth()

  if (status === 'loading') return <p className="status status-loading">Loading…</p>
  if (status === 'ready' && !user) return <Navigate to="/admin/login" replace />
  if (status === 'ready' && user && !user.is_staff) return <Navigate to="/" replace />
  if (status === 'error') {
    return <p className="status status-error">Couldn't load your account. Please try again.</p>
  }

  return children
}
