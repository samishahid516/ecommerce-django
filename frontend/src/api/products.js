import { apiFetch } from './client'

export function getProducts() {
  return apiFetch('/products/')
}

export function getProduct(slug) {
  return apiFetch(`/products/${slug}/`)
}
