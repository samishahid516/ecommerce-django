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
