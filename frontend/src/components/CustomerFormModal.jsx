import { useEffect, useState } from 'react'

const EMPTY = {
  name: '',
  email: '',
  password: '',
  phone: '',
  address_line1: '',
  city: '',
  postal_code: '',
  country: '',
}

export default function CustomerFormModal({ customer, onClose, onSubmit }) {
  const isEdit = Boolean(customer)
  const [form, setForm] = useState({ ...EMPTY })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (customer) {
      setForm({
        name: customer.name || '',
        email: customer.email || '',
        password: '',
        ...customer,
      })
    }
  }, [customer])

  const setField = (field) => (e) => setForm({ ...form, [field]: e.target.value })

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setSaving(true)
    try {
      await onSubmit(form)
    } catch (err) {
      setError(err?.message || 'Something went wrong. Please try again.')
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label={isEdit ? 'Edit customer' : 'Add customer'}>
      <div className="modal">
        <div className="modal-header">
          <h2>{isEdit ? 'Edit Customer' : 'Add Customer'}</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
        <form onSubmit={handleSubmit} className="modal-body">
          {error && <p className="form-error">{error}</p>}
          <label className="form-field">
            <span>Full name</span>
            <input
              type="text"
              value={form.name}
              onChange={setField('name')}
              placeholder="Jane Smith"
              required
            />
          </label>
          <label className="form-field">
            <span>Email</span>
            <input
              type="email"
              value={form.email}
              onChange={setField('email')}
              placeholder="jane@example.com"
              required
            />
          </label>
          <label className="form-field">
            <span>{isEdit ? 'New password (leave blank to keep)' : 'Password'}</span>
            <input
              type="password"
              value={form.password}
              onChange={setField('password')}
              placeholder={isEdit ? '••••••••' : ''}
              required={!isEdit}
              autoComplete="new-password"
            />
          </label>
          <label className="form-field">
            <span>Phone</span>
            <input type="text" value={form.phone} onChange={setField('phone')} placeholder="555-0100" />
          </label>
          <label className="form-field">
            <span>Address</span>
            <input type="text" value={form.address_line1} onChange={setField('address_line1')} placeholder="123 Main Street" />
          </label>
          <div className="form-row">
            <label className="form-field">
              <span>City</span>
              <input type="text" value={form.city} onChange={setField('city')} placeholder="New York" />
            </label>
            <label className="form-field">
              <span>Postal code</span>
              <input type="text" value={form.postal_code} onChange={setField('postal_code')} placeholder="10001" />
            </label>
          </div>
          <label className="form-field">
            <span>Country</span>
            <input type="text" value={form.country} onChange={setField('country')} placeholder="USA" />
          </label>
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Add Customer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
