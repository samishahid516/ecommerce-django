import { useEffect, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { cancelOrder, getOrder } from '../api/orders'
import { useAuth } from '../context/AuthContext'

export default function OrderDetailPage() {
  const { id } = useParams()
  const { user, status: authStatus } = useAuth()
  const [order, setOrder] = useState(null)
  const [status, setStatus] = useState('loading')
  const [cancelStatus, setCancelStatus] = useState('idle')
  const [error, setError] = useState(null)

  useEffect(() => {
    // Signed-out visitors are redirected below. Fetching anyway would 401 and
    // land in the catch, telling the visitor "Order not found." -- which is
    // affirmatively wrong: the order exists, they just aren't signed in.
    if (!user) return
    setStatus('loading')
    getOrder(id)
      .then((data) => {
        setOrder(data)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [id, user])

  if (authStatus === 'loading') return <p className="status status-loading">Loading order…</p>
  if (authStatus === 'ready' && !user) return <Navigate to="/login" replace />
  if (authStatus === 'error') {
    return <p className="status status-error">Couldn't load your account. Please try again.</p>
  }
  if (status === 'loading') return <p className="status status-loading">Loading order…</p>
  if (status === 'error') return <p className="status status-error">Order not found.</p>

  const handleCancel = () => {
    setCancelStatus('cancelling')
    setError(null)
    cancelOrder(order.id)
      .then((updated) => {
        setOrder(updated)
        setCancelStatus('idle')
      })
      .catch((err) => {
        setError(err.message || "Couldn't cancel this order.")
        setCancelStatus('idle')
      })
  }

  return (
    <article className="order-detail">
      <h2>Order #{order.id}</h2>
      <p className="order-date">Placed {new Date(order.created_at).toLocaleDateString()}</p>
      <span className={`order-status order-status-${order.status}`}>{order.status}</span>

      <ul className="order-items">
        {order.items.map((item) => (
          <li key={item.id} className="order-item-row">
            <span>{item.product_name} × {item.quantity}</span>
            <span>${item.line_total}</span>
          </li>
        ))}
      </ul>
      <p className="cart-total">Total: ${order.total}</p>

      <div className="order-shipping">
        <h3>Shipping to</h3>
        <p>{order.shipping_name}</p>
        <p>{order.address_line1}{order.address_line2 ? `, ${order.address_line2}` : ''}</p>
        <p>{order.city}, {order.postal_code}</p>
        <p>{order.country}</p>
      </div>

      {order.status === 'pending' && (
        <button className="btn btn-secondary" onClick={handleCancel} disabled={cancelStatus === 'cancelling'}>
          {cancelStatus === 'cancelling' ? 'Cancelling…' : 'Cancel Order'}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </article>
  )
}
