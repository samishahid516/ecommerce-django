import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import AdminLayout from './AdminLayout'
import { AuthProvider } from '../context/AuthContext'
import * as accountApi from '../api/account'

vi.mock('../api/account')

describe('AdminLayout', () => {
  beforeAll(() => {
    vi.mocked(accountApi.primeCsrfCookie).mockResolvedValue({})
    vi.mocked(accountApi.getProfile).mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401 }))
  })

  it('renders the sidebar nav and its children', () => {
    render(
      <MemoryRouter>
        <AuthProvider>
          <AdminLayout>
            <p>Page content</p>
          </AdminLayout>
        </AuthProvider>
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: 'Dashboard' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Orders' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Products' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Customers' })).toBeInTheDocument()
    expect(screen.getByText('Page content')).toBeInTheDocument()
  })
})
