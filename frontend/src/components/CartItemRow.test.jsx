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

  it('does not update on every keystroke, only on blur', () => {
    const onUpdateQuantity = vi.fn()
    render(<CartItemRow item={item} onUpdateQuantity={onUpdateQuantity} onRemove={vi.fn()} />)
    const input = screen.getByRole('spinbutton')

    fireEvent.change(input, { target: { value: '1' } })
    fireEvent.change(input, { target: { value: '12' } })

    expect(onUpdateQuantity).not.toHaveBeenCalled()

    fireEvent.blur(input)

    expect(onUpdateQuantity).toHaveBeenCalledTimes(1)
    expect(onUpdateQuantity).toHaveBeenCalledWith(1, 12)
  })

  it('ignores an empty value instead of patching quantity to 0', () => {
    const onUpdateQuantity = vi.fn()
    render(<CartItemRow item={item} onUpdateQuantity={onUpdateQuantity} onRemove={vi.fn()} />)
    const input = screen.getByRole('spinbutton')

    fireEvent.change(input, { target: { value: '' } })
    fireEvent.blur(input)

    expect(onUpdateQuantity).not.toHaveBeenCalled()
    expect(input).toHaveValue(2)
  })

  it('ignores a zero or negative value', () => {
    const onUpdateQuantity = vi.fn()
    render(<CartItemRow item={item} onUpdateQuantity={onUpdateQuantity} onRemove={vi.fn()} />)
    const input = screen.getByRole('spinbutton')

    fireEvent.change(input, { target: { value: '0' } })
    fireEvent.blur(input)

    expect(onUpdateQuantity).not.toHaveBeenCalled()
  })

  it('does not fire an update when the value is unchanged', () => {
    const onUpdateQuantity = vi.fn()
    render(<CartItemRow item={item} onUpdateQuantity={onUpdateQuantity} onRemove={vi.fn()} />)

    fireEvent.blur(screen.getByRole('spinbutton'))

    expect(onUpdateQuantity).not.toHaveBeenCalled()
  })
})
