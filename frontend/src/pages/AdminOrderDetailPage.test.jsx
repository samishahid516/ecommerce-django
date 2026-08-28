import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { cancelAdminOrder, deliverOrder, getAdminOrder } from '../api/admin'
import AdminOrderDetailPage from './AdminOrderDetailPage'

vi.mock('../api/admin')

function renderAdminOrderDetail() {
  return render(
    <MemoryRouter initialEntries={['/admin/orders/7']}>
      <Routes>
        <Route path="/admin/orders/:id" element={<AdminOrderDetailPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

const pendingOrder = {
  id: 7,
  user_email: 'shopper@example.com',
  status: 'pending',
  total: '19.98',
  shipping_name: 'Sami Shahid',
  address_line1: '123 Main St',
  address_line2: '',
  city: 'Lahore',
  postal_code: '54000',
  country: 'Pakistan',
  items: [{ id: 1, product_name: 'Widget', quantity: 2, line_total: '19.98' }],
}

describe('AdminOrderDetailPage', () => {
  it('renders order items, total, customer email, and shipping address', async () => {
    getAdminOrder.mockResolvedValue(pendingOrder)

    renderAdminOrderDetail()

    expect(await screen.findByText('Widget × 2')).toBeInTheDocument()
    expect(screen.getByText('shopper@example.com')).toBeInTheDocument()
    expect(screen.getByText('Total: $19.98')).toBeInTheDocument()
  })

  it('marks a pending order delivered', async () => {
    getAdminOrder.mockResolvedValue(pendingOrder)
    deliverOrder.mockResolvedValue({ ...pendingOrder, status: 'delivered' })

    renderAdminOrderDetail()
    await screen.findByText('Widget × 2')

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Mark Delivered' }))
    })

    expect(deliverOrder).toHaveBeenCalledWith(7)
    expect(screen.queryByRole('button', { name: 'Mark Delivered' })).not.toBeInTheDocument()
  })

  it('cancels a pending order', async () => {
    getAdminOrder.mockResolvedValue(pendingOrder)
    cancelAdminOrder.mockResolvedValue({ ...pendingOrder, status: 'cancelled' })

    renderAdminOrderDetail()
    await screen.findByText('Widget × 2')

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel Order' }))
    })

    expect(cancelAdminOrder).toHaveBeenCalledWith(7)
    expect(screen.queryByRole('button', { name: 'Cancel Order' })).not.toBeInTheDocument()
  })

  it('does not show action buttons for a delivered order', async () => {
    getAdminOrder.mockResolvedValue({ ...pendingOrder, status: 'delivered' })

    renderAdminOrderDetail()
    await screen.findByText('Widget × 2')

    expect(screen.queryByRole('button', { name: 'Mark Delivered' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel Order' })).not.toBeInTheDocument()
  })
})
