import { apiFetch } from './client'

export function getOrders() {
  return apiFetch('/orders/')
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
