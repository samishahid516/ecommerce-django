# Orders & Checkout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the existing cart into a real order: checkout (Cash on Delivery only), order history, order detail, and cancel-while-pending — building on the browse+cart slice and the user-accounts slice.

**Architecture:** A new `orders` app. Checkout requires authentication (the existing account system makes this the simplest path). `POST /api/orders/` validates the caller's cart and account address, then atomically creates an `Order` + one `OrderItem` per cart item — snapshotting product name/price into the `OrderItem` and the account's shipping address into the `Order`, so a later price change, product edit, or profile edit never rewrites a past order. Stock is decremented at checkout and restored on cancel. `Order.status` is a plain three-value `CharField` (`pending`/`cancelled`/`delivered`) — no state-machine library, matching the project's existing minimal style.

**Tech Stack:** Same as prior slices — Django 6.0.7 / DRF 3.18.0 backend, React (Vite/JS) frontend, Vitest + React Testing Library.

**Spec:** `docs/superpowers/specs/2026-08-27-orders-checkout-design.md`

## Global Constraints

- Cash on Delivery only — no payment gateway integration this slice.
- Checkout requires authentication. Backend: `IsAuthenticated` on all order endpoints. Frontend: `CheckoutPage` redirects to `/login` if signed out (same `<Navigate>` pattern `AccountPage` already uses).
- `OrderItem.product` uses `on_delete=models.PROTECT` — deleting a product that has existing orders must be a deliberate, visible decision (a `ProtectedError`), never a silent cascade that corrupts order history.
- Order creation is all-or-nothing: wrapped in `django.db.transaction.atomic()`. A failed validation must leave no `Order`/`OrderItem` rows and no stock decremented.
- Money values render the same way the cart already does: 2-decimal-place strings via the existing `money()` helper in `cart/serializers.py` (imported, not duplicated).
- No admin/staff order-management UI, no real payment gateway, no multiple addresses, no partial-cart checkout, no email notifications — all explicitly out of scope per the spec's non-goals.
- `python manage.py test` (backend) and `npm run test` (frontend) must stay green before every task's commit.

---

### Task 1: `orders` app — models, checkout, list/detail, cancel

**Files:**
- Modify: `backend/core/settings.py`
- Modify: `backend/api/urls.py`
- Modify: `backend/orders/models.py`
- Modify: `backend/orders/admin.py`
- Create: `backend/orders/serializers.py`
- Modify: `backend/orders/views.py`
- Create: `backend/orders/urls.py`
- Modify: `backend/orders/tests.py`

**Interfaces:**
- Consumes: `get_or_create_cart(request)` from `cart.services`; `money(value)` from `cart.serializers`; `Profile` from `account.models`; `ProductListSerializer` from `products.serializers`.
- Produces: `GET/POST /api/orders/`, `GET /api/orders/<id>/`, `POST /api/orders/<id>/cancel/`. Response shape: `{id, status, created_at, items: [{id, product_name, unit_price, quantity, line_total}], total, shipping_name, shipping_phone, address_line1, address_line2, city, postal_code, country}`. Tasks 2-3 (`frontend/src/api/orders.js`) call these exact paths and expect this exact shape.

- [ ] **Step 1: Add `orders` to `INSTALLED_APPS` — `backend/core/settings.py`**

```python
    'rest_framework',
    'corsheaders',
    'products',
    'cart',
    'account',
    'orders',
```

- [ ] **Step 2: Write the `Order`/`OrderItem` models — `backend/orders/models.py`**

```python
from decimal import Decimal

from django.conf import settings
from django.db import models

from products.models import Product


class Order(models.Model):
    PENDING = 'pending'
    CANCELLED = 'cancelled'
    DELIVERED = 'delivered'
    STATUS_CHOICES = [
        (PENDING, 'Pending'),
        (CANCELLED, 'Cancelled'),
        (DELIVERED, 'Delivered'),
    ]

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='orders')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=PENDING)
    created_at = models.DateTimeField(auto_now_add=True)

    shipping_name = models.CharField(max_length=255, blank=True)
    shipping_phone = models.CharField(max_length=30, blank=True)
    address_line1 = models.CharField(max_length=255)
    address_line2 = models.CharField(max_length=255, blank=True)
    city = models.CharField(max_length=100)
    postal_code = models.CharField(max_length=20)
    country = models.CharField(max_length=100)

    total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))


class OrderItem(models.Model):
    order = models.ForeignKey(Order, related_name='items', on_delete=models.CASCADE)
    product = models.ForeignKey(Product, on_delete=models.PROTECT)
    product_name = models.CharField(max_length=255)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    quantity = models.PositiveIntegerField()
```

- [ ] **Step 3: Create and run the migration**

Run: `cd backend && python manage.py makemigrations orders && python manage.py migrate`
Expected: `orders/migrations/0001_initial.py` created and applied with no errors.

- [ ] **Step 4: Register in admin — `backend/orders/admin.py`**

```python
from django.contrib import admin

from .models import Order, OrderItem


class OrderItemInline(admin.TabularInline):
    model = OrderItem
    extra = 0
    readonly_fields = ['product', 'product_name', 'unit_price', 'quantity']


@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = ['id', 'user', 'status', 'total', 'created_at']
    list_filter = ['status']
    inlines = [OrderItemInline]
```

- [ ] **Step 5: Write the failing tests — `backend/orders/tests.py`**

```python
from decimal import Decimal

from django.contrib.auth.models import User
from rest_framework import status
from rest_framework.test import APITestCase

from account.models import Profile
from products.models import Product

from .models import Order, OrderItem


class OrderCheckoutTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='shopper', email='shopper@example.com', password='testpass123',
        )
        self.profile = Profile.objects.create(
            user=self.user, phone='555-0100', address_line1='123 Main St',
            city='Lahore', postal_code='54000', country='Pakistan',
        )
        self.product = Product.objects.create(
            name='Widget', slug='widget', price=Decimal('9.99'), stock=5, active=True,
        )
        self.client.force_login(self.user)
        self.client.post('/api/cart/items/', {'product_id': self.product.id, 'quantity': 2}, format='json')

    def test_checkout_creates_order_empties_cart_and_decrements_stock(self):
        response = self.client.post('/api/orders/', format='json')

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['status'], 'pending')
        self.assertEqual(len(response.data['items']), 1)
        self.assertEqual(response.data['items'][0]['product_name'], 'Widget')
        self.assertEqual(response.data['items'][0]['quantity'], 2)
        self.assertEqual(response.data['items'][0]['line_total'], '19.98')
        self.assertEqual(response.data['total'], '19.98')
        self.assertEqual(response.data['address_line1'], '123 Main St')

        cart_response = self.client.get('/api/cart/')
        self.assertEqual(cart_response.data['items'], [])

        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, 3)

    def test_checkout_with_empty_cart_returns_400(self):
        other_user = User.objects.create_user(
            username='other', email='other@example.com', password='testpass123',
        )
        Profile.objects.create(
            user=other_user, address_line1='1 X St', city='X', postal_code='11111', country='X',
        )
        self.client.force_login(other_user)

        response = self.client.post('/api/orders/', format='json')

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Order.objects.count(), 0)

    def test_checkout_beyond_stock_returns_400_and_creates_nothing(self):
        self.product.stock = 1
        self.product.save(update_fields=['stock'])

        response = self.client.post('/api/orders/', format='json')

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Order.objects.count(), 0)
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, 1)

    def test_checkout_with_incomplete_address_returns_400(self):
        self.profile.address_line1 = ''
        self.profile.save(update_fields=['address_line1'])

        response = self.client.post('/api/orders/', format='json')

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Order.objects.count(), 0)


class OrderListDetailCancelTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='shopper', email='shopper@example.com', password='testpass123',
        )
        Profile.objects.create(
            user=self.user, address_line1='123 Main St', city='Lahore',
            postal_code='54000', country='Pakistan',
        )
        self.other_user = User.objects.create_user(
            username='other', email='other@example.com', password='testpass123',
        )
        Profile.objects.create(
            user=self.other_user, address_line1='1 X St', city='X', postal_code='11111', country='X',
        )
        self.product = Product.objects.create(
            name='Widget', slug='widget', price=Decimal('9.99'), stock=10, active=True,
        )

    def _place_order(self, user):
        self.client.force_login(user)
        self.client.post('/api/cart/items/', {'product_id': self.product.id, 'quantity': 1}, format='json')
        response = self.client.post('/api/orders/', format='json')
        self.client.logout()
        return response.data['id']

    def test_list_returns_only_the_callers_own_orders(self):
        self._place_order(self.user)
        self._place_order(self.other_user)

        self.client.force_login(self.user)
        response = self.client.get('/api/orders/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data['results']), 1)

    def test_detail_404s_for_another_users_order(self):
        order_id = self._place_order(self.other_user)

        self.client.force_login(self.user)
        response = self.client.get(f'/api/orders/{order_id}/')

        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_cancel_while_pending_restores_stock(self):
        order_id = self._place_order(self.user)
        self.product.refresh_from_db()
        stock_after_order = self.product.stock

        self.client.force_login(self.user)
        response = self.client.post(f'/api/orders/{order_id}/cancel/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['status'], 'cancelled')
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, stock_after_order + 1)

    def test_cancel_a_non_pending_order_returns_400(self):
        order_id = self._place_order(self.user)
        self.client.force_login(self.user)
        self.client.post(f'/api/orders/{order_id}/cancel/')

        response = self.client.post(f'/api/orders/{order_id}/cancel/')

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
```

- [ ] **Step 6: Run tests to verify they fail**

Run: `cd backend && python manage.py test orders -v 2`
Expected: FAIL — none of the `/api/orders/...` routes exist yet.

- [ ] **Step 7: Write the serializers — `backend/orders/serializers.py`**

```python
from rest_framework import serializers

from cart.serializers import money

from .models import Order, OrderItem


class OrderItemSerializer(serializers.ModelSerializer):
    unit_price = serializers.SerializerMethodField()
    line_total = serializers.SerializerMethodField()

    class Meta:
        model = OrderItem
        fields = ['id', 'product_name', 'unit_price', 'quantity', 'line_total']

    def get_unit_price(self, obj):
        return money(obj.unit_price)

    def get_line_total(self, obj):
        return money(obj.unit_price * obj.quantity)


class OrderSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    total = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = [
            'id', 'status', 'created_at', 'items', 'total',
            'shipping_name', 'shipping_phone', 'address_line1', 'address_line2',
            'city', 'postal_code', 'country',
        ]

    def get_total(self, obj):
        return money(obj.total)
```

- [ ] **Step 8: Write the views — `backend/orders/views.py`**

```python
from decimal import Decimal

from django.db import transaction
from django.http import Http404
from rest_framework import serializers, status
from rest_framework.generics import ListCreateAPIView, RetrieveAPIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from account.models import Profile
from cart.services import get_or_create_cart

from .models import Order, OrderItem
from .serializers import OrderSerializer


def _shipping_name(user):
    return f'{user.first_name} {user.last_name}'.strip()


class OrderListCreateView(ListCreateAPIView):
    serializer_class = OrderSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return Order.objects.filter(user=self.request.user).order_by('-created_at')

    def create(self, request, *args, **kwargs):
        order = self._place_order(request)
        serializer = self.get_serializer(order)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    def _place_order(self, request):
        profile = Profile.objects.get_or_create(user=request.user)[0]
        if not (profile.address_line1 and profile.city and profile.postal_code and profile.country):
            raise serializers.ValidationError(
                'Please complete your shipping address in your account before checking out.'
            )

        cart = get_or_create_cart(request)
        items = list(cart.items.select_related('product'))
        if not items:
            raise serializers.ValidationError('Your cart is empty.')

        for item in items:
            if item.quantity > item.product.stock:
                raise serializers.ValidationError(
                    f'{item.product.name} only has {item.product.stock} left in stock.'
                )

        with transaction.atomic():
            total = sum(
                (item.product.price * item.quantity for item in items), Decimal('0.00'),
            )
            order = Order.objects.create(
                user=request.user,
                shipping_name=_shipping_name(request.user),
                shipping_phone=profile.phone,
                address_line1=profile.address_line1,
                address_line2=profile.address_line2,
                city=profile.city,
                postal_code=profile.postal_code,
                country=profile.country,
                total=total,
            )
            for item in items:
                OrderItem.objects.create(
                    order=order,
                    product=item.product,
                    product_name=item.product.name,
                    unit_price=item.product.price,
                    quantity=item.quantity,
                )
                item.product.stock -= item.quantity
                item.product.save(update_fields=['stock'])
            cart.items.all().delete()

        return order


class OrderDetailView(RetrieveAPIView):
    serializer_class = OrderSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return Order.objects.filter(user=self.request.user)


class OrderCancelView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        try:
            order = Order.objects.get(pk=pk, user=request.user)
        except Order.DoesNotExist:
            raise Http404

        if order.status != Order.PENDING:
            return Response(
                {'detail': 'Only a pending order can be cancelled.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            for item in order.items.select_related('product'):
                item.product.stock += item.quantity
                item.product.save(update_fields=['stock'])
            order.status = Order.CANCELLED
            order.save(update_fields=['status'])

        return Response(OrderSerializer(order).data)
```

- [ ] **Step 9: Write `backend/orders/urls.py`**

```python
from django.urls import path

from .views import OrderCancelView, OrderDetailView, OrderListCreateView

urlpatterns = [
    path('', OrderListCreateView.as_view(), name='order-list-create'),
    path('<int:pk>/', OrderDetailView.as_view(), name='order-detail'),
    path('<int:pk>/cancel/', OrderCancelView.as_view(), name='order-cancel'),
]
```

- [ ] **Step 10: Update `backend/api/urls.py`**

```python
from django.urls import include, path

urlpatterns = [
    path('products/', include('products.urls')),
    path('cart/', include('cart.urls')),
    path('account/', include('account.urls')),
    path('orders/', include('orders.urls')),
]
```

- [ ] **Step 11: Run tests to verify they pass**

Run: `cd backend && python manage.py test -v 2`
Expected: PASS — all `products`, `cart`, `account`, and `orders` tests green.

- [ ] **Step 12: Commit**

```bash
git add backend/core/settings.py backend/api/urls.py backend/orders/
git commit -m "feat: add orders API (checkout, list, detail, cancel)"
```

---

### Task 2: Frontend — checkout page and cart wiring

**Files:**
- Create: `frontend/src/api/orders.js`
- Create: `frontend/src/pages/CheckoutPage.jsx`
- Create: `frontend/src/pages/CheckoutPage.test.jsx`
- Modify: `frontend/src/pages/CartPage.jsx`
- Modify: `frontend/src/pages/CartPage.test.jsx`
- Modify: `frontend/src/App.jsx`
- Modify: `frontend/src/index.css`

**Interfaces:**
- Consumes: `useAuth()` (`user`, `status`), `useCart()` (`cart`, `status`, `refresh`) from the account/cart slices; `apiFetch` from `api/client.js`.
- Produces: `frontend/src/api/orders.js` exports `getOrders()`, `getOrder(id)`, `placeOrder()`, `cancelOrder(id)` — Task 3 imports `getOrders`, `getOrder`, `cancelOrder` from this same file. Route `/checkout`.

- [ ] **Step 1: Write the API functions — `frontend/src/api/orders.js`**

```javascript
import { apiFetch } from './client'

export function getOrders() {
  return apiFetch('/orders/')
}

export function getOrder(id) {
  return apiFetch(`/orders/${id}/`)
}

export function placeOrder() {
  return apiFetch('/orders/', { method: 'POST' })
}

export function cancelOrder(id) {
  return apiFetch(`/orders/${id}/cancel/`, { method: 'POST' })
}
```

- [ ] **Step 2: Write the failing test — `frontend/src/pages/CheckoutPage.test.jsx`**

```jsx
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as accountApi from '../api/account'
import * as cartApi from '../api/cart'
import * as ordersApi from '../api/orders'
import { AuthProvider } from '../context/AuthContext'
import { CartProvider } from '../context/CartContext'
import CheckoutPage from './CheckoutPage'

vi.mock('../api/account')
vi.mock('../api/cart')
vi.mock('../api/orders')

function renderCheckoutPage() {
  return render(
    <MemoryRouter initialEntries={['/checkout']}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route path="/checkout" element={<CheckoutPage />} />
            <Route path="/orders/:id" element={<p>Order detail page</p>} />
          </Routes>
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>,
  )
}

const signedInUser = {
  name: 'Sami Shahid', email: 'sami@example.com', phone: '555-0100',
  address_line1: '123 Main St', address_line2: '', city: 'Lahore',
  postal_code: '54000', country: 'Pakistan',
}

const cartWithItem = {
  items: [{ id: 1, quantity: 2, line_total: '19.98', product: { name: 'Widget' } }],
  total: '19.98',
}

beforeEach(() => {
  accountApi.primeCsrfCookie.mockResolvedValue({})
  accountApi.getProfile.mockResolvedValue(signedInUser)
  cartApi.getCart.mockResolvedValue(cartWithItem)
})

describe('CheckoutPage', () => {
  it('places the order and navigates to its detail page', async () => {
    ordersApi.placeOrder.mockResolvedValue({ id: 42 })

    renderCheckoutPage()
    await screen.findByText('Widget × 2')

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Place Order' }))
    })

    expect(ordersApi.placeOrder).toHaveBeenCalled()
    expect(await screen.findByText('Order detail page')).toBeInTheDocument()
  })

  it('shows the backend error message on failure', async () => {
    ordersApi.placeOrder.mockRejectedValue(new Error('Your cart is empty.'))

    renderCheckoutPage()
    await screen.findByText('Widget × 2')

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Place Order' }))
    })

    expect(await screen.findByRole('alert')).toHaveTextContent('Your cart is empty.')
  })

  it('disables Place Order and links to /account when there is no shipping address', async () => {
    accountApi.getProfile.mockResolvedValue({ ...signedInUser, address_line1: '' })

    renderCheckoutPage()
    await screen.findByText('Widget × 2')

    expect(screen.getByRole('button', { name: 'Place Order' })).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Add one' })).toBeInTheDocument()
  })
})
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `cd frontend && npm run test -- CheckoutPage.test.jsx`
Expected: FAIL — `./CheckoutPage` doesn't exist yet.

- [ ] **Step 4: Write `frontend/src/pages/CheckoutPage.jsx`**

```jsx
import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { placeOrder } from '../api/orders'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'

export default function CheckoutPage() {
  const { user, status: authStatus } = useAuth()
  const { cart, status: cartStatus, refresh } = useCart()
  const navigate = useNavigate()
  const [placing, setPlacing] = useState(false)
  const [error, setError] = useState(null)

  if (authStatus === 'ready' && !user) return <Navigate to="/login" replace />
  if (authStatus === 'loading' || cartStatus === 'loading') {
    return <p className="status status-loading">Loading checkout…</p>
  }
  if (cart.items.length === 0) return <p className="status">Your cart is empty.</p>

  const hasAddress = Boolean(user?.address_line1 && user?.city && user?.postal_code && user?.country)

  const handlePlaceOrder = () => {
    setPlacing(true)
    setError(null)
    placeOrder()
      .then((order) => {
        refresh()
        navigate(`/orders/${order.id}`)
      })
      .catch((err) => {
        setError(err.message || "Couldn't place your order.")
        setPlacing(false)
      })
  }

  return (
    <div className="checkout-page">
      <h2>Checkout</h2>
      <ul className="checkout-items">
        {cart.items.map((item) => (
          <li key={item.id} className="checkout-item">
            <span>{item.product.name} × {item.quantity}</span>
            <span>${item.line_total}</span>
          </li>
        ))}
      </ul>
      <p className="cart-total">Total: ${cart.total}</p>

      <div className="checkout-address">
        <h3>Shipping to</h3>
        {hasAddress ? (
          <>
            <p>{user.name}</p>
            <p>{user.address_line1}{user.address_line2 ? `, ${user.address_line2}` : ''}</p>
            <p>{user.city}, {user.postal_code}</p>
            <p>{user.country}</p>
          </>
        ) : (
          <p>
            Your account has no shipping address yet. <Link to="/account">Add one</Link> before checking out.
          </p>
        )}
      </div>

      <button className="btn btn-primary" onClick={handlePlaceOrder} disabled={placing || !hasAddress}>
        {placing ? 'Placing order…' : 'Place Order'}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `cd frontend && npm run test -- CheckoutPage.test.jsx`
Expected: PASS — all 3 tests green.

- [ ] **Step 6: Add a Checkout link to `CartPage.jsx`**

Modify only the `cart-summary` block (everything else in the file is unchanged):

```jsx
import { Link } from 'react-router-dom'
```

```jsx
      <div className="cart-summary">
        <p className="cart-total">Total: ${cart.total}</p>
        <Link to="/checkout" className="btn btn-primary">
          Checkout
        </Link>
      </div>
```

- [ ] **Step 7: Add a test for the Checkout link — append to `frontend/src/pages/CartPage.test.jsx`**

```jsx
it('shows a Checkout link when the cart has items', async () => {
  cartApi.getCart.mockResolvedValue(loadedCart)

  renderCartPage()
  await screen.findByText('Widget')

  expect(screen.getByRole('link', { name: 'Checkout' })).toHaveAttribute('href', '/checkout')
})
```

(Add this inside the existing `describe('CartPage', ...)` block, alongside the existing tests — check the file's current imports already include `cartApi`, `renderCartPage`, `loadedCart`, `screen`; no new imports needed.)

- [ ] **Step 8: Add the `/checkout` route — modify `frontend/src/App.jsx`**

```jsx
import CheckoutPage from './pages/CheckoutPage'
```

```jsx
              <Route path="/checkout" element={<CheckoutPage />} />
```

(Placed alongside the existing `<Route path="/cart" .../>` inside the same `<Routes>` block.)

- [ ] **Step 9: Style checkout — append to `frontend/src/index.css`**

```css
/* Checkout */

.checkout-items {
  list-style: none;
  margin: 0 0 1rem;
  padding: 0;
  background: var(--color-surface);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
}

.checkout-item {
  display: flex;
  justify-content: space-between;
  padding: 0.9rem 1.25rem;
  border-bottom: 1px solid var(--color-border);
}

.checkout-item:last-child {
  border-bottom: none;
}

.checkout-address {
  background: var(--color-surface);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  padding: 1.25rem 1.5rem;
  margin: 1rem 0;
}

.checkout-address h3 {
  font-size: 1rem;
  font-weight: 700;
  margin-bottom: 0.5rem;
}
```

- [ ] **Step 10: Run the full frontend test suite**

Run: `cd frontend && npm run test`
Expected: PASS — all existing tests plus the new `CheckoutPage` and `CartPage` tests green.

- [ ] **Step 11: Commit**

```bash
git add frontend/src/api/orders.js frontend/src/pages/CheckoutPage.jsx frontend/src/pages/CheckoutPage.test.jsx frontend/src/pages/CartPage.jsx frontend/src/pages/CartPage.test.jsx frontend/src/App.jsx frontend/src/index.css
git commit -m "feat: add checkout page and cart wiring"
```

---

### Task 3: Frontend — order history, order detail, header link

**Files:**
- Create: `frontend/src/pages/OrdersPage.jsx`
- Create: `frontend/src/pages/OrdersPage.test.jsx`
- Create: `frontend/src/pages/OrderDetailPage.jsx`
- Create: `frontend/src/pages/OrderDetailPage.test.jsx`
- Modify: `frontend/src/components/Header.jsx`
- Modify: `frontend/src/components/Header.test.jsx`
- Modify: `frontend/src/App.jsx`
- Modify: `frontend/src/index.css`

**Interfaces:**
- Consumes: `getOrders`, `getOrder`, `cancelOrder` from `api/orders.js` (Task 2).
- Produces: routes `/orders`, `/orders/:id`. Nothing later in this plan depends on these.

- [ ] **Step 1: Write the failing test — `frontend/src/pages/OrdersPage.test.jsx`**

```jsx
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { getOrders } from '../api/orders'
import OrdersPage from './OrdersPage'

vi.mock('../api/orders')

describe('OrdersPage', () => {
  it('renders orders returned by the API', async () => {
    getOrders.mockResolvedValue({
      results: [{ id: 7, status: 'pending', total: '19.98' }],
    })

    render(
      <MemoryRouter>
        <OrdersPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Order #7')).toBeInTheDocument()
  })

  it('shows an empty-state message when there are no orders', async () => {
    getOrders.mockResolvedValue({ results: [] })

    render(
      <MemoryRouter>
        <OrdersPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText("You haven't placed any orders yet.")).toBeInTheDocument()
  })

  it('shows an error message when the API call fails', async () => {
    getOrders.mockRejectedValue(new Error('network error'))

    render(
      <MemoryRouter>
        <OrdersPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText(/couldn't load your orders/i)).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd frontend && npm run test -- OrdersPage.test.jsx`
Expected: FAIL — `./OrdersPage` doesn't exist yet.

- [ ] **Step 3: Write `frontend/src/pages/OrdersPage.jsx`**

```jsx
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getOrders } from '../api/orders'

export default function OrdersPage() {
  const [orders, setOrders] = useState([])
  const [status, setStatus] = useState('loading')

  useEffect(() => {
    getOrders()
      .then((data) => {
        setOrders(data.results ?? data)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [])

  if (status === 'loading') return <p className="status status-loading">Loading orders…</p>
  if (status === 'error') {
    return <p className="status status-error">Couldn't load your orders. Please try again.</p>
  }
  if (orders.length === 0) return <p className="status">You haven't placed any orders yet.</p>

  return (
    <ul className="order-list">
      {orders.map((order) => (
        <li key={order.id} className="order-row">
          <Link to={`/orders/${order.id}`} className="order-row-link">
            <span className="order-number">Order #{order.id}</span>
            <span className={`order-status order-status-${order.status}`}>{order.status}</span>
            <span className="order-total">${order.total}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd frontend && npm run test -- OrdersPage.test.jsx`
Expected: PASS — all 3 tests green.

- [ ] **Step 5: Write the failing test — `frontend/src/pages/OrderDetailPage.test.jsx`**

```jsx
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { cancelOrder, getOrder } from '../api/orders'
import OrderDetailPage from './OrderDetailPage'

vi.mock('../api/orders')

function renderOrderDetailPage() {
  return render(
    <MemoryRouter initialEntries={['/orders/7']}>
      <Routes>
        <Route path="/orders/:id" element={<OrderDetailPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

const pendingOrder = {
  id: 7,
  status: 'pending',
  total: '19.98',
  shipping_name: 'Sami Shahid',
  address_line1: '123 Main St',
  address_line2: '',
  city: 'Lahore',
  postal_code: '54000',
  country: 'Pakistan',
  items: [{ id: 1, product_name: 'Widget', quantity: 2, line_total: '19.98' }],
}

describe('OrderDetailPage', () => {
  it('renders order items, total, and shipping address', async () => {
    getOrder.mockResolvedValue(pendingOrder)

    renderOrderDetailPage()

    expect(await screen.findByText('Widget × 2')).toBeInTheDocument()
    expect(screen.getByText('Total: $19.98')).toBeInTheDocument()
    expect(screen.getByText('123 Main St')).toBeInTheDocument()
  })

  it('shows Cancel Order only while pending, and cancels successfully', async () => {
    getOrder.mockResolvedValue(pendingOrder)
    cancelOrder.mockResolvedValue({ ...pendingOrder, status: 'cancelled' })

    renderOrderDetailPage()
    await screen.findByText('Widget × 2')

    const cancelButton = screen.getByRole('button', { name: 'Cancel Order' })
    await act(async () => {
      fireEvent.click(cancelButton)
    })

    expect(cancelOrder).toHaveBeenCalledWith(7)
    expect(screen.queryByRole('button', { name: 'Cancel Order' })).not.toBeInTheDocument()
  })

  it('does not show Cancel Order for a delivered order', async () => {
    getOrder.mockResolvedValue({ ...pendingOrder, status: 'delivered' })

    renderOrderDetailPage()
    await screen.findByText('Widget × 2')

    expect(screen.queryByRole('button', { name: 'Cancel Order' })).not.toBeInTheDocument()
  })
})
```

- [ ] **Step 6: Run the test to verify it fails**

Run: `cd frontend && npm run test -- OrderDetailPage.test.jsx`
Expected: FAIL — `./OrderDetailPage` doesn't exist yet.

- [ ] **Step 7: Write `frontend/src/pages/OrderDetailPage.jsx`**

```jsx
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { cancelOrder, getOrder } from '../api/orders'

export default function OrderDetailPage() {
  const { id } = useParams()
  const [order, setOrder] = useState(null)
  const [status, setStatus] = useState('loading')
  const [cancelStatus, setCancelStatus] = useState('idle')
  const [error, setError] = useState(null)

  useEffect(() => {
    setStatus('loading')
    getOrder(id)
      .then((data) => {
        setOrder(data)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [id])

  if (status === 'loading') return <p className="status status-loading">Loading order…</p>
  if (status === 'error') return <p className="status status-error">Order not found.</p>

  const handleCancel = () => {
    setCancelStatus('cancelling')
    setError(null)
    cancelOrder(order.id)
      .then((updated) => {
        setOrder(updated)
        setCancelStatus('idle')
      })
      .catch((err) => {
        setError(err.message || "Couldn't cancel this order.")
        setCancelStatus('idle')
      })
  }

  return (
    <article className="order-detail">
      <h2>Order #{order.id}</h2>
      <span className={`order-status order-status-${order.status}`}>{order.status}</span>

      <ul className="order-items">
        {order.items.map((item) => (
          <li key={item.id} className="order-item-row">
            <span>{item.product_name} × {item.quantity}</span>
            <span>${item.line_total}</span>
          </li>
        ))}
      </ul>
      <p className="cart-total">Total: ${order.total}</p>

      <div className="order-shipping">
        <h3>Shipping to</h3>
        <p>{order.shipping_name}</p>
        <p>{order.address_line1}{order.address_line2 ? `, ${order.address_line2}` : ''}</p>
        <p>{order.city}, {order.postal_code}</p>
        <p>{order.country}</p>
      </div>

      {order.status === 'pending' && (
        <button className="btn btn-secondary" onClick={handleCancel} disabled={cancelStatus === 'cancelling'}>
          {cancelStatus === 'cancelling' ? 'Cancelling…' : 'Cancel Order'}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </article>
  )
}
```

- [ ] **Step 8: Run the test to verify it passes**

Run: `cd frontend && npm run test -- OrderDetailPage.test.jsx`
Expected: PASS — all 3 tests green.

- [ ] **Step 9: Add the Orders link — modify `frontend/src/components/Header.jsx`**

```jsx
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'

export default function Header() {
  const { itemCount, refresh } = useCart()
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const handleLogout = () => {
    logout()
      .then(refresh)
      .then(() => navigate('/'))
      .catch(() => {})
  }

  return (
    <header className="site-header">
      <nav className="site-nav">
        <Link to="/" className="brand-link">
          Shop
        </Link>
        <div className="nav-links">
          <Link to="/cart" className="cart-link">
            Cart ({itemCount})
          </Link>
          {user && (
            <Link to="/orders" className="orders-link">
              Orders
            </Link>
          )}
          {user ? (
            <span className="user-menu">
              <Link to="/account" className="account-link">
                {user.name}
              </Link>
              <button className="btn-link" onClick={handleLogout}>
                Log out
              </button>
            </span>
          ) : (
            <Link to="/login" className="login-link">
              Log in
            </Link>
          )}
        </div>
      </nav>
    </header>
  )
}
```

(Only the new `{user && (<Link to="/orders" ...>)}` block is new — everything else in the file is unchanged from its current content.)

- [ ] **Step 10: Update `frontend/src/components/Header.test.jsx`**

Add one assertion to the existing "shows a Log in link when signed out" test:

```jsx
    expect(screen.queryByRole('link', { name: 'Orders' })).not.toBeInTheDocument()
```

And one assertion to the existing "shows the user name, account link, and Log out when signed in" test:

```jsx
    expect(screen.getByRole('link', { name: 'Orders' })).toBeInTheDocument()
```

(Both existing tests already mock `useAuth`/`useCart` appropriately — no new mocks needed, just the extra assertion in each.)

- [ ] **Step 11: Run the test to verify it passes**

Run: `cd frontend && npm run test -- Header.test.jsx`
Expected: PASS — all 4 tests green (2 updated, 2 unchanged).

- [ ] **Step 12: Add the routes — modify `frontend/src/App.jsx`**

```jsx
import OrderDetailPage from './pages/OrderDetailPage'
import OrdersPage from './pages/OrdersPage'
```

```jsx
              <Route path="/orders" element={<OrdersPage />} />
              <Route path="/orders/:id" element={<OrderDetailPage />} />
```

(Placed alongside the existing `<Route path="/checkout" .../>` inside the same `<Routes>` block.)

- [ ] **Step 13: Style orders — append to `frontend/src/index.css`**

```css
/* Orders */

.order-list {
  list-style: none;
  margin: 0;
  padding: 0;
  background: var(--color-surface);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
}

.order-row {
  border-bottom: 1px solid var(--color-border);
}

.order-row:last-child {
  border-bottom: none;
}

.order-row-link {
  display: grid;
  grid-template-columns: 1fr auto auto;
  align-items: center;
  gap: 1rem;
  padding: 1rem 1.25rem;
  color: inherit;
}

.order-number {
  font-weight: 600;
}

.order-total {
  font-weight: 700;
  color: var(--color-accent-dark);
}

.order-status {
  display: inline-block;
  width: fit-content;
  padding: 0.3rem 0.8rem;
  border-radius: 999px;
  font-weight: 700;
  font-size: 0.85rem;
  text-transform: capitalize;
}

.order-status-pending {
  background: var(--color-primary-light);
  color: var(--color-primary-dark);
}

.order-status-cancelled {
  background: var(--color-danger-bg);
  color: var(--color-danger);
}

.order-status-delivered {
  background: var(--color-success-bg);
  color: var(--color-success);
}

.order-items {
  list-style: none;
  margin: 1rem 0;
  padding: 0;
  background: var(--color-surface);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
}

.order-item-row {
  display: flex;
  justify-content: space-between;
  padding: 0.9rem 1.25rem;
  border-bottom: 1px solid var(--color-border);
}

.order-item-row:last-child {
  border-bottom: none;
}

.order-shipping {
  background: var(--color-surface);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  padding: 1.25rem 1.5rem;
  margin: 1rem 0;
}

.order-shipping h3 {
  font-size: 1rem;
  font-weight: 700;
  margin-bottom: 0.5rem;
}

.orders-link {
  font-weight: 600;
  color: #ffffff;
}
```

- [ ] **Step 14: Run the full frontend test suite**

Run: `cd frontend && npm run test`
Expected: PASS — all tests from Tasks 1-3 green.

- [ ] **Step 15: Commit**

```bash
git add frontend/src/pages/OrdersPage.jsx frontend/src/pages/OrdersPage.test.jsx frontend/src/pages/OrderDetailPage.jsx frontend/src/pages/OrderDetailPage.test.jsx frontend/src/components/Header.jsx frontend/src/components/Header.test.jsx frontend/src/App.jsx frontend/src/index.css
git commit -m "feat: add order history, order detail, and header Orders link"
```

---

### Task 4: Integration — verify the end-to-end flow

**Files:** none (verification only; fix forward in the relevant file above if something's broken)

No browser tool is available in this environment — this task verifies the same behavior through the API directly, the same way both prior slices' integration tasks did.

- [ ] **Step 1: Run the full backend test suite**

Run: `cd backend && python manage.py test -v 2`
Expected: PASS — all `products`, `cart`, `account`, and `orders` tests green.

- [ ] **Step 2: Run the full frontend test suite**

Run: `cd frontend && npm run test`
Expected: PASS — all tests from Tasks 1-3 green.

- [ ] **Step 3: Confirm migrations are applied**

Run: `cd backend && python manage.py migrate`
Expected: "No migrations to apply."

- [ ] **Step 4: Check whether a Django dev server is already running on :8000**

`curl -s -o /dev/null -w "%{http_code}" http://localhost:8000/api/products/` — if 200, reuse it (don't start a second one). Otherwise start one in the background with a PID file, same pattern as prior slices' verification tasks.

- [ ] **Step 5: Drive the full checkout + order flow via curl**, using a cookie jar to persist the session (log in as an existing seeded user, or register a fresh one and complete their profile address first via `PATCH /api/account/profile/` if needed):

  - Add a product to the cart (`POST /api/cart/items/`).
  - `POST /api/orders/` — expect 201, response includes the item with the correct `product_name`/`unit_price`/`line_total`, and `total` matches.
  - `GET /api/cart/` — expect empty (order emptied it).
  - Check the product's `stock` dropped by the ordered quantity (`GET /api/products/<slug>/`).
  - `GET /api/orders/` — expect the new order in the list.
  - `GET /api/orders/<id>/` — expect the same order detail.
  - `POST /api/orders/<id>/cancel/` — expect 200, `status: "cancelled"`.
  - Check the product's `stock` is back to its pre-order level.
  - `POST /api/orders/<id>/cancel/` again — expect 400 (already cancelled).
  - Attempt `POST /api/orders/` with an empty cart — expect 400.

- [ ] **Step 6: Frontend compile-sanity check**

Run: `cd frontend && npm run build` — expect success with no errors. Then `rm -rf frontend/dist` (build artifact, already gitignored).

- [ ] **Step 7: If any step surfaced an actual bug**, fix it in the relevant file from Tasks 1-3, re-run the affected test suite, then commit (`fix: <describe the bug>`). If everything passed clean, there's nothing to commit for this task.

---
