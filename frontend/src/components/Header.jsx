import { Link } from 'react-router-dom'
import { useCart } from '../context/CartContext'

export default function Header() {
  const { itemCount } = useCart()
  return (
    <header className="site-header">
      <nav className="site-nav">
        <Link to="/" className="brand-link">
          Shop
        </Link>
        <Link to="/cart" className="cart-link">
          Cart ({itemCount})
        </Link>
      </nav>
    </header>
  )
}
