import { useState } from 'react'

export default function CartItemRow({ item, onUpdateQuantity, onRemove }) {
  // Local draft state so typing doesn't fire a PATCH per keystroke. The change
  // is committed on blur (or Enter), and only when it's a valid positive
  // integer that actually differs from the current quantity.
  const [draft, setDraft] = useState(String(item.quantity))

  // Resync the draft when the server confirms a new quantity. Adjusted during
  // render (React's documented prop-change pattern) rather than in an effect,
  // so the input never paints a stale value for a frame.
  const [syncedQuantity, setSyncedQuantity] = useState(item.quantity)
  if (item.quantity !== syncedQuantity) {
    setSyncedQuantity(item.quantity)
    setDraft(String(item.quantity))
  }

  const commit = () => {
    const quantity = Number(draft)
    if (!Number.isInteger(quantity) || quantity < 1) {
      setDraft(String(item.quantity))
      return
    }
    if (quantity === item.quantity) return
    onUpdateQuantity(item.id, quantity)
  }

  return (
    <li className="cart-item-row">
      <span>{item.product.name}</span>
      <input
        type="number"
        min="1"
        aria-label={`Quantity for ${item.product.name}`}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
      />
      <span>${item.line_total}</span>
      <button onClick={() => onRemove(item.id)}>Remove</button>
    </li>
  )
}
