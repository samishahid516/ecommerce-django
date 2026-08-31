import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import BarChart from './BarChart'
import DonutChart from './DonutChart'

describe('BarChart', () => {
  it('renders a bar for each data point', () => {
    const { container } = render(
      <BarChart data={[{ label: 'a', value: '10' }, { label: 'b', value: '20' }]} />,
    )
    expect(container.querySelectorAll('.bar-chart-bar')).toHaveLength(2)
  })

  it('returns null for empty data', () => {
    const { container } = render(<BarChart data={[]} />)
    expect(container.firstChild).toBeNull()
  })
})

describe('DonutChart', () => {
  it('renders segments for non-zero data', () => {
    const { container } = render(
      <DonutChart data={[{ label: 'pending', value: 2 }, { label: 'delivered', value: 3 }]} />,
    )
    expect(container.querySelectorAll('circle[stroke-dasharray]')).toHaveLength(2)
  })

  it('returns null when all values are zero', () => {
    const { container } = render(<DonutChart data={[{ label: 'pending', value: 0 }]} />)
    expect(container.firstChild).toBeNull()
  })
})
