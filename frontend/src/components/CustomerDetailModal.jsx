import { useCallback, useEffect, useState } from 'react'
import { getAdminCustomer, getAdminCustomerOrders, buildAdminListUrl } from '../api/admin'
import Pagination from './Pagination'

const PAGE_SIZE = 10

function initials(name) {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('') || '?'
}

function fmtDate(value) {
  if (!value) return '—'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString()
}

function fmtDateTime(value) {
  if (!value) return '—'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString()
}

export default function CustomerDetailModal({ customerId, fallback, onClose }) {
  const [detail, setDetail] = useState(fallback || null)
  const [orders, setOrders] = useState([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('loading')

  const loadOrders = useCallback((targetPage) => {
    getAdminCustomerOrders(customerId, buildAdminListUrl(`/admin/customers/${customerId}/orders/`, { page: targetPage }))
      .then((data) => {
        setOrders(data.results ?? data)
        setCount(data.count ?? (Array.isArray(data) ? data.length : 0))
        setPage(targetPage)
      })
      .catch(() => {})
  }, [customerId])

  useEffect(() => {
    getAdminCustomer(customerId)
      .then((data) => {
        setDetail(data)
        setStatus('ready')
      })
      .catch(() => setStatus('ready'))
    loadOrders(1)
  }, [customerId, loadOrders])

  const info = detail || fallback || {}

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Customer details">
      <div className="modal modal-wide">
        <div className="modal-header">
          <h2>Customer Details</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="detail-body">
          <section className="detail-panel detail-panel--profile">
            {status === 'loading' && !info.id ? (
              <p className="status status-loading">Loading details…</p>
            ) : (
              <>
                <div className="profile-head">
                  <div className="profile-avatar">{initials(info.name || info.email)}</div>
                  <div>
                    <h3 className="profile-name">{info.name || info.email}</h3>
                    <p className="profile-email">{info.email}</p>
                  </div>
                </div>
                <dl className="detail-list">
                  <div>
                    <dt>Joined</dt>
                    <dd>{fmtDate(info.date_joined)}</dd>
                  </div>
                  <div>
                    <dt>Orders</dt>
                    <dd>{info.order_count}</dd>
                  </div>
                  <div>
                    <dt>Total Spent</dt>
                    <dd className="detail-total">${info.total_spent}</dd>
                  </div>
                  <div>
                    <dt>Phone</dt>
                    <dd>{info.phone || '—'}</dd>
                  </div>
                  <div>
                    <dt>Address</dt>
                    <dd>{[info.address_line1, info.address_line2].filter(Boolean).join(', ') || '—'}</dd>
                  </div>
                  <div>
                    <dt>City</dt>
                    <dd>{info.city || '—'}</dd>
                  </div>
                  <div>
                    <dt>Postal Code</dt>
                    <dd>{info.postal_code || '—'}</dd>
                  </div>
                  <div>
                    <dt>Country</dt>
                    <dd>{info.country || '—'}</dd>
                  </div>
                </dl>
              </>
            )}
          </section>

          <section className="detail-panel detail-panel--orders">
            <div className="detail-orders-head">
              <h3>Order History</h3>
              {count > 0 && <span className="detail-orders-count">{count} orders</span>}
            </div>
            {orders.length === 0 ? (
              <p className="status">No orders yet.</p>
            ) : (
              <>
                <ul className="detail-orders-list">
                  {orders.map((order) => (
                    <li key={order.id} className="detail-order-row">
                      <div className="detail-order-info">
                        <span className="detail-order-id">Order #{order.id}</span>
                        <span className="detail-order-date">{fmtDateTime(order.created_at)}</span>
                      </div>
                      <div className="detail-order-right">
                        <span className={`order-status order-status-${order.status}`}>{order.status}</span>
                        <span className="detail-order-total">${order.total}</span>
                      </div>
                    </li>
                  ))}
                </ul>
                <Pagination count={count} page={page} pageSize={PAGE_SIZE} onPageChange={loadOrders} />
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
