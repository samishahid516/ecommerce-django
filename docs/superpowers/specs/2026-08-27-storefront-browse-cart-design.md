# Storefront Slice 1: Product Browsing + Session Cart — Design

## Context

The project is a fresh Django + React ecommerce platform. The Django
project (`backend/`) currently has empty app stubs for `account`,
`api`, `cart`, `core`, `coupons`, `orders`, `payments`, `products`, and
`wishlist` — none are registered in `INSTALLED_APPS`, there is no REST
framework installed, and no models/serializers/URLs exist yet. The
`frontend/` directory is empty.

"Ecommerce platform" spans several largely independent subsystems
(auth, catalog, cart, checkout/orders, payments, coupons, wishlist).
Rather than design all of it at once, this spec covers the first
sub-project: **browsing products and managing an anonymous,
session-based cart**, end to end (Django REST API + React SPA). Auth,
checkout, payments, coupons, and wishlist are explicitly out of scope
and will each get their own spec later, building on this slice's
patterns (DRF app structure, frontend API client, CORS/session setup).

## Goals

- A shopper can view a list of products and a product detail page.
- A shopper can add a product to a cart, update item quantity, and
  remove an item, without logging in.
- The cart persists across page reloads for the same browser session
  (Django session cookie).
- Establish the integration pattern (CORS, session cookie, CSRF
  header) that later slices (auth, checkout) will reuse.

## Non-goals

- User accounts / authentication (next slice).
- Checkout, orders, payments, coupons, wishlist (later slices).
- Product categories, search, filtering (YAGNI for slice 1 — flat
  product list is enough to prove the flow).
- Production deployment / static file serving strategy for the React
  build (decided when we actually deploy).

## Architecture

Two decoupled processes in development:

- Django REST API on `http://localhost:8000`.
- Vite React SPA on `http://localhost:5173`.

The SPA calls the API with `credentials: 'include'` so the Django
session cookie (which identifies the anonymous cart) is sent on every
request. `django-cors-headers` allows the Vite origin with
`CORS_ALLOW_CREDENTIALS = True`. DRF's `SessionAuthentication` enforces
CSRF on unsafe methods, so the SPA fetches the CSRF token (Django sets
it as a readable cookie, `csrftoken`) and sends it back as the
`X-CSRFToken` header on POST/PATCH/DELETE.

Production serving of the built frontend is deliberately undecided —
out of scope for this slice.

## Backend

### New/changed settings (`backend/core/settings.py`, `core/urls.py`)

- Add `rest_framework`, `corsheaders`, and the `products`/`cart` apps
  to `INSTALLED_APPS`.
- Add `corsheaders.middleware.CorsMiddleware` to `MIDDLEWARE` (near
  the top, before `CommonMiddleware`).
- `CORS_ALLOWED_ORIGINS = ["http://localhost:5173"]`,
  `CORS_ALLOW_CREDENTIALS = True`.
- Mount `path('api/', include('api.urls'))` in `core/urls.py`; the
  `api` app becomes a thin router that includes each feature app's
  URLs (`products.urls`, `cart.urls`), keeping routing centralized
  without coupling feature apps to the project root.

### `products` app

- `Product` model: `name`, `slug` (unique), `description`, `price`
  (`DecimalField`), `stock` (`PositiveIntegerField`), `image`
  (`ImageField`, optional), `active` (`BooleanField`, default True).
- Registered in Django admin for manual seeding (no seed
  script/fixture needed at this size).
- `ProductSerializer` (list: id, name, slug, price, image; detail
  additionally includes description and stock).
- Views: `ProductListView` (DRF `ListAPIView`, filtered to
  `active=True`, paginated), `ProductDetailView` (`RetrieveAPIView`,
  lookup by `slug`).
- URLs: `GET /api/products/`, `GET /api/products/<slug>/`.

### `cart` app

- `Cart` model: `session_key` (`CharField`, unique, indexed),
  `created_at`. No `user` field yet — added in the auth slice.
- `CartItem` model: `cart` (FK), `product` (FK), `quantity`
  (`PositiveIntegerField`, min 1), unique together on
  (`cart`, `product`).
- A small helper (`cart/services.py` or a manager method) that
  gets-or-creates the `Cart` for the current request's session key,
  creating the Django session itself if one doesn't exist yet
  (`request.session.save()` to force a key on first visit).
- `CartSerializer` nests `CartItem`s with product summary + line
  total, and exposes a computed cart total.
- Views (DRF `APIView` or a small viewset):
  - `GET /api/cart/` — get-or-create the session's cart, return it.
  - `POST /api/cart/items/` — body `{product_id, quantity}`;
    validates `quantity >= 1` and `quantity <= product.stock`;
    increments if the product is already in the cart.
  - `PATCH /api/cart/items/<id>/` — update quantity (same stock
    validation).
  - `DELETE /api/cart/items/<id>/` — remove the item.
- Error handling: DRF validation errors (400) for bad/out-of-stock
  quantity, 404 for an unknown product or a cart-item id not
  belonging to the current session's cart (never leak other sessions'
  cart-item existence).

### Backend testing

`APITestCase` per app:
- `products`: list returns only active products, detail 404s for
  unknown/inactive slug.
- `cart`: first `GET /api/cart/` creates an empty cart tied to the
  session; add/update/remove item happy paths; adding beyond stock
  returns 400; operating on another session's cart-item id 404s.

## Frontend (`frontend/`, Vite + React, JavaScript)

### Structure

```
frontend/
  src/
    api/
      client.js       # fetch wrapper: base URL, credentials, CSRF header, JSON handling
      products.js      # getProducts(), getProduct(slug)
      cart.js           # getCart(), addItem(), updateItem(), removeItem()
    components/
      Header.jsx         # nav + cart item count badge
      ProductCard.jsx
      CartItemRow.jsx
    pages/
      ProductListPage.jsx
      ProductDetailPage.jsx
      CartPage.jsx
    context/
      CartContext.jsx    # holds cart state + refetch/mutate helpers, used by Header badge and CartPage
    App.jsx               # React Router routes
    main.jsx
```

- React Router: `/` (list), `/products/:slug` (detail), `/cart`.
- `CartContext` wraps the app, loads the cart once on mount, and
  exposes `addItem`/`updateItem`/`removeItem` that call the API and
  update local state — avoids prop-drilling cart count to the header
  without pulling in Redux/Zustand at this size.
- Loading and error states are handled per-page (simple "Loading…" /
  inline error text) — no global error boundary needed yet.

### Frontend testing

Vitest + React Testing Library: `CartContext` add/update/remove
behavior against a mocked API client, and a rendering test for
`ProductCard`/`CartItemRow`. Not full e2e for this slice.

## Open questions

None outstanding — all resolved during brainstorming (backend+frontend
built together, session-based cart, Vite+JS, plain CSS).
