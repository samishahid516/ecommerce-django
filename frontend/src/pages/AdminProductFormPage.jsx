import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { createAdminProduct, getAdminProduct, updateAdminProduct } from '../api/admin'

const BLANK_FORM = {
  name: '', slug: '', description: '', price: '', stock: '0', active: true,
}

export default function AdminProductFormPage() {
  const { id } = useParams()
  const isEditing = Boolean(id)
  const navigate = useNavigate()
  const [form, setForm] = useState(BLANK_FORM)
  const [original, setOriginal] = useState(null)
  const [imageFile, setImageFile] = useState(null)
  const [status, setStatus] = useState(isEditing ? 'loading' : 'ready')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!isEditing) return
    getAdminProduct(id)
      .then((product) => {
        const loaded = {
          name: product.name,
          slug: product.slug,
          description: product.description,
          price: product.price,
          stock: String(product.stock),
          active: product.active,
        }
        setForm(loaded)
        setOriginal(loaded)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [id, isEditing])

  if (status === 'loading') return <p className="status status-loading">Loading product…</p>
  if (status === 'error') return <p className="status status-error">Couldn't load this product.</p>

  const handleChange = (field) => (event) => {
    const value = field === 'active' ? event.target.checked : event.target.value
    setForm({ ...form, [field]: value })
  }

  const handleSubmit = (event) => {
    event.preventDefault()
    setSaving(true)
    setError(null)

    const formData = new FormData()
    if (isEditing) {
      // Only send fields the staffer actually changed. Sending every field
      // back unconditionally (including `stock`) would silently overwrite a
      // concurrent stock decrement from `adjust_stock` -- the one place in
      // the codebase this data is authoritatively written.
      if (original.name !== form.name) formData.append('name', form.name)
      if (original.slug !== form.slug && form.slug) formData.append('slug', form.slug)
      if (original.description !== form.description) formData.append('description', form.description)
      if (original.price !== form.price) formData.append('price', form.price)
      if (String(original.stock) !== form.stock) formData.append('stock', form.stock)
      if (Boolean(original.active) !== Boolean(form.active)) {
        formData.append('active', form.active ? 'true' : 'false')
      }
    } else {
      formData.append('name', form.name)
      if (form.slug) formData.append('slug', form.slug)
      formData.append('description', form.description)
      formData.append('price', form.price)
      formData.append('stock', form.stock)
      formData.append('active', form.active ? 'true' : 'false')
    }
    if (imageFile) formData.append('image', imageFile)

    const save = isEditing ? updateAdminProduct(id, formData) : createAdminProduct(formData)
    save
      .then(() => navigate('/admin/products'))
      .catch((err) => {
        setError(err.message || "Couldn't save this product.")
        setSaving(false)
      })
  }

  return (
    <form className="admin-product-form" onSubmit={handleSubmit}>
      <h2>{isEditing ? 'Edit product' : 'New product'}</h2>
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
      <button className="btn btn-primary" type="submit" disabled={saving}>
        {saving ? 'Saving…' : 'Save product'}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  )
}
