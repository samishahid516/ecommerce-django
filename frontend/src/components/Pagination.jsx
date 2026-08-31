function pageNumbers(current, total) {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1)
  }
  const pages = new Set([1, total, current - 1, current, current + 1])
  const sorted = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b)
  const result = []
  let prev = 0
  for (const p of sorted) {
    if (p - prev > 1) result.push('ellipsis')
    result.push(p)
    prev = p
  }
  return result
}

export default function Pagination({ count, page, pageSize = 20, onPageChange }) {
  const total = Math.max(1, Math.ceil(count / pageSize))
  const safePage = Math.min(Math.max(1, page), total)
  const start = count === 0 ? 0 : (safePage - 1) * pageSize + 1
  const end = Math.min(safePage * pageSize, count)

  if (total <= 1) return null

  const numbers = pageNumbers(safePage, total)

  return (
    <div className="pagination">
      <span className="pagination-info">
        Showing {start}–{end} of {count}
      </span>
      <div className="pagination-controls">
        <button
          type="button"
          className="page-btn"
          onClick={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1}
          aria-label="Previous page"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        {numbers.map((n, i) =>
          n === 'ellipsis' ? (
            <span key={`e${i}`} className="page-ellipsis" aria-hidden="true">
              …
            </span>
          ) : (
            <button
              key={n}
              type="button"
              className={`page-btn ${n === safePage ? 'active' : ''}`}
              onClick={() => onPageChange(n)}
              aria-current={n === safePage ? 'page' : undefined}
            >
              {n}
            </button>
          ),
        )}
        <button
          type="button"
          className="page-btn"
          onClick={() => onPageChange(safePage + 1)}
          disabled={safePage >= total}
          aria-label="Next page"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
      </div>
    </div>
  )
}
