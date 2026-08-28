export const API_BASE_URL = 'http://localhost:8000/api'
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

function getCookie(name) {
  const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'))
  return match ? decodeURIComponent(match[2]) : null
}

// DRF returns {detail: '...'} for 404/403/405 but a field-keyed dict for 400
// validation errors, e.g. {quantity: ['Requested quantity exceeds available
// stock.']}. Surface the first field message rather than a generic status line.
function errorMessage(body, status) {
  if (typeof body?.detail === 'string') return body.detail
  const first = Object.values(body ?? {}).flat()[0]
  if (typeof first === 'string') return first
  return `Request failed with status ${status}`
}

export async function apiFetch(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase()
  const headers = { ...(options.headers || {}) }

  if (options.body !== undefined && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json'
  }
  if (UNSAFE_METHODS.has(method)) {
    headers['X-CSRFToken'] = getCookie('csrftoken')
  }

  // Accept either an API-relative path ('/products/') or a full absolute URL
  // handed back by the API itself (DRF pagination's `next`/`previous`).
  const url = path.startsWith(API_BASE_URL) ? path : `${API_BASE_URL}${path}`

  const response = await fetch(url, {
    ...options,
    method,
    headers,
    credentials: 'include',
  })

  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    const error = new Error(errorMessage(body, response.status))
    error.status = response.status
    error.body = body
    throw error
  }

  if (response.status === 204) {
    return null
  }
  return response.json()
}
