import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as accountApi from '../api/account'
import * as cartApi from '../api/cart'
import { AuthProvider } from '../context/AuthContext'
import { CartProvider } from '../context/CartContext'
import LoginPage from './LoginPage'

vi.mock('../api/account')
vi.mock('../api/cart')

function renderLoginPage() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/" element={<p>Home page</p>} />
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

describe('LoginPage', () => {
  it('logs in and navigates home on success', async () => {
    accountApi.login.mockResolvedValue({ name: 'Sami Shahid', email: 'sami@example.com' })

    renderLoginPage()
    await screen.findByLabelText('Email')

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'sami@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
    })

    expect(accountApi.login).toHaveBeenCalledWith('sami@example.com', 'password123')
    expect(await screen.findByText('Home page')).toBeInTheDocument()
  })

  it('shows the backend error message on failure', async () => {
    accountApi.login.mockRejectedValue(new Error('Invalid email or password.'))

    renderLoginPage()
    await screen.findByLabelText('Email')

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'sami@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
    })

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password.')
  })
})
