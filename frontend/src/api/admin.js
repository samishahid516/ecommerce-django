import { apiFetch } from './client'

export function getAdminStats() {
  return apiFetch('/admin/stats/')
}

export function getAdminOrders(url = '/admin/orders/') {
  return apiFetch(url)
}

export function getAdminOrder(id) {
  return apiFetch(`/admin/orders/${id}/`)
}

export function deliverOrder(id) {
  return apiFetch(`/admin/orders/${id}/deliver/`, { method: 'POST' })
}

export function cancelAdminOrder(id) {
  return apiFetch(`/admin/orders/${id}/cancel/`, { method: 'POST' })
}

export function updateAdminOrderStatus(id, status) {
  return apiFetch(`/admin/orders/${id}/status/`, {
    method: 'POST',
    body: { status },
  })
}

export function getAdminProducts(url = '/admin/products/') {
  return apiFetch(url)
}

export function getAdminProduct(id) {
  return apiFetch(`/admin/products/${id}/`)
}

export function createAdminProduct(formData) {
  return apiFetch('/admin/products/', { method: 'POST', body: formData })
}

export function updateAdminProduct(id, formData) {
  return apiFetch(`/admin/products/${id}/`, { method: 'PATCH', body: formData })
}

export function getAdminCustomers(url = '/admin/customers/') {
  return apiFetch(url)
}

export function getAdminCustomer(id) {
  return apiFetch(`/admin/customers/${id}/`)
}

export function getAdminCustomerOrders(id, url) {
  return apiFetch(url || `/admin/customers/${id}/orders/`)
}

export function createAdminCustomer(data) {
  return apiFetch('/admin/customers/', { method: 'POST', body: data })
}

export function updateAdminCustomer(id, data) {
  return apiFetch(`/admin/customers/${id}/`, { method: 'PATCH', body: data })
}

export function deleteAdminCustomer(id) {
  return apiFetch(`/admin/customers/${id}/`, { method: 'DELETE' })
}

// Build a paginated list URL with optional search, e.g. `?page=2&search=foo`.
export function buildAdminListUrl(base, { page = 1, search = '' } = {}) {
  const params = new URLSearchParams()
  if (page > 1) params.set('page', String(page))
  const q = (search || '').trim()
  if (q) params.set('search', q)
  const qs = params.toString()
  return qs ? `${base}?${qs}` : base
}
