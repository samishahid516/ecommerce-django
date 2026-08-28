import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { cancelAdminOrder, deliverOrder, getAdminOrder } from '../api/admin'

export default function AdminOrderDetailPage() {
  const { id } = useParams()
  const [order, setOrder] = useState(null)
  const [status, setStatus] = useState('loading')
  const [actionStatus, setActionStatus] = useState('idle')
  const [error, setError] = useState(null)

  useEffect(() => {
    setStatus('loading')
    getAdminOrder(id)
      .then((data) => {
        setOrder(data)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [id])

  if (status === 'loading') return <p className="status status-loading">Loading order…</p>
  if (status === 'error') return <p className="status status-error">Order not found.</p>

  const handleDeliver = () => {
    setActionStatus('working')
    setError(null)
    deliverOrder(order.id)
      .then((updated) => {
        setOrder(updated)
        setActionStatus('idle')
      })
      .catch((err) => {
        setError(err.message || "Couldn't mark this order delivered.")
        setActionStatus('idle')
      })
  }

  const handleCancel = () => {
    setActionStatus('working')
    setError(null)
    cancelAdminOrder(order.id)
      .then((updated) => {
        setOrder(updated)
        setActionStatus('idle')
      })
      .catch((err) => {
        setError(err.message || "Couldn't cancel this order.")
        setActionStatus('idle')
      })
  }

  return (
    <article className="order-detail">
      <h2>Order #{order.id}</h2>
      <p>{order.user_email}</p>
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
        <div className="admin-order-actions">
          <button className="btn btn-primary" onClick={handleDeliver} disabled={actionStatus === 'working'}>
            Mark Delivered
          </button>
          <button className="btn btn-secondary" onClick={handleCancel} disabled={actionStatus === 'working'}>
            Cancel Order
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </article>
  )
}
