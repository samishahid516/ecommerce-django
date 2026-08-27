import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import CartItemRow from './CartItemRow'

describe('CartItemRow', () => {
  const item = { id: 1, quantity: 2, line_total: '19.98', product: { name: 'Widget' } }

  it('renders product name, quantity, and line total', () => {
    render(<CartItemRow item={item} onUpdateQuantity={vi.fn()} onRemove={vi.fn()} />)

    expect(screen.getByText('Widget')).toBeInTheDocument()
    expect(screen.getByDisplayValue('2')).toBeInTheDocument()
    expect(screen.getByText('$19.98')).toBeInTheDocument()
  })

  it('calls onRemove with the item id when Remove is clicked', () => {
    const onRemove = vi.fn()
    render(<CartItemRow item={item} onUpdateQuantity={vi.fn()} onRemove={onRemove} />)

    fireEvent.click(screen.getByText('Remove'))

    expect(onRemove).toHaveBeenCalledWith(1)
  })
})
