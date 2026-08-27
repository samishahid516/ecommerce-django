import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { getProduct } from '../api/products'
import { useCart } from '../context/CartContext'
import { thumbGradient } from '../thumbColor'

export default function ProductDetailPage() {
  const { slug } = useParams()
  const { addItem } = useCart()
  const [product, setProduct] = useState(null)
  const [status, setStatus] = useState('loading')
  const [addStatus, setAddStatus] = useState('idle')
  const [addError, setAddError] = useState(null)

  useEffect(() => {
    setStatus('loading')
    getProduct(slug)
      .then((data) => {
        setProduct(data)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [slug])

  if (status === 'loading') return <p className="status status-loading">Loading product…</p>
  if (status === 'error') return <p className="status status-error">Product not found.</p>

  const handleAddToCart = () => {
    setAddStatus('adding')
    setAddError(null)
    addItem(product.id, 1)
      .then(() => setAddStatus('added'))
      .catch((error) => {
        setAddError(error.message || "Couldn't add to cart.")
        setAddStatus('error')
      })
  }

  const inStock = product.stock > 0

  return (
    <article className="product-detail">
      <div className="product-detail-media">
        {product.image ? (
          <img className="product-thumb" src={product.image} alt={product.name} />
        ) : (
          <div className="product-thumb product-thumb-placeholder" style={thumbGradient(product.name)}>
            {product.name.charAt(0).toUpperCase()}
          </div>
        )}
      </div>
      <div className="product-detail-info">
        <h2 className="product-detail-name">{product.name}</h2>
        <p className="product-detail-description">{product.description}</p>
        <p className="product-detail-price">${product.price}</p>
        <span className={`stock-badge ${inStock ? 'in-stock' : 'out-of-stock'}`}>
          {inStock ? `${product.stock} in stock` : 'Out of stock'}
        </span>
        <button
          className="btn btn-primary"
          onClick={handleAddToCart}
          disabled={product.stock === 0 || addStatus === 'adding'}
        >
          Add to cart
        </button>
        {addStatus === 'added' && <p className="status-success">Added to cart.</p>}
        {addStatus === 'error' && <p role="alert">{addError ?? "Couldn't add to cart."}</p>}
      </div>
    </article>
  )
}
