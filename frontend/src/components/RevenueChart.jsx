const WIDTH = 720
const HEIGHT = 260
const PAD = { top: 20, right: 18, bottom: 32, left: 54 }
const CHART_W = WIDTH - PAD.left - PAD.right
const CHART_H = HEIGHT - PAD.top - PAD.bottom

function money(v) {
  return `$${Number(v).toLocaleString(undefined, { maximumFractionDigits: 0 })}`
}

function shortDate(iso) {
  const d = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function smoothPath(points) {
  if (points.length === 1) return ''
  let d = `M ${points[0].x} ${points[0].y}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] || points[i]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[i + 2] || p2
    const cp1x = p1.x + (p2.x - p0.x) / 6
    const cp1y = p1.y + (p2.y - p0.y) / 6
    const cp2x = p2.x - (p3.x - p1.x) / 6
    const cp2y = p2.y - (p3.y - p1.y) / 6
    d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`
  }
  return d
}

export default function RevenueChart({ data }) {
  if (!data || data.length === 0) return null

  const values = data.map((d) => Number(d.revenue))
  const maxInput = Math.max(...values, 0)
  const niceMax = Math.ceil(maxInput / 500) * 500 + 100

  const points = data.map((d, i) => ({
    x: PAD.left + (i / (data.length - 1 || 1)) * CHART_W,
    y: PAD.top + CHART_H - (Number(d.revenue) / niceMax) * CHART_H,
    value: Number(d.revenue),
    date: d.date,
  }))

  const linePath = smoothPath(points)
  const areaPath = `${linePath} L ${points[points.length - 1].x} ${PAD.top + CHART_H} L ${points[0].x} ${PAD.top + CHART_H} Z`

  const gridLines = 4
  const gridValues = Array.from({ length: gridLines + 1 }, (_, i) =>
    (niceMax / gridLines) * i,
  )

  const labelStep = Math.max(1, Math.ceil(data.length / 6))

  return (
    <svg
      className="revenue-chart"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="img"
      aria-label="Revenue over the last 14 days"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="revenue-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="revenue-stroke" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="var(--color-accent-dark)" />
          <stop offset="100%" stopColor="var(--color-primary)" />
        </linearGradient>
        <filter id="revenue-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="3" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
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

      <path d={areaPath} fill="url(#revenue-fill)" />
      <path
        d={linePath}
        fill="none"
        stroke="url(#revenue-stroke)"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        filter="url(#revenue-glow)"
      />

      {points.map((p) => (
        <g key={p.date} className="chart-point">
          <circle cx={p.x} cy={p.y} r="4" className="chart-point-dot" />
          <circle className="chart-point-ring" cx={p.x} cy={p.y} r="8" />
          <title>{`${shortDate(p.date)}: ${money(p.value)}`}</title>
        </g>
      ))}

      {points.map((p, i) =>
        i % labelStep === 0 ? (
          <text
            key={`label-${p.date}`}
            x={p.x}
            y={HEIGHT - 10}
            textAnchor="middle"
            className="chart-axis-label chart-x-label"
          >
            {shortDate(p.date)}
          </text>
        ) : null,
      )}
    </svg>
  )
}
