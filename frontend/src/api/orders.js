import { apiFetch } from './client'

// Call with no argument for the first page, or with a DRF `next` URL (a full
// absolute URL) to fetch the following page. apiFetch accepts both forms.
export function getOrders(url = '/orders/') {
  return apiFetch(url)
}

export function getOrder(id) {
  return apiFetch(`/orders/${id}/`)
}

export function placeOrder() {
  return apiFetch('/orders/', { method: 'POST' })
}

export function cancelOrder(id) {
  return apiFetch(`/orders/${id}/cancel/`, { method: 'POST' })
}
