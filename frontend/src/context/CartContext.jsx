import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import * as cartApi from '../api/cart'

const CartContext = createContext(null)

export function CartProvider({ children }) {
  const [cart, setCart] = useState({ items: [], total: '0.00' })
  const [status, setStatus] = useState('loading')
  const hasLoaded = useRef(false)

  // Only the very first fetch shows the loading state. A refresh that follows a
  // mutation must leave status on 'ready', or CartPage swaps the item list for
  // "Loading cart…" and unmounts the quantity input the user is typing into.
  const refresh = useCallback(() => {
    if (!hasLoaded.current) {
      setStatus('loading')
    }
    return cartApi
      .getCart()
      .then((data) => {
        hasLoaded.current = true
        setCart(data)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const addItem = useCallback(
    (productId, quantity = 1) => cartApi.addCartItem(productId, quantity).then(refresh),
    [refresh],
  )

  const updateItem = useCallback(
    (itemId, quantity) => cartApi.updateCartItem(itemId, quantity).then(refresh),
    [refresh],
  )

  const removeItem = useCallback(
    (itemId) => cartApi.removeCartItem(itemId).then(refresh),
    [refresh],
  )

  const itemCount = cart.items.reduce((sum, item) => sum + item.quantity, 0)

  return (
    <CartContext.Provider
      value={{ cart, status, itemCount, addItem, updateItem, removeItem, refresh }}
    >
      {children}
    </CartContext.Provider>
  )
}

export function useCart() {
  const context = useContext(CartContext)
  if (!context) {
    throw new Error('useCart must be used within a CartProvider')
  }
  return context
}
