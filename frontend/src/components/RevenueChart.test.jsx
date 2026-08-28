import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import RevenueChart from './RevenueChart'

describe('RevenueChart', () => {
  it('renders an accessible chart when given data', () => {
    const data = [
      { date: '2026-08-01', revenue: '10.00', order_count: 1 },
      { date: '2026-08-02', revenue: '20.00', order_count: 2 },
    ]

    render(<RevenueChart data={data} />)

    expect(screen.getByRole('img', { name: /revenue over the last 14 days/i })).toBeInTheDocument()
  })

  it('renders nothing when there is no data', () => {
    const { container } = render(<RevenueChart data={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
