import { useEffect, useState } from 'react'
import { getProducts } from '../api/products'
import ProductCard from '../components/ProductCard'

export default function ProductListPage() {
  const [products, setProducts] = useState([])
  const [next, setNext] = useState(null)
  const [status, setStatus] = useState('loading')
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    getProducts()
      .then((data) => {
        setProducts(data.results ?? data)
        setNext(data.next ?? null)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [])

  const handleLoadMore = () => {
    setLoadingMore(true)
    getProducts(next)
      .then((data) => {
        setProducts((current) => [...current, ...(data.results ?? data)])
        setNext(data.next ?? null)
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false))
  }

  if (status === 'loading') return <p className="status status-loading">Loading products…</p>
  if (status === 'error') return <p className="status status-error">Couldn't load products. Please try again.</p>
  if (products.length === 0) return <p className="status">No products yet.</p>

  return (
    <>
      <ul className="product-list">
        {products.map((product) => (
          <ProductCard key={product.id} product={product} />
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
