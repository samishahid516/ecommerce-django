import { useEffect, useMemo, useRef, useState } from 'react'
import { getAdminStats, getAdminOrders, getAdminProducts } from '../api/admin'
import RevenueChart from '../components/RevenueChart'
import BarChart from '../components/BarChart'
import DonutChart from '../components/DonutChart'
import {
  exportOrders,
  exportCustomers,
  exportProducts,
  exportSalesSummary,
  exportOrdersExcel,
  exportCustomersExcel,
} from '../utils/exportReport'

const STATUS_COLORS = {
  pending: '#8b5cf6',
  processing: '#f59e0b',
  shipped: '#3b82f6',
  delivered: '#16a34a',
  cancelled: '#dc2626',
  refunded: '#6b7280',
}

function formatCents(value) {
  const num = Number(value)
  if (Number.isNaN(num)) return '$0.00'
  return `$${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function fmt(value) {
  return value ? `$${Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '$0.00'
}

function formatDateTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString()
}

export default function AdminDashboardPage() {
  const [stats, setStats] = useState(null)
  const [recentOrders, setRecentOrders] = useState([])
  const [allOrders, setAllOrders] = useState([])
  const [products, setProducts] = useState([])
  const [status, setStatus] = useState('loading')
  const [exportOpen, setExportOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportMsg, setExportMsg] = useState('')
  const exportMenuRef = useRef(null)

  useEffect(() => {
    const onDocClick = (e) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target)) {
        setExportOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [])

  const handleExport = async (kind) => {
    setExportOpen(false)
    setExporting(true)
    setExportMsg('')
    try {
      let count = 0
      if (kind === 'orders') count = await exportOrders()
      else if (kind === 'customers') count = await exportCustomers()
      else if (kind === 'products') count = await exportProducts()
      else if (kind === 'sales') count = await exportSalesSummary(stats)
      else if (kind === 'orders-excel') count = await exportOrdersExcel()
      else if (kind === 'customers-excel') count = await exportCustomersExcel()
      setExportMsg(`Exported ${count} rows.`)
    } catch (err) {
      setExportMsg(err?.message || 'Export failed.')
    } finally {
      setExporting(false)
    }
  }

  useEffect(() => {
    const fetchDashboardData = async () => {
      try {
        const [statsData, ordersData, productsData] = await Promise.all([
          getAdminStats(),
          getAdminOrders(),
          getAdminProducts(),
        ])

        const orders = Array.isArray(ordersData) ? ordersData : (ordersData?.results || [])
        const productsList = Array.isArray(productsData)
          ? productsData
          : (productsData?.results || [])

        setStats(statsData)
        setRecentOrders(orders)
        setAllOrders(orders)
        setProducts(productsList)
        setStatus('ready')
      } catch {
        setStatus('error')
      }
    }

    fetchDashboardData()
  }, [])

  const statusDistribution = useMemo(() => {
    const counts = {}
    allOrders.forEach((o) => {
      const key = o.status || 'pending'
      counts[key] = (counts[key] || 0) + 1
    })
    return Object.entries(counts).map(([status, value]) => ({
      label: status,
      value,
      color: STATUS_COLORS[status] || '#8b5cf6',
    }))
  }, [allOrders])

  const revenueByDay = useMemo(() => {
    if (!stats?.revenue_series) return []
    return stats.revenue_series.map((d) => ({ label: d.date, value: Number(d.revenue) }))
  }, [stats])

  const lowStockCount = useMemo(
    () => products.filter((p) => Number(p.stock) <= 5).length,
    [products],
  )
  const outOfStockCount = useMemo(
    () => products.filter((p) => Number(p.stock) <= 0).length,
    [products],
  )

  if (status === 'loading') {
    return (
      <div className="admin-dashboard">
        <div className="skeleton-grid">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="skeleton-card">
              <div className="skeleton skeleton-label"></div>
              <div className="skeleton skeleton-value"></div>
            </div>
          ))}
          <div className="skeleton-chart"></div>
        </div>
      </div>
    )
  }

  if (status === 'error') {
    return <p className="status status-error">Couldn't load the dashboard. Please try again.</p>
  }

  const statCards = [
    {
      key: 'total_sales',
      label: 'Total Sales',
      value: fmt(stats?.total_sales),
      icon: 'sales',
      trend: '+12.5%',
      trendUp: true,
    },
    {
      key: 'total_orders',
      label: 'Total Orders',
      value: Number(stats?.total_orders || 0).toLocaleString(),
      icon: 'orders',
      trend: '+8.2%',
      trendUp: true,
    },
    {
      key: 'total_products',
      label: 'Total Products',
      value: Number(stats?.total_products || 0).toLocaleString(),
      icon: 'products',
      trend: '+3',
      trendUp: true,
    },
    {
      key: 'total_customers',
      label: 'Total Customers',
      value: Number(stats?.total_customers || 0).toLocaleString(),
      icon: 'customers',
      trend: '+15%',
      trendUp: true,
    },
  ]

  const recentActivity = recentOrders.slice(0, 4).map((order) => ({
    id: `order-${order.id}`,
    type: 'order',
    title: `Order #${order.id}`,
    description: `${order.user_email || 'Customer'} - ${fmt(order.total)}`,
    time: formatDateTime(order.created_at),
    status: order.status,
  }))

  const recentRevenue = stats?.revenue_series || []

  return (
    <div className="admin-dashboard">
      <header className="dashboard-header">
        <div>
          <h1 className="dashboard-title">Dashboard</h1>
          <p className="dashboard-subtitle">Welcome back! Here's what's happening with your store.</p>
        </div>
        <div className="dashboard-actions">
          <div className="export-menu" ref={exportMenuRef}>
            <button
              className="btn btn-secondary"
              type="button"
              aria-haspopup="true"
              aria-expanded={exportOpen}
              onClick={() => setExportOpen((v) => !v)}
              disabled={exporting}
            >
              {exporting ? 'Exporting...' : 'Export Report'}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="export-caret" aria-hidden="true">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
            {exportOpen && (
              <div className="export-menu-list" role="menu">
                <p className="export-menu-title">Download report as</p>
                <button type="button" role="menuitem" onClick={() => handleExport('orders')}>
                  <span className="export-item-name">Orders</span>
                  <span className="export-item-format">CSV</span>
                </button>
                <button type="button" role="menuitem" onClick={() => handleExport('customers')}>
                  <span className="export-item-name">Customers</span>
                  <span className="export-item-format">CSV</span>
                </button>
                <button type="button" role="menuitem" onClick={() => handleExport('products')}>
                  <span className="export-item-name">Products</span>
                  <span className="export-item-format">CSV</span>
                </button>
                <button type="button" role="menuitem" onClick={() => handleExport('sales')}>
                  <span className="export-item-name">Sales Summary</span>
                  <span className="export-item-format">CSV</span>
                </button>
                <div className="export-divider"></div>
                <p className="export-menu-title">Excel sheets</p>
                <button type="button" role="menuitem" onClick={() => handleExport('orders-excel')}>
                  <span className="export-item-name">Orders Sheet</span>
                  <span className="export-item-format excel">XLS</span>
                </button>
                <button type="button" role="menuitem" onClick={() => handleExport('customers-excel')}>
                  <span className="export-item-name">Customers Sheet</span>
                  <span className="export-item-format excel">XLS</span>
                </button>
              </div>
            )}
          </div>
          <button className="btn btn-primary" type="button" onClick={() => window.location.reload()}>
            Refresh Data
          </button>
        </div>
        {exportMsg && <p className="export-toast">{exportMsg}</p>}
      </header>

      <section className="admin-stat-cards" aria-label="Key metrics">
        {statCards.map((stat, index) => (
          <article
            key={stat.key}
            className="admin-stat-card"
            style={{ animationDelay: `${index * 0.1}s` }}
          >
            <div className={`stat-icon stat-icon--${stat.icon}`}>{getStatIcon(stat.icon)}</div>
            <div className="stat-content">
              <p className="admin-stat-label">{stat.label}</p>
              <p className="admin-stat-value">{stat.value}</p>
              <p className={`stat-trend ${stat.trendUp ? 'trend-up' : 'trend-down'}`}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                  {stat.trendUp ? (
                    <polyline points="18 15 12 9 6 15" />
                  ) : (
                    <polyline points="6 9 12 15 18 9" />
                  )}
                </svg>
                {stat.trend} vs last month
              </p>
            </div>
          </article>
        ))}
      </section>

      <div className="dashboard-grid">
        <section className="admin-chart-card revenue-section">
          <div className="chart-header">
            <h3>Revenue Overview</h3>
            <div className="chart-period">
              <button className="period-btn active" type="button">14D</button>
              <button className="period-btn" type="button">30D</button>
              <button className="period-btn" type="button">90D</button>
              <button className="period-btn" type="button">1Y</button>
            </div>
          </div>
          <div className="chart-wrapper chart-wrapper--line">
            <RevenueChart data={recentRevenue} />
          </div>
          <div className="chart-summary">
            <div className="summary-item">
              <span className="summary-label">Avg Daily Revenue</span>
              <span className="summary-value">{formatCents((Number(stats?.total_sales || 0) / 30).toFixed(2))}</span>
            </div>
            <div className="summary-item">
              <span className="summary-label">Best Day</span>
              <span className="summary-value">{formatCents(Math.max(...(recentRevenue.map((d) => Number(d.revenue)) || [0])))}</span>
            </div>
            <div className="summary-item">
              <span className="summary-label">Avg Order Value</span>
              <span className="summary-value">{formatCents((Number(stats?.total_sales || 0) / (Number(stats?.total_orders) || 1)).toFixed(2))}</span>
            </div>
          </div>
        </section>

        <section className="admin-chart-card status-section">
          <div className="chart-header">
            <h3>Order Status</h3>
          </div>
          <div className="donut-wrap">
            <div className="donut">
              <DonutChart data={statusDistribution} />
              <div className="donut-center">
                <span className="donut-total">{allOrders.length}</span>
                <span className="donut-label">Orders</span>
              </div>
            </div>
            <ul className="donut-legend">
              {statusDistribution.map((slice) => (
                <li key={slice.label}>
                  <span className="legend-dot" style={{ background: slice.color }}></span>
                  <span className="legend-label">{slice.label}</span>
                  <span className="legend-value">{slice.value}</span>
                </li>
              ))}
              {statusDistribution.length === 0 && <li className="activity-empty">No orders yet</li>}
            </ul>
          </div>
        </section>
      </div>

      <div className="dashboard-grid">
        <section className="admin-chart-card bar-section">
          <div className="chart-header">
            <h3>Daily Revenue</h3>
          </div>
          <div className="chart-wrapper chart-wrapper--bar">
            <BarChart data={revenueByDay} />
          </div>
        </section>

        <section className="admin-chart-card activity-section">
          <div className="chart-header">
            <h3>Recent Orders</h3>
            <a href="/admin/orders" className="view-all">View All</a>
          </div>
          <ul className="activity-list" role="list">
            {recentActivity.map((item) => (
              <li key={item.id} className="activity-item">
                <div className="activity-icon activity-icon--order" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M16 11V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4"/></svg>
                </div>
                <div className="activity-content">
                  <p className="activity-title">{item.title}</p>
                  <p className="activity-description">{item.description}</p>
                </div>
                <div className="activity-meta">
                  <span className={`status-badge status-${item.status}`}>{item.status}</span>
                  <time className="activity-time" dateTime={item.time}>{item.time}</time>
                </div>
              </li>
            ))}
            {recentActivity.length === 0 && (
              <li className="activity-empty">No recent activity</li>
            )}
          </ul>
        </section>
      </div>

      <div className="quick-stats-grid">
        <div className="quick-stat">
          <div className="quick-stat-icon quick-stat-icon--conversion">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
          </div>
          <div>
            <p className="quick-stat-value">3.2%</p>
            <p className="quick-stat-label">Conversion Rate</p>
          </div>
        </div>
        <div className="quick-stat">
          <div className="quick-stat-icon quick-stat-icon--aov">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>
          </div>
          <div>
            <p className="quick-stat-value">{formatCents((Number(stats?.total_sales || 0) / (Number(stats?.total_orders) || 1)).toFixed(2))}</p>
            <p className="quick-stat-label">Avg Order Value</p>
          </div>
        </div>
        <div className="quick-stat">
          <div className="quick-stat-icon quick-stat-icon--retention">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
          </div>
          <div>
            <p className="quick-stat-value">{lowStockCount}</p>
            <p className="quick-stat-label">Low Stock Items</p>
          </div>
        </div>
        <div className="quick-stat">
          <div className="quick-stat-icon quick-stat-icon--pending">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 17h8"/><path d="M12 17v4"/></svg>
          </div>
          <div>
            <p className="quick-stat-value">{outOfStockCount}</p>
            <p className="quick-stat-label">Out of Stock</p>
          </div>
        </div>
      </div>
    </div>
  )
}

function getStatIcon(type) {
  const icons = {
    sales: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>
      </svg>
    ),
    orders: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>
      </svg>
    ),
    products: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 17h8"/><path d="M12 17v4"/>
      </svg>
    ),
    customers: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
      </svg>
    ),
  }
  return icons[type] || icons.sales
}
