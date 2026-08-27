import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import ProductCard from './ProductCard'

describe('ProductCard', () => {
  it('renders the product name, price, and a link to its detail page', () => {
    const product = { id: 1, name: 'Widget', slug: 'widget', price: '9.99', image: null }

    render(
      <MemoryRouter>
        <ProductCard product={product} />
      </MemoryRouter>,
    )

    expect(screen.getByText('Widget')).toBeInTheDocument()
    expect(screen.getByText('$9.99')).toBeInTheDocument()
    expect(screen.getByRole('link')).toHaveAttribute('href', '/products/widget')
  })
})
