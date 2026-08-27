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

// Mirrors CartPage: hides its content whenever status is 'loading'.
function StatusAwareConsumer() {
  const { cart, status, updateItem, removeItem } = useCart()
  if (status === 'loading') return <p>Loading cart…</p>
  return (
    <div>
      <span data-testid="status">{status}</span>
      <button onClick={() => updateItem(1, 3)}>Update</button>
      <button onClick={() => removeItem(1)}>Remove</button>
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

  it('stays ready while updateItem refreshes, so the list does not unmount', async () => {
    const loaded = {
      items: [{ id: 1, quantity: 2, product: { name: 'Widget' } }],
      total: '19.98',
    }
    let resolveRefresh
    cartApi.getCart
      .mockResolvedValueOnce(loaded)
      .mockImplementationOnce(
        () => new Promise((resolve) => {
          resolveRefresh = resolve
        }),
      )
    cartApi.updateCartItem.mockResolvedValue({ id: 1, quantity: 3 })

    render(
      <CartProvider>
        <StatusAwareConsumer />
      </CartProvider>,
    )

    await screen.findByTestId('status')

    await act(async () => {
      screen.getByText('Update').click()
    })

    // Mid-flight: the refresh has not resolved yet. The list must still be there.
    expect(screen.getByTestId('status')).toHaveTextContent('ready')
    expect(screen.getByText('Widget')).toBeInTheDocument()
    expect(screen.queryByText('Loading cart…')).not.toBeInTheDocument()

    await act(async () => {
      resolveRefresh({
        items: [{ id: 1, quantity: 3, product: { name: 'Widget' } }],
        total: '29.97',
      })
    })

    expect(screen.getByTestId('status')).toHaveTextContent('ready')
  })

  it('stays ready while removeItem refreshes', async () => {
    let resolveRefresh
    cartApi.getCart
      .mockResolvedValueOnce({
        items: [{ id: 1, quantity: 1, product: { name: 'Widget' } }],
        total: '9.99',
      })
      .mockImplementationOnce(
        () => new Promise((resolve) => {
          resolveRefresh = resolve
        }),
      )
    cartApi.removeCartItem.mockResolvedValue(null)

    render(
      <CartProvider>
        <StatusAwareConsumer />
      </CartProvider>,
    )

    await screen.findByTestId('status')

    await act(async () => {
      screen.getByText('Remove').click()
    })

    expect(screen.getByTestId('status')).toHaveTextContent('ready')
    expect(screen.queryByText('Loading cart…')).not.toBeInTheDocument()

    await act(async () => {
      resolveRefresh({ items: [], total: '0.00' })
    })
  })
})
