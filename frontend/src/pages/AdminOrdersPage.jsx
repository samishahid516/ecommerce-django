import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { getAdminOrders, updateAdminOrderStatus, buildAdminListUrl } from '../api/admin'
import Pagination from '../components/Pagination'

const PAGE_SIZE = 10

const STATUSES = ['pending', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded']

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString()
}

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('loading')
  const [updatingId, setUpdatingId] = useState(null)
  const [message, setMessage] = useState('')
  const searchTimer = useRef(null)

  const load = (targetPage, searchTerm) => {
    setStatus('loading')
    getAdminOrders(buildAdminListUrl('/admin/orders/', { page: targetPage, search: searchTerm }))
      .then((data) => {
        setOrders(data.results ?? data)
        setCount(data.count ?? (Array.isArray(data) ? data.length : 0))
        setPage(targetPage)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }

  useEffect(() => {
    load(1, '')
    return () => clearTimeout(searchTimer.current)
  }, [])

  const handleSearch = (value) => {
    setQuery(value)
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => load(1, value), 350)
  }

  const handleStatusChange = (order, newStatus) => {
    if (newStatus === order.status) return
    setUpdatingId(order.id)
    updateAdminOrderStatus(order.id, newStatus)
      .then((updated) => {
        setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, status: updated.status } : o)))
        setMessage(`Order #${order.id} updated to ${updated.status}`)
        setTimeout(() => setMessage(''), 3000)
      })
      .catch(() => {
        setMessage(`Failed to update Order #${order.id}`)
        setTimeout(() => setMessage(''), 3000)
      })
      .finally(() => setUpdatingId(null))
  }

  const handlePageChange = (p) => load(p, query)

  if (status === 'loading' && orders.length === 0) {
    return <p className="status status-loading">Loading orders…</p>
  }
  if (status === 'error') return <p className="status status-error">Couldn't load orders. Please try again.</p>

  return (
    <div className="admin-table-page">
      <div className="admin-page-header admin-page-header--orders">
        <h1 className="admin-page-title">Orders</h1>
        <span className="admin-page-count">{count} orders</span>
      </div>
      <div className="admin-actions-bar">
        <input
          type="search"
          className="admin-search"
          placeholder="Search by order ID, email, name, or city…"
          value={query}
          onChange={(e) => handleSearch(e.target.value)}
          aria-label="Search orders"
        />
      </div>
      {message && (
        <div className="admin-inline-message">
          <span>{message}</span>
          <button type="button" onClick={() => setMessage('')} aria-label="Dismiss">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      )}

      {orders.length === 0 ? (
        <p className="status">No orders found.</p>
      ) : (
        <div className="admin-table-section">
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th className="align-right">Total</th>
                  <th className="align-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td className="order-id">Order #{order.id}</td>
                    <td>{order.user_email}</td>
                    <td className="order-date-cell">{formatDate(order.created_at)}</td>
                    <td>
                      <select
                        className={`order-status-select order-status-${order.status}`}
                        value={order.status}
                        onChange={(e) => handleStatusChange(order, e.target.value)}
                        disabled={updatingId === order.id}
                        aria-label={`Status for Order #${order.id}`}
                      >
                        {STATUSES.map((s) => (
                          <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>
                        ))}
                      </select>
                    </td>
                    <td className="order-total align-right">${order.total}</td>
                    <td className="align-right">
                      <Link to={`/admin/orders/${order.id}`} className="btn btn-secondary btn-sm">
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination count={count} page={page} pageSize={PAGE_SIZE} onPageChange={handlePageChange} />
        </div>
      )}
    </div>
  )
}
