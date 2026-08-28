import { useState } from 'react'
import { Link } from 'react-router-dom'
import CartItemRow from '../components/CartItemRow'
import { useCart } from '../context/CartContext'

export default function CartPage() {
  const { cart, status, updateItem, removeItem } = useCart()
  const [mutationError, setMutationError] = useState(null)

  // Same convention as ProductDetailPage's add-to-cart: surface the backend's
  // own message inline rather than leaving the promise rejection unhandled.
  const guard = (action) => (...args) => {
    setMutationError(null)
    return action(...args).catch((error) => {
      setMutationError(error.message || "Couldn't update your cart.")
    })
  }

  if (status === 'loading') return <p className="status status-loading">Loading cart…</p>
  if (status === 'error') return <p className="status status-error">Couldn't load your cart. Please try again.</p>
  if (cart.items.length === 0) return <p className="status">Your cart is empty.</p>

  return (
    <>
      <ul className="cart-items">
        {cart.items.map((item) => (
          <CartItemRow
            key={item.id}
            item={item}
            onUpdateQuantity={guard(updateItem)}
            onRemove={guard(removeItem)}
          />
        ))}
      </ul>
      <div className="cart-summary">
        <p className="cart-total">Total: ${cart.total}</p>
        <Link to="/checkout" className="btn btn-primary">
          Checkout
        </Link>
      </div>
      {mutationError && <p role="alert">{mutationError}</p>}
    </>
  )
}
