import { apiFetch } from './client'

export function primeCsrfCookie() {
  return apiFetch('/account/csrf/')
}

export function getProfile() {
  return apiFetch('/account/profile/')
}

export function register(name, email, password) {
  return apiFetch('/account/register/', {
    method: 'POST',
    body: JSON.stringify({ name, email, password }),
  })
}

export function login(email, password) {
  return apiFetch('/account/login/', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
}

export function logout() {
  return apiFetch('/account/logout/', { method: 'POST' })
}

export function updateProfile(fields) {
  return apiFetch('/account/profile/', {
    method: 'PATCH',
    body: JSON.stringify(fields),
  })
}
