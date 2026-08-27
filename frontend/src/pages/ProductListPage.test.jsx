import { act, fireEvent, render, screen } from '@testing-library/react'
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

  it('hides Load more when there is no next page', async () => {
    getProducts.mockResolvedValue({
      results: [{ id: 1, name: 'Widget', slug: 'widget', price: '9.99', image: null }],
      next: null,
    })

    render(
      <MemoryRouter>
        <ProductListPage />
      </MemoryRouter>,
    )

    await screen.findByText('Widget')
    expect(screen.queryByText('Load more')).not.toBeInTheDocument()
  })

  it('appends the next page when Load more is clicked', async () => {
    getProducts
      .mockResolvedValueOnce({
        results: [{ id: 1, name: 'Widget', slug: 'widget', price: '9.99', image: null }],
        next: 'http://localhost:8000/api/products/?page=2',
      })
      .mockResolvedValueOnce({
        results: [{ id: 2, name: 'Gadget', slug: 'gadget', price: '4.99', image: null }],
        next: null,
      })

    render(
      <MemoryRouter>
        <ProductListPage />
      </MemoryRouter>,
    )

    await screen.findByText('Widget')

    await act(async () => {
      fireEvent.click(screen.getByText('Load more'))
    })

    // The `next` URL is passed straight through — client.js strips the base URL.
    expect(getProducts).toHaveBeenLastCalledWith('http://localhost:8000/api/products/?page=2')
    // Existing products are kept, not replaced.
    expect(screen.getByText('Widget')).toBeInTheDocument()
    expect(screen.getByText('Gadget')).toBeInTheDocument()
    expect(screen.queryByText('Load more')).not.toBeInTheDocument()
  })
})
