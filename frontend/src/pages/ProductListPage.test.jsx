import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { getProducts } from '../api/products'
import ProductListPage from './ProductListPage'

vi.mock('../api/products')

describe('ProductListPage', () => {
  it('renders products returned by the API', async () => {
    getProducts.mockResolvedValue({
      results: [{ id: 1, name: 'Widget', slug: 'widget', price: '9.99', image: null }],
    })

    render(
      <MemoryRouter>
        <ProductListPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Widget')).toBeInTheDocument()
  })

  it('shows an error message when the API call fails', async () => {
    getProducts.mockRejectedValue(new Error('network error'))

    render(
      <MemoryRouter>
        <ProductListPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText(/couldn't load products/i)).toBeInTheDocument()
  })
})
