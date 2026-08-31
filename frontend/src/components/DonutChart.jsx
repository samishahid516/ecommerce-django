export default function DonutChart({ data, size = 160, thickness = 22 }) {
  if (!data || data.length === 0 || data.every((d) => Number(d.value) === 0)) return null

  const total = data.reduce((sum, d) => sum + Number(d.value), 0) || 1
  const radius = (size - thickness) / 2
  const circumference = 2 * Math.PI * radius
  const center = size / 2

  const segments = data.reduce((acc, slice, index) => {
    const fraction = Number(slice.value) / total
    const dashLength = fraction * circumference
    const prev = acc.length > 0 ? acc[acc.length - 1].dashOffset - acc[acc.length - 1].dashLength : 0
    const color = slice.color || `hsl(${(index * 40) % 360}, 70%, 55%)`
    acc.push({ ...slice, dashLength, dashOffset: prev, color })
    return acc
  }, [])

  return (
    <svg
      className="donut-chart"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="Donut chart"
      width={size}
      height={size}
    >
      <circle
        cx={center}
        cy={center}
        r={radius}
        fill="none"
        stroke="var(--color-border)"
        strokeWidth={thickness}
      />
      {segments.map((slice, index) => (
        <circle
          key={index}
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={slice.color}
          strokeWidth={thickness}
          strokeDasharray={`${slice.dashLength} ${circumference - slice.dashLength}`}
          strokeDashoffset={slice.dashOffset}
          strokeLinecap="butt"
          transform={`rotate(-90 ${center} ${center})`}
        >
          <title>{`${slice.label}: ${slice.value}`}</title>
        </circle>
      ))}
    </svg>
  )
}
