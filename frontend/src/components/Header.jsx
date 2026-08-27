import { Link } from 'react-router-dom'
import { useCart } from '../context/CartContext'

export default function Header() {
  const { itemCount } = useCart()
  return (
    <header>
      <nav>
        <Link to="/">Shop</Link>
        <Link to="/cart">Cart ({itemCount})</Link>
      </nav>
    </header>
  )
}
