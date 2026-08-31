import { useEffect, useState } from 'react'
import { getAdminCustomers } from '../api/admin'

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString()
}

export default function AdminCustomersPage() {
  const [customers, setCustomers] = useState([])
  const [next, setNext] = useState(null)
  const [status, setStatus] = useState('loading')
  const [loadingMore, setLoadingMore] = useState(false)
  const [query, setQuery] = useState('')

  useEffect(() => {
    getAdminCustomers()
      .then((data) => {
        setCustomers(data.results ?? data)
        setNext(data.next ?? null)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [])

  const handleLoadMore = () => {
    setLoadingMore(true)
    getAdminCustomers(next)
      .then((data) => {
        setCustomers((current) => [...current, ...(data.results ?? data)])
        setNext(data.next ?? null)
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false))
  }

  const normalized = (query || '').trim().toLowerCase()
  const filtered = normalized
    ? customers.filter(
        (c) =>
          (c.name || '').toLowerCase().includes(normalized) ||
          (c.email || '').toLowerCase().includes(normalized),
      )
    : customers

  if (status === 'loading') return <p className="status status-loading">Loading customers…</p>
  if (status === 'error') {
    return <p className="status status-error">Couldn't load customers. Please try again.</p>
  }
  if (customers.length === 0) return <p className="status">No customers yet.</p>

  return (
    <div className="admin-table-section">
      <div className="admin-table-toolbar">
        <input
          type="search"
          className="admin-search"
          placeholder="Search by name or email…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search customers"
        />
        <span className="admin-table-count">{filtered.length} customer{filtered.length === 1 ? '' : 's'}</span>
      </div>
      <div className="admin-table-scroll">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Email</th>
              <th>Joined</th>
              <th className="align-right">Orders</th>
              <th className="align-right">Total Spent</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((customer) => (
              <tr key={customer.id}>
                <td className="customer-name-cell">{customer.name || customer.email}</td>
                <td>{customer.email}</td>
                <td className="customer-date-cell">{formatDate(customer.date_joined)}</td>
                <td className="align-right">{customer.order_count} orders</td>
                <td className="order-total align-right">${customer.total_spent}</td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan="5" className="customer-empty">No customers match your search.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {next && (
        <button className="btn btn-secondary load-more" onClick={handleLoadMore} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Load more'}
        </button>
      )}
    </div>
  )
}
