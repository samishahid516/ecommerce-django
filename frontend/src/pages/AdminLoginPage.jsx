import { useState } from 'react'
import { useNavigate, Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

export default function AdminLoginPage() {
  const { user, status, login } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  if (status === 'ready' && user?.is_staff) {
    return <Navigate to="/admin" replace />
  }

  const handleSubmit = (event) => {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    login(email, password)
      .then((profile) => {
        if (profile?.is_staff) {
          navigate('/admin')
        } else {
          setError('This account is not an administrator. Use the store sign-in instead.')
          setSubmitting(false)
        }
      })
      .catch((err) => {
        setError(err.message || 'Could not log in.')
        setSubmitting(false)
      })
  }

  return (
    <div className="admin-login-wrap">
      <div className="admin-login-card">
        <div className="admin-login-brand">
          <svg className="brand-icon" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="url(#loginGradient)"/>
            <defs>
              <linearGradient id="loginGradient" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#6d28d9"/>
                <stop offset="100%" stopColor="#f97316"/>
              </linearGradient>
            </defs>
            <path d="M8 12h16M8 16h12M8 20h8" stroke="white" strokeWidth="2.5" strokeLinecap="round"/>
          </svg>
          <h2>Admin Sign In</h2>
        </div>
        <p className="admin-login-subtitle">Access the administrator dashboard</p>
        <form className="admin-login-form" onSubmit={handleSubmit}>
          <label>
            Email
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@example.com"
              required
              autoComplete="username"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
              autoComplete="current-password"
            />
          </label>
          <button className="btn btn-primary" type="submit" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign In to Admin'}
          </button>
          {error && <p role="alert">{error}</p>}
        </form>
        <p className="admin-login-back">
          <a href="/login">Store sign-in</a>
        </p>
      </div>
    </div>
  )
}
