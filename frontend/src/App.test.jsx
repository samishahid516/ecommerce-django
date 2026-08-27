import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import * as accountApi from './api/account'
import * as cartApi from './api/cart'
import App from './App'

vi.mock('./api/cart')
vi.mock('./api/account')

describe('App', () => {
  it('renders the header nav links', async () => {
    cartApi.getCart.mockResolvedValue({ items: [], total: '0.00' })
    accountApi.primeCsrfCookie.mockResolvedValue({})
    accountApi.getProfile.mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401 }))

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: 'Shop' })).toBeInTheDocument()
    expect(await screen.findByText(/Cart \(0\)/)).toBeInTheDocument()
  })
})
