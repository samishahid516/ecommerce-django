import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import CustomerDetailModal from './CustomerDetailModal'

vi.mock('../api/admin', () => ({
  getAdminCustomer: vi.fn(),
  getAdminCustomerOrders: vi.fn(),
  buildAdminListUrl: (base) => base,
}))

import { getAdminCustomer, getAdminCustomerOrders } from '../api/admin'

const detail = {
  id: 7,
  name: 'Sami Shahid',
  email: 'sami@example.com',
  date_joined: '2026-08-01T10:00:00Z',
  order_count: 2,
  total_spent: '59.97',
  phone: '555-0100',
  address_line1: '221B Baker St',
  address_line2: '',
  city: 'London',
  postal_code: 'NW1',
  country: 'UK',
}

const orders = {
  count: 2,
  results: [
    { id: 4, created_at: '2026-08-20T12:00:00Z', status: 'delivered', total: '39.98' },
    { id: 3, created_at: '2026-08-15T12:00:00Z', status: 'processing', total: '19.99' },
  ],
}

describe('CustomerDetailModal', () => {
  it('shows profile details and the customer order history', async () => {
    getAdminCustomer.mockResolvedValue(detail)
    getAdminCustomerOrders.mockResolvedValue(orders)

    render(<CustomerDetailModal customerId={7} fallback={detail} onClose={() => {}} />)

    expect(await screen.findByText('Sami Shahid')).toBeInTheDocument()
    expect(screen.getByText('sami@example.com')).toBeInTheDocument()

    expect(screen.getByText('555-0100')).toBeInTheDocument()
    expect(screen.getByText('221B Baker St')).toBeInTheDocument()
    expect(screen.getByText('London')).toBeInTheDocument()
    expect(screen.getByText('NW1')).toBeInTheDocument()
    expect(screen.getByText('UK')).toBeInTheDocument()

    expect(await screen.findByText('Order #4')).toBeInTheDocument()
    expect(screen.getByText('Order #3')).toBeInTheDocument()
    expect(screen.getByText('2 orders')).toBeInTheDocument()
  })

  it('shows a message when the customer has no orders', async () => {
    getAdminCustomer.mockResolvedValue(detail)
    getAdminCustomerOrders.mockResolvedValue({ count: 0, results: [] })

    render(<CustomerDetailModal customerId={7} fallback={detail} onClose={() => {}} />)

    expect(await screen.findByText('No orders yet.')).toBeInTheDocument()
  })

  it('calls onClose when the close button is clicked', async () => {
    getAdminCustomer.mockResolvedValue(detail)
    getAdminCustomerOrders.mockResolvedValue({ count: 0, results: [] })
    const onClose = vi.fn()

    render(<CustomerDetailModal customerId={7} fallback={detail} onClose={onClose} />)

    ;(await screen.findByRole('button', { name: 'Close' })).click()
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
