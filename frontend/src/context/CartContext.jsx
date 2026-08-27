import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import * as cartApi from '../api/cart'

const CartContext = createContext(null)

export function CartProvider({ children }) {
  const [cart, setCart] = useState({ items: [], total: 0 })
  const [status, setStatus] = useState('loading')

  const refresh = useCallback(() => {
    setStatus('loading')
    return cartApi
      .getCart()
      .then((data) => {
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
    <CartContext.Provider value={{ cart, status, itemCount, addItem, updateItem, removeItem }}>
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
