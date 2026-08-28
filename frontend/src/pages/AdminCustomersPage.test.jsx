import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getAdminCustomers } from '../api/admin'
import AdminCustomersPage from './AdminCustomersPage'

vi.mock('../api/admin')

describe('AdminCustomersPage', () => {
  it('renders customers from the API', async () => {
    getAdminCustomers.mockResolvedValue({
      results: [{
        id: 1, name: 'Sami Shahid', email: 'sami@example.com',
        date_joined: '2026-08-01T00:00:00Z', order_count: 3, total_spent: '59.97',
      }],
    })

    render(<AdminCustomersPage />)

    expect(await screen.findByText('sami@example.com')).toBeInTheDocument()
    expect(screen.getByText('3 orders')).toBeInTheDocument()
    expect(screen.getByText('$59.97')).toBeInTheDocument()
  })

  it('shows an empty-state message when there are no customers', async () => {
    getAdminCustomers.mockResolvedValue({ results: [] })

    render(<AdminCustomersPage />)

    expect(await screen.findByText('No customers yet.')).toBeInTheDocument()
  })
})
