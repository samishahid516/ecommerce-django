import { act, fireEvent, render, screen } from '@testing-library/react'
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
    useCart.mockReturnValue({ itemCount: 0, refresh: vi.fn() })

    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: 'Log in' })).toBeInTheDocument()
    expect(screen.queryByText('Log out')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Orders' })).not.toBeInTheDocument()
  })

  it('shows the user name, account link, and Log out when signed in', () => {
    useAuth.mockReturnValue({ user: { name: 'Sami Shahid', email: 'sami@example.com' }, logout: vi.fn() })
    useCart.mockReturnValue({ itemCount: 2, refresh: vi.fn() })

    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: 'Sami Shahid' })).toBeInTheDocument()
    expect(screen.getByText('Log out')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Log in' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Orders' })).toBeInTheDocument()
  })

  it('refreshes the cart after logging out', async () => {
    // Logging out leaves a brand new anonymous cart on the server; without a
    // refresh the header keeps showing the signed-out user's item count and
    // /cart keeps rendering their rows.
    const logout = vi.fn().mockResolvedValue(undefined)
    const refresh = vi.fn().mockResolvedValue(undefined)
    useAuth.mockReturnValue({ user: { name: 'Sami Shahid', email: 'sami@example.com' }, logout })
    useCart.mockReturnValue({ itemCount: 2, refresh })

    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>,
    )

    await act(async () => {
      fireEvent.click(screen.getByText('Log out'))
    })

    expect(logout).toHaveBeenCalled()
    expect(refresh).toHaveBeenCalled()
  })

  it('does not reject unhandled when logging out fails', async () => {
    const logout = vi.fn().mockRejectedValue(new Error('network down'))
    const refresh = vi.fn().mockResolvedValue(undefined)
    useAuth.mockReturnValue({ user: { name: 'Sami Shahid', email: 'sami@example.com' }, logout })
    useCart.mockReturnValue({ itemCount: 2, refresh })

    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>,
    )

    await act(async () => {
      fireEvent.click(screen.getByText('Log out'))
    })

    expect(logout).toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()
  })
})
