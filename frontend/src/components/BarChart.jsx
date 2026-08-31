export default function BarChart({ data, height = 200 }) {
  if (!data || data.length === 0) return null

  const width = 600
  const padding = 24
  const values = data.map((point) => Number(point.value))
  const maxValue = Math.max(...values, 1)
  const barWidth = (width - padding * 2) / values.length
  const chartHeight = height - padding * 2

  return (
    <svg
      className="bar-chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Bar chart"
      preserveAspectRatio="none"
    >
      {values.map((value, index) => {
        const barHeight = (value / maxValue) * chartHeight
        const x = padding + index * barWidth + barWidth * 0.2
        const y = height - padding - barHeight
        return (
          <rect
            key={index}
            x={x}
            y={y}
            width={barWidth * 0.6}
            height={barHeight}
            rx="4"
            className="bar-chart-bar"
          >
            <title>{`${data[index]?.label ?? ''}: ${value}`}</title>
          </rect>
        )
      })}
    </svg>
  )
}
