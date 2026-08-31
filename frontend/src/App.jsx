import { Route, Routes } from 'react-router-dom'
import AdminLayout from './components/AdminLayout'
import Header from './components/Header'
import RequireStaff from './components/RequireStaff'
import { AuthProvider } from './context/AuthContext'
import { CartProvider } from './context/CartContext'
import AccountPage from './pages/AccountPage'
import AdminCustomersPage from './pages/AdminCustomersPage'
import AdminDashboardPage from './pages/AdminDashboardPage'
import AdminLoginPage from './pages/AdminLoginPage'
import AdminOrderDetailPage from './pages/AdminOrderDetailPage'
import AdminOrdersPage from './pages/AdminOrdersPage'
import AdminProductFormPage from './pages/AdminProductFormPage'
import AdminProductsPage from './pages/AdminProductsPage'
import CartPage from './pages/CartPage'
import CheckoutPage from './pages/CheckoutPage'
import LoginPage from './pages/LoginPage'
import OrderDetailPage from './pages/OrderDetailPage'
import OrdersPage from './pages/OrdersPage'
import ProductDetailPage from './pages/ProductDetailPage'
import ProductListPage from './pages/ProductListPage'
import RegisterPage from './pages/RegisterPage'

export default function App() {
  return (
    <AuthProvider>
      <CartProvider>
        <Routes>
          <Route path="/admin/login" element={<AdminLoginPage />} />
          <Route
            path="/admin/*"
            element={
              <RequireStaff>
                <AdminLayout>
                  <Routes>
                    <Route path="/" element={<AdminDashboardPage />} />
                    <Route path="orders" element={<AdminOrdersPage />} />
                    <Route path="orders/:id" element={<AdminOrderDetailPage />} />
                    <Route path="products" element={<AdminProductsPage />} />
                    <Route path="products/new" element={<AdminProductFormPage />} />
                    <Route path="products/:id/edit" element={<AdminProductFormPage />} />
                    <Route path="customers" element={<AdminCustomersPage />} />
                  </Routes>
                </AdminLayout>
              </RequireStaff>
            }
          />
          <Route
            path="/*"
            element={
              <div className="app-shell">
                <Header />
                <main className="app-main">
                  <Routes>
                    <Route path="/" element={<ProductListPage />} />
                    <Route path="/products/:slug" element={<ProductDetailPage />} />
                    <Route path="/cart" element={<CartPage />} />
                    <Route path="/checkout" element={<CheckoutPage />} />
                    <Route path="/orders" element={<OrdersPage />} />
                    <Route path="/orders/:id" element={<OrderDetailPage />} />
                    <Route path="/login" element={<LoginPage />} />
                    <Route path="/register" element={<RegisterPage />} />
                    <Route path="/account" element={<AccountPage />} />
                  </Routes>
                </main>
              </div>
            }
          />
        </Routes>
      </CartProvider>
    </AuthProvider>
  )
}
