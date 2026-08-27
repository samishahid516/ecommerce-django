import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import * as cartApi from '../api/cart'
import { CartProvider, useCart } from './CartContext'

vi.mock('../api/cart')

function CartConsumer() {
  const { cart, itemCount, addItem } = useCart()
  return (
    <div>
      <span data-testid="count">{itemCount}</span>
      <button onClick={() => addItem(1, 1)}>Add</button>
      <ul>
        {cart.items.map((item) => (
          <li key={item.id}>{item.product.name}</li>
        ))}
      </ul>
    </div>
  )
}

describe('CartProvider', () => {
  it('loads the cart on mount', async () => {
    cartApi.getCart.mockResolvedValue({
      items: [{ id: 1, quantity: 2, product: { name: 'Widget' } }],
      total: '19.98',
    })

    render(
      <CartProvider>
        <CartConsumer />
      </CartProvider>,
    )

    expect(await screen.findByText('Widget')).toBeInTheDocument()
    expect(screen.getByTestId('count')).toHaveTextContent('2')
  })

  it('refreshes the cart after addItem resolves', async () => {
    cartApi.getCart
      .mockResolvedValueOnce({ items: [], total: '0.00' })
      .mockResolvedValueOnce({
        items: [{ id: 1, quantity: 1, product: { name: 'Widget' } }],
        total: '9.99',
      })
    cartApi.addCartItem.mockResolvedValue({ id: 1, quantity: 1 })

    render(
      <CartProvider>
        <CartConsumer />
      </CartProvider>,
    )

    await screen.findByTestId('count')
    await act(async () => {
      screen.getByText('Add').click()
    })

    expect(await screen.findByText('Widget')).toBeInTheDocument()
  })
})
