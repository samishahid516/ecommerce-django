import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { placeOrder } from '../api/orders'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'

export default function CheckoutPage() {
  const { user, status: authStatus } = useAuth()
  const { cart, status: cartStatus, refresh } = useCart()
  const navigate = useNavigate()
  const [placing, setPlacing] = useState(false)
  const [error, setError] = useState(null)

  if (authStatus === 'ready' && !user) return <Navigate to="/login" replace />
  if (authStatus === 'loading' || cartStatus === 'loading') {
    return <p className="status status-loading">Loading checkout…</p>
  }
  if (authStatus === 'error') {
    return <p className="status status-error">Couldn't load your account. Please try again.</p>
  }
  // A failed cart fetch leaves CartContext holding its default empty cart, so
  // this must come before the empty-cart branch below -- otherwise a network
  // failure tells someone their basket is gone right as they try to pay.
  if (cartStatus === 'error') {
    return <p className="status status-error">Couldn't load your cart. Please try again.</p>
  }
  if (cart.items.length === 0) return <p className="status">Your cart is empty.</p>

  const hasAddress = Boolean(user?.address_line1 && user?.city && user?.postal_code && user?.country)

  const handlePlaceOrder = () => {
    setPlacing(true)
    setError(null)
    placeOrder()
      .then((order) => {
        refresh()
        navigate(`/orders/${order.id}`)
      })
      .catch((err) => {
        setError(err.message || "Couldn't place your order.")
        setPlacing(false)
      })
  }

  return (
    <div className="checkout-page">
      <h2>Checkout</h2>
      <ul className="checkout-items">
        {cart.items.map((item) => (
          <li key={item.id} className="checkout-item">
            <span>{item.product.name} × {item.quantity}</span>
            <span>${item.line_total}</span>
          </li>
        ))}
      </ul>
      <p className="cart-total">Total: ${cart.total}</p>

      <div className="checkout-address">
        <h3>Shipping to</h3>
        {hasAddress ? (
          <>
            <p>{user.name}</p>
            <p>{user.address_line1}{user.address_line2 ? `, ${user.address_line2}` : ''}</p>
            <p>{user.city}, {user.postal_code}</p>
            <p>{user.country}</p>
          </>
        ) : (
          <p>
            Your account has no shipping address yet. <Link to="/account">Add one</Link> before checking out.
          </p>
        )}
      </div>

      <button className="btn btn-primary" onClick={handlePlaceOrder} disabled={placing || !hasAddress}>
        {placing ? 'Placing order…' : 'Place Order'}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
