import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { createAdminProduct, getAdminProducts } from '../api/admin'
import AdminProductsPage from './AdminProductsPage'

vi.mock('../api/admin')

describe('AdminProductsPage', () => {
  it('renders products including inactive ones', async () => {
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
    expect(screen.getByRole('button', { name: 'New Product' })).toBeInTheDocument()
  })

  it('shows an empty-state message when there are no products', async () => {
    getAdminProducts.mockResolvedValue({ results: [] })

    render(
      <MemoryRouter>
        <AdminProductsPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('No products found.')).toBeInTheDocument()
  })

  it('opens the new-product modal on the same page when New Product is clicked', async () => {
    getAdminProducts.mockResolvedValue({ results: [], count: 0 })
    createAdminProduct.mockResolvedValue({})

    render(
      <MemoryRouter>
        <AdminProductsPage />
      </MemoryRouter>,
    )

    await screen.findByText('No products found.')
    fireEvent.click(screen.getByRole('button', { name: 'New Product' }))

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText('New product')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('opens the edit modal prefilled when Edit is clicked', async () => {
    getAdminProducts.mockResolvedValue({
      results: [{ id: 1, name: 'Widget', slug: 'widget', price: '9.99', stock: 5, active: true, image: null }],
      count: 1,
    })

    render(
      <MemoryRouter>
        <AdminProductsPage />
      </MemoryRouter>,
    )

    await screen.findByText('Widget')
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText('Edit product')).toBeInTheDocument()
  })
})
