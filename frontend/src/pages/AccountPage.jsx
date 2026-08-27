import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { updateProfile } from '../api/account'
import { useAuth } from '../context/AuthContext'

const FIELD_LABELS = {
  phone: 'Phone',
  address_line1: 'Address line 1',
  address_line2: 'Address line 2',
  city: 'City',
  postal_code: 'Postal code',
  country: 'Country',
}

export default function AccountPage() {
  const { user, status, refreshProfile } = useAuth()
  const [form, setForm] = useState(null)
  const [saveStatus, setSaveStatus] = useState('idle')
  const [error, setError] = useState(null)

  useEffect(() => {
    if (user) setForm(user)
  }, [user])

  if (status === 'loading') return <p className="status status-loading">Loading account…</p>
  if (status === 'error') {
    return <p className="status status-error">Couldn't load your account. Please try again.</p>
  }
  if (status === 'ready' && !user) return <Navigate to="/login" replace />
  if (!form) return null

  const handleChange = (field) => (event) => {
    setForm({ ...form, [field]: event.target.value })
  }

  const handleSubmit = (event) => {
    event.preventDefault()
    setSaveStatus('saving')
    setError(null)
    updateProfile(form)
      .then((profile) => {
        setForm(profile)
        setSaveStatus('saved')
        // Push the saved data back into AuthContext too. Without this the
        // context still holds the profile fetched at mount, so navigating
        // away and back re-seeds the form from stale data and the just-saved
        // changes appear to vanish until a full page reload.
        return refreshProfile()
      })
      .catch((err) => {
        setError(err.message || "Couldn't save your changes.")
        setSaveStatus('error')
      })
  }

  return (
    <form className="account-form" onSubmit={handleSubmit}>
      <h2>Your account</h2>
      <p className="account-email">{user.email}</p>
      {Object.entries(FIELD_LABELS).map(([field, label]) => (
        <label key={field}>
          {label}
          <input value={form[field] ?? ''} onChange={handleChange(field)} />
        </label>
      ))}
      <button className="btn btn-primary" type="submit" disabled={saveStatus === 'saving'}>
        {saveStatus === 'saving' ? 'Saving…' : 'Save changes'}
      </button>
      {saveStatus === 'saved' && <p className="status-success">Saved.</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  )
}
