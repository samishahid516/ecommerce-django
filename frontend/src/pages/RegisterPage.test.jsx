import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as accountApi from '../api/account'
import * as cartApi from '../api/cart'
import { AuthProvider } from '../context/AuthContext'
import { CartProvider } from '../context/CartContext'
import RegisterPage from './RegisterPage'

vi.mock('../api/account')
vi.mock('../api/cart')

function renderRegisterPage() {
  return render(
    <MemoryRouter initialEntries={['/register']}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route path="/register" element={<RegisterPage />} />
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

describe('RegisterPage', () => {
  it('registers and navigates home on success', async () => {
    accountApi.register.mockResolvedValue({ name: 'Sami Shahid', email: 'sami@example.com' })

    renderRegisterPage()
    await screen.findByLabelText('Name')

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Sami Shahid' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'sami@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    })

    expect(accountApi.register).toHaveBeenCalledWith('Sami Shahid', 'sami@example.com', 'password123')
    expect(await screen.findByText('Home page')).toBeInTheDocument()
  })

  it('shows the backend error message on failure', async () => {
    accountApi.register.mockRejectedValue(new Error('An account with this email already exists.'))

    renderRegisterPage()
    await screen.findByLabelText('Name')

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Sami Shahid' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'sami@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    })

    expect(await screen.findByRole('alert')).toHaveTextContent('An account with this email already exists.')
  })
})
