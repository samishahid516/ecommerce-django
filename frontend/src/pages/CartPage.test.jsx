import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import * as cartApi from '../api/cart'
import { CartProvider } from '../context/CartContext'
import CartPage from './CartPage'

vi.mock('../api/cart')

const loadedCart = {
  items: [{ id: 1, quantity: 2, line_total: '19.98', product: { name: 'Widget' } }],
  total: '19.98',
}

function renderCartPage() {
  return render(
    <MemoryRouter>
      <CartProvider>
        <CartPage />
      </CartProvider>
    </MemoryRouter>,
  )
}

describe('CartPage', () => {
  it('renders the items and total', async () => {
    cartApi.getCart.mockResolvedValue(loadedCart)

    renderCartPage()

    expect(await screen.findByText('Widget')).toBeInTheDocument()
    expect(screen.getByText('Total: $19.98')).toBeInTheDocument()
  })

  it('shows the backend message when updating quantity fails', async () => {
    cartApi.getCart.mockResolvedValue(loadedCart)
    cartApi.updateCartItem.mockRejectedValue(
      new Error('Requested quantity exceeds available stock.'),
    )

    renderCartPage()
    await screen.findByText('Widget')

    const input = screen.getByRole('spinbutton')
    await act(async () => {
      fireEvent.change(input, { target: { value: '9' } })
      fireEvent.blur(input)
    })

    expect(
      await screen.findByText('Requested quantity exceeds available stock.'),
    ).toBeInTheDocument()
  })

  it('shows a message when removing an item fails', async () => {
    cartApi.getCart.mockResolvedValue(loadedCart)
    cartApi.removeCartItem.mockRejectedValue(new Error('Request failed with status 500'))

    renderCartPage()
    await screen.findByText('Widget')

    await act(async () => {
      fireEvent.click(screen.getByText('Remove'))
    })

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Request failed with status 500',
    )
  })

  it('shows a Checkout link when the cart has items', async () => {
    cartApi.getCart.mockResolvedValue(loadedCart)

    renderCartPage()
    await screen.findByText('Widget')

    expect(screen.getByRole('link', { name: 'Checkout' })).toHaveAttribute('href', '/checkout')
  })
})
