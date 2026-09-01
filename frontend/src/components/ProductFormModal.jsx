import { useEffect, useState } from 'react'
import { createAdminProduct, getAdminProduct, updateAdminProduct } from '../api/admin'

const BLANK_FORM = {
  name: '', slug: '', description: '', price: '', stock: '0', active: true,
}

export default function ProductFormModal({ productId, onClose, onSaved, fallback }) {
  const isEditing = Boolean(productId)
  const [form, setForm] = useState(BLANK_FORM)
  const [original, setOriginal] = useState(null)
  const [imageFile, setImageFile] = useState(null)
  const [status, setStatus] = useState(isEditing ? 'loading' : 'ready')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!isEditing) return
    const loaded = fallback
      ? {
          name: fallback.name,
          slug: fallback.slug,
          description: fallback.description,
          price: fallback.price,
          stock: String(fallback.stock),
          active: fallback.active,
        }
      : null
    if (loaded) {
      setForm(loaded)
      setOriginal(loaded)
      setStatus('ready')
      return
    }
    getAdminProduct(productId)
      .then((product) => {
        const next = {
          name: product.name,
          slug: product.slug,
          description: product.description,
          price: product.price,
          stock: String(product.stock),
          active: product.active,
        }
        setForm(next)
        setOriginal(next)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [isEditing, productId, fallback])

  const handleChange = (field) => (event) => {
    const value = field === 'active' ? event.target.checked : event.target.value
    setForm({ ...form, [field]: value })
  }

  const handleSubmit = (event) => {
    event.preventDefault()
    setSaving(true)
    setError(null)

    const data = new FormData()
    if (isEditing) {
      if (original.name !== form.name) data.append('name', form.name)
      if (original.slug !== form.slug && form.slug) data.append('slug', form.slug)
      if (original.description !== form.description) data.append('description', form.description)
      if (original.price !== form.price) data.append('price', form.price)
      if (String(original.stock) !== form.stock) data.append('stock', form.stock)
      if (Boolean(original.active) !== Boolean(form.active)) {
        data.append('active', form.active ? 'true' : 'false')
      }
    } else {
      data.append('name', form.name)
      if (form.slug) data.append('slug', form.slug)
      data.append('description', form.description)
      data.append('price', form.price)
      data.append('stock', form.stock)
      data.append('active', form.active ? 'true' : 'false')
    }
    if (imageFile) data.append('image', imageFile)

    const save = isEditing ? updateAdminProduct(productId, data) : createAdminProduct(data)
    save
      .then(() => {
        onSaved?.()
        onClose()
      })
      .catch((err) => {
        setError(err.message || "Couldn't save this product.")
        setSaving(false)
      })
  }

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Product form">
      <div className="modal modal-product">
        <div className="modal-header">
          <h2>{isEditing ? 'Edit product' : 'New product'}</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {status === 'loading' ? (
          <div className="modal-body"><p className="status status-loading">Loading product…</p></div>
        ) : status === 'error' ? (
          <div className="modal-body"><p className="status status-error">Couldn't load this product.</p></div>
        ) : (
          <form className="modal-body admin-product-form" onSubmit={handleSubmit}>
            <label>
              Name
              <input value={form.name} onChange={handleChange('name')} required />
            </label>
            <label>
              Slug (optional, auto-generated from name if left blank)
              <input value={form.slug} onChange={handleChange('slug')} />
            </label>
            <label>
              Description
              <textarea value={form.description} onChange={handleChange('description')} />
            </label>
            <label>
              Price
              <input type="number" step="0.01" value={form.price} onChange={handleChange('price')} required />
            </label>
            <label>
              Stock
              <input type="number" value={form.stock} onChange={handleChange('stock')} required />
            </label>
            <label className="admin-checkbox-label">
              <input type="checkbox" checked={form.active} onChange={handleChange('active')} />
              Active
            </label>
            <label>
              Image
              <input type="file" accept="image/*" onChange={(event) => setImageFile(event.target.files[0])} />
            </label>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
              <button className="btn btn-primary" type="submit" disabled={saving}>
                {saving ? 'Saving…' : 'Save product'}
              </button>
            </div>
            {error && <p className="form-error" role="alert">{error}</p>}
          </form>
        )}
      </div>
    </div>
  )
}
