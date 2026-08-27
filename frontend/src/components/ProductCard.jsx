import { Link } from 'react-router-dom'
import { thumbGradient } from '../thumbColor'

export default function ProductCard({ product }) {
  return (
    <li className="product-card">
      <Link to={`/products/${product.slug}`} className="product-card-link">
        {product.image ? (
          <img className="product-thumb" src={product.image} alt={product.name} />
        ) : (
          <div className="product-thumb product-thumb-placeholder" style={thumbGradient(product.name)}>
            {product.name.charAt(0).toUpperCase()}
          </div>
        )}
        <div className="product-card-body">
          <h3 className="product-name">{product.name}</h3>
          <p className="product-price">${product.price}</p>
        </div>
      </Link>
    </li>
  )
}
