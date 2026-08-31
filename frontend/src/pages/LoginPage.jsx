import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'

export default function LoginPage() {
  const { login } = useAuth()
  const { refresh } = useCart()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = (event) => {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    login(email, password)
      .then(() => refresh())
      .then((profile) => navigate(profile?.is_staff ? '/admin' : '/'))
      .catch((err) => {
        setError(err.message || 'Could not log in.')
        setSubmitting(false)
      })
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit}>
      <h2>Log in</h2>
      <label>
        Email
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      <label>
        Password
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </label>
      <button className="btn btn-primary" type="submit" disabled={submitting}>
        {submitting ? 'Logging in…' : 'Log in'}
      </button>
      {error && <p role="alert">{error}</p>}
      <p className="auth-switch">
        Don't have an account? <Link to="/register">Create one</Link>
      </p>
    </form>
  )
}
