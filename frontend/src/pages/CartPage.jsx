import CartItemRow from '../components/CartItemRow'
import { useCart } from '../context/CartContext'

export default function CartPage() {
  const { cart, status, updateItem, removeItem } = useCart()

  if (status === 'loading') return <p>Loading cart…</p>
  if (status === 'error') return <p>Couldn't load your cart. Please try again.</p>
  if (cart.items.length === 0) return <p>Your cart is empty.</p>

  return (
    <>
      <ul className="cart-items">
        {cart.items.map((item) => (
          <CartItemRow key={item.id} item={item} onUpdateQuantity={updateItem} onRemove={removeItem} />
        ))}
      </ul>
      <p>Total: ${cart.total}</p>
    </>
  )
}
