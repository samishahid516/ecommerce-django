import { Link } from 'react-router-dom'

export default function AdminLayout({ children }) {
  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <Link to="/admin" className="admin-brand">
          Admin
        </Link>
        <nav className="admin-nav">
          <Link to="/admin">Dashboard</Link>
          <Link to="/admin/orders">Orders</Link>
          <Link to="/admin/products">Products</Link>
          <Link to="/admin/customers">Customers</Link>
        </nav>
      </aside>
      <main className="admin-main">{children}</main>
    </div>
  )
}
