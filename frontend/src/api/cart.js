import { apiFetch } from './client'

export function getCart() {
  return apiFetch('/cart/')
}

export function addCartItem(productId, quantity = 1) {
  return apiFetch('/cart/items/', {
    method: 'POST',
    body: JSON.stringify({ product_id: productId, quantity }),
  })
}

export function updateCartItem(itemId, quantity) {
  return apiFetch(`/cart/items/${itemId}/`, {
    method: 'PATCH',
    body: JSON.stringify({ quantity }),
  })
}

export function removeCartItem(itemId) {
  return apiFetch(`/cart/items/${itemId}/`, { method: 'DELETE' })
}
