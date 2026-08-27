import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { getProduct } from '../api/products'

export default function ProductDetailPage() {
  const { slug } = useParams()
  const [product, setProduct] = useState(null)
  const [status, setStatus] = useState('loading')

  useEffect(() => {
    setStatus('loading')
    getProduct(slug)
      .then((data) => {
        setProduct(data)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [slug])

  if (status === 'loading') return <p>Loading product…</p>
  if (status === 'error') return <p>Product not found.</p>

  return (
    <article>
      {product.image && <img src={product.image} alt={product.name} />}
      <h2>{product.name}</h2>
      <p>{product.description}</p>
      <p>${product.price}</p>
      <p>{product.stock > 0 ? `${product.stock} in stock` : 'Out of stock'}</p>
    </article>
  )
}
