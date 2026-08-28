import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getAdminProducts } from '../api/admin'

export default function AdminProductsPage() {
  const [products, setProducts] = useState([])
  const [next, setNext] = useState(null)
  const [status, setStatus] = useState('loading')
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    getAdminProducts()
      .then((data) => {
        setProducts(data.results ?? data)
        setNext(data.next ?? null)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [])

  const handleLoadMore = () => {
    setLoadingMore(true)
    getAdminProducts(next)
      .then((data) => {
        setProducts((current) => [...current, ...(data.results ?? data)])
        setNext(data.next ?? null)
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false))
  }

  if (status === 'loading') return <p className="status status-loading">Loading products…</p>
  if (status === 'error') return <p className="status status-error">Couldn't load products. Please try again.</p>

  return (
    <>
      <Link to="/admin/products/new" className="btn btn-primary admin-new-product">
        New Product
      </Link>
      {products.length === 0 ? (
        <p className="status">No products yet.</p>
      ) : (
        <ul className="admin-product-list">
          {products.map((product) => (
            <li key={product.id} className="admin-product-row">
              <Link to={`/admin/products/${product.id}/edit`} className="admin-product-row-link">
                <span>{product.name}</span>
                <span>${product.price}</span>
                <span>{product.stock} in stock</span>
                <span className={`stock-badge ${product.active ? 'in-stock' : 'out-of-stock'}`}>
                  {product.active ? 'Active' : 'Inactive'}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {next && (
        <button className="btn btn-secondary load-more" onClick={handleLoadMore} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Load more'}
        </button>
      )}
    </>
  )
}
