import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { getOrders } from '../api/orders'
import OrdersPage from './OrdersPage'

vi.mock('../api/orders')

describe('OrdersPage', () => {
  it('renders orders returned by the API', async () => {
    getOrders.mockResolvedValue({
      results: [{ id: 7, status: 'pending', total: '19.98' }],
    })

    render(
      <MemoryRouter>
        <OrdersPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Order #7')).toBeInTheDocument()
  })

  it('shows an empty-state message when there are no orders', async () => {
    getOrders.mockResolvedValue({ results: [] })

    render(
      <MemoryRouter>
        <OrdersPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText("You haven't placed any orders yet.")).toBeInTheDocument()
  })

  it('shows an error message when the API call fails', async () => {
    getOrders.mockRejectedValue(new Error('network error'))

    render(
      <MemoryRouter>
        <OrdersPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText(/couldn't load your orders/i)).toBeInTheDocument()
  })
})
