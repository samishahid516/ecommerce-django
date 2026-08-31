import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getAdminStats, getAdminOrders, getAdminProducts } from '../api/admin'
import AdminDashboardPage from './AdminDashboardPage'

vi.mock('../api/admin')

describe('AdminDashboardPage', () => {
  it('renders the stat cards from the API', async () => {
    getAdminStats.mockResolvedValue({
      total_sales: '199.98',
      total_orders: 5,
      total_products: 12,
      total_customers: 3,
      revenue_series: [{ date: '2026-08-28', revenue: '19.98', order_count: 1 }],
    })
    getAdminOrders.mockResolvedValue({ results: [] })
    getAdminProducts.mockResolvedValue({ results: [] })

    render(<AdminDashboardPage />)

    expect(await screen.findByText('$199.98')).toBeInTheDocument()
    expect(screen.getByText('5')).toBeInTheDocument()
    expect(screen.getByText('12')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
  })

  it('shows an error message when the API call fails', async () => {
    getAdminStats.mockRejectedValue(new Error('network error'))

    render(<AdminDashboardPage />)

    expect(await screen.findByText(/couldn't load the dashboard/i)).toBeInTheDocument()
  })
})
