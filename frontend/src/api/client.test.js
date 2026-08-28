import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiFetch } from './client'

describe('apiFetch', () => {
  beforeEach(() => {
    document.cookie = 'csrftoken=test-token'
    global.fetch = vi.fn()
  })

  afterEach(() => {
    document.cookie = 'csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 UTC'
    vi.restoreAllMocks()
  })

  it('sends the CSRF header and credentials on POST requests', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ id: 1 }),
    })

    await apiFetch('/cart/items/', {
      method: 'POST',
      body: JSON.stringify({ product_id: 1, quantity: 1 }),
    })

    const [, requestOptions] = global.fetch.mock.calls[0]
    expect(requestOptions.headers['X-CSRFToken']).toBe('test-token')
    expect(requestOptions.credentials).toBe('include')
  })

  it('does not send a CSRF header on GET requests', async () => {
    global.fetch.mockResolvedValue({ ok: true, status: 200, json: async () => [] })

    await apiFetch('/products/')

    const [, requestOptions] = global.fetch.mock.calls[0]
    expect(requestOptions.headers['X-CSRFToken']).toBeUndefined()
  })

  it('throws with the server message on a non-ok response', async () => {
    global.fetch.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ detail: 'Bad request' }),
    })

    await expect(
      apiFetch('/cart/items/', { method: 'POST', body: '{}' }),
    ).rejects.toThrow('Bad request')
  })

  it('throws with the first field message when DRF returns a field-error dict', async () => {
    global.fetch.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ quantity: ['Requested quantity exceeds available stock.'] }),
    })

    await expect(
      apiFetch('/cart/items/', { method: 'POST', body: '{}' }),
    ).rejects.toThrow('Requested quantity exceeds available stock.')
  })

  it('falls back to a status message when the body has no usable message', async () => {
    global.fetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({}),
    })

    await expect(apiFetch('/products/')).rejects.toThrow('Request failed with status 500')
  })

  it('prepends the API base URL to a relative path', async () => {
    global.fetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })

    await apiFetch('/products/')

    expect(global.fetch.mock.calls[0][0]).toBe('http://localhost:8000/api/products/')
  })

  it('uses an absolute API URL as-is instead of double-prefixing it', async () => {
    global.fetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })

    await apiFetch('http://localhost:8000/api/products/?page=2')

    expect(global.fetch.mock.calls[0][0]).toBe('http://localhost:8000/api/products/?page=2')
  })

  it('does not set a JSON Content-Type when the body is FormData', async () => {
    global.fetch.mockResolvedValue({ ok: true, status: 201, json: async () => ({ id: 1 }) })

    const formData = new FormData()
    formData.append('name', 'Widget')

    await apiFetch('/admin/products/', { method: 'POST', body: formData })

    const [, requestOptions] = global.fetch.mock.calls[0]
    expect(requestOptions.headers['Content-Type']).toBeUndefined()
    expect(requestOptions.body).toBe(formData)
  })
})
