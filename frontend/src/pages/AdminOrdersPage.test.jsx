import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { getAdminOrders } from '../api/admin'
import AdminOrdersPage from './AdminOrdersPage'

vi.mock('../api/admin')

describe('AdminOrdersPage', () => {
  it('renders orders across all customers, including their email', async () => {
    getAdminOrders.mockResolvedValue({
      results: [{ id: 7, user_email: 'shopper@example.com', status: 'pending', total: '19.98' }],
    })

    render(
      <MemoryRouter>
        <AdminOrdersPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Order #7')).toBeInTheDocument()
    expect(screen.getByText('shopper@example.com')).toBeInTheDocument()
  })

  it('shows an empty-state message when there are no orders', async () => {
    getAdminOrders.mockResolvedValue({ results: [] })

    render(
      <MemoryRouter>
        <AdminOrdersPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('No orders yet.')).toBeInTheDocument()
  })

  it('appends the next page when Load more is clicked', async () => {
    getAdminOrders
      .mockResolvedValueOnce({
        results: [{ id: 7, user_email: 'shopper@example.com', status: 'pending', total: '19.98' }],
        next: 'http://localhost:8000/api/admin/orders/?page=2',
      })
      .mockResolvedValueOnce({
        results: [{ id: 8, user_email: 'other@example.com', status: 'delivered', total: '9.99' }],
        next: null,
      })

    render(
      <MemoryRouter>
        <AdminOrdersPage />
      </MemoryRouter>,
    )

    await screen.findByText('Order #7')
    await act(async () => {
      fireEvent.click(screen.getByText('Load more'))
    })

    expect(screen.getByText('Order #7')).toBeInTheDocument()
    expect(screen.getByText('Order #8')).toBeInTheDocument()
    expect(screen.queryByText('Load more')).not.toBeInTheDocument()
  })
})
