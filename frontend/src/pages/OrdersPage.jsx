import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getOrders } from '../api/orders'

export default function OrdersPage() {
  const [orders, setOrders] = useState([])
  const [status, setStatus] = useState('loading')

  useEffect(() => {
    getOrders()
      .then((data) => {
        setOrders(data.results ?? data)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [])

  if (status === 'loading') return <p className="status status-loading">Loading orders…</p>
  if (status === 'error') {
    return <p className="status status-error">Couldn't load your orders. Please try again.</p>
  }
  if (orders.length === 0) return <p className="status">You haven't placed any orders yet.</p>

  return (
    <ul className="order-list">
      {orders.map((order) => (
        <li key={order.id} className="order-row">
          <Link to={`/orders/${order.id}`} className="order-row-link">
            <span className="order-number">Order #{order.id}</span>
            <span className={`order-status order-status-${order.status}`}>{order.status}</span>
            <span className="order-total">${order.total}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
