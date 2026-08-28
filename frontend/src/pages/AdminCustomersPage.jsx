import { useEffect, useState } from 'react'
import { getAdminCustomers } from '../api/admin'

export default function AdminCustomersPage() {
  const [customers, setCustomers] = useState([])
  const [next, setNext] = useState(null)
  const [status, setStatus] = useState('loading')
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    getAdminCustomers()
      .then((data) => {
        setCustomers(data.results ?? data)
        setNext(data.next ?? null)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [])

  const handleLoadMore = () => {
    setLoadingMore(true)
    getAdminCustomers(next)
      .then((data) => {
        setCustomers((current) => [...current, ...(data.results ?? data)])
        setNext(data.next ?? null)
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false))
  }

  if (status === 'loading') return <p className="status status-loading">Loading customers…</p>
  if (status === 'error') {
    return <p className="status status-error">Couldn't load customers. Please try again.</p>
  }
  if (customers.length === 0) return <p className="status">No customers yet.</p>

  return (
    <>
      <ul className="admin-customer-list">
        {customers.map((customer) => (
          <li key={customer.id} className="admin-customer-row">
            <span>{customer.name || customer.email}</span>
            <span>{customer.email}</span>
            <span>{new Date(customer.date_joined).toLocaleDateString()}</span>
            <span>{customer.order_count} orders</span>
            <span>${customer.total_spent}</span>
          </li>
        ))}
      </ul>
      {next && (
        <button className="btn btn-secondary load-more" onClick={handleLoadMore} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Load more'}
        </button>
      )}
    </>
  )
}
