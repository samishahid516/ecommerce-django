import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as accountApi from '../api/account'
import * as cartApi from '../api/cart'
import { AuthProvider } from '../context/AuthContext'
import { CartProvider } from '../context/CartContext'
import AdminLoginPage from './AdminLoginPage'

vi.mock('../api/account')
vi.mock('../api/cart')

function renderAdminLoginPage() {
  return render(
    <MemoryRouter initialEntries={['/admin/login']}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route path="/admin/login" element={<AdminLoginPage />} />
            <Route path="/admin" element={<p>Admin dashboard</p>} />
          </Routes>
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  accountApi.primeCsrfCookie.mockResolvedValue({})
  accountApi.getProfile.mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401 }))
  cartApi.getCart.mockResolvedValue({ items: [], total: '0.00' })
})

describe('AdminLoginPage', () => {
  it('navigates to the admin dashboard for staff', async () => {
    accountApi.login.mockResolvedValue({
      name: 'Sami Shahid',
      email: 'sami@example.com',
      is_staff: true,
    })

    renderAdminLoginPage()
    await screen.findByLabelText('Email')

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'sami@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign In to Admin' }))
    })

    expect(accountApi.login).toHaveBeenCalledWith('sami@example.com', 'password123')
    expect(await screen.findByText('Admin dashboard')).toBeInTheDocument()
  })

  it('rejects a non-staff account with a message', async () => {
    accountApi.login.mockResolvedValue({
      name: 'Customer',
      email: 'customer@example.com',
      is_staff: false,
    })

    renderAdminLoginPage()
    await screen.findByLabelText('Email')

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'customer@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign In to Admin' }))
    })

    expect(await screen.findByRole('alert')).toHaveTextContent('not an administrator')
  })

  it('shows the backend error message on failure', async () => {
    accountApi.login.mockRejectedValue(new Error('Invalid email or password.'))

    renderAdminLoginPage()
    await screen.findByLabelText('Email')

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'sami@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign In to Admin' }))
    })

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password.')
  })
})
