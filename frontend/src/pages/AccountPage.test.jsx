import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import * as accountApi from '../api/account'
import { useAuth } from '../context/AuthContext'
import AccountPage from './AccountPage'

vi.mock('../api/account')
vi.mock('../context/AuthContext')

function renderAccountPage() {
  return render(
    <MemoryRouter initialEntries={['/account']}>
      <Routes>
        <Route path="/account" element={<AccountPage />} />
        <Route path="/login" element={<p>Login page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

const blankProfile = {
  name: 'Sami Shahid',
  email: 'sami@example.com',
  phone: '',
  address_line1: '',
  address_line2: '',
  city: '',
  postal_code: '',
  country: '',
}

describe('AccountPage', () => {
  it('redirects to /login when signed out', () => {
    useAuth.mockReturnValue({ user: null, status: 'ready' })

    renderAccountPage()

    expect(screen.getByText('Login page')).toBeInTheDocument()
  })

  it('shows the profile form when signed in', () => {
    useAuth.mockReturnValue({ user: blankProfile, status: 'ready', refreshProfile: vi.fn() })

    renderAccountPage()

    expect(screen.getByText('sami@example.com')).toBeInTheDocument()
    expect(screen.getByLabelText('Phone')).toBeInTheDocument()
  })

  it('saves changes and shows a confirmation', async () => {
    useAuth.mockReturnValue({ user: blankProfile, status: 'ready', refreshProfile: vi.fn() })
    accountApi.updateProfile.mockResolvedValue({ ...blankProfile, phone: '555-0100' })

    renderAccountPage()

    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '555-0100' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    })

    expect(accountApi.updateProfile).toHaveBeenCalled()
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
  })
})
