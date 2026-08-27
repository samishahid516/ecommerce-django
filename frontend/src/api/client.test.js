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
})
