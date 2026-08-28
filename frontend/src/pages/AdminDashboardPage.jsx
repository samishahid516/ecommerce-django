import { useEffect, useState } from 'react'
import { getAdminStats } from '../api/admin'
import RevenueChart from '../components/RevenueChart'

export default function AdminDashboardPage() {
  const [stats, setStats] = useState(null)
  const [status, setStatus] = useState('loading')

  useEffect(() => {
    getAdminStats()
      .then((data) => {
        setStats(data)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [])

  if (status === 'loading') return <p className="status status-loading">Loading dashboard…</p>
  if (status === 'error') {
    return <p className="status status-error">Couldn't load the dashboard. Please try again.</p>
  }

  return (
    <div className="admin-dashboard">
      <div className="admin-stat-cards">
        <div className="admin-stat-card">
          <p className="admin-stat-label">Total Sales</p>
          <p className="admin-stat-value">${stats.total_sales}</p>
        </div>
        <div className="admin-stat-card">
          <p className="admin-stat-label">Total Orders</p>
          <p className="admin-stat-value">{stats.total_orders}</p>
        </div>
        <div className="admin-stat-card">
          <p className="admin-stat-label">Total Products</p>
          <p className="admin-stat-value">{stats.total_products}</p>
        </div>
        <div className="admin-stat-card">
          <p className="admin-stat-label">Total Customers</p>
          <p className="admin-stat-value">{stats.total_customers}</p>
        </div>
      </div>
      <div className="admin-chart-card">
        <h3>Revenue (last 14 days)</h3>
        <RevenueChart data={stats.revenue_series} />
      </div>
    </div>
  )
}
