import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as accountApi from '../api/account'
import * as cartApi from '../api/cart'
import * as ordersApi from '../api/orders'
import { AuthProvider } from '../context/AuthContext'
import { CartProvider } from '../context/CartContext'
import CheckoutPage from './CheckoutPage'

vi.mock('../api/account')
vi.mock('../api/cart')
vi.mock('../api/orders')

function renderCheckoutPage() {
  return render(
    <MemoryRouter initialEntries={['/checkout']}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route path="/checkout" element={<CheckoutPage />} />
            <Route path="/orders/:id" element={<p>Order detail page</p>} />
          </Routes>
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>,
  )
}

const signedInUser = {
  name: 'Sami Shahid', email: 'sami@example.com', phone: '555-0100',
  address_line1: '123 Main St', address_line2: '', city: 'Lahore',
  postal_code: '54000', country: 'Pakistan',
}

const cartWithItem = {
  items: [{ id: 1, quantity: 2, line_total: '19.98', product: { name: 'Widget' } }],
  total: '19.98',
}

beforeEach(() => {
  accountApi.primeCsrfCookie.mockResolvedValue({})
  accountApi.getProfile.mockResolvedValue(signedInUser)
  cartApi.getCart.mockResolvedValue(cartWithItem)
})

describe('CheckoutPage', () => {
  it('places the order and navigates to its detail page', async () => {
    ordersApi.placeOrder.mockResolvedValue({ id: 42 })

    renderCheckoutPage()
    await screen.findByText('Widget × 2')

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Place Order' }))
    })

    expect(ordersApi.placeOrder).toHaveBeenCalled()
    expect(await screen.findByText('Order detail page')).toBeInTheDocument()
  })

  it('shows the backend error message on failure', async () => {
    ordersApi.placeOrder.mockRejectedValue(new Error('Your cart is empty.'))

    renderCheckoutPage()
    await screen.findByText('Widget × 2')

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Place Order' }))
    })

    expect(await screen.findByRole('alert')).toHaveTextContent('Your cart is empty.')
  })

  it('disables Place Order and links to /account when there is no shipping address', async () => {
    accountApi.getProfile.mockResolvedValue({ ...signedInUser, address_line1: '' })

    renderCheckoutPage()
    await screen.findByText('Widget × 2')

    expect(screen.getByRole('button', { name: 'Place Order' })).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Add one' })).toBeInTheDocument()
  })
})
