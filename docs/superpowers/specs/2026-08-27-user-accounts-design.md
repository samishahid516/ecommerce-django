# User Accounts — Design

## Context

This is the second sub-project of the ecommerce platform, building on
storefront slice 1 (browse + anonymous session cart — see
`2026-08-27-storefront-browse-cart-design.md`). That slice's cart is
identified purely by a Django session key; there is no concept of a user
account anywhere in the project yet.

The request driving this slice ("user accounts", "admin panel tracking
everything", "a user page like Amazon or Daraz") spans several
independent subsystems. This spec covers only the first and most
foundational piece: **user accounts** — register, login, logout, and a
basic profile. Orders/checkout, a real admin dashboard, and a full
account page (order history, saved addresses used at checkout) are
separate follow-on slices that build on this one; they are explicitly
out of scope here.

## Goals

- A visitor can register with name, email, and password (no separate
  "username" concept exposed to them).
- A registered user can log in with email + password and log out.
- A logged-in user has a profile (name, email, phone, shipping address)
  they can view and edit.
- The anonymous session cart from before login is preserved: on
  login/register, its items merge into the user's account cart.
- Session cookies gain real CSRF protection, closing a gap left open by
  slice 1 (anonymous requests bypass Django's CSRF check, so slice 1
  never actually exercised it).

## Non-goals

- Password reset / "forgot password" (needs an email backend — separate
  future piece).
- Email verification.
- Social login (Google/Facebook, etc.).
- Orders, checkout, order history (next slice).
- Admin dashboard beyond Django's default `/admin/` (later slice, once
  there are orders to track).
- A custom Django user model — the built-in `django.contrib.auth.User`
  is used as-is. Nothing else in the project references `User` yet, so
  this is the last safe point to swap it, but doing so is unnecessary
  complexity for what this slice needs.

## Architecture

Session-based auth, reusing the exact session/cookie infrastructure the
cart already uses (`django.contrib.sessions`, `SessionAuthentication`).
Login/register call Django's `login(request, user)`, which attaches the
authenticated user to the existing session — no tokens for the frontend
to store.

**Email-based identity, username-based storage.** Django's built-in
`User` model requires a `username` (its `USERNAME_FIELD`), but nothing
in this slice's UI should expose "pick a username" to the visitor.
Registration derives a unique `username` internally from the email's
local part (e.g. `sami@gmail.com` → `sami`, `sami2` if taken), and login
looks the user up by `email` before authenticating by their derived
`username` + password. Email uniqueness is enforced at the serializer
level (`User.objects.filter(email=...).exists()`); Django's own `User`
table has no unique constraint on `email`, and this slice does not
attempt to add one via a migration against a model in another app —
worth knowing as an accepted limitation (a race between two concurrent
registrations with the same email is only prevented at the DB level via
`username`'s uniqueness landing first, not `email`'s).

**Cart merge on login.** `Cart` gains a nullable `user` FK (plain FK,
not `unique=True` — the "one active cart per user" invariant is kept at
the application level in `get_or_create_cart`, not the DB, so a stray
duplicate row can't produce an integrity error mid-merge). On successful
login/register, if the request arrived with an anonymous session cart
containing items, those items are merged into the user's cart (summing
quantities per product, clamped to each product's current stock), and
the anonymous cart row is deleted. If the user has no existing cart, the
anonymous cart's items are simply reassigned to them.

**Real CSRF cookies, finally.** Slice 1 left this genuinely broken: no
view in the project called `ensure_csrf_cookie`/`get_token`, so the
`csrftoken` cookie the frontend's `apiFetch` reads was never actually
issued — it worked by accident because anonymous DRF requests skip CSRF
enforcement entirely. Once a real authenticated session exists, DRF's
`SessionAuthentication` *does* enforce CSRF on unsafe methods. This
slice adds `GET /api/account/csrf/`, a trivial view that calls
`django.middleware.csrf.get_token(request)` to set the cookie, and the
frontend calls it once on app load (before any mutating request can
happen).

## Backend

### `account` app

- `Profile` model: `user` (`OneToOneField` to `User`, `on_delete=CASCADE`,
  `related_name='profile'`), `phone` (blank), `address_line1` (blank),
  `address_line2` (blank), `city` (blank), `postal_code` (blank),
  `country` (blank). Everything but `user` is optional — nobody is
  forced to supply a shipping address just to create an account.
- Registered in Django admin as an inline on `User`'s admin (or its own
  registration — implementation's call), so profiles are visible
  alongside users for manual inspection.

### Serializers

- `RegisterSerializer`: `name`, `email`, `password` (write-only, run
  through Django's configured `AUTH_PASSWORD_VALIDATORS`). Validates
  `email` is not already registered. On save: splits `name` into
  `first_name`/`last_name` (naive split on first space — acceptable for
  this slice), derives a unique `username`, creates the `User` (hashed
  password via `set_password`) and an empty `Profile`.
- `LoginSerializer`: `email`, `password`. `validate()` looks up the
  `User` by `email` (case-insensitive), calls Django's `authenticate()`
  with the resolved `username` + password, and raises a single generic
  "Invalid email or password." validation error for both "no such
  email" and "wrong password" — never reveals which one to avoid
  leaking whether an email is registered.
- `ProfileSerializer`: `name` (derived from `first_name`/`last_name` on
  read; same naive split-on-write as registration), `email` (read-only —
  changing email is out of scope for this slice), `phone`,
  `address_line1`, `address_line2`, `city`, `postal_code`, `country`.

### Views (`account/views.py`) and URLs (`account/urls.py`, mounted at
`/api/account/` via `api/urls.py`)

- `GET /api/account/csrf/` — `@ensure_csrf_cookie`, returns `{}`.
- `POST /api/account/register/` — validates via `RegisterSerializer`,
  creates the user, calls `login(request, user)`, merges the anonymous
  cart (see below), returns `ProfileSerializer(profile).data` with 201.
- `POST /api/account/login/` — validates via `LoginSerializer`, calls
  `login(request, user)`, merges the anonymous cart, returns the
  profile with 200. Invalid credentials → 400 with the generic message
  above.
- `POST /api/account/logout/` — requires authentication; calls
  `logout(request)`; 204.
- `GET /api/account/profile/` — requires authentication (401 if not);
  returns the current user's profile.
- `PATCH /api/account/profile/` — requires authentication; partial
  update via `ProfileSerializer`.

### Cart merge (`cart/services.py`)

`get_or_create_cart(request)` changes to:
- If `request.user.is_authenticated`: get-or-create the `Cart` by
  `user=request.user`. If the request also carries a session with an
  existing anonymous `Cart` (`session_key` matches and it has no
  `user`), merge: for each of its `CartItem`s, add the quantity to the
  matching item in the user's cart (creating one if absent), clamped to
  the product's `stock`; then delete the anonymous cart. This merge only
  needs to run once, from the register/login views (not on every
  `get_or_create_cart` call) — those views call a dedicated
  `merge_session_cart_into_user(request, user)` helper directly, since
  by the time a later request arrives the session's anonymous cart is
  already gone.
- Otherwise: unchanged from slice 1 (session-key-based).

### Settings

- `account` added to `INSTALLED_APPS`.
- No new settings needed for CSRF — Django's defaults already put
  `CsrfViewMiddleware` in `MIDDLEWARE` (from the original `startproject`
  scaffold); this slice's `ensure_csrf_cookie` view is what was missing,
  not configuration.

### Backend testing

`APITestCase` per concern:
- Register: success creates `User`+`Profile` and logs the caller in
  (subsequent `GET /api/account/profile/` in the same test client
  succeeds); duplicate email → 400; weak password → 400 (validators
  fire).
- Login: correct email+password → 200 + session established; wrong
  password → 400 generic message; unknown email → 400 same generic
  message (not distinguishable from wrong-password in the response).
- Logout: authenticated → 204 and the session no longer authenticates
  subsequent profile requests; unauthenticated → 401/403.
- Profile: `GET` unauthenticated → 401; `GET`/`PATCH` authenticated →
  correct data / correctly updated.
- Cart merge: anonymous cart with items → login → user's cart contains
  the merged items; merge respects stock clamping when the user already
  had an overlapping item; login with no anonymous cart doesn't error.

## Frontend

### `AuthContext` (`frontend/src/context/AuthContext.jsx`)

Same shape as `CartContext`: loads `GET /api/account/profile/` on
mount — a 401 is treated as "signed out" (`user: null`), not an error
state, since it's the expected response for most visitors. Exposes
`{user, status, register(name, email, password), login(email,
password), logout()}` — these three only perform the auth API call and
update `AuthContext`'s own state; they do not know about the cart.

`CartContext` gains one addition: `refresh` (already its internal
function, currently private) is added to its exposed value, so
`{cart, status, itemCount, addItem, updateItem, removeItem, refresh}`.
`AuthProvider` and `CartProvider` both wrap `App` as siblings (neither
nested inside the other — no cross-context dependency). `LoginPage` and
`RegisterPage` are the only places that know about both: each calls
`useAuth()` and `useCart()`, and on a successful `login()`/`register()`
call, calls `cart.refresh()` before navigating away. This keeps
`AuthContext` and `CartContext` independently testable (neither mocks
the other) at the cost of both call sites needing the two-line
"call auth, then call cart.refresh()" sequence — an acceptable, explicit
duplication over a hidden cross-context call.

App boot order: before either context's first fetch, call
`GET /api/account/csrf/` once (e.g. in `main.jsx` or a top-level effect
in `App.jsx`) so the CSRF cookie exists before any POST/PATCH/DELETE.

### Pages

- `LoginPage` (`/login`): email + password fields, submit → `login()`,
  redirect to `/` (or back to wherever they came from) on success,
  inline error on failure.
- `RegisterPage` (`/register`): name + email + password fields, same
  success/error pattern as login.
- `AccountPage` (`/account`): shows profile fields in a form (name,
  phone, address); redirects to `/login` if `AuthContext.status` is
  `'ready'` and `user` is `null`. Save → `PATCH` via a new
  `api/account.js` client function.

### `Header`

Shows "Log in" (linking to `/login`) when signed out, or the user's
first name + "Log out" (calls `logout()`, then redirects to `/`) plus a
link to `/account` when signed in.

### Testing

`AuthContext` tests (mocked `api/account.js`) mirroring `CartContext`'s
test shape: loads profile on mount, 401 → signed-out state (not an
error), `login`/`register`/`logout` update state correctly. Rendering
tests for `LoginPage`/`RegisterPage` covering the validation-error
display path. `Header` test extended to cover both signed-in and
signed-out rendering.

## Open questions

None outstanding — resolved during brainstorming (session-based auth,
cart merges on login, register/login/logout/profile only for this
slice, email-based login with an internally-derived username).
