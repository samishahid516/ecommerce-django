# Admin Dashboard — Design

## Context

Fourth sub-project of the ecommerce platform, building on browse+cart
(slice 1), user accounts (slice 2), and orders+checkout (slice 3).
Requested against two reference screenshots — a Daraz/Amazon-style
storefront and an "EzMart" admin dashboard (Dashboard, Orders,
Products, Customers, Reports, Discounts, Integrations, Help,
Settings). The storefront reference was addressed by slices 1-3
already having a working header, product grid, cart, and (per slice
3) an "Orders" link. This spec covers only the second reference: a
real admin dashboard, now that orders exist to actually report on.

Several items on the EzMart sidebar don't apply to this project as-is
and are explicitly excluded (see Non-goals) rather than faked with
placeholder numbers.

## Goals

- Staff (Django's `is_staff` flag) can sign in to a dedicated admin
  area separate from the customer-facing storefront.
- A dashboard overview shows real, computed numbers: total sales,
  total orders, total products, total customers, and a revenue/order
  count chart over the last 14 days.
- Staff can manage orders: view every order across every customer,
  mark a pending order delivered, or cancel it (restoring stock via
  the exact same safe mechanism the customer-facing cancel uses).
- Staff can manage products: list (including inactive/out-of-stock),
  create, and edit — including uploading a product image directly
  from the browser.
- Staff can view a customer list: name, email, join date, order
  count, total spent.

## Non-goals

- **Total Visitors / Traffic Sources / Convertion Rate funnel** — none
  of this project's infrastructure tracks page views, sessions, or
  referrers. Building that out is a separate, much larger feature;
  faking these numbers would be actively dishonest. Not built, not
  stubbed with placeholder data.
- **Monthly Target gauge** — there's no target-setting feature and no
  natural source for "the target"; would be an arbitrary invented
  number. Not built.
- **Top Categories donut** — the catalog is still flat (an explicit
  non-goal from slice 1). Not built.
- **Discounts / Integrations** — Discounts would need the (currently
  empty, unbuilt) `coupons` app; Integrations has no real meaning for
  this project. Both are separate future work, not this slice.
- **A new staff-role/permission model** — reuses Django's built-in
  `is_staff`, already on every `User`. No new model.
- **Customer detail page, product search/filtering, bulk actions** —
  not requested; can be added later without restructuring anything
  built here.

## Architecture

Access control reuses Django's built-in `is_staff` flag via DRF's
existing `rest_framework.permissions.IsAdminUser` — no new model, no
new field beyond exposing it. `account.ProfileSerializer` gains one
read-only field, `is_staff` (sourced from `user.is_staff`), so the
frontend can gate routes on it without a separate lookup.

New staff-only endpoints live inside each feature's existing app
(`products`, `orders`, `account`) rather than a new dedicated app —
consistent with how this project is already organized by feature, not
by "who calls it." They're mounted under a `/api/admin/` URL prefix
via `api/urls.py`, the same aggregation pattern already used for
`products/`, `cart/`, `account/`, `orders/`.

Admin order actions reuse the exact mechanism the customer-facing
cancel already uses (`orders.services.adjust_stock`, and the
conditional-status-UPDATE pattern from `OrderCancelView`) rather than
a second implementation of the same race-sensitive logic — the whole
point of extracting that mechanism during the orders slice's final
review was so it would have exactly one home.

Frontend: a separate `AdminLayout` (sidebar nav, distinct visual shell
from the customer-facing top-nav) wraps everything under `/admin`. A
`<RequireStaff>` guard redirects a signed-out visitor to `/login` and
a signed-in non-staff visitor to `/` (home) — the admin section simply
doesn't exist for a regular customer, same as `/account` doesn't
exist for a signed-out visitor today.

## Backend

### `account` app

- `ProfileSerializer` gains `is_staff = serializers.BooleanField(source='user.is_staff', read_only=True)`, added to its `Meta.fields`. This is the only change to the existing account API — everything else in this spec is additive.
- `GET /api/admin/customers/` (new view, `IsAdminUser`): paginated list of every `User`, each row: `name` (same derivation as `ProfileSerializer.get_name`), `email`, `date_joined`, `order_count` (annotated `Count`), `total_spent` (annotated `Sum` of their non-cancelled orders' `total`, defaulting to `'0.00'` via the existing `money()` convention).

### `products` app

- `GET/POST /api/admin/products/`, `GET/PATCH /api/admin/products/<id>/` (new views, `IsAdminUser`): full CRUD over `Product`, unfiltered by `active` (unlike the public `ProductListView`/`ProductDetailView`, which only ever show active products). Accepts `multipart/form-data` so `image` can be uploaded in the same request as the other fields. Reuses a serializer with `image` writable (the existing `ProductListSerializer`/`ProductDetailSerializer` are read-heavy and image-read-only; this is a new `ProductAdminSerializer` with all fields writable, `slug` auto-derivable from `name` if not supplied — matching the existing admin's `prepopulated_fields` convenience, now done in the serializer since there's no Django form to prepopulate).

### `orders` app

- `GET /api/admin/orders/` (new view, `IsAdminUser`): every order, any user, paginated, newest first — same `OrderSerializer` as the customer-facing endpoints (already includes everything needed; no new serializer).
- `GET /api/admin/orders/<id>/` (new view, `IsAdminUser`): any order's detail, no ownership filter (`OrderDetailView`'s customer-facing version filters `user=request.user`; this admin version doesn't).
- `POST /api/admin/orders/<id>/deliver/` (new view, `IsAdminUser`): conditional status UPDATE (`pending` → `delivered`), same "check rows affected" pattern as cancel; 400 if the order isn't currently `pending`.
- `POST /api/admin/orders/<id>/cancel/` (new view, `IsAdminUser`): identical logic to the existing customer-facing `OrderCancelView`, minus the ownership filter. Confirmed the cancel orchestration (conditional status UPDATE + per-item `adjust_stock` restore) currently lives inline inside `OrderCancelView.post` — `products.services.adjust_stock` is the only piece already shared. This slice extracts that orchestration into `orders/services.py` as `cancel_order(order)` (returns the updated order, or raises/returns a sentinel the caller turns into 400 if the order wasn't `pending`), and both `OrderCancelView` (customer-facing, ownership-filtered) and this new admin view call it — one place owns the race-safe mechanism, not two.
- `GET /api/admin/stats/` (new view, `IsAdminUser`):
  - `total_sales`: `money()`-formatted sum of `total` across all orders where `status != cancelled`.
  - `total_orders`: count of all `Order` rows, every status.
  - `total_products`, `total_customers`: simple counts.
  - `revenue_series`: last 14 calendar days, each `{date, revenue, order_count}` — `revenue` is the same non-cancelled-total sum bucketed by `TruncDate('created_at')`, `order_count` is all orders placed that day regardless of status. Days with no orders appear with `revenue: '0.00', order_count: 0` (a real zero, not an omitted day — so the chart's x-axis is contiguous).

### Backend testing

Per endpoint: `IsAdminUser` enforced (403/401 for a non-staff or anonymous caller, tested the same way the account slice tested `IsAuthenticated`); products admin CRUD including creating with an uploaded image and confirming the public endpoint still hides inactive ones; orders admin list/detail see orders across multiple users (unlike the customer-facing versions); deliver/cancel transition correctness (same cases as the customer-facing cancel: happy path, already-non-pending 400, stock restored on cancel) plus confirming these reuse the shared mechanism rather than duplicating it; customers list numbers (order count, total spent) computed correctly against a fixture with multiple orders including a cancelled one (must not count toward `total_spent`); stats endpoint's `total_sales`/`total_orders` and a `revenue_series` with a gap day (asserting the gap day is present with zeros, not skipped).

## Frontend

### `AdminLayout` and routing

A sidebar shell (`AdminLayout.jsx`) distinct from the storefront's top-nav `Header`, with nav links to Dashboard/Orders/Products/Customers. Routes: `/admin`, `/admin/orders`, `/admin/orders/:id`, `/admin/products`, `/admin/products/new`, `/admin/products/:id/edit`, `/admin/customers` — all wrapped in `<RequireStaff>`, which reads `useAuth()`'s `user`/`status` (now carrying `is_staff`) and redirects to `/login` (signed out) or `/` (signed in, not staff) exactly like the existing auth guards do for `/account`, `/checkout`, `/orders`.

### Pages

- `AdminDashboardPage` (`/admin`): four stat cards (reusing the existing `.stock-badge`-adjacent card styling conventions) and a `RevenueChart` component — a small, dependency-free inline SVG polyline (no new npm package), fed by `revenue_series`.
- `AdminOrdersPage` (`/admin/orders`) / `AdminOrderDetailPage` (`/admin/orders/:id`): same list/detail patterns as the customer-facing `OrdersPage`/`OrderDetailPage` (including the same pagination fix those pages already have), plus a customer identifier column/field (email) since these span all users, and Deliver/Cancel buttons gated on `status === 'pending'`.
- `AdminProductsPage` (`/admin/products`): list of all products (active and inactive), paginated, each linking to its edit page, plus a "New Product" button.
- `AdminProductFormPage` (`/admin/products/new` and `/admin/products/:id/edit`, one component handling both): name, slug (auto-filled from name, editable), description, price, stock, active toggle, and a file input for image upload (`multipart/form-data`).
- `AdminCustomersPage` (`/admin/customers`): list — name, email, joined date, order count, total spent.

### Frontend testing

Same Testing-Library-driven, real-rendered-output convention as the rest of the app: `RequireStaff` redirect behavior (signed out → `/login`, signed in non-staff → `/`, signed in staff → renders children); each admin page's list/loading/error/empty states; the product form's create and edit flows including a file input; deliver/cancel button behavior on the admin order detail page.

## Open questions

None outstanding — resolved during brainstorming (is_staff-based
access, endpoints inside existing apps under `/api/admin/`, reusing
the existing safe cancel mechanism, real-data-only dashboard metrics
with vanity metrics explicitly excluded, image upload included,
dependency-free SVG chart).
