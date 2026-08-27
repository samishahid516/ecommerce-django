import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'

export default function Header() {
  const { itemCount } = useCart()
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const handleLogout = () => {
    logout().then(() => navigate('/'))
  }

  return (
    <header className="site-header">
      <nav className="site-nav">
        <Link to="/" className="brand-link">
          Shop
        </Link>
        <div className="nav-links">
          <Link to="/cart" className="cart-link">
            Cart ({itemCount})
          </Link>
          {user ? (
            <span className="user-menu">
              <Link to="/account" className="account-link">
                {user.name}
              </Link>
              <button className="btn-link" onClick={handleLogout}>
                Log out
              </button>
            </span>
          ) : (
            <Link to="/login" className="login-link">
              Log in
            </Link>
          )}
        </div>
      </nav>
    </header>
  )
}
