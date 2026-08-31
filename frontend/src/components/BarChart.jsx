const WIDTH = 720
const BASE_HEIGHT = 260
const PAD = { top: 20, right: 18, bottom: 32, left: 54 }
const CHART_W = WIDTH - PAD.left - PAD.right

function money(v) {
  return `$${Number(v).toLocaleString(undefined, { maximumFractionDigits: 0 })}`
}

function shortDate(iso) {
  const d = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export default function BarChart({ data, height = BASE_HEIGHT }) {
  if (!data || data.length === 0) return null

  const CHART_H = height - PAD.top - PAD.bottom

  const values = data.map((d) => Number(d.value))
  const maxInput = Math.max(...values, 0)
  const niceMax = Math.ceil(maxInput / 500) * 500 + 100

  const gridLines = 4
  const gridValues = Array.from({ length: gridLines + 1 }, (_, i) =>
    (niceMax / gridLines) * i,
  )

  const slot = CHART_W / values.length
  const barWidth = slot * 0.55
  const labelStep = Math.max(1, Math.ceil(data.length / 6))

  return (
    <svg
      className="bar-chart"
      viewBox={`0 0 ${WIDTH} ${height}`}
      role="img"
      aria-label="Bar chart of daily revenue"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="bar-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--color-primary)" />
          <stop offset="100%" stopColor="var(--color-primary-dark)" stopOpacity="0.55" />
        </linearGradient>
      </defs>

      {gridValues.map((v, i) => {
        const y = PAD.top + CHART_H - (v / niceMax) * CHART_H
        return (
          <g key={i}>
            <line
              x1={PAD.left}
              x2={WIDTH - PAD.right}
              y1={y}
              y2={y}
              className="chart-gridline"
            />
            <text x={PAD.left - 8} y={y + 4} textAnchor="end" className="chart-axis-label">
              {money(v)}
            </text>
          </g>
        )
      })}

      {values.map((value, index) => {
        const barHeight = (value / niceMax) * CHART_H
        const x = PAD.left + index * slot + (slot - barWidth) / 2
        const y = PAD.top + CHART_H - barHeight
        return (
          <g key={index}>
            <rect
              x={x}
              y={y}
              width={barWidth}
              height={barHeight}
              rx="6"
              className="bar-chart-bar"
            >
              <title>{`${shortDate(data[index]?.label ?? '')}: ${money(value)}`}</title>
            </rect>
            {index % labelStep === 0 && (
              <text
                x={x + barWidth / 2}
                y={height - 10}
                textAnchor="middle"
                className="chart-axis-label chart-x-label"
              >
                {shortDate(data[index]?.label ?? '')}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}
