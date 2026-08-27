import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'
import Header from './Header'

vi.mock('../context/AuthContext')
vi.mock('../context/CartContext')

describe('Header', () => {
  it('shows a Log in link when signed out', () => {
    useAuth.mockReturnValue({ user: null, logout: vi.fn() })
    useCart.mockReturnValue({ itemCount: 0 })

    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: 'Log in' })).toBeInTheDocument()
    expect(screen.queryByText('Log out')).not.toBeInTheDocument()
  })

  it('shows the user name, account link, and Log out when signed in', () => {
    useAuth.mockReturnValue({ user: { name: 'Sami Shahid', email: 'sami@example.com' }, logout: vi.fn() })
    useCart.mockReturnValue({ itemCount: 2 })

    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: 'Sami Shahid' })).toBeInTheDocument()
    expect(screen.getByText('Log out')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Log in' })).not.toBeInTheDocument()
  })
})
