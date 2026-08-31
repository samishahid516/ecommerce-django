import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getAdminOrders, buildAdminListUrl } from '../api/admin'
import Pagination from '../components/Pagination'

const PAGE_SIZE = 20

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
  const [status, setStatus] = useState('loading')

  const load = (targetPage) => {
    setStatus('loading')
    getAdminOrders(buildAdminListUrl('/admin/orders/', { page: targetPage }))
      .then((data) => {
        setOrders(data.results ?? data)
        setCount(data.count ?? (Array.isArray(data) ? data.length : 0))
        setPage(targetPage)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }

  useEffect(() => {
    load(1)
  }, [])

  if (status === 'loading' && orders.length === 0) {
    return <p className="status status-loading">Loading orders…</p>
  }
  if (status === 'error') return <p className="status status-error">Couldn't load orders. Please try again.</p>
  if (orders.length === 0) return <p className="status">No orders yet.</p>

  return (
    <div className="admin-table-page">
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
                    <span className={`order-status order-status-${order.status}`}>{order.status}</span>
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
        <Pagination count={count} page={page} pageSize={PAGE_SIZE} onPageChange={load} />
      </div>
    </div>
  )
}
