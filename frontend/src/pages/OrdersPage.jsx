import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { getOrders } from '../api/orders'
import { useAuth } from '../context/AuthContext'

export default function OrdersPage() {
  const { user, status: authStatus } = useAuth()
  const [orders, setOrders] = useState([])
  const [next, setNext] = useState(null)
  const [status, setStatus] = useState('loading')
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    // Signed-out visitors are redirected below; asking the API first would
    // just turn a 401 into a misleading "couldn't load your orders".
    if (!user) return
    getOrders()
      .then((data) => {
        setOrders(data.results ?? data)
        setNext(data.next ?? null)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [user])

  const handleLoadMore = () => {
    setLoadingMore(true)
    getOrders(next)
      .then((data) => {
        setOrders((current) => [...current, ...(data.results ?? data)])
        setNext(data.next ?? null)
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false))
  }

  if (authStatus === 'loading') return <p className="status status-loading">Loading orders…</p>
  if (authStatus === 'ready' && !user) return <Navigate to="/login" replace />
  if (authStatus === 'error') {
    return <p className="status status-error">Couldn't load your account. Please try again.</p>
  }
  if (status === 'loading') return <p className="status status-loading">Loading orders…</p>
  if (status === 'error') {
    return <p className="status status-error">Couldn't load your orders. Please try again.</p>
  }
  if (orders.length === 0) return <p className="status">You haven't placed any orders yet.</p>

  return (
    <>
      <ul className="order-list">
        {orders.map((order) => (
          <li key={order.id} className="order-row">
            <Link to={`/orders/${order.id}`} className="order-row-link">
              <span className="order-number">Order #{order.id}</span>
              <span className="order-date">{new Date(order.created_at).toLocaleDateString()}</span>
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
