import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getAdminProducts, buildAdminListUrl } from '../api/admin'
import { API_BASE_URL } from '../api/client'
import Pagination from '../components/Pagination'

const PAGE_SIZE = 20

function productImageSrc(product) {
  if (!product.image) return null
  if (product.image.startsWith('http')) return product.image
  return `${API_BASE_URL}${product.image}`
}

export default function AdminProductsPage() {
  const [products, setProducts] = useState([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('loading')

  const load = (targetPage) => {
    setStatus('loading')
    getAdminProducts(buildAdminListUrl('/admin/products/', { page: targetPage }))
      .then((data) => {
        setProducts(data.results ?? data)
        setCount(data.count ?? (Array.isArray(data) ? data.length : 0))
        setPage(targetPage)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }

  useEffect(() => {
    load(1)
  }, [])

  if (status === 'loading' && products.length === 0) {
    return <p className="status status-loading">Loading products…</p>
  }
  if (status === 'error') return <p className="status status-error">Couldn't load products. Please try again.</p>

  return (
    <div className="admin-table-page">
      <div className="admin-actions-bar">
        <span className="admin-table-count">{count} products</span>
        <Link to="/admin/products/new" className="btn btn-primary admin-new-product">
          New Product
        </Link>
      </div>
      {products.length === 0 ? (
        <p className="status">No products yet.</p>
      ) : (
        <div className="admin-table-section">
          <div className="admin-table-scroll">
            <table className="admin-table admin-table-products">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Price</th>
                  <th>Stock</th>
                  <th>Status</th>
                  <th className="align-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {products.map((product) => {
                  const src = productImageSrc(product)
                  return (
                    <tr key={product.id}>
                      <td>
                        <div className="product-table-cell">
                          {src ? (
                            <img className="product-table-thumb" src={src} alt="" />
                          ) : (
                            <div className="product-table-thumb product-table-thumb--ph" aria-hidden="true">
                              {product.name.charAt(0).toUpperCase()}
                            </div>
                          )}
                          <span className="product-name-cell">{product.name}</span>
                        </div>
                      </td>
                      <td className="order-total">${product.price}</td>
                      <td className={Number(product.stock) <= 5 && Number(product.stock) > 0 ? 'stock-cell stock-low-text' : 'stock-cell'}>
                        {product.stock} in stock
                      </td>
                      <td>
                        <span className={`stock-badge ${product.active ? 'in-stock' : 'out-of-stock'}`}>
                          {product.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="align-right">
                        <Link to={`/admin/products/${product.id}/edit`} className="btn btn-secondary btn-sm">
                          Edit
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <Pagination count={count} page={page} pageSize={PAGE_SIZE} onPageChange={load} />
        </div>
      )}
    </div>
  )
}
