import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'

export default function Header() {
  const { itemCount, refresh } = useCart()
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  // Logging out swaps the server-side cart for a fresh anonymous one, so the
  // cart context has to be refreshed the same way LoginPage/RegisterPage do
  // it -- otherwise the signed-out user's items stay on screen for whoever
  // uses the browser next, and acting on those stale rows 404s.
  const handleLogout = () => {
    logout()
      .then(refresh)
      .then(() => navigate('/'))
      .catch(() => {})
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
          {user && (
            <Link to="/orders" className="orders-link">
              Orders
            </Link>
          )}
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
