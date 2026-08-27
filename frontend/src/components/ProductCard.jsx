import { Link } from 'react-router-dom'

export default function ProductCard({ product }) {
  return (
    <li className="product-card">
      <Link to={`/products/${product.slug}`}>
        {product.image && <img src={product.image} alt={product.name} />}
        <h3>{product.name}</h3>
        <p>${product.price}</p>
      </Link>
    </li>
  )
}
