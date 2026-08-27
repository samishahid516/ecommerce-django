# Storefront Slice 1 (Browse + Session Cart) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the first working slice of the ecommerce platform — a Django REST API for browsing products and managing an anonymous, session-based cart, and a React (Vite) SPA that consumes it.

**Architecture:** Two decoupled dev processes — Django REST Framework API on `:8000`, Vite React SPA on `:5173` — talking over CORS with `credentials: 'include'`. The Django session cookie identifies the cart; CSRF is handled via a `X-CSRFToken` header read from the `csrftoken` cookie. `products` and `cart` are separate Django apps mounted under `/api/` through a thin `api` router app. The frontend mirrors that split: an `api/` client layer, `pages/` for routed views, `components/` for presentational pieces, and a `CartContext` for cart state shared between the header badge and the cart page.

**Tech Stack:** Django 6.0.7, Django REST Framework 3.18.0, django-cors-headers 4.9.0, Pillow 12.2.0, SQLite (already the default in `core/settings.py`) — React 19 (via Vite), React Router, Vitest + React Testing Library, plain CSS.

**Spec:** `docs/superpowers/specs/2026-08-27-storefront-browse-cart-design.md`

## Global Constraints

- Backend dependencies pinned in `backend/requirements.txt`: `Django==6.0.7`, `djangorestframework==3.18.0`, `django-cors-headers==4.9.0`, `Pillow==12.2.0`.
- Frontend origin is `http://localhost:5173`; backend origin is `http://localhost:8000`. Both are hardcoded for this slice — no env-based config yet (YAGNI until deployment is designed).
- No authentication in this slice — the cart is identified purely by Django session key.
- Product catalog is flat (no categories/search/filtering) per the spec's non-goals.
- Every task must leave `python manage.py test` (backend) and `npm run test` (frontend) green before its commit.

---

### Task 1: Backend setup + `products` app (model, API, tests)

**Files:**
- Create: `backend/requirements.txt`
- Modify: `backend/core/settings.py`
- Modify: `backend/core/urls.py`
- Create: `backend/api/urls.py`
- Modify: `backend/products/models.py`
- Modify: `backend/products/admin.py`
- Create: `backend/products/serializers.py`
- Modify: `backend/products/views.py`
- Create: `backend/products/urls.py`
- Modify: `backend/products/tests.py`

**Interfaces:**
- Produces: `Product` model (`backend/products/models.py`) with fields `name`, `slug`, `description`, `price` (Decimal), `stock` (int), `image`, `active` (bool), `created_at`. `GET /api/products/` (paginated list, `active=True` only) and `GET /api/products/<slug>/` (404 for inactive/unknown). Task 2 (cart) imports `Product` from `products.models` and `ProductListSerializer` from `products.serializers`.

- [ ] **Step 1: Write `backend/requirements.txt`**

```
Django==6.0.7
djangorestframework==3.18.0
django-cors-headers==4.9.0
Pillow==12.2.0
```

- [ ] **Step 2: Update `backend/core/settings.py` — apps, middleware, CORS, DRF, media**

Add to `INSTALLED_APPS` (after `django.contrib.staticfiles`):

```python
    'rest_framework',
    'corsheaders',
    'products',
```

Add `corsheaders.middleware.CorsMiddleware` right after `SecurityMiddleware` in `MIDDLEWARE`:

```python
MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'corsheaders.middleware.CorsMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]
```

Append at the end of the file:

```python
CORS_ALLOWED_ORIGINS = [
    'http://localhost:5173',
]
CORS_ALLOW_CREDENTIALS = True

REST_FRAMEWORK = {
    'DEFAULT_PAGINATION_CLASS': 'rest_framework.pagination.PageNumberPagination',
    'PAGE_SIZE': 20,
}

MEDIA_URL = '/media/'
MEDIA_ROOT = BASE_DIR / 'media'
```

- [ ] **Step 3: Write the `Product` model — `backend/products/models.py`**

```python
from django.db import models


class Product(models.Model):
    name = models.CharField(max_length=255)
    slug = models.SlugField(unique=True)
    description = models.TextField(blank=True)
    price = models.DecimalField(max_digits=10, decimal_places=2)
    stock = models.PositiveIntegerField(default=0)
    image = models.ImageField(upload_to='products/', blank=True, null=True)
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name
```

- [ ] **Step 4: Create and run the migration**

Run: `cd backend && python manage.py makemigrations products && python manage.py migrate`
Expected: a new `products/migrations/0001_initial.py` is created and applied with no errors.

- [ ] **Step 5: Register the model in admin — `backend/products/admin.py`**

```python
from django.contrib import admin

from .models import Product


@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = ['name', 'slug', 'price', 'stock', 'active']
    prepopulated_fields = {'slug': ('name',)}
```

- [ ] **Step 6: Write the failing tests — `backend/products/tests.py`**

```python
from decimal import Decimal

from rest_framework import status
from rest_framework.test import APITestCase

from .models import Product


class ProductListTests(APITestCase):
    def setUp(self):
        self.active = Product.objects.create(
            name='Active Widget', slug='active-widget', price=Decimal('9.99'), stock=5, active=True,
        )
        self.inactive = Product.objects.create(
            name='Inactive Widget', slug='inactive-widget', price=Decimal('5.00'), stock=0, active=False,
        )

    def test_list_returns_only_active_products(self):
        response = self.client.get('/api/products/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        slugs = [p['slug'] for p in response.data['results']]
        self.assertIn('active-widget', slugs)
        self.assertNotIn('inactive-widget', slugs)

    def test_detail_returns_active_product(self):
        response = self.client.get('/api/products/active-widget/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['name'], 'Active Widget')

    def test_detail_404s_for_inactive_product(self):
        response = self.client.get('/api/products/inactive-widget/')
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_detail_404s_for_unknown_slug(self):
        response = self.client.get('/api/products/does-not-exist/')
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
```

- [ ] **Step 7: Run tests to verify they fail**

Run: `cd backend && python manage.py test products -v 2`
Expected: FAIL — `/api/products/` doesn't resolve yet (404 on a URL that doesn't exist / `Resolver404`), since no URLs are wired.

- [ ] **Step 8: Write the serializers — `backend/products/serializers.py`**

```python
from rest_framework import serializers

from .models import Product


class ProductListSerializer(serializers.ModelSerializer):
    class Meta:
        model = Product
        fields = ['id', 'name', 'slug', 'price', 'image']


class ProductDetailSerializer(serializers.ModelSerializer):
    class Meta:
        model = Product
        fields = ['id', 'name', 'slug', 'description', 'price', 'stock', 'image']
```

- [ ] **Step 9: Write the views — `backend/products/views.py`**

```python
from rest_framework.generics import ListAPIView, RetrieveAPIView

from .models import Product
from .serializers import ProductDetailSerializer, ProductListSerializer


class ProductListView(ListAPIView):
    queryset = Product.objects.filter(active=True).order_by('name')
    serializer_class = ProductListSerializer


class ProductDetailView(RetrieveAPIView):
    queryset = Product.objects.filter(active=True)
    serializer_class = ProductDetailSerializer
    lookup_field = 'slug'
```

- [ ] **Step 10: Write `backend/products/urls.py`**

```python
from django.urls import path

from .views import ProductDetailView, ProductListView

urlpatterns = [
    path('', ProductListView.as_view(), name='product-list'),
    path('<slug:slug>/', ProductDetailView.as_view(), name='product-detail'),
]
```

- [ ] **Step 11: Create `backend/api/urls.py`**

```python
from django.urls import include, path

urlpatterns = [
    path('products/', include('products.urls')),
]
```

- [ ] **Step 12: Update `backend/core/urls.py` — mount the API and serve media in dev**

```python
from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/', include('api.urls')),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
```

- [ ] **Step 13: Run tests to verify they pass**

Run: `cd backend && python manage.py test products -v 2`
Expected: PASS — all 4 tests green.

- [ ] **Step 14: Commit**

```bash
git add backend/requirements.txt backend/core/settings.py backend/core/urls.py backend/api/urls.py backend/products/
git commit -m "feat: add products API (list, detail) with DRF/CORS setup"
```

---

### Task 2: Backend `cart` app (models, session cart, API, tests)

**Files:**
- Modify: `backend/core/settings.py`
- Modify: `backend/api/urls.py`
- Modify: `backend/cart/models.py`
- Create: `backend/cart/services.py`
- Create: `backend/cart/serializers.py`
- Modify: `backend/cart/views.py`
- Create: `backend/cart/urls.py`
- Modify: `backend/cart/admin.py`
- Modify: `backend/cart/tests.py`

**Interfaces:**
- Consumes: `Product` model and `ProductListSerializer` from Task 1 (`products.models`, `products.serializers`).
- Produces: `GET /api/cart/`, `POST /api/cart/items/`, `PATCH /api/cart/items/<id>/`, `DELETE /api/cart/items/<id>/`. Frontend Task 6 (`frontend/src/api/cart.js`) calls these exact paths and expects the JSON shapes defined in the serializers below (`cart.items[].product`, `.quantity`, `.line_total`; `cart.total`).

- [ ] **Step 1: Add `cart` to `INSTALLED_APPS` in `backend/core/settings.py`**

```python
    'rest_framework',
    'corsheaders',
    'products',
    'cart',
```

- [ ] **Step 2: Write the `Cart`/`CartItem` models — `backend/cart/models.py`**

```python
from django.db import models

from products.models import Product


class Cart(models.Model):
    session_key = models.CharField(max_length=40, unique=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)


class CartItem(models.Model):
    cart = models.ForeignKey(Cart, related_name='items', on_delete=models.CASCADE)
    product = models.ForeignKey(Product, on_delete=models.CASCADE)
    quantity = models.PositiveIntegerField(default=1)

    class Meta:
        unique_together = ('cart', 'product')
```

- [ ] **Step 3: Create and run the migration**

Run: `cd backend && python manage.py makemigrations cart && python manage.py migrate`
Expected: `cart/migrations/0001_initial.py` created and applied with no errors.

- [ ] **Step 4: Register in admin — `backend/cart/admin.py`**

```python
from django.contrib import admin

from .models import Cart, CartItem


class CartItemInline(admin.TabularInline):
    model = CartItem
    extra = 0


@admin.register(Cart)
class CartAdmin(admin.ModelAdmin):
    list_display = ['session_key', 'created_at']
    inlines = [CartItemInline]
```

- [ ] **Step 5: Write the failing tests — `backend/cart/tests.py`**

```python
from decimal import Decimal

from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from products.models import Product

from .models import Cart, CartItem


class CartTests(APITestCase):
    def setUp(self):
        self.product = Product.objects.create(
            name='Widget', slug='widget', price=Decimal('9.99'), stock=3, active=True,
        )

    def test_get_cart_creates_empty_cart_for_new_session(self):
        response = self.client.get('/api/cart/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['items'], [])
        self.assertEqual(Cart.objects.count(), 1)

    def test_add_item_creates_cart_item(self):
        response = self.client.post(
            '/api/cart/items/', {'product_id': self.product.id, 'quantity': 2}, format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['quantity'], 2)
        self.assertEqual(CartItem.objects.count(), 1)

    def test_add_item_beyond_stock_returns_400(self):
        response = self.client.post(
            '/api/cart/items/', {'product_id': self.product.id, 'quantity': 5}, format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_adding_same_product_twice_increments_quantity(self):
        self.client.post('/api/cart/items/', {'product_id': self.product.id, 'quantity': 1}, format='json')
        response = self.client.post(
            '/api/cart/items/', {'product_id': self.product.id, 'quantity': 1}, format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['quantity'], 2)

    def test_update_item_quantity(self):
        add_response = self.client.post(
            '/api/cart/items/', {'product_id': self.product.id, 'quantity': 1}, format='json',
        )
        item_id = add_response.data['id']
        response = self.client.patch(
            f'/api/cart/items/{item_id}/', {'quantity': 2}, format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['quantity'], 2)

    def test_remove_item(self):
        add_response = self.client.post(
            '/api/cart/items/', {'product_id': self.product.id, 'quantity': 1}, format='json',
        )
        item_id = add_response.data['id']
        response = self.client.delete(f'/api/cart/items/{item_id}/')
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.assertEqual(CartItem.objects.count(), 0)

    def test_other_session_cannot_access_cart_item(self):
        add_response = self.client.post(
            '/api/cart/items/', {'product_id': self.product.id, 'quantity': 1}, format='json',
        )
        item_id = add_response.data['id']
        other_client = APIClient()
        response = other_client.patch(
            f'/api/cart/items/{item_id}/', {'quantity': 2}, format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
```

- [ ] **Step 6: Run tests to verify they fail**

Run: `cd backend && python manage.py test cart -v 2`
Expected: FAIL — none of the `/api/cart/...` routes exist yet.

- [ ] **Step 7: Write the session-cart helper — `backend/cart/services.py`**

```python
from .models import Cart


def get_or_create_cart(request):
    if not request.session.session_key:
        request.session.save()
    cart, _ = Cart.objects.get_or_create(session_key=request.session.session_key)
    return cart
```

- [ ] **Step 8: Write the serializers — `backend/cart/serializers.py`**

```python
from rest_framework import serializers

from products.models import Product
from products.serializers import ProductListSerializer

from .models import Cart, CartItem


class CartItemSerializer(serializers.ModelSerializer):
    product = ProductListSerializer(read_only=True)
    product_id = serializers.PrimaryKeyRelatedField(
        queryset=Product.objects.filter(active=True), source='product', write_only=True,
    )
    line_total = serializers.SerializerMethodField()

    class Meta:
        model = CartItem
        fields = ['id', 'product', 'product_id', 'quantity', 'line_total']

    def get_line_total(self, obj):
        return obj.product.price * obj.quantity

    def validate(self, attrs):
        product = attrs.get('product') or getattr(self.instance, 'product', None)
        quantity = attrs.get('quantity', getattr(self.instance, 'quantity', None))
        if product is not None and quantity is not None and quantity > product.stock:
            raise serializers.ValidationError({'quantity': 'Requested quantity exceeds available stock.'})
        return attrs


class CartSerializer(serializers.ModelSerializer):
    items = CartItemSerializer(many=True, read_only=True)
    total = serializers.SerializerMethodField()

    class Meta:
        model = Cart
        fields = ['id', 'items', 'total']

    def get_total(self, obj):
        return sum(item.product.price * item.quantity for item in obj.items.all()) or 0
```

- [ ] **Step 9: Write the views — `backend/cart/views.py`**

```python
from rest_framework import status
from rest_framework.generics import DestroyAPIView, UpdateAPIView
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import CartItem
from .serializers import CartItemSerializer, CartSerializer
from .services import get_or_create_cart


class CartDetailView(APIView):
    def get(self, request):
        cart = get_or_create_cart(request)
        return Response(CartSerializer(cart).data)


class CartItemListCreateView(APIView):
    def post(self, request):
        cart = get_or_create_cart(request)
        serializer = CartItemSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        product = serializer.validated_data['product']
        quantity = serializer.validated_data.get('quantity', 1)
        item, created = CartItem.objects.get_or_create(
            cart=cart, product=product, defaults={'quantity': quantity},
        )
        if not created:
            new_quantity = item.quantity + quantity
            if new_quantity > product.stock:
                return Response(
                    {'quantity': ['Requested quantity exceeds available stock.']},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            item.quantity = new_quantity
            item.save()
        return Response(CartItemSerializer(item).data, status=status.HTTP_201_CREATED)


class CartItemDetailView(UpdateAPIView, DestroyAPIView):
    serializer_class = CartItemSerializer

    def get_queryset(self):
        cart = get_or_create_cart(self.request)
        return CartItem.objects.filter(cart=cart)
```

- [ ] **Step 10: Write `backend/cart/urls.py`**

```python
from django.urls import path

from .views import CartDetailView, CartItemDetailView, CartItemListCreateView

urlpatterns = [
    path('', CartDetailView.as_view(), name='cart-detail'),
    path('items/', CartItemListCreateView.as_view(), name='cart-item-create'),
    path('items/<int:pk>/', CartItemDetailView.as_view(), name='cart-item-detail'),
]
```

- [ ] **Step 11: Update `backend/api/urls.py`**

```python
from django.urls import include, path

urlpatterns = [
    path('products/', include('products.urls')),
    path('cart/', include('cart.urls')),
]
```

- [ ] **Step 12: Run tests to verify they pass**

Run: `cd backend && python manage.py test -v 2`
Expected: PASS — all `products` and `cart` tests green (11 tests total).

- [ ] **Step 13: Commit**

```bash
git add backend/core/settings.py backend/api/urls.py backend/cart/
git commit -m "feat: add session-based cart API (add/update/remove items)"
```

---

### Task 3: Frontend scaffold — Vite React app, API client, routing skeleton

**Files:**
- Create: `frontend/` (via `npm create vite@latest`)
- Create: `frontend/src/api/client.js`
- Create: `frontend/src/api/client.test.js`
- Create: `frontend/src/setupTests.js`
- Modify: `frontend/vite.config.js`
- Modify: `frontend/package.json` (test script)
- Create: `frontend/src/components/Header.jsx`
- Create: `frontend/src/pages/ProductListPage.jsx`
- Create: `frontend/src/pages/ProductDetailPage.jsx`
- Create: `frontend/src/pages/CartPage.jsx`
- Modify: `frontend/src/App.jsx`
- Create: `frontend/src/App.test.jsx`
- Modify: `frontend/src/main.jsx`

**Interfaces:**
- Produces: `apiFetch(path, options)` from `frontend/src/api/client.js` — resolves to parsed JSON on success (or `null` for a 204), throws an `Error` (with `.status` and `.body`) on a non-ok response, sends `credentials: 'include'` always and `X-CSRFToken` on POST/PUT/PATCH/DELETE. Task 4 (`api/products.js`) and Task 5 (`api/cart.js`) both import this. Routes `/`, `/products/:slug`, `/cart` exist in `App.jsx`; Task 4 and Task 5 replace the placeholder page bodies.

- [ ] **Step 1: Scaffold the Vite project**

Run (from the repo root):
```bash
cd frontend && npm create vite@latest . -- --template react
npm install
npm install react-router-dom
npm install -D vitest @testing-library/react @testing-library/jest-dom jsdom
```
Expected: `frontend/` now contains a standard Vite React app (`package.json`, `src/main.jsx`, `src/App.jsx`, etc.).

- [ ] **Step 2: Configure Vitest — `frontend/vite.config.js`**

```javascript
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: './src/setupTests.js',
  },
})
```

Create `frontend/src/setupTests.js`:

```javascript
import '@testing-library/jest-dom'
```

Add to `frontend/package.json` `"scripts"`:

```json
    "test": "vitest run"
```

- [ ] **Step 3: Write the failing test for the API client — `frontend/src/api/client.test.js`**

```javascript
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiFetch } from './client'

describe('apiFetch', () => {
  beforeEach(() => {
    document.cookie = 'csrftoken=test-token'
    global.fetch = vi.fn()
  })

  afterEach(() => {
    document.cookie = 'csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 UTC'
    vi.restoreAllMocks()
  })

  it('sends the CSRF header and credentials on POST requests', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ id: 1 }),
    })

    await apiFetch('/cart/items/', {
      method: 'POST',
      body: JSON.stringify({ product_id: 1, quantity: 1 }),
    })

    const [, requestOptions] = global.fetch.mock.calls[0]
    expect(requestOptions.headers['X-CSRFToken']).toBe('test-token')
    expect(requestOptions.credentials).toBe('include')
  })

  it('does not send a CSRF header on GET requests', async () => {
    global.fetch.mockResolvedValue({ ok: true, status: 200, json: async () => [] })

    await apiFetch('/products/')

    const [, requestOptions] = global.fetch.mock.calls[0]
    expect(requestOptions.headers['X-CSRFToken']).toBeUndefined()
  })

  it('throws with the server message on a non-ok response', async () => {
    global.fetch.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ detail: 'Bad request' }),
    })

    await expect(
      apiFetch('/cart/items/', { method: 'POST', body: '{}' }),
    ).rejects.toThrow('Bad request')
  })
})
```

- [ ] **Step 4: Run the test to verify it fails**

Run: `cd frontend && npm run test -- client.test.js`
Expected: FAIL — `./client` module doesn't exist yet.

- [ ] **Step 5: Write the API client — `frontend/src/api/client.js`**

```javascript
const API_BASE_URL = 'http://localhost:8000/api'
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

function getCookie(name) {
  const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'))
  return match ? decodeURIComponent(match[2]) : null
}

export async function apiFetch(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase()
  const headers = { ...(options.headers || {}) }

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (UNSAFE_METHODS.has(method)) {
    headers['X-CSRFToken'] = getCookie('csrftoken')
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    method,
    headers,
    credentials: 'include',
  })

  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    const error = new Error(body.detail || `Request failed with status ${response.status}`)
    error.status = response.status
    error.body = body
    throw error
  }

  if (response.status === 204) {
    return null
  }
  return response.json()
}
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `cd frontend && npm run test -- client.test.js`
Expected: PASS — all 3 tests green.

- [ ] **Step 7: Write the routing skeleton**

`frontend/src/pages/ProductListPage.jsx`:
```jsx
export default function ProductListPage() {
  return <p>Loading products…</p>
}
```

`frontend/src/pages/ProductDetailPage.jsx`:
```jsx
export default function ProductDetailPage() {
  return <p>Loading product…</p>
}
```

`frontend/src/pages/CartPage.jsx`:
```jsx
export default function CartPage() {
  return <p>Loading cart…</p>
}
```

`frontend/src/components/Header.jsx`:
```jsx
import { Link } from 'react-router-dom'

export default function Header() {
  return (
    <header>
      <nav>
        <Link to="/">Shop</Link>
        <Link to="/cart">Cart</Link>
      </nav>
    </header>
  )
}
```

`frontend/src/App.jsx`:
```jsx
import { Route, Routes } from 'react-router-dom'
import Header from './components/Header'
import ProductDetailPage from './pages/ProductDetailPage'
import ProductListPage from './pages/ProductListPage'
import CartPage from './pages/CartPage'

export default function App() {
  return (
    <>
      <Header />
      <main>
        <Routes>
          <Route path="/" element={<ProductListPage />} />
          <Route path="/products/:slug" element={<ProductDetailPage />} />
          <Route path="/cart" element={<CartPage />} />
        </Routes>
      </main>
    </>
  )
}
```

`frontend/src/main.jsx`:
```jsx
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.jsx'
import './index.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
```

- [ ] **Step 8: Write the smoke test — `frontend/src/App.test.jsx`**

```jsx
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import App from './App'

describe('App', () => {
  it('renders the header nav links', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: 'Shop' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Cart' })).toBeInTheDocument()
  })
})
```

- [ ] **Step 9: Run the full frontend test suite**

Run: `cd frontend && npm run test`
Expected: PASS — 4 tests green (3 from `client.test.js`, 1 from `App.test.jsx`).

- [ ] **Step 10: Commit**

```bash
git add frontend/
git commit -m "feat: scaffold React app with routing, API client, and Vitest setup"
```

---

### Task 4: Frontend — product list & detail pages

**Files:**
- Create: `frontend/src/api/products.js`
- Create: `frontend/src/components/ProductCard.jsx`
- Create: `frontend/src/components/ProductCard.test.jsx`
- Modify: `frontend/src/pages/ProductListPage.jsx`
- Create: `frontend/src/pages/ProductListPage.test.jsx`
- Modify: `frontend/src/pages/ProductDetailPage.jsx`

**Interfaces:**
- Consumes: `apiFetch` from `frontend/src/api/client.js` (Task 3).
- Produces: `getProducts()` and `getProduct(slug)` from `frontend/src/api/products.js`. `ProductCard` accepts a `product` prop shaped `{id, name, slug, price, image}`. Task 5 does not depend on this task's internals beyond routing already in place.

- [ ] **Step 1: Write the API functions — `frontend/src/api/products.js`**

```javascript
import { apiFetch } from './client'

export function getProducts() {
  return apiFetch('/products/')
}

export function getProduct(slug) {
  return apiFetch(`/products/${slug}/`)
}
```

- [ ] **Step 2: Write the failing test for `ProductCard` — `frontend/src/components/ProductCard.test.jsx`**

```jsx
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import ProductCard from './ProductCard'

describe('ProductCard', () => {
  it('renders the product name, price, and a link to its detail page', () => {
    const product = { id: 1, name: 'Widget', slug: 'widget', price: '9.99', image: null }

    render(
      <MemoryRouter>
        <ProductCard product={product} />
      </MemoryRouter>,
    )

    expect(screen.getByText('Widget')).toBeInTheDocument()
    expect(screen.getByText('$9.99')).toBeInTheDocument()
    expect(screen.getByRole('link')).toHaveAttribute('href', '/products/widget')
  })
})
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `cd frontend && npm run test -- ProductCard.test.jsx`
Expected: FAIL — `./ProductCard` doesn't exist yet.

- [ ] **Step 4: Write `frontend/src/components/ProductCard.jsx`**

```jsx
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
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `cd frontend && npm run test -- ProductCard.test.jsx`
Expected: PASS.

- [ ] **Step 6: Write the failing test for `ProductListPage` — `frontend/src/pages/ProductListPage.test.jsx`**

```jsx
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { getProducts } from '../api/products'
import ProductListPage from './ProductListPage'

vi.mock('../api/products')

describe('ProductListPage', () => {
  it('renders products returned by the API', async () => {
    getProducts.mockResolvedValue({
      results: [{ id: 1, name: 'Widget', slug: 'widget', price: '9.99', image: null }],
    })

    render(
      <MemoryRouter>
        <ProductListPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Widget')).toBeInTheDocument()
  })

  it('shows an error message when the API call fails', async () => {
    getProducts.mockRejectedValue(new Error('network error'))

    render(
      <MemoryRouter>
        <ProductListPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText(/couldn't load products/i)).toBeInTheDocument()
  })
})
```

- [ ] **Step 7: Run the test to verify it fails**

Run: `cd frontend && npm run test -- ProductListPage.test.jsx`
Expected: FAIL — `ProductListPage` still renders the static "Loading products…" placeholder and never calls `getProducts`.

- [ ] **Step 8: Implement `frontend/src/pages/ProductListPage.jsx`**

```jsx
import { useEffect, useState } from 'react'
import { getProducts } from '../api/products'
import ProductCard from '../components/ProductCard'

export default function ProductListPage() {
  const [products, setProducts] = useState([])
  const [status, setStatus] = useState('loading')

  useEffect(() => {
    getProducts()
      .then((data) => {
        setProducts(data.results ?? data)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [])

  if (status === 'loading') return <p>Loading products…</p>
  if (status === 'error') return <p>Couldn't load products. Please try again.</p>
  if (products.length === 0) return <p>No products yet.</p>

  return (
    <ul className="product-list">
      {products.map((product) => (
        <ProductCard key={product.id} product={product} />
      ))}
    </ul>
  )
}
```

- [ ] **Step 9: Run the test to verify it passes**

Run: `cd frontend && npm run test -- ProductListPage.test.jsx`
Expected: PASS.

- [ ] **Step 10: Implement `frontend/src/pages/ProductDetailPage.jsx`** (no dedicated test — covered by manual verification in Task 6; "Add to cart" wiring comes in Task 5)

```jsx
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
```

- [ ] **Step 11: Run the full frontend test suite**

Run: `cd frontend && npm run test`
Expected: PASS — all tests from Tasks 3-4 green.

- [ ] **Step 12: Commit**

```bash
git add frontend/src/api/products.js frontend/src/components/ProductCard.jsx frontend/src/components/ProductCard.test.jsx frontend/src/pages/ProductListPage.jsx frontend/src/pages/ProductListPage.test.jsx frontend/src/pages/ProductDetailPage.jsx
git commit -m "feat: add product list and detail pages"
```

---

### Task 5: Frontend — cart context, cart page, add-to-cart

**Files:**
- Create: `frontend/src/api/cart.js`
- Create: `frontend/src/context/CartContext.jsx`
- Create: `frontend/src/context/CartContext.test.jsx`
- Create: `frontend/src/components/CartItemRow.jsx`
- Create: `frontend/src/components/CartItemRow.test.jsx`
- Modify: `frontend/src/pages/CartPage.jsx`
- Modify: `frontend/src/pages/ProductDetailPage.jsx`
- Modify: `frontend/src/components/Header.jsx`
- Modify: `frontend/src/App.jsx`
- Modify: `frontend/src/App.test.jsx`

**Interfaces:**
- Consumes: `apiFetch` from `api/client.js` (Task 3); `product` prop shape from Task 4.
- Produces: `useCart()` hook returning `{cart, status, itemCount, addItem(productId, quantity), updateItem(itemId, quantity), removeItem(itemId)}`, and `CartProvider` wrapping the app. Nothing later in this plan depends on these beyond Task 6's manual verification.

- [ ] **Step 1: Write the cart API functions — `frontend/src/api/cart.js`**

```javascript
import { apiFetch } from './client'

export function getCart() {
  return apiFetch('/cart/')
}

export function addCartItem(productId, quantity = 1) {
  return apiFetch('/cart/items/', {
    method: 'POST',
    body: JSON.stringify({ product_id: productId, quantity }),
  })
}

export function updateCartItem(itemId, quantity) {
  return apiFetch(`/cart/items/${itemId}/`, {
    method: 'PATCH',
    body: JSON.stringify({ quantity }),
  })
}

export function removeCartItem(itemId) {
  return apiFetch(`/cart/items/${itemId}/`, { method: 'DELETE' })
}
```

- [ ] **Step 2: Write the failing test for `CartContext` — `frontend/src/context/CartContext.test.jsx`**

```jsx
import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import * as cartApi from '../api/cart'
import { CartProvider, useCart } from './CartContext'

vi.mock('../api/cart')

function CartConsumer() {
  const { cart, itemCount, addItem } = useCart()
  return (
    <div>
      <span data-testid="count">{itemCount}</span>
      <button onClick={() => addItem(1, 1)}>Add</button>
      <ul>
        {cart.items.map((item) => (
          <li key={item.id}>{item.product.name}</li>
        ))}
      </ul>
    </div>
  )
}

describe('CartProvider', () => {
  it('loads the cart on mount', async () => {
    cartApi.getCart.mockResolvedValue({
      items: [{ id: 1, quantity: 2, product: { name: 'Widget' } }],
      total: '19.98',
    })

    render(
      <CartProvider>
        <CartConsumer />
      </CartProvider>,
    )

    expect(await screen.findByText('Widget')).toBeInTheDocument()
    expect(screen.getByTestId('count')).toHaveTextContent('2')
  })

  it('refreshes the cart after addItem resolves', async () => {
    cartApi.getCart
      .mockResolvedValueOnce({ items: [], total: '0.00' })
      .mockResolvedValueOnce({
        items: [{ id: 1, quantity: 1, product: { name: 'Widget' } }],
        total: '9.99',
      })
    cartApi.addCartItem.mockResolvedValue({ id: 1, quantity: 1 })

    render(
      <CartProvider>
        <CartConsumer />
      </CartProvider>,
    )

    await screen.findByTestId('count')
    await act(async () => {
      screen.getByText('Add').click()
    })

    expect(await screen.findByText('Widget')).toBeInTheDocument()
  })
})
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `cd frontend && npm run test -- CartContext.test.jsx`
Expected: FAIL — `./CartContext` doesn't exist yet.

- [ ] **Step 4: Write `frontend/src/context/CartContext.jsx`**

```jsx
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
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `cd frontend && npm run test -- CartContext.test.jsx`
Expected: PASS.

- [ ] **Step 6: Write the failing test for `CartItemRow` — `frontend/src/components/CartItemRow.test.jsx`**

```jsx
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import CartItemRow from './CartItemRow'

describe('CartItemRow', () => {
  const item = { id: 1, quantity: 2, line_total: '19.98', product: { name: 'Widget' } }

  it('renders product name, quantity, and line total', () => {
    render(<CartItemRow item={item} onUpdateQuantity={vi.fn()} onRemove={vi.fn()} />)

    expect(screen.getByText('Widget')).toBeInTheDocument()
    expect(screen.getByDisplayValue('2')).toBeInTheDocument()
    expect(screen.getByText('$19.98')).toBeInTheDocument()
  })

  it('calls onRemove with the item id when Remove is clicked', () => {
    const onRemove = vi.fn()
    render(<CartItemRow item={item} onUpdateQuantity={vi.fn()} onRemove={onRemove} />)

    fireEvent.click(screen.getByText('Remove'))

    expect(onRemove).toHaveBeenCalledWith(1)
  })
})
```

- [ ] **Step 7: Run the test to verify it fails**

Run: `cd frontend && npm run test -- CartItemRow.test.jsx`
Expected: FAIL — `./CartItemRow` doesn't exist yet.

- [ ] **Step 8: Write `frontend/src/components/CartItemRow.jsx`**

```jsx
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
```

- [ ] **Step 9: Run the test to verify it passes**

Run: `cd frontend && npm run test -- CartItemRow.test.jsx`
Expected: PASS.

- [ ] **Step 10: Wire up `CartPage`, `Header`, `ProductDetailPage`, and `App`**

`frontend/src/pages/CartPage.jsx`:
```jsx
import CartItemRow from '../components/CartItemRow'
import { useCart } from '../context/CartContext'

export default function CartPage() {
  const { cart, status, updateItem, removeItem } = useCart()

  if (status === 'loading') return <p>Loading cart…</p>
  if (status === 'error') return <p>Couldn't load your cart. Please try again.</p>
  if (cart.items.length === 0) return <p>Your cart is empty.</p>

  return (
    <>
      <ul className="cart-items">
        {cart.items.map((item) => (
          <CartItemRow key={item.id} item={item} onUpdateQuantity={updateItem} onRemove={removeItem} />
        ))}
      </ul>
      <p>Total: ${cart.total}</p>
    </>
  )
}
```

`frontend/src/components/Header.jsx`:
```jsx
import { Link } from 'react-router-dom'
import { useCart } from '../context/CartContext'

export default function Header() {
  const { itemCount } = useCart()
  return (
    <header>
      <nav>
        <Link to="/">Shop</Link>
        <Link to="/cart">Cart ({itemCount})</Link>
      </nav>
    </header>
  )
}
```

`frontend/src/pages/ProductDetailPage.jsx` (adds the "Add to cart" button on top of Task 4's version):
```jsx
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { getProduct } from '../api/products'
import { useCart } from '../context/CartContext'

export default function ProductDetailPage() {
  const { slug } = useParams()
  const { addItem } = useCart()
  const [product, setProduct] = useState(null)
  const [status, setStatus] = useState('loading')
  const [addStatus, setAddStatus] = useState('idle')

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

  const handleAddToCart = () => {
    setAddStatus('adding')
    addItem(product.id, 1)
      .then(() => setAddStatus('added'))
      .catch(() => setAddStatus('error'))
  }

  return (
    <article>
      {product.image && <img src={product.image} alt={product.name} />}
      <h2>{product.name}</h2>
      <p>{product.description}</p>
      <p>${product.price}</p>
      <p>{product.stock > 0 ? `${product.stock} in stock` : 'Out of stock'}</p>
      <button onClick={handleAddToCart} disabled={product.stock === 0 || addStatus === 'adding'}>
        Add to cart
      </button>
      {addStatus === 'added' && <p>Added to cart.</p>}
      {addStatus === 'error' && <p>Couldn't add to cart.</p>}
    </article>
  )
}
```

`frontend/src/App.jsx` (wraps everything in `CartProvider` so `Header` can call `useCart`):
```jsx
import { Route, Routes } from 'react-router-dom'
import Header from './components/Header'
import { CartProvider } from './context/CartContext'
import ProductDetailPage from './pages/ProductDetailPage'
import ProductListPage from './pages/ProductListPage'
import CartPage from './pages/CartPage'

export default function App() {
  return (
    <CartProvider>
      <Header />
      <main>
        <Routes>
          <Route path="/" element={<ProductListPage />} />
          <Route path="/products/:slug" element={<ProductDetailPage />} />
          <Route path="/cart" element={<CartPage />} />
        </Routes>
      </main>
    </CartProvider>
  )
}
```

- [ ] **Step 11: Update `frontend/src/App.test.jsx` to mock the cart API (avoids a real network call now that `Header` reads `useCart`)**

```jsx
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import * as cartApi from './api/cart'
import App from './App'

vi.mock('./api/cart')

describe('App', () => {
  it('renders the header nav links', async () => {
    cartApi.getCart.mockResolvedValue({ items: [], total: '0.00' })

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: 'Shop' })).toBeInTheDocument()
    expect(await screen.findByText(/Cart \(0\)/)).toBeInTheDocument()
  })
})
```

- [ ] **Step 12: Run the full frontend test suite**

Run: `cd frontend && npm run test`
Expected: PASS — every test from Tasks 3-5 green.

- [ ] **Step 13: Commit**

```bash
git add frontend/src
git commit -m "feat: add cart context, cart page, and add-to-cart flow"
```

---

### Task 6: Integration — seed data and manually verify the end-to-end flow

**Files:** none (verification only; fix forward in the relevant file above if something's broken)

- [ ] **Step 1: Run the full backend test suite**

Run: `cd backend && python manage.py test -v 2`
Expected: PASS — 11 tests green (Tasks 1-2).

- [ ] **Step 2: Run the full frontend test suite**

Run: `cd frontend && npm run test`
Expected: PASS — all tests from Tasks 3-5 green.

- [ ] **Step 3: Create a superuser for the admin**

Run: `cd backend && python manage.py createsuperuser`
Expected: prompts for username/email/password; completes without error.

- [ ] **Step 4: Start both dev servers**

Terminal 1: `cd backend && python manage.py runserver`
Terminal 2: `cd frontend && npm run dev`
Expected: backend serving on `http://localhost:8000`, frontend on `http://localhost:5173`.

- [ ] **Step 5: Seed products via the admin**

Visit `http://localhost:8000/admin/`, log in, and add at least 3 `Product` rows under Products: e.g. one `active=True` with `stock=5`, one `active=True` with `stock=0` (to see "Out of stock"), one `active=False` (to confirm it's hidden from the storefront).

- [ ] **Step 6: Manually verify the flow in the browser**

Visit `http://localhost:5173` and confirm:
- The product list shows only the two active products, not the inactive one.
- Clicking a product opens its detail page with correct name/price/description/stock.
- The out-of-stock product's "Add to cart" button is disabled.
- Adding the in-stock product to the cart updates the header badge count.
- The cart page lists the item with the correct line total; changing the quantity input updates the line total and header badge; clicking Remove empties the cart and shows "Your cart is empty."
- Reloading the page (`F5`) keeps the cart contents (proves the session cookie is persisting the cart).

- [ ] **Step 7: Commit any fixes made during verification**

If Step 6 surfaced a bug, fix it in the relevant file from Tasks 1-5, re-run the affected test suite, then:
```bash
git add <fixed files>
git commit -m "fix: <describe the bug found during manual verification>"
```
If nothing needed fixing, skip this step — there's nothing to commit.

---
