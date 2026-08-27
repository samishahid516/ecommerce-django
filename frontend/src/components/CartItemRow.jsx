export default function CartItemRow({ item, onUpdateQuantity, onRemove }) {
  return (
    <li className="cart-item-row">
      <span>{item.product.name}</span>
      <input
        type="number"
        min="1"
        value={item.quantity}
        onChange={(event) => onUpdateQuantity(item.id, Number(event.target.value))}
      />
      <span>${item.line_total}</span>
      <button onClick={() => onRemove(item.id)}>Remove</button>
    </li>
  )
}
