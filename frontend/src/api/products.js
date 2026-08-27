import { apiFetch } from './client'

// Call with no argument for the first page, or with a DRF `next` URL (a full
// absolute URL) to fetch the following page. apiFetch accepts both forms.
export function getProducts(url = '/products/') {
  return apiFetch(url)
}

export function getProduct(slug) {
  return apiFetch(`/products/${slug}/`)
}
