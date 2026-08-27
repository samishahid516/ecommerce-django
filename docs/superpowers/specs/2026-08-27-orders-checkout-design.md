# Orders & Checkout — Design

## Context

Third sub-project of the ecommerce platform, building on storefront
slice 1 (browse + session cart) and slice 2 (user accounts). The
request that motivated this slice was two reference screenshots — a
Daraz/Amazon-style storefront (with an "Orders" link in the header,
category sidebar, deals section) and an admin dashboard (Orders,
Products, Customers, Reports, revenue charts). Both imply a real
Orders system that doesn't exist yet — there's nothing to check out,
nothing to report on, and no "Orders" page to link to.

This spec covers only **Orders & Checkout**: turning a cart into a
placed order, order history, and cancellation. The storefront
homepage restyle (category sidebar, hero banner, deals-of-the-day,
recently viewed, suggestions) and the admin dashboard (Products/
Customers pages, revenue analytics, reports) are separate, larger
follow-on slices — decomposed out during brainstorming — that both
depend on this one existing first. Neither is in scope here.

## Goals

- A logged-in user with items in their cart can place an order.
- Placing an order snapshots product name/price at that moment (a
  later price change or product edit never rewrites past orders),
  validates and decrements stock, and empties the cart.
- A user can view their order history and a single order's detail.
- A user can cancel an order while it's still `pending`, which
  restores the reserved stock.
- Checkout uses the shipping address already on the account Profile
  (slice 2) — no separate address form to build.

## Non-goals

- Real payment processing (Stripe/PayPal/etc.) — this slice is Cash
  on Delivery only; a real gateway integration is a future slice.
- Admin/staff order management UI (marking delivered, refunds) — for
  now, Django admin is sufficient for manual status changes; a real
  admin dashboard is the next slice.
- The storefront homepage restyle (categories, deals, recently
  viewed, suggestions) — separate slice.
- Multiple shipping addresses, partial-cart checkout, order editing
  after placement, guest (non-logged-in) checkout, email
  notifications, invoices/PDF receipts.

## Architecture

A new `orders` app. Checkout requires authentication — the existing
account system (slice 2) makes this the simplest path, and there's no
guest-cart-to-guest-order design to build. `POST /api/orders/` is the
single state-changing entry point: given the caller's current cart, it
validates (cart non-empty, each item's quantity still ≤ current
stock, the caller's `Profile` has a complete address), then atomically
creates an `Order` + one `OrderItem` per cart item (copying product
name and price into the `OrderItem` rather than only referencing the
`Product`), decrements each product's `stock`, and empties the cart.
If any validation fails, nothing is created and nothing is decremented
— it's all-or-nothing.

Order status is a small three-state machine: `pending` (just placed)
→ `cancelled` (customer-initiated, only while `pending`) or
`delivered` (set manually via Django admin in this slice — there's no
staff UI yet). Cancelling restores each `OrderItem`'s quantity back to
the corresponding `Product.stock`.

## Backend

### `orders` app

- `Order` model: `user` (FK, required), `status` (`pending` default,
  `cancelled`, `delivered`), `created_at`, a shipping-address snapshot
  (`shipping_name`, `shipping_phone`, `address_line1`,
  `address_line2`, `city`, `postal_code`, `country` — copied from the
  `Profile` at order time, same reasoning as the price snapshot: a
  later profile edit shouldn't rewrite a past order's shipping
  record), `total` (stored, computed at creation — same money-string
  convention as the cart's `total`/`line_total`).
- `OrderItem` model: `order` (FK, `related_name='items'`), `product`
  (FK, `on_delete=PROTECT` — an order must keep referencing which
  product it was, even if that product is later deleted; `PROTECT`
  makes deleting a product with existing orders a deliberate, visible
  decision rather than a silent cascade), `product_name` (snapshot),
  `unit_price` (snapshot), `quantity`, computed `line_total`.

### API (`/api/orders/`)

- `POST /api/orders/` — validates (see Architecture), creates the
  order, decrements stock, empties the cart, returns the order
  (including its items) with 201. Failure modes: empty cart → 400;
  any item's quantity exceeds current stock → 400 naming the product;
  incomplete profile address → 400 telling the caller to complete
  their profile.
- `GET /api/orders/` — the caller's own orders, newest first,
  paginated (same `PageNumberPagination` convention as products).
- `GET /api/orders/<id>/` — the caller's own order detail; 404 for an
  order belonging to someone else (same cross-user isolation pattern
  as the cart's `CartItemDetailView`).
- `POST /api/orders/<id>/cancel/` — 200 + updated order if currently
  `pending`; 400 if already `cancelled`/`delivered`; restores stock
  for each item.

### Backend testing

`APITestCase`s: successful checkout (order created, cart emptied,
stock decremented, snapshot fields correct); empty-cart checkout →
400; over-stock item at checkout time → 400, nothing created, stock
unchanged; incomplete-profile-address checkout → 400; order list/
detail ownership isolation (another user's order 404s); cancel while
pending succeeds and restores stock; cancel a non-pending order →
400.

## Frontend

- `api/orders.js`: `getOrders()`, `getOrder(id)`, `placeOrder()`,
  `cancelOrder(id)`.
- `CheckoutPage` (`/checkout`): cart summary (reusing the existing
  cart-item display conventions), the account's shipping address
  (read-only display with a link to `/account` if incomplete), a
  "Place Order" button. Success navigates to the new order's detail
  page; failure (e.g. incomplete address, stock changed) shows the
  backend's message inline, matching the existing error-display
  convention used elsewhere in the app.
- `OrdersPage` (`/orders`): the user's order history as a list —
  order number, date, status, total — each linking to its detail
  page.
- `OrderDetailPage` (`/orders/:id`): items, shipping address,
  status, total, and a "Cancel Order" button shown only while
  `pending`.
- `Header`: gains an "Orders" link (signed-in only) — this is the
  `Header` link from the reference screenshot's top nav, now
  meaningful because there's something for it to point to.
- `CartPage` gains a "Checkout" button (only enabled with items in
  the cart) linking to `/checkout`.

### Visual styling

The two reference screenshots are style references for the *next*
slices (storefront restyle, admin dashboard) more than this one, but
this slice's new pages (Checkout, Orders, Order detail) will follow
the existing design system already established in `index.css` (the
purple/orange palette, card styling with shadows, pill status badges
matching the existing `.stock-badge` pattern) rather than introducing
new colors or a new visual language — consistent styling across the
whole app, not a piecemeal reskin. `Header`'s new "Orders" link
matches the reference screenshot's placement (next to the cart link).

### Frontend testing

`CheckoutPage`/`OrdersPage`/`OrderDetailPage` rendering + interaction
tests (mocking `api/orders.js`), following the same
Testing-Library-driven, real-rendered-output convention as the rest
of the app. `Header` test extended to cover the "Orders" link
appearing only when signed in.

## Open questions

None outstanding — resolved during brainstorming (COD only, no real
payment gateway; cancellation allowed while pending; login required
for checkout; no traffic/analytics vanity metrics — not part of this
slice at all).
