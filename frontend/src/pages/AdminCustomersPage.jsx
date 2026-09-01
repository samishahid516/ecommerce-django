import { useEffect, useRef, useState } from 'react'
import {
  getAdminCustomers,
  createAdminCustomer,
  updateAdminCustomer,
  deleteAdminCustomer,
  buildAdminListUrl,
} from '../api/admin'
import Pagination from '../components/Pagination'
import CustomerFormModal from '../components/CustomerFormModal'
import CustomerDetailModal from '../components/CustomerDetailModal'

const PAGE_SIZE = 10

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString()
}

export default function AdminCustomersPage() {
  const [customers, setCustomers] = useState([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('loading')
  const [modal, setModal] = useState(null)
  const [viewing, setViewing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [message, setMessage] = useState('')
  const searchTimer = useRef(null)

  const load = (targetPage, searchTerm) => {
    setStatus('loading')
    getAdminCustomers(buildAdminListUrl('/admin/customers/', { page: targetPage, search: searchTerm }))
      .then((data) => {
        setCustomers(data.results ?? data)
        setCount(data.count ?? (Array.isArray(data) ? data.length : 0))
        setPage(targetPage)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }

  useEffect(() => {
    load(1, '')
    return () => clearTimeout(searchTimer.current)
  }, [])

  const handleSearch = (value) => {
    setQuery(value)
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => load(1, value), 350)
  }

  const handlePageChange = (newPage) => {
    if (newPage === page) return
    load(newPage, query)
  }

  const handleAdd = async (data) => {
    await createAdminCustomer(data)
    setModal(null)
    setMessage('Customer added.')
    load(page, query)
  }

  const handleEdit = async (data) => {
    await updateAdminCustomer(modal.id, data)
    setModal(null)
    setMessage('Customer updated.')
    load(page, query)
  }

  const handleDelete = async (customer) => {
    if (!window.confirm(`Delete customer "${customer.email}"? This removes their account and orders.`)) {
      return
    }
    setDeleting(customer.id)
    try {
      await deleteAdminCustomer(customer.id)
      setMessage('Customer deleted.')
      const newCount = count - 1
      const lastPage = Math.max(1, Math.ceil(newCount / PAGE_SIZE))
      const targetPage = page > lastPage ? lastPage : page
      load(targetPage, query)
    } catch {
      setMessage('Could not delete customer.')
    } finally {
      setDeleting(null)
    }
  }

  if (status === 'loading' && customers.length === 0) {
    return <p className="status status-loading">Loading customers…</p>
  }
  if (status === 'error') {
    return <p className="status status-error">Couldn't load customers. Please try again.</p>
  }

  return (
    <div className="admin-table-page">
      <div className="admin-page-header admin-page-header--customers">
        <h1 className="admin-page-title">Customers</h1>
        <span className="admin-page-count">{count} customers</span>
      </div>
      <div className="admin-actions-bar">
        <input
          type="search"
          className="admin-search"
          placeholder="Search by name or email…"
          value={query}
          onChange={(e) => handleSearch(e.target.value)}
          aria-label="Search customers"
        />
        <button type="button" className="btn btn-primary admin-new-customer" onClick={() => setModal({})}>
          Add Customer
        </button>
      </div>
      {message && (
        <div className="admin-inline-message">
          <span>{message}</span>
          <button type="button" onClick={() => setMessage('')} aria-label="Dismiss">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      )}

      {customers.length === 0 ? (
        <p className="status">No customers found.</p>
      ) : (
        <div className="admin-table-section">
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Email</th>
                  <th>Joined</th>
                  <th className="align-right">Orders</th>
                  <th className="align-right">Total Spent</th>
                  <th className="align-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((customer) => (
                  <tr key={customer.id}>
                    <td className="customer-name-cell">{customer.name || customer.email}</td>
                    <td>{customer.email}</td>
                    <td className="customer-date-cell">{formatDate(customer.date_joined)}</td>
                    <td className="align-right">{customer.order_count} orders</td>
                    <td className="order-total align-right">${customer.total_spent}</td>
                    <td className="align-right table-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setViewing(customer)}
                      >
                        View
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setModal(customer)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDelete(customer)}
                        disabled={deleting === customer.id}
                      >
                        {deleting === customer.id ? 'Deleting…' : 'Delete'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination count={count} page={page} pageSize={PAGE_SIZE} onPageChange={handlePageChange} />
        </div>
      )}

      {viewing && (
        <CustomerDetailModal customerId={viewing.id} fallback={viewing} onClose={() => setViewing(null)} />
      )}
      {modal && (
        <CustomerFormModal
          customer={modal.id ? modal : null}
          onClose={() => setModal(null)}
          onSubmit={modal.id ? handleEdit : handleAdd}
        />
      )}
    </div>
  )
}
