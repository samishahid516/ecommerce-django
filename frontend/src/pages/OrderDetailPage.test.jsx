import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { cancelOrder, getOrder } from '../api/orders'
import OrderDetailPage from './OrderDetailPage'

vi.mock('../api/orders')

function renderOrderDetailPage() {
  return render(
    <MemoryRouter initialEntries={['/orders/7']}>
      <Routes>
        <Route path="/orders/:id" element={<OrderDetailPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

const pendingOrder = {
  id: 7,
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

describe('OrderDetailPage', () => {
  it('renders order items, total, and shipping address', async () => {
    getOrder.mockResolvedValue(pendingOrder)

    renderOrderDetailPage()

    expect(await screen.findByText('Widget × 2')).toBeInTheDocument()
    expect(screen.getByText('Total: $19.98')).toBeInTheDocument()
    expect(screen.getByText('123 Main St')).toBeInTheDocument()
  })

  it('shows Cancel Order only while pending, and cancels successfully', async () => {
    getOrder.mockResolvedValue(pendingOrder)
    cancelOrder.mockResolvedValue({ ...pendingOrder, status: 'cancelled' })

    renderOrderDetailPage()
    await screen.findByText('Widget × 2')

    const cancelButton = screen.getByRole('button', { name: 'Cancel Order' })
    await act(async () => {
      fireEvent.click(cancelButton)
    })

    expect(cancelOrder).toHaveBeenCalledWith(7)
    expect(screen.queryByRole('button', { name: 'Cancel Order' })).not.toBeInTheDocument()
  })

  it('does not show Cancel Order for a delivered order', async () => {
    getOrder.mockResolvedValue({ ...pendingOrder, status: 'delivered' })

    renderOrderDetailPage()
    await screen.findByText('Widget × 2')

    expect(screen.queryByRole('button', { name: 'Cancel Order' })).not.toBeInTheDocument()
  })
})
