import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getAdminOrders } from '../api/admin'

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState([])
  const [next, setNext] = useState(null)
  const [status, setStatus] = useState('loading')
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    getAdminOrders()
      .then((data) => {
        setOrders(data.results ?? data)
        setNext(data.next ?? null)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [])

  const handleLoadMore = () => {
    setLoadingMore(true)
    getAdminOrders(next)
      .then((data) => {
        setOrders((current) => [...current, ...(data.results ?? data)])
        setNext(data.next ?? null)
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false))
  }

  if (status === 'loading') return <p className="status status-loading">Loading orders…</p>
  if (status === 'error') return <p className="status status-error">Couldn't load orders. Please try again.</p>
  if (orders.length === 0) return <p className="status">No orders yet.</p>

  return (
    <>
      <ul className="order-list">
        {orders.map((order) => (
          <li key={order.id} className="order-row">
            <Link to={`/admin/orders/${order.id}`} className="admin-order-row-link">
              <span className="order-number">Order #{order.id}</span>
              <span>{order.user_email}</span>
              <span className={`order-status order-status-${order.status}`}>{order.status}</span>
              <span className="order-total">${order.total}</span>
            </Link>
          </li>
        ))}
      </ul>
      {next && (
        <button className="btn btn-secondary load-more" onClick={handleLoadMore} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Load more'}
        </button>
      )}
    </>
  )
}
