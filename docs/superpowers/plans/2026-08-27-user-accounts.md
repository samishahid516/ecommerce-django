# User Accounts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add real user accounts (register/login/logout/profile) on top of the existing browse+cart slice, with the anonymous session cart merging into the user's account cart on login, and close the CSRF-cookie gap the previous slice left open.

**Architecture:** Session-based auth reusing the exact session/cookie infrastructure the cart already uses — no tokens. Django's built-in `User` model plus a new `Profile` model (phone + shipping address). Registration/login work by email; a `username` is derived internally and never shown to the user. `Cart` gains a nullable `user` FK; `cart/services.py` gains a merge function that folds an anonymous session cart into the user's cart at the moment of login/register, before Django's `login()` cycles the session key. A new `GET /api/account/csrf/` endpoint primes the `csrftoken` cookie the frontend needs once authenticated requests start enforcing CSRF.

**Tech Stack:** Same as slice 1 — Django 6.0.7 / DRF 3.18.0 backend, React (Vite/JS) frontend, Vitest + React Testing Library.

**Spec:** `docs/superpowers/specs/2026-08-27-user-accounts-design.md`

## Global Constraints

- Session-based auth only — no JWT/tokens. `django.contrib.auth.login()`/`logout()` on the existing session.
- No password reset, email verification, or social login this slice.
- Django's built-in `django.contrib.auth.models.User` — no custom user model.
- Registration/login collect `name`/`email`/`password` only; `username` is derived internally from the email and never exposed in any API response or frontend UI.
- Email uniqueness is enforced at the serializer level only (`User.objects.filter(email__iexact=...)`) — `auth.User` has no DB-level unique constraint on `email`, and this slice does not attempt to add one.
- `merge_session_cart_into_user` must run **before** `django.contrib.auth.login()` in both the register and login views — `login()` calls `request.session.cycle_key()`, which would make the anonymous cart's `session_key` unreachable if the merge ran after.
- `python manage.py test` (backend) and `npm run test` (frontend) must stay green before every task's commit.

---

### Task 1: `cart` app — user-linked carts and merge-on-login

**Files:**
- Modify: `backend/cart/models.py`
- Modify: `backend/cart/services.py`
- Modify: `backend/cart/tests.py`

**Interfaces:**
- Produces: `get_or_create_cart(request)` now returns a user-linked cart when `request.user.is_authenticated`. `merge_session_cart_into_user(request, user)` in `backend/cart/services.py` — Task 2's register/login views call this exact function, with this exact signature, before calling `django.contrib.auth.login()`.

- [ ] **Step 1: Update the `Cart` model — `backend/cart/models.py`**

```python
from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models

from products.models import Product


class Cart(models.Model):
    session_key = models.CharField(max_length=40, unique=True, null=True, blank=True, db_index=True)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.CASCADE, related_name='carts',
    )
    created_at = models.DateTimeField(auto_now_add=True)


class CartItem(models.Model):
    cart = models.ForeignKey(Cart, related_name='items', on_delete=models.CASCADE)
    product = models.ForeignKey(Product, on_delete=models.CASCADE)
    quantity = models.PositiveIntegerField(default=1, validators=[MinValueValidator(1)])

    class Meta:
        unique_together = ('cart', 'product')
```

(Only `session_key` gaining `null=True, blank=True` and the new `user` field are changes — `CartItem` is unchanged, shown for context.)

- [ ] **Step 2: Create and run the migration**

Run: `cd backend && python manage.py makemigrations cart && python manage.py migrate`
Expected: a new `cart/migrations/0003_*.py` created and applied with no errors (existing rows keep their `session_key`; `user` defaults to `NULL`).

- [ ] **Step 3: Write the failing tests — append to `backend/cart/tests.py`**

Add these imports at the top (alongside the existing ones):

```python
from django.contrib.auth.models import User
from django.contrib.sessions.backends.db import SessionStore
from django.test import RequestFactory, TestCase

from .services import merge_session_cart_into_user
```

Append these test classes at the end of the file:

```python
class CartAuthenticatedTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='shopper', password='testpass123')
        self.product = Product.objects.create(
            name='Widget', slug='widget', price=Decimal('9.99'), stock=5, active=True,
        )

    def test_authenticated_cart_is_linked_to_user_not_session(self):
        self.client.force_login(self.user)
        response = self.client.get('/api/cart/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        cart = Cart.objects.get(user=self.user)
        self.assertIsNone(cart.session_key)

    def test_authenticated_user_reuses_the_same_cart_across_requests(self):
        self.client.force_login(self.user)
        self.client.post('/api/cart/items/', {'product_id': self.product.id, 'quantity': 1}, format='json')
        self.client.get('/api/cart/')

        self.assertEqual(Cart.objects.filter(user=self.user).count(), 1)


class CartMergeOnLoginTests(TestCase):
    """Tests merge_session_cart_into_user directly, via a RequestFactory request
    with an attached session — the account app's login/register views (Task 2)
    exercise this through the real HTTP flow; this tests the merge logic itself
    in isolation."""

    def setUp(self):
        self.product = Product.objects.create(
            name='Widget', slug='widget', price=Decimal('9.99'), stock=5, active=True,
        )
        self.user = User.objects.create_user(username='shopper', password='testpass123')

    def _request_with_session(self, session_key):
        request = RequestFactory().get('/')
        request.session = SessionStore(session_key=session_key)
        return request

    def test_merge_moves_items_from_anonymous_cart_into_new_user_cart(self):
        session = SessionStore()
        session.create()
        anonymous_cart = Cart.objects.create(session_key=session.session_key)
        CartItem.objects.create(cart=anonymous_cart, product=self.product, quantity=2)

        merge_session_cart_into_user(self._request_with_session(session.session_key), self.user)

        user_cart = Cart.objects.get(user=self.user)
        self.assertEqual(user_cart.items.get(product=self.product).quantity, 2)
        self.assertFalse(Cart.objects.filter(pk=anonymous_cart.pk).exists())

    def test_merge_sums_and_clamps_to_stock_when_already_in_user_cart(self):
        session = SessionStore()
        session.create()
        anonymous_cart = Cart.objects.create(session_key=session.session_key)
        CartItem.objects.create(cart=anonymous_cart, product=self.product, quantity=4)

        user_cart = Cart.objects.create(user=self.user)
        CartItem.objects.create(cart=user_cart, product=self.product, quantity=3)

        merge_session_cart_into_user(self._request_with_session(session.session_key), self.user)

        self.assertEqual(user_cart.items.get(product=self.product).quantity, 5)

    def test_merge_drops_a_line_that_clamps_to_zero_stock(self):
        out_of_stock = Product.objects.create(
            name='Gadget', slug='gadget', price=Decimal('4.99'), stock=0, active=True,
        )
        session = SessionStore()
        session.create()
        anonymous_cart = Cart.objects.create(session_key=session.session_key)
        CartItem.objects.create(cart=anonymous_cart, product=out_of_stock, quantity=1)

        merge_session_cart_into_user(self._request_with_session(session.session_key), self.user)

        user_cart = Cart.objects.get(user=self.user)
        self.assertFalse(user_cart.items.filter(product=out_of_stock).exists())

    def test_merge_is_a_noop_when_no_anonymous_cart_exists(self):
        session = SessionStore()
        session.create()

        merge_session_cart_into_user(self._request_with_session(session.session_key), self.user)

        self.assertFalse(Cart.objects.filter(user=self.user).exists())
```

- [ ] **Step 4: Run tests to verify they fail**

Run: `cd backend && python manage.py test cart -v 2`
Expected: FAIL — `merge_session_cart_into_user` doesn't exist yet (`ImportError`), and `CartAuthenticatedTests` fails because `get_or_create_cart` doesn't check `request.user.is_authenticated`.

- [ ] **Step 5: Update `backend/cart/services.py`**

```python
from .models import Cart, CartItem


def get_or_create_cart(request):
    if request.user.is_authenticated:
        cart, _ = Cart.objects.get_or_create(user=request.user)
        return cart
    if not request.session.session_key:
        request.session.save()
    cart, _ = Cart.objects.get_or_create(session_key=request.session.session_key)
    return cart


def merge_session_cart_into_user(request, user):
    """Fold the anonymous session's cart (if any) into `user`'s cart. Must be
    called BEFORE django.contrib.auth.login(), which cycles the session key
    and would make the anonymous cart unreachable by session_key afterward."""
    session_key = request.session.session_key
    if not session_key:
        return
    try:
        anonymous_cart = Cart.objects.get(session_key=session_key, user__isnull=True)
    except Cart.DoesNotExist:
        return

    user_cart, _ = Cart.objects.get_or_create(user=user)
    for item in anonymous_cart.items.select_related('product'):
        existing = user_cart.items.filter(product=item.product).first()
        current_quantity = existing.quantity if existing else 0
        merged_quantity = min(current_quantity + item.quantity, item.product.stock)
        if merged_quantity < 1:
            continue
        if existing:
            existing.quantity = merged_quantity
            existing.save()
        else:
            CartItem.objects.create(cart=user_cart, product=item.product, quantity=merged_quantity)
    anonymous_cart.delete()
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `cd backend && python manage.py test -v 2`
Expected: PASS — all `products` and `cart` tests green.

- [ ] **Step 7: Commit**

```bash
git add backend/cart/models.py backend/cart/services.py backend/cart/tests.py backend/cart/migrations/
git commit -m "feat: link carts to users and add merge-on-login"
```

---

### Task 2: `account` app — register, login, logout, profile, CSRF priming

**Files:**
- Modify: `backend/core/settings.py`
- Modify: `backend/api/urls.py`
- Modify: `backend/account/models.py`
- Modify: `backend/account/admin.py`
- Create: `backend/account/serializers.py`
- Modify: `backend/account/views.py`
- Create: `backend/account/urls.py`
- Modify: `backend/account/tests.py`

**Interfaces:**
- Consumes: `merge_session_cart_into_user(request, user)` from `cart.services` (Task 1).
- Produces: `GET /api/account/csrf/`, `POST /api/account/register/`, `POST /api/account/login/`, `POST /api/account/logout/`, `GET`/`PATCH /api/account/profile/`. Response shape from register/login/profile: `{name, email, phone, address_line1, address_line2, city, postal_code, country}`. Task 3 (`frontend/src/api/account.js`) calls these exact paths and expects this exact shape.

- [ ] **Step 1: Add `account` to `INSTALLED_APPS` — `backend/core/settings.py`**

```python
    'rest_framework',
    'corsheaders',
    'products',
    'cart',
    'account',
```

- [ ] **Step 2: Write the `Profile` model — `backend/account/models.py`**

```python
from django.conf import settings
from django.db import models


class Profile(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='profile')
    phone = models.CharField(max_length=30, blank=True)
    address_line1 = models.CharField(max_length=255, blank=True)
    address_line2 = models.CharField(max_length=255, blank=True)
    city = models.CharField(max_length=100, blank=True)
    postal_code = models.CharField(max_length=20, blank=True)
    country = models.CharField(max_length=100, blank=True)
```

- [ ] **Step 3: Create and run the migration**

Run: `cd backend && python manage.py makemigrations account && python manage.py migrate`
Expected: `account/migrations/0001_initial.py` created and applied with no errors.

- [ ] **Step 4: Register in admin — `backend/account/admin.py`**

```python
from django.contrib import admin

from .models import Profile


@admin.register(Profile)
class ProfileAdmin(admin.ModelAdmin):
    list_display = ['user', 'phone', 'city', 'country']
```

- [ ] **Step 5: Write the failing tests — `backend/account/tests.py`**

```python
from decimal import Decimal

from django.contrib.auth.models import User
from rest_framework import status
from rest_framework.test import APITestCase

from cart.models import Cart
from products.models import Product

from .models import Profile


class RegisterTests(APITestCase):
    def test_register_creates_user_and_profile_and_logs_in(self):
        response = self.client.post('/api/account/register/', {
            'name': 'Sami Shahid',
            'email': 'sami@example.com',
            'password': 'a-strong-password-123',
        }, format='json')

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['name'], 'Sami Shahid')
        self.assertEqual(response.data['email'], 'sami@example.com')
        self.assertNotIn('username', response.data)
        self.assertTrue(User.objects.filter(email='sami@example.com').exists())
        self.assertTrue(Profile.objects.filter(user__email='sami@example.com').exists())

        profile_response = self.client.get('/api/account/profile/')
        self.assertEqual(profile_response.status_code, status.HTTP_200_OK)

    def test_register_with_duplicate_email_returns_400(self):
        User.objects.create_user(username='existing', email='sami@example.com', password='whatever-123')

        response = self.client.post('/api/account/register/', {
            'name': 'Sami Shahid',
            'email': 'sami@example.com',
            'password': 'a-strong-password-123',
        }, format='json')

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_register_with_weak_password_returns_400(self):
        response = self.client.post('/api/account/register/', {
            'name': 'Sami Shahid',
            'email': 'sami@example.com',
            'password': '123',
        }, format='json')

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(User.objects.filter(email='sami@example.com').exists())


class LoginTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='sami', email='sami@example.com', password='a-strong-password-123',
        )
        Profile.objects.create(user=self.user)

    def test_login_with_correct_credentials_succeeds(self):
        response = self.client.post('/api/account/login/', {
            'email': 'sami@example.com', 'password': 'a-strong-password-123',
        }, format='json')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        profile_response = self.client.get('/api/account/profile/')
        self.assertEqual(profile_response.status_code, status.HTTP_200_OK)

    def test_login_with_wrong_password_returns_generic_400(self):
        response = self.client.post('/api/account/login/', {
            'email': 'sami@example.com', 'password': 'wrong-password',
        }, format='json')

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_login_with_unknown_email_returns_same_generic_400(self):
        response = self.client.post('/api/account/login/', {
            'email': 'nobody@example.com', 'password': 'whatever-123',
        }, format='json')

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class LogoutTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='sami', email='sami@example.com', password='a-strong-password-123',
        )
        Profile.objects.create(user=self.user)

    def test_logout_ends_the_session(self):
        self.client.force_login(self.user)
        response = self.client.post('/api/account/logout/')
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)

        profile_response = self.client.get('/api/account/profile/')
        self.assertEqual(profile_response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_logout_requires_authentication(self):
        response = self.client.post('/api/account/logout/')
        self.assertIn(response.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))


class ProfileTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='sami', email='sami@example.com', password='a-strong-password-123',
            first_name='Sami', last_name='Shahid',
        )
        Profile.objects.create(user=self.user)

    def test_get_profile_requires_authentication(self):
        response = self.client.get('/api/account/profile/')
        self.assertIn(response.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))

    def test_get_profile_returns_current_user_data(self):
        self.client.force_login(self.user)
        response = self.client.get('/api/account/profile/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['name'], 'Sami Shahid')
        self.assertEqual(response.data['email'], 'sami@example.com')

    def test_patch_profile_updates_address_fields(self):
        self.client.force_login(self.user)
        response = self.client.patch('/api/account/profile/', {
            'phone': '555-0100', 'city': 'Lahore',
        }, format='json')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['phone'], '555-0100')
        self.assertEqual(response.data['city'], 'Lahore')

    def test_patch_profile_can_update_name(self):
        self.client.force_login(self.user)
        response = self.client.patch('/api/account/profile/', {'name': 'New Name'}, format='json')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['name'], 'New Name')


class CartMergeOnLoginEndpointTests(APITestCase):
    def setUp(self):
        self.product = Product.objects.create(
            name='Widget', slug='widget', price=Decimal('9.99'), stock=5, active=True,
        )
        self.user = User.objects.create_user(
            username='sami', email='sami@example.com', password='a-strong-password-123',
        )
        Profile.objects.create(user=self.user)

    def test_anonymous_cart_merges_into_user_cart_on_login(self):
        self.client.post('/api/cart/items/', {'product_id': self.product.id, 'quantity': 2}, format='json')
        anonymous_session_key = self.client.session.session_key

        response = self.client.post('/api/account/login/', {
            'email': 'sami@example.com', 'password': 'a-strong-password-123',
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.assertFalse(Cart.objects.filter(session_key=anonymous_session_key).exists())
        user_cart = Cart.objects.get(user=self.user)
        self.assertEqual(user_cart.items.get(product=self.product).quantity, 2)

    def test_anonymous_cart_merges_on_register_too(self):
        self.client.post('/api/cart/items/', {'product_id': self.product.id, 'quantity': 1}, format='json')

        response = self.client.post('/api/account/register/', {
            'name': 'New Shopper', 'email': 'new-shopper@example.com', 'password': 'a-strong-password-123',
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        new_user = User.objects.get(email='new-shopper@example.com')
        new_user_cart = Cart.objects.get(user=new_user)
        self.assertEqual(new_user_cart.items.get(product=self.product).quantity, 1)
```

- [ ] **Step 6: Run tests to verify they fail**

Run: `cd backend && python manage.py test account -v 2`
Expected: FAIL — none of the `/api/account/...` routes exist yet.

- [ ] **Step 7: Write the serializers — `backend/account/serializers.py`**

```python
import re

from django.contrib.auth import authenticate
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from .models import Profile


def unique_username_from_email(email):
    base = re.sub(r'[^a-zA-Z0-9_]', '', email.split('@')[0]) or 'user'
    username = base
    suffix = 1
    while User.objects.filter(username=username).exists():
        suffix += 1
        username = f'{base}{suffix}'
    return username


def split_name(name):
    parts = name.strip().split(' ', 1)
    first = parts[0]
    last = parts[1] if len(parts) > 1 else ''
    return first, last


class RegisterSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150)
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)

    def validate_email(self, value):
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError('An account with this email already exists.')
        return value

    def validate_password(self, value):
        validate_password(value)
        return value

    def create(self, validated_data):
        first_name, last_name = split_name(validated_data['name'])
        username = unique_username_from_email(validated_data['email'])
        user = User.objects.create_user(
            username=username,
            email=validated_data['email'],
            password=validated_data['password'],
            first_name=first_name,
            last_name=last_name,
        )
        Profile.objects.create(user=user)
        return user


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        request = self.context['request']
        try:
            user = User.objects.get(email__iexact=attrs['email'])
        except User.DoesNotExist:
            raise serializers.ValidationError('Invalid email or password.')
        authenticated = authenticate(request, username=user.username, password=attrs['password'])
        if authenticated is None:
            raise serializers.ValidationError('Invalid email or password.')
        attrs['user'] = authenticated
        return attrs


class ProfileSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    email = serializers.EmailField(source='user.email', read_only=True)

    class Meta:
        model = Profile
        fields = ['name', 'email', 'phone', 'address_line1', 'address_line2', 'city', 'postal_code', 'country']

    def get_name(self, obj):
        full_name = f'{obj.user.first_name} {obj.user.last_name}'.strip()
        return full_name or obj.user.username

    def update(self, instance, validated_data):
        # `name` is a SerializerMethodField (read-only, never in validated_data)
        # because it's derived from two User fields, not a Profile column. Read
        # it from the raw input directly so PATCH can still update it.
        name = self.initial_data.get('name')
        if name:
            first_name, last_name = split_name(name)
            instance.user.first_name = first_name
            instance.user.last_name = last_name
            instance.user.save(update_fields=['first_name', 'last_name'])
        return super().update(instance, validated_data)
```

- [ ] **Step 8: Write the views — `backend/account/views.py`**

```python
from django.contrib.auth import login as auth_login, logout as auth_logout
from django.middleware.csrf import get_token
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from cart.services import merge_session_cart_into_user

from .models import Profile
from .serializers import LoginSerializer, ProfileSerializer, RegisterSerializer


class CsrfView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        get_token(request)
        return Response({})


class RegisterView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        merge_session_cart_into_user(request, user)
        auth_login(request, user)
        profile = Profile.objects.get(user=user)
        return Response(ProfileSerializer(profile).data, status=status.HTTP_201_CREATED)


class LoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = LoginSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data['user']
        merge_session_cart_into_user(request, user)
        auth_login(request, user)
        profile = Profile.objects.get(user=user)
        return Response(ProfileSerializer(profile).data)


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        auth_logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ProfileView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        profile = Profile.objects.get(user=request.user)
        return Response(ProfileSerializer(profile).data)

    def patch(self, request):
        profile = Profile.objects.get(user=request.user)
        serializer = ProfileSerializer(profile, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)
```

- [ ] **Step 9: Write `backend/account/urls.py`**

```python
from django.urls import path

from .views import CsrfView, LoginView, LogoutView, ProfileView, RegisterView

urlpatterns = [
    path('csrf/', CsrfView.as_view(), name='account-csrf'),
    path('register/', RegisterView.as_view(), name='account-register'),
    path('login/', LoginView.as_view(), name='account-login'),
    path('logout/', LogoutView.as_view(), name='account-logout'),
    path('profile/', ProfileView.as_view(), name='account-profile'),
]
```

- [ ] **Step 10: Update `backend/api/urls.py`**

```python
from django.urls import include, path

urlpatterns = [
    path('products/', include('products.urls')),
    path('cart/', include('cart.urls')),
    path('account/', include('account.urls')),
]
```

- [ ] **Step 11: Run tests to verify they pass**

Run: `cd backend && python manage.py test -v 2`
Expected: PASS — all `products`, `cart`, and `account` tests green.

- [ ] **Step 12: Commit**

```bash
git add backend/core/settings.py backend/api/urls.py backend/account/
git commit -m "feat: add account API (register, login, logout, profile, CSRF priming)"
```

---

### Task 3: Frontend — `AuthContext`, `api/account.js`, provider wiring

**Files:**
- Create: `frontend/src/api/account.js`
- Create: `frontend/src/context/AuthContext.jsx`
- Create: `frontend/src/context/AuthContext.test.jsx`
- Modify: `frontend/src/context/CartContext.jsx`
- Modify: `frontend/src/App.jsx`
- Modify: `frontend/src/App.test.jsx`

**Interfaces:**
- Consumes: `apiFetch` from `api/client.js` (existing).
- Produces: `useAuth()` returning `{user, status, register(name, email, password), login(email, password), logout()}`. `useCart()`'s exposed value gains `refresh` (in addition to its existing `cart, status, itemCount, addItem, updateItem, removeItem`). Tasks 4 and 5 depend on both of these exact shapes.

- [ ] **Step 1: Write the API functions — `frontend/src/api/account.js`**

```javascript
import { apiFetch } from './client'

export function primeCsrfCookie() {
  return apiFetch('/account/csrf/')
}

export function getProfile() {
  return apiFetch('/account/profile/')
}

export function register(name, email, password) {
  return apiFetch('/account/register/', {
    method: 'POST',
    body: JSON.stringify({ name, email, password }),
  })
}

export function login(email, password) {
  return apiFetch('/account/login/', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
}

export function logout() {
  return apiFetch('/account/logout/', { method: 'POST' })
}

export function updateProfile(fields) {
  return apiFetch('/account/profile/', {
    method: 'PATCH',
    body: JSON.stringify(fields),
  })
}
```

- [ ] **Step 2: Write the failing test — `frontend/src/context/AuthContext.test.jsx`**

```jsx
import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import * as accountApi from '../api/account'
import { AuthProvider, useAuth } from './AuthContext'

vi.mock('../api/account')

function AuthConsumer() {
  const { user, status, login, logout } = useAuth()
  return (
    <div>
      <span data-testid="status">{status}</span>
      <span data-testid="user">{user ? user.name : 'anonymous'}</span>
      <button onClick={() => login('sami@example.com', 'password123')}>Login</button>
      <button onClick={() => logout()}>Logout</button>
    </div>
  )
}

describe('AuthProvider', () => {
  it('primes the CSRF cookie on mount', async () => {
    accountApi.primeCsrfCookie.mockResolvedValue({})
    accountApi.getProfile.mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401 }))

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    )

    await screen.findByText('anonymous')
    expect(accountApi.primeCsrfCookie).toHaveBeenCalled()
  })

  it('treats a 401 profile fetch as signed-out, not an error', async () => {
    accountApi.primeCsrfCookie.mockResolvedValue({})
    accountApi.getProfile.mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401 }))

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    )

    expect(await screen.findByTestId('status')).toHaveTextContent('ready')
    expect(screen.getByTestId('user')).toHaveTextContent('anonymous')
  })

  it('loads the signed-in user when the profile fetch succeeds', async () => {
    accountApi.primeCsrfCookie.mockResolvedValue({})
    accountApi.getProfile.mockResolvedValue({ name: 'Sami Shahid', email: 'sami@example.com' })

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    )

    expect(await screen.findByTestId('user')).toHaveTextContent('Sami Shahid')
  })

  it('login updates the user state', async () => {
    accountApi.primeCsrfCookie.mockResolvedValue({})
    accountApi.getProfile.mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401 }))
    accountApi.login.mockResolvedValue({ name: 'Sami Shahid', email: 'sami@example.com' })

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    )

    await screen.findByText('anonymous')
    await act(async () => {
      screen.getByText('Login').click()
    })

    expect(await screen.findByTestId('user')).toHaveTextContent('Sami Shahid')
  })

  it('logout clears the user state', async () => {
    accountApi.primeCsrfCookie.mockResolvedValue({})
    accountApi.getProfile.mockResolvedValue({ name: 'Sami Shahid', email: 'sami@example.com' })
    accountApi.logout.mockResolvedValue(null)

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    )

    await screen.findByText('Sami Shahid')
    await act(async () => {
      screen.getByText('Logout').click()
    })

    expect(await screen.findByText('anonymous')).toBeInTheDocument()
  })
})
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `cd frontend && npm run test -- AuthContext.test.jsx`
Expected: FAIL — `./AuthContext` doesn't exist yet.

- [ ] **Step 4: Write `frontend/src/context/AuthContext.jsx`**

```jsx
import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import * as accountApi from '../api/account'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [status, setStatus] = useState('loading')

  const loadProfile = useCallback(() => {
    setStatus('loading')
    return accountApi
      .getProfile()
      .then((profile) => {
        setUser(profile)
        setStatus('ready')
      })
      .catch((error) => {
        if (error.status === 401) {
          setUser(null)
          setStatus('ready')
        } else {
          setStatus('error')
        }
      })
  }, [])

  useEffect(() => {
    // Prime the CSRF cookie before anything can POST/PATCH/DELETE.
    accountApi.primeCsrfCookie().then(loadProfile)
  }, [loadProfile])

  const register = useCallback(
    (name, email, password) =>
      accountApi.register(name, email, password).then((profile) => {
        setUser(profile)
        return profile
      }),
    [],
  )

  const login = useCallback(
    (email, password) =>
      accountApi.login(email, password).then((profile) => {
        setUser(profile)
        return profile
      }),
    [],
  )

  const logout = useCallback(
    () =>
      accountApi.logout().then(() => {
        setUser(null)
      }),
    [],
  )

  return (
    <AuthContext.Provider value={{ user, status, register, login, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `cd frontend && npm run test -- AuthContext.test.jsx`
Expected: PASS — all 5 tests green.

- [ ] **Step 6: Expose `refresh` from `CartContext` — modify `frontend/src/context/CartContext.jsx`**

Change only the final `return` statement's provider value (everything else in the file is unchanged):

```jsx
  return (
    <CartContext.Provider
      value={{ cart, status, itemCount, addItem, updateItem, removeItem, refresh }}
    >
      {children}
    </CartContext.Provider>
  )
```

- [ ] **Step 7: Wrap `App` in `AuthProvider` — modify `frontend/src/App.jsx`**

```jsx
import { Route, Routes } from 'react-router-dom'
import Header from './components/Header'
import { AuthProvider } from './context/AuthContext'
import { CartProvider } from './context/CartContext'
import ProductDetailPage from './pages/ProductDetailPage'
import ProductListPage from './pages/ProductListPage'
import CartPage from './pages/CartPage'

export default function App() {
  return (
    <AuthProvider>
      <CartProvider>
        <div className="app-shell">
          <Header />
          <main className="app-main">
            <Routes>
              <Route path="/" element={<ProductListPage />} />
              <Route path="/products/:slug" element={<ProductDetailPage />} />
              <Route path="/cart" element={<CartPage />} />
            </Routes>
          </main>
        </div>
      </CartProvider>
    </AuthProvider>
  )
}
```

- [ ] **Step 8: Update `frontend/src/App.test.jsx` to mock `api/account` too**

```jsx
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import * as accountApi from './api/account'
import * as cartApi from './api/cart'
import App from './App'

vi.mock('./api/cart')
vi.mock('./api/account')

describe('App', () => {
  it('renders the header nav links', async () => {
    cartApi.getCart.mockResolvedValue({ items: [], total: '0.00' })
    accountApi.primeCsrfCookie.mockResolvedValue({})
    accountApi.getProfile.mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401 }))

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

- [ ] **Step 9: Run the full frontend test suite**

Run: `cd frontend && npm run test`
Expected: PASS — all existing tests plus the 5 new `AuthContext` tests green.

- [ ] **Step 10: Commit**

```bash
git add frontend/src/api/account.js frontend/src/context/AuthContext.jsx frontend/src/context/AuthContext.test.jsx frontend/src/context/CartContext.jsx frontend/src/App.jsx frontend/src/App.test.jsx
git commit -m "feat: add AuthContext, account API client, and provider wiring"
```

---

### Task 4: Frontend — login and register pages

**Files:**
- Create: `frontend/src/pages/LoginPage.jsx`
- Create: `frontend/src/pages/LoginPage.test.jsx`
- Create: `frontend/src/pages/RegisterPage.jsx`
- Create: `frontend/src/pages/RegisterPage.test.jsx`
- Modify: `frontend/src/App.jsx`
- Modify: `frontend/src/index.css`

**Interfaces:**
- Consumes: `useAuth()` and `useCart()` from Task 3.
- Produces: routes `/login`, `/register`. Task 5 doesn't depend on these pages' internals, only on the routes existing.

- [ ] **Step 1: Write the failing test — `frontend/src/pages/LoginPage.test.jsx`**

```jsx
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as accountApi from '../api/account'
import * as cartApi from '../api/cart'
import { AuthProvider } from '../context/AuthContext'
import { CartProvider } from '../context/CartContext'
import LoginPage from './LoginPage'

vi.mock('../api/account')
vi.mock('../api/cart')

function renderLoginPage() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/" element={<p>Home page</p>} />
          </Routes>
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  accountApi.primeCsrfCookie.mockResolvedValue({})
  accountApi.getProfile.mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401 }))
  cartApi.getCart.mockResolvedValue({ items: [], total: '0.00' })
})

describe('LoginPage', () => {
  it('logs in and navigates home on success', async () => {
    accountApi.login.mockResolvedValue({ name: 'Sami Shahid', email: 'sami@example.com' })

    renderLoginPage()
    await screen.findByLabelText('Email')

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'sami@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
    })

    expect(accountApi.login).toHaveBeenCalledWith('sami@example.com', 'password123')
    expect(await screen.findByText('Home page')).toBeInTheDocument()
  })

  it('shows the backend error message on failure', async () => {
    accountApi.login.mockRejectedValue(new Error('Invalid email or password.'))

    renderLoginPage()
    await screen.findByLabelText('Email')

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'sami@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
    })

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password.')
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd frontend && npm run test -- LoginPage.test.jsx`
Expected: FAIL — `./LoginPage` doesn't exist yet.

- [ ] **Step 3: Write `frontend/src/pages/LoginPage.jsx`**

```jsx
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'

export default function LoginPage() {
  const { login } = useAuth()
  const { refresh } = useCart()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = (event) => {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    login(email, password)
      .then(() => refresh())
      .then(() => navigate('/'))
      .catch((err) => {
        setError(err.message || 'Could not log in.')
        setSubmitting(false)
      })
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit}>
      <h2>Log in</h2>
      <label>
        Email
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      <label>
        Password
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </label>
      <button className="btn btn-primary" type="submit" disabled={submitting}>
        {submitting ? 'Logging in…' : 'Log in'}
      </button>
      {error && <p role="alert">{error}</p>}
      <p className="auth-switch">
        Don't have an account? <Link to="/register">Create one</Link>
      </p>
    </form>
  )
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd frontend && npm run test -- LoginPage.test.jsx`
Expected: PASS — both tests green.

- [ ] **Step 5: Write the failing test — `frontend/src/pages/RegisterPage.test.jsx`**

```jsx
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as accountApi from '../api/account'
import * as cartApi from '../api/cart'
import { AuthProvider } from '../context/AuthContext'
import { CartProvider } from '../context/CartContext'
import RegisterPage from './RegisterPage'

vi.mock('../api/account')
vi.mock('../api/cart')

function renderRegisterPage() {
  return render(
    <MemoryRouter initialEntries={['/register']}>
      <AuthProvider>
        <CartProvider>
          <Routes>
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/" element={<p>Home page</p>} />
          </Routes>
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  accountApi.primeCsrfCookie.mockResolvedValue({})
  accountApi.getProfile.mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401 }))
  cartApi.getCart.mockResolvedValue({ items: [], total: '0.00' })
})

describe('RegisterPage', () => {
  it('registers and navigates home on success', async () => {
    accountApi.register.mockResolvedValue({ name: 'Sami Shahid', email: 'sami@example.com' })

    renderRegisterPage()
    await screen.findByLabelText('Name')

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Sami Shahid' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'sami@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    })

    expect(accountApi.register).toHaveBeenCalledWith('Sami Shahid', 'sami@example.com', 'password123')
    expect(await screen.findByText('Home page')).toBeInTheDocument()
  })

  it('shows the backend error message on failure', async () => {
    accountApi.register.mockRejectedValue(new Error('An account with this email already exists.'))

    renderRegisterPage()
    await screen.findByLabelText('Name')

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Sami Shahid' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'sami@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    })

    expect(await screen.findByRole('alert')).toHaveTextContent('An account with this email already exists.')
  })
})
```

- [ ] **Step 6: Run the test to verify it fails**

Run: `cd frontend && npm run test -- RegisterPage.test.jsx`
Expected: FAIL — `./RegisterPage` doesn't exist yet.

- [ ] **Step 7: Write `frontend/src/pages/RegisterPage.jsx`**

```jsx
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'

export default function RegisterPage() {
  const { register } = useAuth()
  const { refresh } = useCart()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = (event) => {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    register(name, email, password)
      .then(() => refresh())
      .then(() => navigate('/'))
      .catch((err) => {
        setError(err.message || 'Could not create your account.')
        setSubmitting(false)
      })
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit}>
      <h2>Create account</h2>
      <label>
        Name
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} required />
      </label>
      <label>
        Email
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      <label>
        Password
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </label>
      <button className="btn btn-primary" type="submit" disabled={submitting}>
        {submitting ? 'Creating account…' : 'Create account'}
      </button>
      {error && <p role="alert">{error}</p>}
      <p className="auth-switch">
        Already have an account? <Link to="/login">Log in</Link>
      </p>
    </form>
  )
}
```

- [ ] **Step 8: Run the test to verify it passes**

Run: `cd frontend && npm run test -- RegisterPage.test.jsx`
Expected: PASS — both tests green.

- [ ] **Step 9: Add the routes — modify `frontend/src/App.jsx`**

```jsx
import { Route, Routes } from 'react-router-dom'
import Header from './components/Header'
import { AuthProvider } from './context/AuthContext'
import { CartProvider } from './context/CartContext'
import CartPage from './pages/CartPage'
import LoginPage from './pages/LoginPage'
import ProductDetailPage from './pages/ProductDetailPage'
import ProductListPage from './pages/ProductListPage'
import RegisterPage from './pages/RegisterPage'

export default function App() {
  return (
    <AuthProvider>
      <CartProvider>
        <div className="app-shell">
          <Header />
          <main className="app-main">
            <Routes>
              <Route path="/" element={<ProductListPage />} />
              <Route path="/products/:slug" element={<ProductDetailPage />} />
              <Route path="/cart" element={<CartPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
            </Routes>
          </main>
        </div>
      </CartProvider>
    </AuthProvider>
  )
}
```

- [ ] **Step 10: Style the auth forms — append to `frontend/src/index.css`**

```css
/* Auth forms */

.auth-form {
  max-width: 420px;
  margin: 0 auto;
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
  padding: 2rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.auth-form h2 {
  font-size: 1.5rem;
  font-weight: 800;
}

.auth-form label {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  font-weight: 600;
  font-size: 0.9rem;
  color: var(--color-text-muted);
}

.auth-form input {
  padding: 0.65rem 0.8rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  font: inherit;
  color: var(--color-text);
}

.auth-form input:focus {
  outline: 2px solid var(--color-primary-light);
  border-color: var(--color-primary);
}

.auth-switch {
  text-align: center;
  color: var(--color-text-muted);
  font-size: 0.9rem;
}

.auth-switch a {
  color: var(--color-primary);
  font-weight: 700;
}
```

- [ ] **Step 11: Run the full frontend test suite**

Run: `cd frontend && npm run test`
Expected: PASS — all tests from Tasks 1-4 green.

- [ ] **Step 12: Commit**

```bash
git add frontend/src/pages/LoginPage.jsx frontend/src/pages/LoginPage.test.jsx frontend/src/pages/RegisterPage.jsx frontend/src/pages/RegisterPage.test.jsx frontend/src/App.jsx frontend/src/index.css
git commit -m "feat: add login and register pages"
```

---

### Task 5: Frontend — account page and auth-aware header

**Files:**
- Create: `frontend/src/pages/AccountPage.jsx`
- Create: `frontend/src/pages/AccountPage.test.jsx`
- Modify: `frontend/src/components/Header.jsx`
- Create: `frontend/src/components/Header.test.jsx`
- Modify: `frontend/src/App.jsx`
- Modify: `frontend/src/index.css`

**Interfaces:**
- Consumes: `useAuth()`, `useCart()` from Task 3; `updateProfile` from `api/account.js` (Task 3).
- Produces: route `/account`. Nothing later in this plan depends on it.

- [ ] **Step 1: Write the failing test — `frontend/src/pages/AccountPage.test.jsx`**

```jsx
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import * as accountApi from '../api/account'
import { useAuth } from '../context/AuthContext'
import AccountPage from './AccountPage'

vi.mock('../api/account')
vi.mock('../context/AuthContext')

function renderAccountPage() {
  return render(
    <MemoryRouter initialEntries={['/account']}>
      <Routes>
        <Route path="/account" element={<AccountPage />} />
        <Route path="/login" element={<p>Login page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

const blankProfile = {
  name: 'Sami Shahid',
  email: 'sami@example.com',
  phone: '',
  address_line1: '',
  address_line2: '',
  city: '',
  postal_code: '',
  country: '',
}

describe('AccountPage', () => {
  it('redirects to /login when signed out', () => {
    useAuth.mockReturnValue({ user: null, status: 'ready' })

    renderAccountPage()

    expect(screen.getByText('Login page')).toBeInTheDocument()
  })

  it('shows the profile form when signed in', () => {
    useAuth.mockReturnValue({ user: blankProfile, status: 'ready' })

    renderAccountPage()

    expect(screen.getByText('sami@example.com')).toBeInTheDocument()
    expect(screen.getByLabelText('Phone')).toBeInTheDocument()
  })

  it('saves changes and shows a confirmation', async () => {
    useAuth.mockReturnValue({ user: blankProfile, status: 'ready' })
    accountApi.updateProfile.mockResolvedValue({ ...blankProfile, phone: '555-0100' })

    renderAccountPage()

    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '555-0100' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    })

    expect(accountApi.updateProfile).toHaveBeenCalled()
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd frontend && npm run test -- AccountPage.test.jsx`
Expected: FAIL — `./AccountPage` doesn't exist yet.

- [ ] **Step 3: Write `frontend/src/pages/AccountPage.jsx`**

```jsx
import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { updateProfile } from '../api/account'
import { useAuth } from '../context/AuthContext'

const FIELD_LABELS = {
  phone: 'Phone',
  address_line1: 'Address line 1',
  address_line2: 'Address line 2',
  city: 'City',
  postal_code: 'Postal code',
  country: 'Country',
}

export default function AccountPage() {
  const { user, status } = useAuth()
  const [form, setForm] = useState(null)
  const [saveStatus, setSaveStatus] = useState('idle')
  const [error, setError] = useState(null)

  useEffect(() => {
    if (user) setForm(user)
  }, [user])

  if (status === 'loading') return <p className="status status-loading">Loading account…</p>
  if (status === 'ready' && !user) return <Navigate to="/login" replace />
  if (!form) return null

  const handleChange = (field) => (event) => {
    setForm({ ...form, [field]: event.target.value })
  }

  const handleSubmit = (event) => {
    event.preventDefault()
    setSaveStatus('saving')
    setError(null)
    updateProfile(form)
      .then((profile) => {
        setForm(profile)
        setSaveStatus('saved')
      })
      .catch((err) => {
        setError(err.message || "Couldn't save your changes.")
        setSaveStatus('error')
      })
  }

  return (
    <form className="account-form" onSubmit={handleSubmit}>
      <h2>Your account</h2>
      <p className="account-email">{user.email}</p>
      {Object.entries(FIELD_LABELS).map(([field, label]) => (
        <label key={field}>
          {label}
          <input value={form[field] ?? ''} onChange={handleChange(field)} />
        </label>
      ))}
      <button className="btn btn-primary" type="submit" disabled={saveStatus === 'saving'}>
        {saveStatus === 'saving' ? 'Saving…' : 'Save changes'}
      </button>
      {saveStatus === 'saved' && <p className="status-success">Saved.</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  )
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd frontend && npm run test -- AccountPage.test.jsx`
Expected: PASS — all 3 tests green.

- [ ] **Step 5: Write the failing test — `frontend/src/components/Header.test.jsx`**

```jsx
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'
import Header from './Header'

vi.mock('../context/AuthContext')
vi.mock('../context/CartContext')

describe('Header', () => {
  it('shows a Log in link when signed out', () => {
    useAuth.mockReturnValue({ user: null, logout: vi.fn() })
    useCart.mockReturnValue({ itemCount: 0 })

    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: 'Log in' })).toBeInTheDocument()
    expect(screen.queryByText('Log out')).not.toBeInTheDocument()
  })

  it('shows the user name, account link, and Log out when signed in', () => {
    useAuth.mockReturnValue({ user: { name: 'Sami Shahid', email: 'sami@example.com' }, logout: vi.fn() })
    useCart.mockReturnValue({ itemCount: 2 })

    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: 'Sami Shahid' })).toBeInTheDocument()
    expect(screen.getByText('Log out')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Log in' })).not.toBeInTheDocument()
  })
})
```

- [ ] **Step 6: Run the test to verify it fails**

Run: `cd frontend && npm run test -- Header.test.jsx`
Expected: FAIL — the current `Header.jsx` doesn't call `useAuth()` yet, so it renders neither "Log in" nor the signed-in name/Log-out elements the test looks for.

- [ ] **Step 7: Update `frontend/src/components/Header.jsx`**

```jsx
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useCart } from '../context/CartContext'

export default function Header() {
  const { itemCount } = useCart()
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const handleLogout = () => {
    logout().then(() => navigate('/'))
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

- [ ] **Step 8: Run the test to verify it passes**

Run: `cd frontend && npm run test -- Header.test.jsx`
Expected: PASS — both tests green.

- [ ] **Step 9: Add the `/account` route — modify `frontend/src/App.jsx`**

Add the import and route (everything else unchanged from Task 4's version):

```jsx
import AccountPage from './pages/AccountPage'
```

```jsx
              <Route path="/account" element={<AccountPage />} />
```

(Placed alongside the existing `<Route path="/register" .../>` inside the same `<Routes>` block.)

- [ ] **Step 10: Style the account page and header auth area — append to `frontend/src/index.css`**

```css
/* Account page */

.account-form {
  max-width: 420px;
  margin: 0 auto;
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
  padding: 2rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.account-form h2 {
  font-size: 1.5rem;
  font-weight: 800;
}

.account-form label {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  font-weight: 600;
  font-size: 0.9rem;
  color: var(--color-text-muted);
}

.account-form input {
  padding: 0.65rem 0.8rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  font: inherit;
  color: var(--color-text);
}

.account-form input:focus {
  outline: 2px solid var(--color-primary-light);
  border-color: var(--color-primary);
}

.account-email {
  color: var(--color-text-muted);
  margin-bottom: -0.5rem;
}

/* Header auth area */

.nav-links {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.login-link,
.account-link {
  font-weight: 600;
  color: #ffffff;
}

.user-menu {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.btn-link {
  background: none;
  border: none;
  color: rgba(255, 255, 255, 0.85);
  font-weight: 600;
  cursor: pointer;
  padding: 0;
}

.btn-link:hover {
  color: #ffffff;
  text-decoration: underline;
}
```

- [ ] **Step 11: Run the full frontend test suite**

Run: `cd frontend && npm run test`
Expected: PASS — all tests from Tasks 1-5 green.

- [ ] **Step 12: Commit**

```bash
git add frontend/src/pages/AccountPage.jsx frontend/src/pages/AccountPage.test.jsx frontend/src/components/Header.jsx frontend/src/components/Header.test.jsx frontend/src/App.jsx frontend/src/index.css
git commit -m "feat: add account page and auth-aware header"
```

---

### Task 6: Integration — verify the end-to-end flow

**Files:** none (verification only; fix forward in the relevant file above if something's broken)

No browser tool is available in this environment (established during the previous slice) — this task verifies the same behavior through the API directly, the same way the previous slice's integration task did.

- [ ] **Step 1: Run the full backend test suite**

Run: `cd backend && python manage.py test -v 2`
Expected: PASS — all `products`, `cart`, and `account` tests green.

- [ ] **Step 2: Run the full frontend test suite**

Run: `cd frontend && npm run test`
Expected: PASS — all tests from Tasks 1-5 green.

- [ ] **Step 3: Confirm migrations are applied**

Run: `cd backend && python manage.py migrate`
Expected: "No migrations to apply."

- [ ] **Step 4: Start the Django dev server in the background**

```bash
cd backend && nohup python manage.py runserver 8000 > /tmp/backend-server.log 2>&1 & echo $! > /tmp/backend-server.pid
sleep 2
curl -s http://localhost:8000/api/products/ | head -c 200
```
Confirm the server came up (JSON response, not a connection error).

- [ ] **Step 5: Drive the full account + cart-merge flow via curl**, using a cookie jar (e.g. `/tmp/account-cookies.txt`) to persist the session:

  - `GET /api/account/csrf/` (`-c` to save cookies) — expect 200 and a `csrftoken` cookie now in the jar.
  - `GET /api/account/profile/` (same cookies) — expect 401 (not signed in yet).
  - Seed one product if none exist (reuse the pattern from the previous slice's `manage.py shell -c` seeding, or confirm existing seeded products are still there).
  - `POST /api/cart/items/` (same cookies, `-H "X-CSRFToken: <value from the cookie jar>"`, `-H "Content-Type: application/json"`) with a valid `product_id` and `quantity: 2` — expect 201 (anonymous cart now has an item).
  - `POST /api/account/register/` (same cookies + CSRF header) with a fresh `name`/`email`/`password` — expect 201, response body has `name`/`email` and no `username` key.
  - `GET /api/account/profile/` (same cookies) — expect 200 now (register logged them in).
  - `GET /api/cart/` (same cookies) — expect the item from before registration is present with `quantity: 2`, proving the merge worked.
  - `POST /api/account/logout/` (same cookies + CSRF header) — expect 204.
  - `GET /api/account/profile/` (same cookies) — expect 401 again.
  - `POST /api/account/login/` (same cookies + CSRF header) with the same email/password — expect 200.
  - `GET /api/cart/` (same cookies) — expect the same item still there (now under the user's persistent cart, no longer session-based).
  - `PATCH /api/account/profile/` (same cookies + CSRF header) with `{"phone": "555-0100"}` — expect 200 and the updated phone in the response.

- [ ] **Step 6: Stop the backend server**

```bash
kill $(cat /tmp/backend-server.pid) 2>/dev/null
```
If `kill` doesn't work (Windows/git-bash autoreloader quirk seen in the previous slice), find and stop it via `Get-NetTCPConnection`/`Stop-Process` on port 8000 instead. Confirm no server is left listening on 8000 or 5173 afterward.

- [ ] **Step 7: Frontend compile-sanity check**

Run: `cd frontend && npm run build` — expect success with no errors. Then `rm -rf frontend/dist` (build artifact, already gitignored, just tidiness).

- [ ] **Step 8: If any step surfaced an actual bug**, fix it in the relevant file from Tasks 1-5, re-run the affected test suite, then commit (`fix: <describe the bug>`). If everything passed clean, there's nothing to commit for this task.

---
