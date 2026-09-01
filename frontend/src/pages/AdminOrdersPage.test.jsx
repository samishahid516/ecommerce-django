import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { getAdminOrders, buildAdminListUrl } from '../api/admin'
import AdminOrdersPage from './AdminOrdersPage'

vi.mock('../api/admin')

describe('AdminOrdersPage', () => {
  it('renders orders across all customers, including their email', async () => {
    getAdminOrders.mockResolvedValue({
      results: [{ id: 7, user_email: 'shopper@example.com', status: 'pending', total: '19.98' }],
      count: 1,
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
    getAdminOrders.mockResolvedValue({ results: [], count: 0 })

    render(
      <MemoryRouter>
        <AdminOrdersPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('No orders found.')).toBeInTheDocument()
  })

  it('shows numbered pagination and loads the next page on demand', async () => {
    buildAdminListUrl.mockImplementation((base, { page = 1 } = {}) => `${base}?page=${page}`)
    getAdminOrders
      .mockResolvedValueOnce({
        results: [{ id: 7, user_email: 'shopper@example.com', status: 'pending', total: '19.98' }],
        count: 35,
      })
      .mockResolvedValueOnce({
        results: [{ id: 8, user_email: 'other@example.com', status: 'delivered', total: '9.99' }],
        count: 35,
      })

    render(
      <MemoryRouter>
        <AdminOrdersPage />
      </MemoryRouter>,
    )

    await screen.findByText('Order #7')
    expect(screen.getByText('Showing 1–10 of 35')).toBeInTheDocument()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    })

    expect(await screen.findByText('Order #8')).toBeInTheDocument()
    expect(screen.getByText('Showing 11–20 of 35')).toBeInTheDocument()
  })
})
