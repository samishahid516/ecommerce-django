import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getOrders } from '../api/orders'
import { useAuth } from '../context/AuthContext'
import OrdersPage from './OrdersPage'

vi.mock('../api/orders')
vi.mock('../context/AuthContext')

const signedInUser = { name: 'Sami Shahid', email: 'sami@example.com' }

function renderOrdersPage() {
  return render(
    <MemoryRouter initialEntries={['/orders']}>
      <Routes>
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/login" element={<p>Login page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  useAuth.mockReturnValue({ user: signedInUser, status: 'ready' })
})

describe('OrdersPage', () => {
  it('renders orders returned by the API, with their date', async () => {
    getOrders.mockResolvedValue({
      results: [
        { id: 7, status: 'pending', total: '19.98', created_at: '2026-08-27T10:30:00Z' },
      ],
    })

    renderOrdersPage()

    expect(await screen.findByText('Order #7')).toBeInTheDocument()
    const expectedDate = new Date('2026-08-27T10:30:00Z').toLocaleDateString()
    expect(screen.getByText(expectedDate)).toBeInTheDocument()
  })

  it('shows an empty-state message when there are no orders', async () => {
    getOrders.mockResolvedValue({ results: [] })

    renderOrdersPage()

    expect(await screen.findByText("You haven't placed any orders yet.")).toBeInTheDocument()
  })

  it('shows an error message when the API call fails', async () => {
    getOrders.mockRejectedValue(new Error('network error'))

    renderOrdersPage()

    expect(await screen.findByText(/couldn't load your orders/i)).toBeInTheDocument()
  })

  it('redirects to /login when signed out', () => {
    useAuth.mockReturnValue({ user: null, status: 'ready' })

    renderOrdersPage()

    expect(screen.getByText('Login page')).toBeInTheDocument()
    expect(getOrders).not.toHaveBeenCalled()
  })

  it('hides Load more when there is no next page', async () => {
    getOrders.mockResolvedValue({
      results: [{ id: 7, status: 'pending', total: '19.98', created_at: '2026-08-27T10:30:00Z' }],
      next: null,
    })

    renderOrdersPage()

    await screen.findByText('Order #7')
    expect(screen.queryByText('Load more')).not.toBeInTheDocument()
  })

  it('appends the next page when Load more is clicked', async () => {
    getOrders
      .mockResolvedValueOnce({
        results: [{ id: 7, status: 'pending', total: '19.98', created_at: '2026-08-27T10:30:00Z' }],
        next: 'http://localhost:8000/api/orders/?page=2',
      })
      .mockResolvedValueOnce({
        results: [{ id: 8, status: 'delivered', total: '4.50', created_at: '2026-08-20T10:30:00Z' }],
        next: null,
      })

    renderOrdersPage()

    await screen.findByText('Order #7')

    await act(async () => {
      fireEvent.click(screen.getByText('Load more'))
    })

    // The `next` URL is passed straight through — client.js strips the base URL.
    expect(getOrders).toHaveBeenLastCalledWith('http://localhost:8000/api/orders/?page=2')
    // Existing orders are kept, not replaced.
    expect(screen.getByText('Order #7')).toBeInTheDocument()
    expect(screen.getByText('Order #8')).toBeInTheDocument()
    expect(screen.queryByText('Load more')).not.toBeInTheDocument()
  })
})
