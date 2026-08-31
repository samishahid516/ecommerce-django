import { render, screen, fireEvent } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import Pagination from './Pagination'

describe('Pagination', () => {
  it('renders nothing when there is a single page', () => {
    const { container } = render(<Pagination count={5} page={1} pageSize={20} onPageChange={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the range info and page buttons', () => {
    render(<Pagination count={45} page={1} pageSize={20} onPageChange={() => {}} />)
    expect(screen.getByText('Showing 1–20 of 45')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '2' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '3' })).toBeInTheDocument()
  })

  it('disables previous on the first page and next on the last page', () => {
    render(<Pagination count={40} page={1} pageSize={20} onPageChange={() => {}} />)
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Next page' })).not.toBeDisabled()
  })

  it('calls onPageChange with the next page number', () => {
    const onPageChange = vi.fn()
    render(<Pagination count={45} page={1} pageSize={20} onPageChange={onPageChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(onPageChange).toHaveBeenCalledWith(2)
  })

  it('marks the current page as active', () => {
    render(<Pagination count={45} page={2} pageSize={20} onPageChange={() => {}} />)
    expect(screen.getByRole('button', { name: '2' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('Showing 21–40 of 45')).toBeInTheDocument()
  })
})
