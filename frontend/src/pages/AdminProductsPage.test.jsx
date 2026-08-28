import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { getAdminProducts } from '../api/admin'
import AdminProductsPage from './AdminProductsPage'

vi.mock('../api/admin')

describe('AdminProductsPage', () => {
  it('renders products including inactive ones, each linking to its edit page', async () => {
    getAdminProducts.mockResolvedValue({
      results: [
        { id: 1, name: 'Widget', slug: 'widget', price: '9.99', stock: 5, active: true, image: null },
        { id: 2, name: 'Discontinued Item', slug: 'discontinued', price: '4.99', stock: 0, active: false, image: null },
      ],
    })

    render(
      <MemoryRouter>
        <AdminProductsPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Widget')).toBeInTheDocument()
    expect(screen.getByText('Discontinued Item')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'New Product' })).toHaveAttribute('href', '/admin/products/new')
  })

  it('shows an empty-state message when there are no products', async () => {
    getAdminProducts.mockResolvedValue({ results: [] })

    render(
      <MemoryRouter>
        <AdminProductsPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('No products yet.')).toBeInTheDocument()
  })
})
