export default function RevenueChart({ data }) {
  if (data.length === 0) return null

  const width = 600
  const height = 200
  const padding = 24
  const values = data.map((point) => Number(point.revenue))
  const maxValue = Math.max(...values, 1)

  const points = data.map((point, index) => {
    const x = padding + (index / (data.length - 1 || 1)) * (width - padding * 2)
    const y = height - padding - (Number(point.revenue) / maxValue) * (height - padding * 2)
    return `${x},${y}`
  })

  return (
    <svg
      className="revenue-chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Revenue over the last 14 days"
    >
      <polyline points={points.join(' ')} fill="none" stroke="var(--color-accent)" strokeWidth="2" />
      {data.map((point, index) => {
        const [x, y] = points[index].split(',')
        return <circle key={point.date} cx={x} cy={y} r="3" fill="var(--color-accent-dark)" />
      })}
    </svg>
  )
}
