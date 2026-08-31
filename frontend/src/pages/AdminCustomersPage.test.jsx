import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  getAdminCustomers,
  createAdminCustomer,
  updateAdminCustomer,
  deleteAdminCustomer,
  buildAdminListUrl,
} from '../api/admin'
import AdminCustomersPage from './AdminCustomersPage'

vi.mock('../api/admin')

const customer = {
  id: 1, name: 'Sami Shahid', email: 'sami@example.com',
  date_joined: '2026-08-01T00:00:00Z', order_count: 3, total_spent: '59.97',
}

describe('AdminCustomersPage', () => {
  it('renders customers from the API', async () => {
    getAdminCustomers.mockResolvedValue({ results: [customer], count: 1 })

    render(<AdminCustomersPage />)

    expect(await screen.findByText('sami@example.com')).toBeInTheDocument()
    expect(screen.getByText('3 orders')).toBeInTheDocument()
    expect(screen.getByText('$59.97')).toBeInTheDocument()
  })

  it('shows an empty-state message when there are no customers', async () => {
    getAdminCustomers.mockResolvedValue({ results: [], count: 0 })

    render(<AdminCustomersPage />)

    expect(await screen.findByText('No customers found.')).toBeInTheDocument()
  })

  it('shows numbered pagination when there are multiple pages', async () => {
    buildAdminListUrl.mockImplementation((base, { page = 1 } = {}) => `${base}?page=${page}`)
    getAdminCustomers.mockResolvedValue({ results: [customer], count: 45 })

    render(<AdminCustomersPage />)

    expect(await screen.findByText('Showing 1–20 of 45')).toBeInTheDocument()
    const next = screen.getByRole('button', { name: 'Next page' })
    expect(next).not.toBeDisabled()
  })

  it('fetches and shows the second page when next is clicked', async () => {
    buildAdminListUrl.mockImplementation((base, { page = 1 } = {}) => `${base}?page=${page}`)
    getAdminCustomers
      .mockResolvedValueOnce({ results: [customer], count: 45 })
      .mockResolvedValueOnce({
        results: [{ id: 2, name: 'Jane Doe', email: 'jane@example.com', count: undefined, order_count: 1, total_spent: '9.99' }],
        count: 45,
      })

    render(<AdminCustomersPage />)

    await screen.findByText('sami@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))

    expect(await screen.findByText('jane@example.com')).toBeInTheDocument()
    expect(screen.getByText('Showing 21–40 of 45')).toBeInTheDocument()
  })

  it('adds a customer through the modal', async () => {
    getAdminCustomers.mockResolvedValue({ results: [], count: 0 })
    createAdminCustomer.mockResolvedValue({})

    render(<AdminCustomersPage />)

    await screen.findByText('No customers found.')
    fireEvent.click(screen.getByRole('button', { name: 'Add Customer' }))

    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'New Person' } })
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'new@example.com' } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'Secret@123' } })

    fireEvent.click(within(document.querySelector('.modal')).getByRole('button', { name: 'Add Customer' }))

    await waitFor(() => expect(createAdminCustomer).toHaveBeenCalled())
    const payload = createAdminCustomer.mock.calls[0][0]
    expect(payload.email).toBe('new@example.com')
    expect(payload.name).toBe('New Person')
  })

  it('deletes a customer after confirmation', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    getAdminCustomers
      .mockResolvedValueOnce({ results: [customer], count: 1 })
      .mockResolvedValueOnce({ results: [], count: 0 })
    deleteAdminCustomer.mockResolvedValue(null)

    render(<AdminCustomersPage />)

    await screen.findByText('sami@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(deleteAdminCustomer).toHaveBeenCalledWith(1))
  })
})
