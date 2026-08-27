import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as accountApi from '../api/account'
import { AuthProvider } from '../context/AuthContext'
import AccountPage from './AccountPage'

// Unlike AccountPage.test.jsx, this file uses the REAL AuthProvider so it can
// check that a save propagates into the auth context rather than living only
// in the page's local form state.
vi.mock('../api/account')

const savedProfile = {
  name: 'Sami Shahid',
  email: 'sami@example.com',
  phone: '',
  address_line1: '',
  address_line2: '',
  city: '',
  postal_code: '',
  country: '',
}

function renderWithAuthProvider() {
  return render(
    <MemoryRouter initialEntries={['/account']}>
      <AuthProvider>
        <Routes>
          <Route path="/account" element={<AccountPage />} />
          <Route path="/login" element={<p>Login page</p>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  )
}

function RemountableAccountPage() {
  const [mounted, setMounted] = useState(true)
  return (
    <>
      <button type="button" onClick={() => setMounted((value) => !value)}>
        Toggle page
      </button>
      {mounted && <AccountPage />}
    </>
  )
}

describe('AccountPage inside a real AuthProvider', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    accountApi.primeCsrfCookie.mockResolvedValue({})
  })

  it('re-fetches the profile into the auth context after saving', async () => {
    // The server is the source of truth: it echoes back a normalized phone,
    // which can only reach the input via AuthContext being refreshed.
    accountApi.getProfile
      .mockResolvedValueOnce(savedProfile)
      .mockResolvedValue({ ...savedProfile, phone: '+1 555 0100' })
    accountApi.updateProfile.mockResolvedValue({ ...savedProfile, phone: '555-0100' })

    await act(async () => {
      renderWithAuthProvider()
    })

    expect(accountApi.getProfile).toHaveBeenCalledTimes(1)

    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '555-0100' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    })

    expect(accountApi.updateProfile).toHaveBeenCalled()
    // A second getProfile is the auth context picking the save up; without it
    // AuthContext.user stays stale and the change vanishes on remount.
    expect(accountApi.getProfile).toHaveBeenCalledTimes(2)
    expect(screen.getByLabelText('Phone')).toHaveValue('+1 555 0100')
    expect(screen.getByText('Saved.')).toBeInTheDocument()
  })

  it('keeps the saved data when the page is remounted under the same provider', async () => {
    // Unmounting and remounting AccountPage while AuthProvider stays mounted
    // is what navigating away from /account and back does: the page's local
    // `form` state is thrown away and re-seeded from AuthContext.user. If the
    // save never reached the context, the change silently disappears here.
    accountApi.getProfile
      .mockResolvedValueOnce(savedProfile)
      .mockResolvedValue({ ...savedProfile, phone: '555-0100' })
    accountApi.updateProfile.mockResolvedValue({ ...savedProfile, phone: '555-0100' })

    await act(async () => {
      render(
        <MemoryRouter initialEntries={['/account']}>
          <AuthProvider>
            <RemountableAccountPage />
          </AuthProvider>
        </MemoryRouter>,
      )
    })

    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '555-0100' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    })

    const toggle = screen.getByRole('button', { name: 'Toggle page' })
    await act(async () => {
      fireEvent.click(toggle)
    })
    expect(screen.queryByLabelText('Phone')).not.toBeInTheDocument()
    await act(async () => {
      fireEvent.click(toggle)
    })

    expect(screen.getByLabelText('Phone')).toHaveValue('555-0100')
  })

  it('shows an inline error instead of a blank page when the profile fails to load', async () => {
    // Not a 401 (that means "signed out" and redirects) -- a real failure.
    accountApi.getProfile.mockRejectedValue({ status: 500, message: 'Server error' })

    await act(async () => {
      renderWithAuthProvider()
    })

    expect(screen.getByText("Couldn't load your account. Please try again.")).toBeInTheDocument()
    expect(screen.queryByLabelText('Phone')).not.toBeInTheDocument()
  })

  it('redirects to /login when the profile load returns 401', async () => {
    accountApi.getProfile.mockRejectedValue({ status: 401, message: 'Unauthorized' })

    await act(async () => {
      renderWithAuthProvider()
    })

    expect(screen.getByText('Login page')).toBeInTheDocument()
  })
})
