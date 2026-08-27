import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import * as cartApi from './api/cart'
import App from './App'

vi.mock('./api/cart')

describe('App', () => {
  it('renders the header nav links', async () => {
    cartApi.getCart.mockResolvedValue({ items: [], total: '0.00' })

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: 'Shop' })).toBeInTheDocument()
    expect(await screen.findByText(/Cart \(0\)/)).toBeInTheDocument()
  })
})
