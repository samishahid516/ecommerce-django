import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import * as accountApi from '../api/account'
import { AuthProvider, useAuth } from './AuthContext'

vi.mock('../api/account')

function AuthConsumer() {
  const { user, status, login, logout } = useAuth()
  return (
    <div>
      <span data-testid="status">{status}</span>
      <span data-testid="user">{user ? user.name : 'anonymous'}</span>
      <button onClick={() => login('sami@example.com', 'password123')}>Login</button>
      <button onClick={() => logout()}>Logout</button>
    </div>
  )
}

describe('AuthProvider', () => {
  it('primes the CSRF cookie on mount', async () => {
    accountApi.primeCsrfCookie.mockResolvedValue({})
    accountApi.getProfile.mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401 }))

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    )

    await screen.findByText('anonymous')
    expect(accountApi.primeCsrfCookie).toHaveBeenCalled()
  })

  it('treats a 401 profile fetch as signed-out, not an error', async () => {
    accountApi.primeCsrfCookie.mockResolvedValue({})
    accountApi.getProfile.mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401 }))

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    )

    expect(await screen.findByTestId('status')).toHaveTextContent('ready')
    expect(screen.getByTestId('user')).toHaveTextContent('anonymous')
  })

  it('loads the signed-in user when the profile fetch succeeds', async () => {
    accountApi.primeCsrfCookie.mockResolvedValue({})
    accountApi.getProfile.mockResolvedValue({ name: 'Sami Shahid', email: 'sami@example.com' })

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    )

    expect(await screen.findByTestId('user')).toHaveTextContent('Sami Shahid')
  })

  it('login updates the user state', async () => {
    accountApi.primeCsrfCookie.mockResolvedValue({})
    accountApi.getProfile.mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401 }))
    accountApi.login.mockResolvedValue({ name: 'Sami Shahid', email: 'sami@example.com' })

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    )

    await screen.findByText('anonymous')
    await act(async () => {
      screen.getByText('Login').click()
    })

    expect(await screen.findByTestId('user')).toHaveTextContent('Sami Shahid')
  })

  it('logout clears the user state', async () => {
    accountApi.primeCsrfCookie.mockResolvedValue({})
    accountApi.getProfile.mockResolvedValue({ name: 'Sami Shahid', email: 'sami@example.com' })
    accountApi.logout.mockResolvedValue(null)

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    )

    await screen.findByText('Sami Shahid')
    await act(async () => {
      screen.getByText('Logout').click()
    })

    expect(await screen.findByText('anonymous')).toBeInTheDocument()
  })
})
