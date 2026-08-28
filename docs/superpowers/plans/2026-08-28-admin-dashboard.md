# Admin Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a real admin area (dashboard overview, order management, product CRUD with image upload, customer list) on top of the existing storefront, browse+cart, accounts, and orders slices.

**Architecture:** Access control reuses Django's built-in `is_staff` flag via DRF's `IsAdminUser` — no new role model. New staff-only endpoints live inside the existing `products`, `orders`, and `account` apps (not a new app), mounted under an `/api/admin/` prefix via `api/urls.py`. Admin order actions reuse the exact mechanism the customer-facing cancel already uses (`orders.services.cancel_order`, extracted from `OrderCancelView` in this plan's first task) rather than a second copy of that race-sensitive logic. The frontend gets a separate `AdminLayout` (sidebar shell) and a `<RequireStaff>` guard, matching the existing `<Navigate>`-based auth-guard pattern already used by `/account`, `/checkout`, `/orders`.

**Tech Stack:** Same as prior slices — Django 6.0.7 / DRF 3.18.0 backend, React (Vite/JS) frontend, Vitest + React Testing Library. The dashboard's revenue chart is a dependency-free custom SVG component — no new npm package.

**Spec:** `docs/superpowers/specs/2026-08-28-admin-dashboard-design.md`

## Global Constraints

- Access control is Django's built-in `is_staff` flag via `rest_framework.permissions.IsAdminUser` — no new model, no custom role system.
- Admin endpoints live inside `products`, `orders`, `account` (not a new app), mounted under `/api/admin/` in `api/urls.py`.
- Admin order deliver/cancel actions reuse the shared `orders.services.cancel_order`/`products.services.adjust_stock` mechanism — never a second implementation of stock adjustment or the pending→cancelled transition.
- Dashboard metrics reflect only real, computed data. Explicitly excluded, not faked: Total Visitors, Traffic Sources, Convertion Rate funnel, Monthly Target, Top Categories (no tracking infra or categories exist for any of these).
- `python manage.py test` (backend) and `npm run test` (frontend) must stay green before every task's commit.

---

### Task 1: Backend — expose `is_staff`, extract shared `cancel_order`

**Files:**
- Modify: `backend/account/serializers.py`
- Modify: `backend/account/tests.py`
- Create: `backend/orders/services.py`
- Modify: `backend/orders/views.py`
- Modify: `backend/orders/tests.py`

**Interfaces:**
- Produces: `ProfileSerializer` now includes `is_staff` (read-only, sourced from `user.is_staff`) in every profile response. `orders.services.cancel_order(order)` — cancels `order` if it's currently `pending` (conditional status UPDATE + per-item `adjust_stock` restore, both inside one `transaction.atomic()`), returns the updated `Order`; raises `orders.services.OrderNotPendingError` if the order wasn't (or is no longer) pending. Task 2's admin cancel endpoint calls this exact function with this exact contract.

- [ ] **Step 1: Write the failing test for `is_staff` — append to `backend/account/tests.py`**

```python
class ProfileStaffFieldTests(APITestCase):
    def test_profile_reports_is_staff_true_for_staff_user(self):
        user = User.objects.create_user(
            username='staffer', email='staffer@example.com', password='testpass123', is_staff=True,
        )
        self.client.force_login(user)

        response = self.client.get('/api/account/profile/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data['is_staff'])

    def test_profile_reports_is_staff_false_for_regular_user(self):
        user = User.objects.create_user(
            username='shopper', email='shopper@example.com', password='testpass123',
        )
        self.client.force_login(user)

        response = self.client.get('/api/account/profile/')

        self.assertFalse(response.data['is_staff'])
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd backend && python manage.py test account.tests.ProfileStaffFieldTests -v 2`
Expected: FAIL — `KeyError: 'is_staff'`, since `ProfileSerializer` doesn't expose it yet.

- [ ] **Step 3: Add `is_staff` to `ProfileSerializer` — modify `backend/account/serializers.py`**

Change only the `ProfileSerializer` class (everything else in the file is unchanged):

```python
class ProfileSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    email = serializers.EmailField(source='user.email', read_only=True)
    is_staff = serializers.BooleanField(source='user.is_staff', read_only=True)

    class Meta:
        model = Profile
        fields = [
            'name', 'email', 'is_staff', 'phone', 'address_line1', 'address_line2',
            'city', 'postal_code', 'country',
        ]

    def get_name(self, obj):
        # Falls back to '' rather than `obj.user.username`: the internal
        # username is never exposed in any API response, and a user created
        # through the admin can legitimately have no first/last name.
        return f'{obj.user.first_name} {obj.user.last_name}'.strip()

    def validate(self, attrs):
        # `name` is a SerializerMethodField (read-only, never in
        # validated_data) because it's derived from two User fields, not a
        # Profile column -- so it skips field validation entirely and has to
        # be checked by hand here before `update()` reads the raw input.
        raw = getattr(self, 'initial_data', {})
        if isinstance(raw, dict) and 'name' in raw:
            name = raw['name']
            if not isinstance(name, str):
                raise serializers.ValidationError({'name': 'Name must be a string.'})
            if len(name.strip()) > NAME_MAX_LENGTH:
                raise serializers.ValidationError(
                    {'name': f'Name must be at most {NAME_MAX_LENGTH} characters.'}
                )
        return attrs

    def update(self, instance, validated_data):
        name = getattr(self, 'initial_data', {}).get('name')
        # `validate()` has already guaranteed a str within NAME_MAX_LENGTH;
        # the isinstance check keeps `update()` safe if it's ever called with
        # pre-validated data that never passed through `validate()`.
        if isinstance(name, str) and name.strip():
            first_name, last_name = split_name(name.strip())
            instance.user.first_name = first_name[:NAME_MAX_LENGTH]
            instance.user.last_name = last_name[:NAME_MAX_LENGTH]
            instance.user.save(update_fields=['first_name', 'last_name'])
        return super().update(instance, validated_data)
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd backend && python manage.py test account -v 2`
Expected: PASS — full `account` suite green, including the 2 new tests.

- [ ] **Step 5: Write the failing test for `cancel_order` — append to `backend/orders/tests.py`**

Add this import at the top alongside the existing ones:

```python
from django.test import TestCase
```

Append at the end of the file:

```python
class CancelOrderServiceTests(TestCase):
    def setUp(self):
        self.product = Product.objects.create(
            name='Widget', slug='widget', price=Decimal('9.99'), stock=5, active=True,
        )
        self.user = User.objects.create_user(username='shopper', password='testpass123')
        self.order = Order.objects.create(
            user=self.user, address_line1='123 Main St', city='Lahore',
            postal_code='54000', country='Pakistan', total=Decimal('19.98'),
        )
        OrderItem.objects.create(
            order=self.order, product=self.product, product_name='Widget',
            unit_price=Decimal('9.99'), quantity=2,
        )

    def test_cancel_order_restores_stock_and_sets_cancelled(self):
        from .services import cancel_order

        updated = cancel_order(self.order)

        self.assertEqual(updated.status, Order.CANCELLED)
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, 7)

    def test_cancel_order_raises_when_not_pending(self):
        from .services import OrderNotPendingError, cancel_order

        self.order.status = Order.DELIVERED
        self.order.save(update_fields=['status'])

        with self.assertRaises(OrderNotPendingError):
            cancel_order(self.order)
```

- [ ] **Step 6: Run the test to verify it fails**

Run: `cd backend && python manage.py test orders.tests.CancelOrderServiceTests -v 2`
Expected: FAIL — `ModuleNotFoundError` / `ImportError: cannot import name 'cancel_order'` (the module doesn't exist yet).

- [ ] **Step 7: Write `backend/orders/services.py`**

```python
from django.db import transaction

from products.services import adjust_stock

from .models import Order


class OrderNotPendingError(Exception):
    """Raised by cancel_order when the order isn't (or no longer is) pending."""


def cancel_order(order):
    """Cancel `order` if it's currently pending, restoring stock for each
    item. Raises OrderNotPendingError if the order is not pending -- this
    includes the case where a concurrent request already claimed the
    cancellation, which callers must treat as a real 400, not a bug.

    Correctness: claims the transition with a conditional UPDATE (checking
    rows affected), not a plain read-then-write, so exactly one concurrent
    caller wins the claim and only that caller restores stock. See
    products.services.adjust_stock for why stock itself is restored via a
    DB-side F() expression, not a Python read-modify-write.
    """
    with transaction.atomic():
        claimed = Order.objects.filter(pk=order.pk, status=Order.PENDING).update(
            status=Order.CANCELLED,
        )
        if claimed == 0:
            raise OrderNotPendingError
        for item in order.items.all():
            adjust_stock(item.product_id, item.quantity)
        order.refresh_from_db()
    return order
```

- [ ] **Step 8: Update `OrderCancelView` to use the extracted function — modify `backend/orders/views.py`**

Replace the entire `OrderCancelView` class with:

```python
class OrderCancelView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        try:
            order = Order.objects.get(pk=pk, user=request.user)
        except Order.DoesNotExist:
            raise Http404

        try:
            order = cancel_order(order)
        except OrderNotPendingError:
            return Response(
                {'detail': 'Only a pending order can be cancelled.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(OrderSerializer(order).data)
```

Add the import at the top of the file (alongside the existing ones):

```python
from .services import OrderNotPendingError, cancel_order
```

`transaction`, `adjust_stock`, and the old inline cancel logic are no longer needed directly in `OrderCancelView` — but `transaction` and `adjust_stock` are still used by `_place_order` earlier in the same file, so do NOT remove those imports; only remove the now-dead code inside `OrderCancelView.post` itself (replaced above).

- [ ] **Step 9: Run tests to verify they pass**

Run: `cd backend && python manage.py test -v 2`
Expected: PASS — all `products`, `cart`, `account`, and `orders` tests green (including the existing `OrderCancelView`-facing tests, unchanged in behavior, plus the 2 new `CancelOrderServiceTests`).

- [ ] **Step 10: Commit**

```bash
git add backend/account/serializers.py backend/account/tests.py backend/orders/services.py backend/orders/views.py backend/orders/tests.py
git commit -m "feat: expose is_staff on profile and extract shared cancel_order"
```

---

### Task 2: Backend — admin orders API (list, detail, deliver, cancel)

**Files:**
- Modify: `backend/orders/serializers.py`
- Modify: `backend/orders/views.py`
- Create: `backend/orders/admin_urls.py`
- Modify: `backend/api/urls.py`
- Modify: `backend/orders/tests.py`

**Interfaces:**
- Consumes: `cancel_order`/`OrderNotPendingError` from `orders.services` (Task 1).
- Produces: `GET /api/admin/orders/` (paginated, every user's orders), `GET /api/admin/orders/<id>/` (any order, no ownership filter), `POST /api/admin/orders/<id>/deliver/`, `POST /api/admin/orders/<id>/cancel/`. Response shape: same as the customer-facing `OrderSerializer` plus `user_email`. Task 7 (`frontend/src/pages/AdminOrdersPage.jsx`/`AdminOrderDetailPage.jsx`) calls these exact paths and reads `user_email` alongside the existing order fields.

- [ ] **Step 1: Write the failing tests — append to `backend/orders/tests.py`**

```python
class AdminOrderTests(APITestCase):
    def setUp(self):
        self.staff = User.objects.create_user(
            username='staffer', email='staffer@example.com', password='testpass123', is_staff=True,
        )
        self.customer = User.objects.create_user(
            username='shopper', email='shopper@example.com', password='testpass123',
        )
        self.other_customer = User.objects.create_user(
            username='other', email='other@example.com', password='testpass123',
        )
        self.product = Product.objects.create(
            name='Widget', slug='widget', price=Decimal('9.99'), stock=10, active=True,
        )
        self.order = Order.objects.create(
            user=self.customer, address_line1='123 Main St', city='Lahore',
            postal_code='54000', country='Pakistan', total=Decimal('19.98'),
        )
        OrderItem.objects.create(
            order=self.order, product=self.product, product_name='Widget',
            unit_price=Decimal('9.99'), quantity=2,
        )

    def test_non_staff_cannot_list_admin_orders(self):
        self.client.force_login(self.customer)
        response = self.client.get('/api/admin/orders/')
        self.assertIn(response.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))

    def test_anonymous_cannot_list_admin_orders(self):
        response = self.client.get('/api/admin/orders/')
        self.assertIn(response.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))

    def test_staff_sees_orders_across_all_users(self):
        other_order = Order.objects.create(
            user=self.other_customer, address_line1='1 X St', city='X',
            postal_code='11111', country='X', total=Decimal('9.99'),
        )
        self.client.force_login(self.staff)

        response = self.client.get('/api/admin/orders/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = {row['id'] for row in response.data['results']}
        self.assertEqual(ids, {self.order.id, other_order.id})

    def test_admin_order_list_includes_user_email(self):
        self.client.force_login(self.staff)
        response = self.client.get('/api/admin/orders/')
        self.assertEqual(response.data['results'][0]['user_email'], 'shopper@example.com')

    def test_staff_can_view_any_orders_detail(self):
        self.client.force_login(self.staff)
        response = self.client.get(f'/api/admin/orders/{self.order.id}/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['user_email'], 'shopper@example.com')

    def test_staff_can_mark_pending_order_delivered(self):
        self.client.force_login(self.staff)

        response = self.client.post(f'/api/admin/orders/{self.order.id}/deliver/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['status'], 'delivered')

    def test_delivering_a_non_pending_order_returns_400(self):
        self.order.status = Order.CANCELLED
        self.order.save(update_fields=['status'])
        self.client.force_login(self.staff)

        response = self.client.post(f'/api/admin/orders/{self.order.id}/deliver/')

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_staff_can_cancel_any_users_pending_order_and_stock_is_restored(self):
        self.client.force_login(self.staff)

        response = self.client.post(f'/api/admin/orders/{self.order.id}/cancel/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['status'], 'cancelled')
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, 12)

    def test_non_staff_cannot_deliver_or_cancel(self):
        self.client.force_login(self.customer)

        deliver_response = self.client.post(f'/api/admin/orders/{self.order.id}/deliver/')
        cancel_response = self.client.post(f'/api/admin/orders/{self.order.id}/cancel/')

        self.assertIn(deliver_response.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))
        self.assertIn(cancel_response.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd backend && python manage.py test orders.tests.AdminOrderTests -v 2`
Expected: FAIL — none of the `/api/admin/orders/...` routes exist yet.

- [ ] **Step 3: Add `AdminOrderSerializer` — append to `backend/orders/serializers.py`**

```python
class AdminOrderSerializer(OrderSerializer):
    user_email = serializers.EmailField(source='user.email', read_only=True)

    class Meta(OrderSerializer.Meta):
        fields = OrderSerializer.Meta.fields + ['user_email']
```

- [ ] **Step 4: Add the admin views — append to `backend/orders/views.py`**

Add `from django.shortcuts import get_object_or_404` as a new import line near the top of the file. Then merge `IsAdminUser` into the existing permissions import line (don't add a second `from rest_framework.permissions import ...` line):

```python
from rest_framework.permissions import IsAdminUser, IsAuthenticated
```

Append at the end of the file:

```python
class AdminOrderListView(ListAPIView):
    queryset = Order.objects.all().order_by('-created_at')
    serializer_class = AdminOrderSerializer
    permission_classes = [IsAdminUser]


class AdminOrderDetailView(RetrieveAPIView):
    queryset = Order.objects.all()
    serializer_class = AdminOrderSerializer
    permission_classes = [IsAdminUser]


class AdminOrderDeliverView(APIView):
    permission_classes = [IsAdminUser]

    def post(self, request, pk):
        order = get_object_or_404(Order, pk=pk)
        claimed = Order.objects.filter(pk=order.pk, status=Order.PENDING).update(
            status=Order.DELIVERED,
        )
        if claimed == 0:
            return Response(
                {'detail': 'Only a pending order can be marked delivered.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        order.refresh_from_db()
        return Response(AdminOrderSerializer(order).data)


class AdminOrderCancelView(APIView):
    permission_classes = [IsAdminUser]

    def post(self, request, pk):
        order = get_object_or_404(Order, pk=pk)
        try:
            order = cancel_order(order)
        except OrderNotPendingError:
            return Response(
                {'detail': 'Only a pending order can be cancelled.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(AdminOrderSerializer(order).data)
```

Also update the `ListCreateAPIView`/`RetrieveAPIView` import line at the top of the file to include `ListAPIView`:

```python
from rest_framework.generics import ListAPIView, ListCreateAPIView, RetrieveAPIView
```

And update the serializer import line to include `AdminOrderSerializer`:

```python
from .serializers import AdminOrderSerializer, OrderSerializer
```

- [ ] **Step 5: Write `backend/orders/admin_urls.py`**

```python
from django.urls import path

from .views import AdminOrderCancelView, AdminOrderDeliverView, AdminOrderDetailView, AdminOrderListView

urlpatterns = [
    path('', AdminOrderListView.as_view(), name='admin-order-list'),
    path('<int:pk>/', AdminOrderDetailView.as_view(), name='admin-order-detail'),
    path('<int:pk>/deliver/', AdminOrderDeliverView.as_view(), name='admin-order-deliver'),
    path('<int:pk>/cancel/', AdminOrderCancelView.as_view(), name='admin-order-cancel'),
]
```

- [ ] **Step 6: Mount the admin orders URLs — modify `backend/api/urls.py`**

```python
from django.urls import include, path

urlpatterns = [
    path('products/', include('products.urls')),
    path('cart/', include('cart.urls')),
    path('account/', include('account.urls')),
    path('orders/', include('orders.urls')),
    path('admin/orders/', include('orders.admin_urls')),
]
```

- [ ] **Step 7: Run tests to verify they pass**

Run: `cd backend && python manage.py test -v 2`
Expected: PASS — all tests green, including the 9 new `AdminOrderTests`.

- [ ] **Step 8: Commit**

```bash
git add backend/orders/serializers.py backend/orders/views.py backend/orders/admin_urls.py backend/api/urls.py backend/orders/tests.py
git commit -m "feat: add admin orders API (list, detail, deliver, cancel)"
```

---

### Task 3: Backend — admin products API (CRUD, image upload)

**Files:**
- Modify: `backend/products/serializers.py`
- Modify: `backend/products/views.py`
- Create: `backend/products/admin_urls.py`
- Modify: `backend/api/urls.py`
- Modify: `backend/products/tests.py`

**Interfaces:**
- Produces: `GET/POST /api/admin/products/`, `GET/PATCH /api/admin/products/<id>/` — unfiltered by `active` (unlike the public product endpoints), accepts `multipart/form-data` for image upload. Response/request shape: `{id, name, slug, description, price, stock, image, active}`. Task 8 (`frontend/src/pages/AdminProductsPage.jsx`/`AdminProductFormPage.jsx`) calls these exact paths.

- [ ] **Step 1: Write the failing tests — append to `backend/products/tests.py`**

Add these imports at the top alongside the existing ones (some may already be present — only add what's missing):

```python
from django.contrib.auth.models import User
from rest_framework.test import APIClient
```

Append at the end of the file:

```python
class AdminProductTests(APITestCase):
    def setUp(self):
        self.staff = User.objects.create_user(
            username='staffer', email='staffer@example.com', password='testpass123', is_staff=True,
        )
        self.customer = User.objects.create_user(
            username='shopper', email='shopper@example.com', password='testpass123',
        )
        self.inactive_product = Product.objects.create(
            name='Hidden Item', slug='hidden-item', price=Decimal('5.00'), stock=0, active=False,
        )

    def test_non_staff_cannot_list_admin_products(self):
        self.client.force_login(self.customer)
        response = self.client.get('/api/admin/products/')
        self.assertIn(response.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))

    def test_admin_list_includes_inactive_products(self):
        self.client.force_login(self.staff)

        response = self.client.get('/api/admin/products/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        slugs = [row['slug'] for row in response.data['results']]
        self.assertIn('hidden-item', slugs)

    def test_staff_can_create_a_product(self):
        self.client.force_login(self.staff)

        response = self.client.post('/api/admin/products/', {
            'name': 'Gadget', 'description': 'A fine gadget.', 'price': '19.99', 'stock': 10, 'active': True,
        }, format='multipart')

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['slug'], 'gadget')

    def test_creating_a_product_with_a_duplicate_explicit_slug_returns_400(self):
        self.client.force_login(self.staff)

        response = self.client.post('/api/admin/products/', {
            'name': 'Another Hidden Item', 'slug': 'hidden-item', 'price': '5.00', 'stock': 1,
        }, format='multipart')

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_staff_can_create_a_product_with_an_uploaded_image(self):
        self.client.force_login(self.staff)

        response = self.client.post('/api/admin/products/', {
            'name': 'Photographed Gadget', 'price': '19.99', 'stock': 10,
            'image': make_image_file(),
        }, format='multipart')

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(response.data['image'])

    def test_staff_can_edit_a_product(self):
        self.client.force_login(self.staff)

        response = self.client.patch(
            f'/api/admin/products/{self.inactive_product.id}/',
            {'stock': 5, 'active': True},
            format='multipart',
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.inactive_product.refresh_from_db()
        self.assertEqual(self.inactive_product.stock, 5)
        self.assertTrue(self.inactive_product.active)

    def test_non_staff_cannot_edit_a_product(self):
        self.client.force_login(self.customer)

        response = self.client.patch(
            f'/api/admin/products/{self.inactive_product.id}/', {'stock': 5}, format='multipart',
        )

        self.assertIn(response.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))
```

This test file references `make_image_file()`, already defined near the top of `backend/products/tests.py` if the cart slice's image tests already added it there — check whether it exists in `products/tests.py` already. If not (it may only exist in `cart/tests.py`), add this helper near the top of `products/tests.py` (after the imports, before the first test class):

```python
import io

from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image


def make_image_file(name='test.png'):
    """A minimal real PNG, so ImageField validation accepts it."""
    buffer = io.BytesIO()
    Image.new('RGB', (1, 1), color='red').save(buffer, format='PNG')
    return SimpleUploadedFile(name, buffer.getvalue(), content_type='image/png')
```

(Skip adding it if a function with this exact name/signature is already present in this file.)

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd backend && python manage.py test products.tests.AdminProductTests -v 2`
Expected: FAIL — none of the `/api/admin/products/...` routes exist yet.

- [ ] **Step 3: Add `ProductAdminSerializer` — append to `backend/products/serializers.py`**

```python
from django.utils.text import slugify


def unique_slug_from_name(name):
    base = slugify(name) or 'product'
    slug = base
    suffix = 1
    while Product.objects.filter(slug=slug).exists():
        suffix += 1
        slug = f'{base}-{suffix}'
    return slug


class ProductAdminSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(required=False, allow_blank=True)

    class Meta:
        model = Product
        fields = ['id', 'name', 'slug', 'description', 'price', 'stock', 'image', 'active']

    def validate_slug(self, value):
        if not value:
            return value
        queryset = Product.objects.filter(slug=value)
        if self.instance:
            queryset = queryset.exclude(pk=self.instance.pk)
        if queryset.exists():
            raise serializers.ValidationError('A product with this slug already exists.')
        return value

    def create(self, validated_data):
        if not validated_data.get('slug'):
            validated_data['slug'] = unique_slug_from_name(validated_data['name'])
        return super().create(validated_data)
```

(Add the `from django.utils.text import slugify` import near the top of the file with the other imports, not necessarily exactly where shown above.)

- [ ] **Step 4: Add the admin views — append to `backend/products/views.py`**

Add this import at the top of the file (alongside the existing ones):

```python
from rest_framework.permissions import IsAdminUser
```

Update the generics import to include `ListCreateAPIView` and `RetrieveUpdateAPIView`:

```python
from rest_framework.generics import ListAPIView, ListCreateAPIView, RetrieveAPIView, RetrieveUpdateAPIView
```

Update the serializers import to include `ProductAdminSerializer`:

```python
from .serializers import ProductAdminSerializer, ProductDetailSerializer, ProductListSerializer
```

Append at the end of the file:

```python
class ProductAdminListCreateView(ListCreateAPIView):
    queryset = Product.objects.all().order_by('-created_at')
    serializer_class = ProductAdminSerializer
    permission_classes = [IsAdminUser]


class ProductAdminDetailView(RetrieveUpdateAPIView):
    queryset = Product.objects.all()
    serializer_class = ProductAdminSerializer
    permission_classes = [IsAdminUser]
```

- [ ] **Step 5: Write `backend/products/admin_urls.py`**

```python
from django.urls import path

from .views import ProductAdminDetailView, ProductAdminListCreateView

urlpatterns = [
    path('', ProductAdminListCreateView.as_view(), name='admin-product-list-create'),
    path('<int:pk>/', ProductAdminDetailView.as_view(), name='admin-product-detail'),
]
```

- [ ] **Step 6: Mount the admin products URLs — modify `backend/api/urls.py`**

```python
from django.urls import include, path

urlpatterns = [
    path('products/', include('products.urls')),
    path('cart/', include('cart.urls')),
    path('account/', include('account.urls')),
    path('orders/', include('orders.urls')),
    path('admin/orders/', include('orders.admin_urls')),
    path('admin/products/', include('products.admin_urls')),
]
```

- [ ] **Step 7: Run tests to verify they pass**

Run: `cd backend && python manage.py test -v 2`
Expected: PASS — all tests green, including the 7 new `AdminProductTests`.

- [ ] **Step 8: Commit**

```bash
git add backend/products/serializers.py backend/products/views.py backend/products/admin_urls.py backend/api/urls.py backend/products/tests.py
git commit -m "feat: add admin products API (CRUD, image upload)"
```

---

### Task 4: Backend — admin customers list + dashboard stats

**Files:**
- Modify: `backend/account/serializers.py`
- Modify: `backend/account/views.py`
- Create: `backend/account/admin_urls.py`
- Modify: `backend/orders/views.py`
- Create: `backend/orders/admin_stats_urls.py`
- Modify: `backend/api/urls.py`
- Modify: `backend/account/tests.py`
- Modify: `backend/orders/tests.py`

**Interfaces:**
- Consumes: `money()` from `cart.serializers` (already used throughout); `Order` model from `orders.models`.
- Produces: `GET /api/admin/customers/` — paginated `{id, name, email, date_joined, order_count, total_spent}` per user (staff excluded). `GET /api/admin/stats/` — `{total_sales, total_orders, total_products, total_customers, revenue_series: [{date, revenue, order_count}, ...]}` (14 entries, oldest first, contiguous — no gap days). Task 8 (`AdminCustomersPage.jsx`) and Task 6 (`AdminDashboardPage.jsx`) consume these exact shapes.

- [ ] **Step 1: Write the failing test for admin customers — append to `backend/account/tests.py`**

```python
class AdminCustomerListTests(APITestCase):
    def setUp(self):
        self.staff = User.objects.create_user(
            username='staffer', email='staffer@example.com', password='testpass123', is_staff=True,
        )
        self.customer = User.objects.create_user(
            username='shopper', email='shopper@example.com', password='testpass123',
            first_name='Sami', last_name='Shahid',
        )
        self.product = Product.objects.create(
            name='Widget', slug='widget', price=Decimal('9.99'), stock=10, active=True,
        )

    def test_non_staff_cannot_list_customers(self):
        self.client.force_login(self.customer)
        response = self.client.get('/api/admin/customers/')
        self.assertIn(response.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))

    def test_staff_only_customer_excluded_from_customer_list(self):
        self.client.force_login(self.staff)
        response = self.client.get('/api/admin/customers/')
        emails = [row['email'] for row in response.data['results']]
        self.assertNotIn('staffer@example.com', emails)
        self.assertIn('shopper@example.com', emails)

    def test_customer_row_reports_correct_order_count_and_total_spent(self):
        order1 = Order.objects.create(
            user=self.customer, address_line1='123 Main St', city='Lahore',
            postal_code='54000', country='Pakistan', total=Decimal('19.98'),
        )
        Order.objects.create(
            user=self.customer, address_line1='123 Main St', city='Lahore',
            postal_code='54000', country='Pakistan', total=Decimal('9.99'), status=Order.CANCELLED,
        )
        self.client.force_login(self.staff)

        response = self.client.get('/api/admin/customers/')

        row = next(row for row in response.data['results'] if row['email'] == 'shopper@example.com')
        self.assertEqual(row['name'], 'Sami Shahid')
        self.assertEqual(row['order_count'], 2)
        # Only the non-cancelled order counts toward total_spent.
        self.assertEqual(row['total_spent'], '19.98')
```

Add these imports at the top of `backend/account/tests.py` alongside the existing ones (some may already be present):

```python
from decimal import Decimal

from products.models import Product

from orders.models import Order
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd backend && python manage.py test account.tests.AdminCustomerListTests -v 2`
Expected: FAIL — `/api/admin/customers/` doesn't exist yet.

- [ ] **Step 3: Add `AdminCustomerSerializer` — append to `backend/account/serializers.py`**

```python
from cart.serializers import money


class AdminCustomerSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.SerializerMethodField()
    email = serializers.EmailField()
    date_joined = serializers.DateTimeField()
    order_count = serializers.IntegerField()
    total_spent = serializers.SerializerMethodField()

    def get_name(self, obj):
        return f'{obj.first_name} {obj.last_name}'.strip()

    def get_total_spent(self, obj):
        return money(obj.total_spent or 0)
```

(Add the `from cart.serializers import money` import near the top of the file with the other imports.)

- [ ] **Step 4: Add the admin view — append to `backend/account/views.py`**

Add `from django.contrib.auth.models import User`, `from django.db.models import Count, Q, Sum`, `from orders.models import Order`, and `from rest_framework.generics import ListAPIView` as new import lines near the top of the file. Then merge into the two existing import lines that already exist in this file (don't add duplicate `from` lines for the same module):

```python
from rest_framework.permissions import AllowAny, IsAdminUser, IsAuthenticated
```

```python
from .serializers import AdminCustomerSerializer, LoginSerializer, ProfileSerializer, RegisterSerializer
```

Append at the end of the file:

```python
class AdminCustomerListView(ListAPIView):
    serializer_class = AdminCustomerSerializer
    permission_classes = [IsAdminUser]

    def get_queryset(self):
        return User.objects.filter(is_staff=False).annotate(
            order_count=Count('orders'),
            total_spent=Sum('orders__total', filter=~Q(orders__status=Order.CANCELLED)),
        ).order_by('-date_joined')
```

- [ ] **Step 5: Write `backend/account/admin_urls.py`**

```python
from django.urls import path

from .views import AdminCustomerListView

urlpatterns = [
    path('', AdminCustomerListView.as_view(), name='admin-customer-list'),
]
```

- [ ] **Step 6: Write the failing test for dashboard stats — append to `backend/orders/tests.py`**

```python
class AdminStatsTests(APITestCase):
    def setUp(self):
        self.staff = User.objects.create_user(
            username='staffer', email='staffer@example.com', password='testpass123', is_staff=True,
        )
        self.customer = User.objects.create_user(username='shopper', password='testpass123')
        self.product = Product.objects.create(
            name='Widget', slug='widget', price=Decimal('9.99'), stock=10, active=True,
        )

    def test_non_staff_cannot_view_stats(self):
        self.client.force_login(self.customer)
        response = self.client.get('/api/admin/stats/')
        self.assertIn(response.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))

    def test_total_sales_excludes_cancelled_orders(self):
        Order.objects.create(
            user=self.customer, address_line1='123 Main St', city='Lahore',
            postal_code='54000', country='Pakistan', total=Decimal('19.98'),
        )
        Order.objects.create(
            user=self.customer, address_line1='123 Main St', city='Lahore',
            postal_code='54000', country='Pakistan', total=Decimal('9.99'), status=Order.CANCELLED,
        )
        self.client.force_login(self.staff)

        response = self.client.get('/api/admin/stats/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['total_sales'], '19.98')
        self.assertEqual(response.data['total_orders'], 2)

    def test_total_products_and_customers_counts(self):
        Product.objects.create(name='Gadget', slug='gadget', price=Decimal('4.99'), stock=1, active=True)
        self.client.force_login(self.staff)

        response = self.client.get('/api/admin/stats/')

        self.assertEqual(response.data['total_products'], 2)
        self.assertEqual(response.data['total_customers'], 1)

    def test_revenue_series_has_14_contiguous_days_including_gap_days(self):
        self.client.force_login(self.staff)

        response = self.client.get('/api/admin/stats/')

        series = response.data['revenue_series']
        self.assertEqual(len(series), 14)
        # No orders were placed, so every day is a real zero, not omitted.
        self.assertTrue(all(day['revenue'] == '0.00' and day['order_count'] == 0 for day in series))
```

- [ ] **Step 7: Run the test to verify it fails**

Run: `cd backend && python manage.py test orders.tests.AdminStatsTests -v 2`
Expected: FAIL — `/api/admin/stats/` doesn't exist yet.

- [ ] **Step 8: Add `AdminStatsView` — append to `backend/orders/views.py`**

Add these imports at the top of the file (alongside the existing ones):

```python
from datetime import timedelta

from django.contrib.auth.models import User
from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDate
from django.utils import timezone

from cart.serializers import money
from products.models import Product
```

Append at the end of the file:

```python
class AdminStatsView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        non_cancelled = Order.objects.exclude(status=Order.CANCELLED)

        total_sales = non_cancelled.aggregate(total=Sum('total'))['total'] or 0
        total_orders = Order.objects.count()
        total_products = Product.objects.count()
        total_customers = User.objects.filter(is_staff=False).count()

        today = timezone.localdate()
        start = today - timedelta(days=13)

        by_day = {
            row['day']: row
            for row in Order.objects.filter(created_at__date__gte=start).annotate(
                day=TruncDate('created_at'),
            ).values('day').annotate(
                revenue=Sum('total', filter=~Q(status=Order.CANCELLED)),
                order_count=Count('id'),
            )
        }

        revenue_series = []
        for offset in range(14):
            day = start + timedelta(days=offset)
            row = by_day.get(day)
            revenue_series.append({
                'date': day.isoformat(),
                'revenue': money(row['revenue']) if row and row['revenue'] else '0.00',
                'order_count': row['order_count'] if row else 0,
            })

        return Response({
            'total_sales': money(total_sales),
            'total_orders': total_orders,
            'total_products': total_products,
            'total_customers': total_customers,
            'revenue_series': revenue_series,
        })
```

- [ ] **Step 9: Mount both new endpoints — modify `backend/api/urls.py`**

```python
from django.urls import include, path

from orders.views import AdminStatsView

urlpatterns = [
    path('products/', include('products.urls')),
    path('cart/', include('cart.urls')),
    path('account/', include('account.urls')),
    path('orders/', include('orders.urls')),
    path('admin/orders/', include('orders.admin_urls')),
    path('admin/products/', include('products.admin_urls')),
    path('admin/customers/', include('account.admin_urls')),
    path('admin/stats/', AdminStatsView.as_view()),
]
```

- [ ] **Step 10: Run tests to verify they pass**

Run: `cd backend && python manage.py test -v 2`
Expected: PASS — all tests green, including the 4 new `AdminCustomerListTests` and 4 new `AdminStatsTests`.

- [ ] **Step 11: Commit**

```bash
git add backend/account/serializers.py backend/account/views.py backend/account/admin_urls.py backend/orders/views.py backend/api/urls.py backend/account/tests.py backend/orders/tests.py
git commit -m "feat: add admin customers list and dashboard stats API"
```

---

### Task 5: Frontend — `apiFetch` FormData support, `api/admin.js`, `RequireStaff`, `AdminLayout`

**Files:**
- Modify: `frontend/src/api/client.js`
- Modify: `frontend/src/api/client.test.js`
- Create: `frontend/src/api/admin.js`
- Create: `frontend/src/components/RequireStaff.jsx`
- Create: `frontend/src/components/RequireStaff.test.jsx`
- Create: `frontend/src/components/AdminLayout.jsx`
- Create: `frontend/src/components/AdminLayout.test.jsx`
- Modify: `frontend/src/index.css`

**Interfaces:**
- Consumes: `apiFetch` from `api/client.js`; `useAuth()`'s `user` (now carrying `is_staff`) and `status` from `AuthContext` (Task 1, backend).
- Produces: `api/admin.js` exports `getAdminStats`, `getAdminOrders(url)`, `getAdminOrder(id)`, `deliverOrder(id)`, `cancelAdminOrder(id)`, `getAdminProducts(url)`, `getAdminProduct(id)`, `createAdminProduct(formData)`, `updateAdminProduct(id, formData)`, `getAdminCustomers(url)`. `<RequireStaff>{children}</RequireStaff>` — renders `children` only for a signed-in staff user; redirects to `/login` (signed out) or `/` (signed in, not staff). `<AdminLayout>{children}</AdminLayout>` — sidebar shell wrapping `children`. Tasks 6-8 depend on all of this exactly as named here.

- [ ] **Step 1: Write the failing test for FormData support — append to `frontend/src/api/client.test.js`**

```jsx
it('does not set a JSON Content-Type when the body is FormData', async () => {
  global.fetch.mockResolvedValue({ ok: true, status: 201, json: async () => ({ id: 1 }) })

  const formData = new FormData()
  formData.append('name', 'Widget')

  await apiFetch('/admin/products/', { method: 'POST', body: formData })

  const [, requestOptions] = global.fetch.mock.calls[0]
  expect(requestOptions.headers['Content-Type']).toBeUndefined()
  expect(requestOptions.body).toBe(formData)
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd frontend && npm run test -- client.test.js`
Expected: FAIL — `apiFetch` currently sets `Content-Type: application/json` unconditionally whenever `options.body !== undefined`, which would corrupt a multipart upload (the browser needs to set its own `Content-Type` with the multipart boundary).

- [ ] **Step 3: Fix `apiFetch` — modify `frontend/src/api/client.js`**

Change only this block inside `apiFetch` (everything else in the file is unchanged):

```javascript
  if (options.body !== undefined && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json'
  }
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd frontend && npm run test -- client.test.js`
Expected: PASS — all client tests green, including the new one.

- [ ] **Step 5: Write `frontend/src/api/admin.js`**

```javascript
import { apiFetch } from './client'

export function getAdminStats() {
  return apiFetch('/admin/stats/')
}

export function getAdminOrders(url = '/admin/orders/') {
  return apiFetch(url)
}

export function getAdminOrder(id) {
  return apiFetch(`/admin/orders/${id}/`)
}

export function deliverOrder(id) {
  return apiFetch(`/admin/orders/${id}/deliver/`, { method: 'POST' })
}

export function cancelAdminOrder(id) {
  return apiFetch(`/admin/orders/${id}/cancel/`, { method: 'POST' })
}

export function getAdminProducts(url = '/admin/products/') {
  return apiFetch(url)
}

export function getAdminProduct(id) {
  return apiFetch(`/admin/products/${id}/`)
}

export function createAdminProduct(formData) {
  return apiFetch('/admin/products/', { method: 'POST', body: formData })
}

export function updateAdminProduct(id, formData) {
  return apiFetch(`/admin/products/${id}/`, { method: 'PATCH', body: formData })
}

export function getAdminCustomers(url = '/admin/customers/') {
  return apiFetch(url)
}
```

- [ ] **Step 6: Write the failing test — `frontend/src/components/RequireStaff.test.jsx`**

```jsx
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { useAuth } from '../context/AuthContext'
import RequireStaff from './RequireStaff'

vi.mock('../context/AuthContext')

function renderAtAdmin() {
  return render(
    <MemoryRouter initialEntries={['/admin']}>
      <Routes>
        <Route
          path="/admin"
          element={
            <RequireStaff>
              <p>Admin content</p>
            </RequireStaff>
          }
        />
        <Route path="/login" element={<p>Login page</p>} />
        <Route path="/" element={<p>Home page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('RequireStaff', () => {
  it('redirects to /login when signed out', () => {
    useAuth.mockReturnValue({ user: null, status: 'ready' })

    renderAtAdmin()

    expect(screen.getByText('Login page')).toBeInTheDocument()
  })

  it('redirects to / when signed in but not staff', () => {
    useAuth.mockReturnValue({ user: { name: 'Sami', is_staff: false }, status: 'ready' })

    renderAtAdmin()

    expect(screen.getByText('Home page')).toBeInTheDocument()
  })

  it('renders children when signed in and staff', () => {
    useAuth.mockReturnValue({ user: { name: 'Sami', is_staff: true }, status: 'ready' })

    renderAtAdmin()

    expect(screen.getByText('Admin content')).toBeInTheDocument()
  })
})
```

- [ ] **Step 7: Run the test to verify it fails**

Run: `cd frontend && npm run test -- RequireStaff.test.jsx`
Expected: FAIL — `./RequireStaff` doesn't exist yet.

- [ ] **Step 8: Write `frontend/src/components/RequireStaff.jsx`**

```jsx
import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

export default function RequireStaff({ children }) {
  const { user, status } = useAuth()

  if (status === 'loading') return <p className="status status-loading">Loading…</p>
  if (status === 'ready' && !user) return <Navigate to="/login" replace />
  if (status === 'ready' && user && !user.is_staff) return <Navigate to="/" replace />
  if (status === 'error') {
    return <p className="status status-error">Couldn't load your account. Please try again.</p>
  }

  return children
}
```

- [ ] **Step 9: Run the test to verify it passes**

Run: `cd frontend && npm run test -- RequireStaff.test.jsx`
Expected: PASS — all 3 tests green.

- [ ] **Step 10: Write the failing test — `frontend/src/components/AdminLayout.test.jsx`**

```jsx
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import AdminLayout from './AdminLayout'

describe('AdminLayout', () => {
  it('renders the sidebar nav and its children', () => {
    render(
      <MemoryRouter>
        <AdminLayout>
          <p>Page content</p>
        </AdminLayout>
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: 'Dashboard' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Orders' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Products' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Customers' })).toBeInTheDocument()
    expect(screen.getByText('Page content')).toBeInTheDocument()
  })
})
```

- [ ] **Step 11: Run the test to verify it fails**

Run: `cd frontend && npm run test -- AdminLayout.test.jsx`
Expected: FAIL — `./AdminLayout` doesn't exist yet.

- [ ] **Step 12: Write `frontend/src/components/AdminLayout.jsx`**

```jsx
import { Link } from 'react-router-dom'

export default function AdminLayout({ children }) {
  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <Link to="/admin" className="admin-brand">
          Admin
        </Link>
        <nav className="admin-nav">
          <Link to="/admin">Dashboard</Link>
          <Link to="/admin/orders">Orders</Link>
          <Link to="/admin/products">Products</Link>
          <Link to="/admin/customers">Customers</Link>
        </nav>
      </aside>
      <main className="admin-main">{children}</main>
    </div>
  )
}
```

- [ ] **Step 13: Run the test to verify it passes**

Run: `cd frontend && npm run test -- AdminLayout.test.jsx`
Expected: PASS.

- [ ] **Step 14: Style the admin shell — append to `frontend/src/index.css`**

```css
/* Admin shell */

.admin-shell {
  display: flex;
  min-height: 100vh;
}

.admin-sidebar {
  width: 220px;
  background: var(--color-surface);
  border-right: 1px solid var(--color-border);
  padding: 1.5rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.admin-brand {
  font-size: 1.2rem;
  font-weight: 800;
  color: var(--color-primary-dark);
}

.admin-nav {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.admin-nav a {
  padding: 0.6rem 0.8rem;
  border-radius: var(--radius-sm);
  font-weight: 600;
  color: var(--color-text);
}

.admin-nav a:hover {
  background: var(--color-primary-light);
}

.admin-main {
  flex: 1;
  padding: 2rem;
  max-width: 960px;
}
```

- [ ] **Step 15: Run the full frontend test suite**

Run: `cd frontend && npm run test`
Expected: PASS — all existing tests plus the new ones green.

- [ ] **Step 16: Commit**

```bash
git add frontend/src/api/client.js frontend/src/api/client.test.js frontend/src/api/admin.js frontend/src/components/RequireStaff.jsx frontend/src/components/RequireStaff.test.jsx frontend/src/components/AdminLayout.jsx frontend/src/components/AdminLayout.test.jsx frontend/src/index.css
git commit -m "feat: add admin API client, RequireStaff guard, and admin shell layout"
```

---

### Task 6: Frontend — admin dashboard page and revenue chart

**Files:**
- Create: `frontend/src/components/RevenueChart.jsx`
- Create: `frontend/src/components/RevenueChart.test.jsx`
- Create: `frontend/src/pages/AdminDashboardPage.jsx`
- Create: `frontend/src/pages/AdminDashboardPage.test.jsx`
- Modify: `frontend/src/App.jsx`
- Modify: `frontend/src/index.css`

**Interfaces:**
- Consumes: `getAdminStats` from `api/admin.js` (Task 5); `RequireStaff`, `AdminLayout` (Task 5).
- Produces: route `/admin` (and establishes the `/admin/*` splat-route pattern in `App.jsx` that Tasks 7-8 extend). Nothing later depends on `RevenueChart`'s internals beyond the `data` prop shape: `[{date, revenue, order_count}, ...]`.

- [ ] **Step 1: Write the failing test — `frontend/src/components/RevenueChart.test.jsx`**

```jsx
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import RevenueChart from './RevenueChart'

describe('RevenueChart', () => {
  it('renders an accessible chart when given data', () => {
    const data = [
      { date: '2026-08-01', revenue: '10.00', order_count: 1 },
      { date: '2026-08-02', revenue: '20.00', order_count: 2 },
    ]

    render(<RevenueChart data={data} />)

    expect(screen.getByRole('img', { name: /revenue over the last 14 days/i })).toBeInTheDocument()
  })

  it('renders nothing when there is no data', () => {
    const { container } = render(<RevenueChart data={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd frontend && npm run test -- RevenueChart.test.jsx`
Expected: FAIL — `./RevenueChart` doesn't exist yet.

- [ ] **Step 3: Write `frontend/src/components/RevenueChart.jsx`**

```jsx
export default function RevenueChart({ data }) {
  if (data.length === 0) return null

  const width = 600
  const height = 200
  const padding = 24
  const values = data.map((point) => Number(point.revenue))
  const maxValue = Math.max(...values, 1)

  const points = data.map((point, index) => {
    const x = padding + (index / (data.length - 1 || 1)) * (width - padding * 2)
    const y = height - padding - (Number(point.revenue) / maxValue) * (height - padding * 2)
    return `${x},${y}`
  })

  return (
    <svg
      className="revenue-chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Revenue over the last 14 days"
    >
      <polyline points={points.join(' ')} fill="none" stroke="var(--color-accent)" strokeWidth="2" />
      {data.map((point, index) => {
        const [x, y] = points[index].split(',')
        return <circle key={point.date} cx={x} cy={y} r="3" fill="var(--color-accent-dark)" />
      })}
    </svg>
  )
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd frontend && npm run test -- RevenueChart.test.jsx`
Expected: PASS — both tests green.

- [ ] **Step 5: Write the failing test — `frontend/src/pages/AdminDashboardPage.test.jsx`**

```jsx
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getAdminStats } from '../api/admin'
import AdminDashboardPage from './AdminDashboardPage'

vi.mock('../api/admin')

describe('AdminDashboardPage', () => {
  it('renders the stat cards from the API', async () => {
    getAdminStats.mockResolvedValue({
      total_sales: '199.98',
      total_orders: 5,
      total_products: 12,
      total_customers: 3,
      revenue_series: [{ date: '2026-08-28', revenue: '19.98', order_count: 1 }],
    })

    render(<AdminDashboardPage />)

    expect(await screen.findByText('$199.98')).toBeInTheDocument()
    expect(screen.getByText('5')).toBeInTheDocument()
    expect(screen.getByText('12')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
  })

  it('shows an error message when the API call fails', async () => {
    getAdminStats.mockRejectedValue(new Error('network error'))

    render(<AdminDashboardPage />)

    expect(await screen.findByText(/couldn't load the dashboard/i)).toBeInTheDocument()
  })
})
```

- [ ] **Step 6: Run the test to verify it fails**

Run: `cd frontend && npm run test -- AdminDashboardPage.test.jsx`
Expected: FAIL — `./AdminDashboardPage` doesn't exist yet.

- [ ] **Step 7: Write `frontend/src/pages/AdminDashboardPage.jsx`**

```jsx
import { useEffect, useState } from 'react'
import { getAdminStats } from '../api/admin'
import RevenueChart from '../components/RevenueChart'

export default function AdminDashboardPage() {
  const [stats, setStats] = useState(null)
  const [status, setStatus] = useState('loading')

  useEffect(() => {
    getAdminStats()
      .then((data) => {
        setStats(data)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [])

  if (status === 'loading') return <p className="status status-loading">Loading dashboard…</p>
  if (status === 'error') {
    return <p className="status status-error">Couldn't load the dashboard. Please try again.</p>
  }

  return (
    <div className="admin-dashboard">
      <div className="admin-stat-cards">
        <div className="admin-stat-card">
          <p className="admin-stat-label">Total Sales</p>
          <p className="admin-stat-value">${stats.total_sales}</p>
        </div>
        <div className="admin-stat-card">
          <p className="admin-stat-label">Total Orders</p>
          <p className="admin-stat-value">{stats.total_orders}</p>
        </div>
        <div className="admin-stat-card">
          <p className="admin-stat-label">Total Products</p>
          <p className="admin-stat-value">{stats.total_products}</p>
        </div>
        <div className="admin-stat-card">
          <p className="admin-stat-label">Total Customers</p>
          <p className="admin-stat-value">{stats.total_customers}</p>
        </div>
      </div>
      <div className="admin-chart-card">
        <h3>Revenue (last 14 days)</h3>
        <RevenueChart data={stats.revenue_series} />
      </div>
    </div>
  )
}
```

- [ ] **Step 8: Run the test to verify it passes**

Run: `cd frontend && npm run test -- AdminDashboardPage.test.jsx`
Expected: PASS — both tests green.

- [ ] **Step 9: Add the `/admin/*` splat route — modify `frontend/src/App.jsx`**

Add these imports:

```jsx
import AdminLayout from './components/AdminLayout'
import RequireStaff from './components/RequireStaff'
import AdminDashboardPage from './pages/AdminDashboardPage'
```

Add this route inside the existing `<Routes>` block, alongside the other routes:

```jsx
              <Route
                path="/admin/*"
                element={
                  <RequireStaff>
                    <AdminLayout>
                      <Routes>
                        <Route path="/" element={<AdminDashboardPage />} />
                      </Routes>
                    </AdminLayout>
                  </RequireStaff>
                }
              />
```

(This nested `<Routes>` inside the splat route is how the admin section's shared sidebar layout is composed without repeating `RequireStaff`/`AdminLayout` on every admin route — Tasks 7 and 8 add more `<Route>` entries inside this same nested block, not more top-level splat routes.)

- [ ] **Step 10: Style the dashboard — append to `frontend/src/index.css`**

```css
/* Admin dashboard */

.admin-stat-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 1.25rem;
  margin-bottom: 2rem;
}

.admin-stat-card {
  background: var(--color-surface);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  padding: 1.25rem 1.5rem;
}

.admin-stat-label {
  color: var(--color-text-muted);
  font-size: 0.85rem;
  font-weight: 600;
  margin-bottom: 0.35rem;
}

.admin-stat-value {
  font-size: 1.6rem;
  font-weight: 800;
}

.admin-chart-card {
  background: var(--color-surface);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  padding: 1.5rem;
}

.revenue-chart {
  width: 100%;
  height: auto;
  margin-top: 1rem;
}
```

- [ ] **Step 11: Run the full frontend test suite**

Run: `cd frontend && npm run test`
Expected: PASS — all tests from Tasks 1-6 green.

- [ ] **Step 12: Commit**

```bash
git add frontend/src/components/RevenueChart.jsx frontend/src/components/RevenueChart.test.jsx frontend/src/pages/AdminDashboardPage.jsx frontend/src/pages/AdminDashboardPage.test.jsx frontend/src/App.jsx frontend/src/index.css
git commit -m "feat: add admin dashboard page with revenue chart"
```

---

### Task 7: Frontend — admin orders list and detail (deliver/cancel)

**Files:**
- Create: `frontend/src/pages/AdminOrdersPage.jsx`
- Create: `frontend/src/pages/AdminOrdersPage.test.jsx`
- Create: `frontend/src/pages/AdminOrderDetailPage.jsx`
- Create: `frontend/src/pages/AdminOrderDetailPage.test.jsx`
- Modify: `frontend/src/App.jsx`
- Modify: `frontend/src/index.css`

**Interfaces:**
- Consumes: `getAdminOrders`, `getAdminOrder`, `deliverOrder`, `cancelAdminOrder` from `api/admin.js` (Task 5).
- Produces: routes `/admin/orders`, `/admin/orders/:id` (added inside the existing `/admin/*` splat route from Task 6). Nothing later depends on these beyond the routes existing.

- [ ] **Step 1: Write the failing test — `frontend/src/pages/AdminOrdersPage.test.jsx`**

```jsx
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { getAdminOrders } from '../api/admin'
import AdminOrdersPage from './AdminOrdersPage'

vi.mock('../api/admin')

describe('AdminOrdersPage', () => {
  it('renders orders across all customers, including their email', async () => {
    getAdminOrders.mockResolvedValue({
      results: [{ id: 7, user_email: 'shopper@example.com', status: 'pending', total: '19.98' }],
    })

    render(
      <MemoryRouter>
        <AdminOrdersPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Order #7')).toBeInTheDocument()
    expect(screen.getByText('shopper@example.com')).toBeInTheDocument()
  })

  it('shows an empty-state message when there are no orders', async () => {
    getAdminOrders.mockResolvedValue({ results: [] })

    render(
      <MemoryRouter>
        <AdminOrdersPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('No orders yet.')).toBeInTheDocument()
  })

  it('appends the next page when Load more is clicked', async () => {
    getAdminOrders
      .mockResolvedValueOnce({
        results: [{ id: 7, user_email: 'shopper@example.com', status: 'pending', total: '19.98' }],
        next: 'http://localhost:8000/api/admin/orders/?page=2',
      })
      .mockResolvedValueOnce({
        results: [{ id: 8, user_email: 'other@example.com', status: 'delivered', total: '9.99' }],
        next: null,
      })

    render(
      <MemoryRouter>
        <AdminOrdersPage />
      </MemoryRouter>,
    )

    await screen.findByText('Order #7')
    await act(async () => {
      fireEvent.click(screen.getByText('Load more'))
    })

    expect(screen.getByText('Order #7')).toBeInTheDocument()
    expect(screen.getByText('Order #8')).toBeInTheDocument()
    expect(screen.queryByText('Load more')).not.toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd frontend && npm run test -- AdminOrdersPage.test.jsx`
Expected: FAIL — `./AdminOrdersPage` doesn't exist yet.

- [ ] **Step 3: Write `frontend/src/pages/AdminOrdersPage.jsx`**

```jsx
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getAdminOrders } from '../api/admin'

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState([])
  const [next, setNext] = useState(null)
  const [status, setStatus] = useState('loading')
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    getAdminOrders()
      .then((data) => {
        setOrders(data.results ?? data)
        setNext(data.next ?? null)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [])

  const handleLoadMore = () => {
    setLoadingMore(true)
    getAdminOrders(next)
      .then((data) => {
        setOrders((current) => [...current, ...(data.results ?? data)])
        setNext(data.next ?? null)
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false))
  }

  if (status === 'loading') return <p className="status status-loading">Loading orders…</p>
  if (status === 'error') return <p className="status status-error">Couldn't load orders. Please try again.</p>
  if (orders.length === 0) return <p className="status">No orders yet.</p>

  return (
    <>
      <ul className="order-list">
        {orders.map((order) => (
          <li key={order.id} className="order-row">
            <Link to={`/admin/orders/${order.id}`} className="admin-order-row-link">
              <span className="order-number">Order #{order.id}</span>
              <span>{order.user_email}</span>
              <span className={`order-status order-status-${order.status}`}>{order.status}</span>
              <span className="order-total">${order.total}</span>
            </Link>
          </li>
        ))}
      </ul>
      {next && (
        <button className="btn btn-secondary load-more" onClick={handleLoadMore} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Load more'}
        </button>
      )}
    </>
  )
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd frontend && npm run test -- AdminOrdersPage.test.jsx`
Expected: PASS — all 3 tests green.

- [ ] **Step 5: Write the failing test — `frontend/src/pages/AdminOrderDetailPage.test.jsx`**

```jsx
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { cancelAdminOrder, deliverOrder, getAdminOrder } from '../api/admin'
import AdminOrderDetailPage from './AdminOrderDetailPage'

vi.mock('../api/admin')

function renderAdminOrderDetail() {
  return render(
    <MemoryRouter initialEntries={['/admin/orders/7']}>
      <Routes>
        <Route path="/admin/orders/:id" element={<AdminOrderDetailPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

const pendingOrder = {
  id: 7,
  user_email: 'shopper@example.com',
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

describe('AdminOrderDetailPage', () => {
  it('renders order items, total, customer email, and shipping address', async () => {
    getAdminOrder.mockResolvedValue(pendingOrder)

    renderAdminOrderDetail()

    expect(await screen.findByText('Widget × 2')).toBeInTheDocument()
    expect(screen.getByText('shopper@example.com')).toBeInTheDocument()
    expect(screen.getByText('Total: $19.98')).toBeInTheDocument()
  })

  it('marks a pending order delivered', async () => {
    getAdminOrder.mockResolvedValue(pendingOrder)
    deliverOrder.mockResolvedValue({ ...pendingOrder, status: 'delivered' })

    renderAdminOrderDetail()
    await screen.findByText('Widget × 2')

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Mark Delivered' }))
    })

    expect(deliverOrder).toHaveBeenCalledWith(7)
    expect(screen.queryByRole('button', { name: 'Mark Delivered' })).not.toBeInTheDocument()
  })

  it('cancels a pending order', async () => {
    getAdminOrder.mockResolvedValue(pendingOrder)
    cancelAdminOrder.mockResolvedValue({ ...pendingOrder, status: 'cancelled' })

    renderAdminOrderDetail()
    await screen.findByText('Widget × 2')

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel Order' }))
    })

    expect(cancelAdminOrder).toHaveBeenCalledWith(7)
    expect(screen.queryByRole('button', { name: 'Cancel Order' })).not.toBeInTheDocument()
  })

  it('does not show action buttons for a delivered order', async () => {
    getAdminOrder.mockResolvedValue({ ...pendingOrder, status: 'delivered' })

    renderAdminOrderDetail()
    await screen.findByText('Widget × 2')

    expect(screen.queryByRole('button', { name: 'Mark Delivered' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel Order' })).not.toBeInTheDocument()
  })
})
```

- [ ] **Step 6: Run the test to verify it fails**

Run: `cd frontend && npm run test -- AdminOrderDetailPage.test.jsx`
Expected: FAIL — `./AdminOrderDetailPage` doesn't exist yet.

- [ ] **Step 7: Write `frontend/src/pages/AdminOrderDetailPage.jsx`**

```jsx
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { cancelAdminOrder, deliverOrder, getAdminOrder } from '../api/admin'

export default function AdminOrderDetailPage() {
  const { id } = useParams()
  const [order, setOrder] = useState(null)
  const [status, setStatus] = useState('loading')
  const [actionStatus, setActionStatus] = useState('idle')
  const [error, setError] = useState(null)

  useEffect(() => {
    setStatus('loading')
    getAdminOrder(id)
      .then((data) => {
        setOrder(data)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [id])

  if (status === 'loading') return <p className="status status-loading">Loading order…</p>
  if (status === 'error') return <p className="status status-error">Order not found.</p>

  const handleDeliver = () => {
    setActionStatus('working')
    setError(null)
    deliverOrder(order.id)
      .then((updated) => {
        setOrder(updated)
        setActionStatus('idle')
      })
      .catch((err) => {
        setError(err.message || "Couldn't mark this order delivered.")
        setActionStatus('idle')
      })
  }

  const handleCancel = () => {
    setActionStatus('working')
    setError(null)
    cancelAdminOrder(order.id)
      .then((updated) => {
        setOrder(updated)
        setActionStatus('idle')
      })
      .catch((err) => {
        setError(err.message || "Couldn't cancel this order.")
        setActionStatus('idle')
      })
  }

  return (
    <article className="order-detail">
      <h2>Order #{order.id}</h2>
      <p>{order.user_email}</p>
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
        <div className="admin-order-actions">
          <button className="btn btn-primary" onClick={handleDeliver} disabled={actionStatus === 'working'}>
            Mark Delivered
          </button>
          <button className="btn btn-secondary" onClick={handleCancel} disabled={actionStatus === 'working'}>
            Cancel Order
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </article>
  )
}
```

- [ ] **Step 8: Run the test to verify it passes**

Run: `cd frontend && npm run test -- AdminOrderDetailPage.test.jsx`
Expected: PASS — all 4 tests green.

- [ ] **Step 9: Add the routes — modify `frontend/src/App.jsx`**

Add these imports:

```jsx
import AdminOrderDetailPage from './pages/AdminOrderDetailPage'
import AdminOrdersPage from './pages/AdminOrdersPage'
```

Add these two routes inside the `/admin/*` splat route's nested `<Routes>` block (from Task 6), alongside the existing `<Route path="/" element={<AdminDashboardPage />} />`:

```jsx
                        <Route path="orders" element={<AdminOrdersPage />} />
                        <Route path="orders/:id" element={<AdminOrderDetailPage />} />
```

- [ ] **Step 10: Style admin order rows and actions — append to `frontend/src/index.css`**

```css
/* Admin orders */

.admin-order-row-link {
  display: grid;
  grid-template-columns: auto 1fr auto auto;
  align-items: center;
  gap: 1rem;
  padding: 1rem 1.25rem;
  color: inherit;
}

.admin-order-actions {
  display: flex;
  gap: 0.75rem;
  margin-top: 1rem;
}
```

- [ ] **Step 11: Run the full frontend test suite**

Run: `cd frontend && npm run test`
Expected: PASS — all tests from Tasks 1-7 green.

- [ ] **Step 12: Commit**

```bash
git add frontend/src/pages/AdminOrdersPage.jsx frontend/src/pages/AdminOrdersPage.test.jsx frontend/src/pages/AdminOrderDetailPage.jsx frontend/src/pages/AdminOrderDetailPage.test.jsx frontend/src/App.jsx frontend/src/index.css
git commit -m "feat: add admin orders list and detail pages"
```

---

### Task 8: Frontend — admin products (list, create/edit with image upload) and customers page

**Files:**
- Create: `frontend/src/pages/AdminProductsPage.jsx`
- Create: `frontend/src/pages/AdminProductsPage.test.jsx`
- Create: `frontend/src/pages/AdminProductFormPage.jsx`
- Create: `frontend/src/pages/AdminProductFormPage.test.jsx`
- Create: `frontend/src/pages/AdminCustomersPage.jsx`
- Create: `frontend/src/pages/AdminCustomersPage.test.jsx`
- Modify: `frontend/src/App.jsx`
- Modify: `frontend/src/index.css`

**Interfaces:**
- Consumes: `getAdminProducts`, `getAdminProduct`, `createAdminProduct`, `updateAdminProduct`, `getAdminCustomers` from `api/admin.js` (Task 5).
- Produces: routes `/admin/products`, `/admin/products/new`, `/admin/products/:id/edit`, `/admin/customers` (added inside the existing `/admin/*` splat route). Nothing later in this plan depends on these.

- [ ] **Step 1: Write the failing test — `frontend/src/pages/AdminProductsPage.test.jsx`**

```jsx
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { getAdminProducts } from '../api/admin'
import AdminProductsPage from './AdminProductsPage'

vi.mock('../api/admin')

describe('AdminProductsPage', () => {
  it('renders products including inactive ones, each linking to its edit page', async () => {
    getAdminProducts.mockResolvedValue({
      results: [
        { id: 1, name: 'Widget', slug: 'widget', price: '9.99', stock: 5, active: true, image: null },
        { id: 2, name: 'Discontinued Item', slug: 'discontinued', price: '4.99', stock: 0, active: false, image: null },
      ],
    })

    render(
      <MemoryRouter>
        <AdminProductsPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Widget')).toBeInTheDocument()
    expect(screen.getByText('Discontinued Item')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'New Product' })).toHaveAttribute('href', '/admin/products/new')
  })

  it('shows an empty-state message when there are no products', async () => {
    getAdminProducts.mockResolvedValue({ results: [] })

    render(
      <MemoryRouter>
        <AdminProductsPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('No products yet.')).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd frontend && npm run test -- AdminProductsPage.test.jsx`
Expected: FAIL — `./AdminProductsPage` doesn't exist yet.

- [ ] **Step 3: Write `frontend/src/pages/AdminProductsPage.jsx`**

```jsx
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getAdminProducts } from '../api/admin'

export default function AdminProductsPage() {
  const [products, setProducts] = useState([])
  const [next, setNext] = useState(null)
  const [status, setStatus] = useState('loading')
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    getAdminProducts()
      .then((data) => {
        setProducts(data.results ?? data)
        setNext(data.next ?? null)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [])

  const handleLoadMore = () => {
    setLoadingMore(true)
    getAdminProducts(next)
      .then((data) => {
        setProducts((current) => [...current, ...(data.results ?? data)])
        setNext(data.next ?? null)
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false))
  }

  if (status === 'loading') return <p className="status status-loading">Loading products…</p>
  if (status === 'error') return <p className="status status-error">Couldn't load products. Please try again.</p>

  return (
    <>
      <Link to="/admin/products/new" className="btn btn-primary admin-new-product">
        New Product
      </Link>
      {products.length === 0 ? (
        <p className="status">No products yet.</p>
      ) : (
        <ul className="admin-product-list">
          {products.map((product) => (
            <li key={product.id} className="admin-product-row">
              <Link to={`/admin/products/${product.id}/edit`} className="admin-product-row-link">
                <span>{product.name}</span>
                <span>${product.price}</span>
                <span>{product.stock} in stock</span>
                <span className={`stock-badge ${product.active ? 'in-stock' : 'out-of-stock'}`}>
                  {product.active ? 'Active' : 'Inactive'}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {next && (
        <button className="btn btn-secondary load-more" onClick={handleLoadMore} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Load more'}
        </button>
      )}
    </>
  )
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd frontend && npm run test -- AdminProductsPage.test.jsx`
Expected: PASS — both tests green.

- [ ] **Step 5: Write the failing test — `frontend/src/pages/AdminProductFormPage.test.jsx`**

```jsx
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import * as adminApi from '../api/admin'
import AdminProductFormPage from './AdminProductFormPage'

vi.mock('../api/admin')

function renderNewProductForm() {
  return render(
    <MemoryRouter initialEntries={['/admin/products/new']}>
      <Routes>
        <Route path="/admin/products/new" element={<AdminProductFormPage />} />
        <Route path="/admin/products" element={<p>Products list</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

function renderEditProductForm() {
  return render(
    <MemoryRouter initialEntries={['/admin/products/7/edit']}>
      <Routes>
        <Route path="/admin/products/:id/edit" element={<AdminProductFormPage />} />
        <Route path="/admin/products" element={<p>Products list</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('AdminProductFormPage', () => {
  it('creates a new product and navigates to the list', async () => {
    adminApi.createAdminProduct.mockResolvedValue({ id: 1 })

    renderNewProductForm()

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Widget' } })
    fireEvent.change(screen.getByLabelText('Price'), { target: { value: '9.99' } })
    fireEvent.change(screen.getByLabelText('Stock'), { target: { value: '5' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save product' }))
    })

    expect(adminApi.createAdminProduct).toHaveBeenCalled()
    const formData = adminApi.createAdminProduct.mock.calls[0][0]
    expect(formData.get('name')).toBe('Widget')
    expect(formData.get('price')).toBe('9.99')
    expect(await screen.findByText('Products list')).toBeInTheDocument()
  })

  it('loads and edits an existing product', async () => {
    adminApi.getAdminProduct.mockResolvedValue({
      id: 7, name: 'Widget', slug: 'widget', description: '', price: '9.99',
      stock: 5, active: true, image: null,
    })
    adminApi.updateAdminProduct.mockResolvedValue({ id: 7 })

    renderEditProductForm()

    expect(await screen.findByDisplayValue('Widget')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Stock'), { target: { value: '10' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save product' }))
    })

    expect(adminApi.updateAdminProduct).toHaveBeenCalledWith('7', expect.any(FormData))
    expect(await screen.findByText('Products list')).toBeInTheDocument()
  })

  it('shows the backend error message on failure', async () => {
    adminApi.createAdminProduct.mockRejectedValue(
      new Error('A product with this slug already exists.'),
    )

    renderNewProductForm()

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Widget' } })
    fireEvent.change(screen.getByLabelText('Price'), { target: { value: '9.99' } })
    fireEvent.change(screen.getByLabelText('Stock'), { target: { value: '5' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save product' }))
    })

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A product with this slug already exists.',
    )
  })
})
```

- [ ] **Step 6: Run the test to verify it fails**

Run: `cd frontend && npm run test -- AdminProductFormPage.test.jsx`
Expected: FAIL — `./AdminProductFormPage` doesn't exist yet.

- [ ] **Step 7: Write `frontend/src/pages/AdminProductFormPage.jsx`**

```jsx
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { createAdminProduct, getAdminProduct, updateAdminProduct } from '../api/admin'

const BLANK_FORM = {
  name: '', slug: '', description: '', price: '', stock: '0', active: true,
}

export default function AdminProductFormPage() {
  const { id } = useParams()
  const isEditing = Boolean(id)
  const navigate = useNavigate()
  const [form, setForm] = useState(BLANK_FORM)
  const [imageFile, setImageFile] = useState(null)
  const [status, setStatus] = useState(isEditing ? 'loading' : 'ready')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!isEditing) return
    getAdminProduct(id)
      .then((product) => {
        setForm({
          name: product.name,
          slug: product.slug,
          description: product.description,
          price: product.price,
          stock: String(product.stock),
          active: product.active,
        })
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [id, isEditing])

  if (status === 'loading') return <p className="status status-loading">Loading product…</p>
  if (status === 'error') return <p className="status status-error">Couldn't load this product.</p>

  const handleChange = (field) => (event) => {
    const value = field === 'active' ? event.target.checked : event.target.value
    setForm({ ...form, [field]: value })
  }

  const handleSubmit = (event) => {
    event.preventDefault()
    setSaving(true)
    setError(null)

    const formData = new FormData()
    formData.append('name', form.name)
    if (form.slug) formData.append('slug', form.slug)
    formData.append('description', form.description)
    formData.append('price', form.price)
    formData.append('stock', form.stock)
    formData.append('active', form.active ? 'true' : 'false')
    if (imageFile) formData.append('image', imageFile)

    const save = isEditing ? updateAdminProduct(id, formData) : createAdminProduct(formData)
    save
      .then(() => navigate('/admin/products'))
      .catch((err) => {
        setError(err.message || "Couldn't save this product.")
        setSaving(false)
      })
  }

  return (
    <form className="admin-product-form" onSubmit={handleSubmit}>
      <h2>{isEditing ? 'Edit product' : 'New product'}</h2>
      <label>
        Name
        <input value={form.name} onChange={handleChange('name')} required />
      </label>
      <label>
        Slug (optional, auto-generated from name if left blank)
        <input value={form.slug} onChange={handleChange('slug')} />
      </label>
      <label>
        Description
        <textarea value={form.description} onChange={handleChange('description')} />
      </label>
      <label>
        Price
        <input type="number" step="0.01" value={form.price} onChange={handleChange('price')} required />
      </label>
      <label>
        Stock
        <input type="number" value={form.stock} onChange={handleChange('stock')} required />
      </label>
      <label className="admin-checkbox-label">
        <input type="checkbox" checked={form.active} onChange={handleChange('active')} />
        Active
      </label>
      <label>
        Image
        <input type="file" accept="image/*" onChange={(event) => setImageFile(event.target.files[0])} />
      </label>
      <button className="btn btn-primary" type="submit" disabled={saving}>
        {saving ? 'Saving…' : 'Save product'}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  )
}
```

- [ ] **Step 8: Run the test to verify it passes**

Run: `cd frontend && npm run test -- AdminProductFormPage.test.jsx`
Expected: PASS — all 3 tests green.

- [ ] **Step 9: Write the failing test — `frontend/src/pages/AdminCustomersPage.test.jsx`**

```jsx
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getAdminCustomers } from '../api/admin'
import AdminCustomersPage from './AdminCustomersPage'

vi.mock('../api/admin')

describe('AdminCustomersPage', () => {
  it('renders customers from the API', async () => {
    getAdminCustomers.mockResolvedValue({
      results: [{
        id: 1, name: 'Sami Shahid', email: 'sami@example.com',
        date_joined: '2026-08-01T00:00:00Z', order_count: 3, total_spent: '59.97',
      }],
    })

    render(<AdminCustomersPage />)

    expect(await screen.findByText('sami@example.com')).toBeInTheDocument()
    expect(screen.getByText('3 orders')).toBeInTheDocument()
    expect(screen.getByText('$59.97')).toBeInTheDocument()
  })

  it('shows an empty-state message when there are no customers', async () => {
    getAdminCustomers.mockResolvedValue({ results: [] })

    render(<AdminCustomersPage />)

    expect(await screen.findByText('No customers yet.')).toBeInTheDocument()
  })
})
```

- [ ] **Step 10: Run the test to verify it fails**

Run: `cd frontend && npm run test -- AdminCustomersPage.test.jsx`
Expected: FAIL — `./AdminCustomersPage` doesn't exist yet.

- [ ] **Step 11: Write `frontend/src/pages/AdminCustomersPage.jsx`**

```jsx
import { useEffect, useState } from 'react'
import { getAdminCustomers } from '../api/admin'

export default function AdminCustomersPage() {
  const [customers, setCustomers] = useState([])
  const [next, setNext] = useState(null)
  const [status, setStatus] = useState('loading')
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    getAdminCustomers()
      .then((data) => {
        setCustomers(data.results ?? data)
        setNext(data.next ?? null)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [])

  const handleLoadMore = () => {
    setLoadingMore(true)
    getAdminCustomers(next)
      .then((data) => {
        setCustomers((current) => [...current, ...(data.results ?? data)])
        setNext(data.next ?? null)
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false))
  }

  if (status === 'loading') return <p className="status status-loading">Loading customers…</p>
  if (status === 'error') {
    return <p className="status status-error">Couldn't load customers. Please try again.</p>
  }
  if (customers.length === 0) return <p className="status">No customers yet.</p>

  return (
    <>
      <ul className="admin-customer-list">
        {customers.map((customer) => (
          <li key={customer.id} className="admin-customer-row">
            <span>{customer.name || customer.email}</span>
            <span>{customer.email}</span>
            <span>{new Date(customer.date_joined).toLocaleDateString()}</span>
            <span>{customer.order_count} orders</span>
            <span>${customer.total_spent}</span>
          </li>
        ))}
      </ul>
      {next && (
        <button className="btn btn-secondary load-more" onClick={handleLoadMore} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Load more'}
        </button>
      )}
    </>
  )
}
```

- [ ] **Step 12: Run the test to verify it passes**

Run: `cd frontend && npm run test -- AdminCustomersPage.test.jsx`
Expected: PASS — both tests green.

- [ ] **Step 13: Add the routes — modify `frontend/src/App.jsx`**

Add these imports:

```jsx
import AdminCustomersPage from './pages/AdminCustomersPage'
import AdminProductFormPage from './pages/AdminProductFormPage'
import AdminProductsPage from './pages/AdminProductsPage'
```

Add these routes inside the `/admin/*` splat route's nested `<Routes>` block (from Tasks 6-7), alongside the existing ones:

```jsx
                        <Route path="products" element={<AdminProductsPage />} />
                        <Route path="products/new" element={<AdminProductFormPage />} />
                        <Route path="products/:id/edit" element={<AdminProductFormPage />} />
                        <Route path="customers" element={<AdminCustomersPage />} />
```

- [ ] **Step 14: Style admin products/customers — append to `frontend/src/index.css`**

```css
/* Admin products */

.admin-new-product {
  display: inline-block;
  margin-bottom: 1.25rem;
}

.admin-product-list {
  list-style: none;
  margin: 0;
  padding: 0;
  background: var(--color-surface);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
}

.admin-product-row {
  border-bottom: 1px solid var(--color-border);
}

.admin-product-row:last-child {
  border-bottom: none;
}

.admin-product-row-link {
  display: grid;
  grid-template-columns: 1fr auto auto auto;
  align-items: center;
  gap: 1rem;
  padding: 1rem 1.25rem;
  color: inherit;
}

.admin-product-form {
  max-width: 480px;
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
  padding: 2rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.admin-product-form label {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  font-weight: 600;
  font-size: 0.9rem;
  color: var(--color-text-muted);
}

.admin-product-form input,
.admin-product-form textarea {
  padding: 0.65rem 0.8rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  font: inherit;
  color: var(--color-text);
}

.admin-checkbox-label {
  flex-direction: row !important;
  align-items: center;
  gap: 0.5rem !important;
}

/* Admin customers */

.admin-customer-list {
  list-style: none;
  margin: 0;
  padding: 0;
  background: var(--color-surface);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
}

.admin-customer-row {
  display: grid;
  grid-template-columns: 1fr 1fr auto auto auto;
  align-items: center;
  gap: 1rem;
  padding: 1rem 1.25rem;
  border-bottom: 1px solid var(--color-border);
}

.admin-customer-row:last-child {
  border-bottom: none;
}
```

- [ ] **Step 15: Run the full frontend test suite**

Run: `cd frontend && npm run test`
Expected: PASS — all tests from Tasks 1-8 green.

- [ ] **Step 16: Commit**

```bash
git add frontend/src/pages/AdminProductsPage.jsx frontend/src/pages/AdminProductsPage.test.jsx frontend/src/pages/AdminProductFormPage.jsx frontend/src/pages/AdminProductFormPage.test.jsx frontend/src/pages/AdminCustomersPage.jsx frontend/src/pages/AdminCustomersPage.test.jsx frontend/src/App.jsx frontend/src/index.css
git commit -m "feat: add admin product CRUD and customers pages"
```

---

### Task 9: Integration — verify the end-to-end flow

**Files:** none (verification only; fix forward in the relevant file above if something's broken)

No browser tool is available in this environment — this task verifies the same behavior through the API directly, the same way prior slices' integration tasks did.

- [ ] **Step 1: Run the full backend test suite**

Run: `cd backend && python manage.py test -v 2`
Expected: PASS — all `products`, `cart`, `account`, and `orders` tests green.

- [ ] **Step 2: Run the full frontend test suite**

Run: `cd frontend && npm run test`
Expected: PASS — all tests from Tasks 1-8 green.

- [ ] **Step 3: Confirm migrations are applied**

Run: `cd backend && python manage.py migrate`
Expected: "No migrations to apply." (this plan adds no new models, so this should be a no-op — if it isn't, something unexpected happened).

- [ ] **Step 4: Check whether a Django dev server is already running on :8000**

`curl -s -o /dev/null -w "%{http_code}" http://localhost:8000/api/products/` — if 200, reuse it rather than starting a second one. Otherwise start one in the background with a PID file, same pattern as prior slices' verification tasks.

- [ ] **Step 5: Create (or reuse) a staff account for verification**

If no staff account with a known password exists yet, create one:

```bash
cd backend && python manage.py shell -c "
from django.contrib.auth.models import User
User.objects.filter(username='admin-verify').delete()
User.objects.create_user(username='admin-verify', email='admin-verify@example.com', password='verify-pass-123', is_staff=True)
print('created')
"
```

- [ ] **Step 6: Drive the full admin flow via curl**, using a cookie jar to persist the session (log in via `POST /api/account/login/` with the staff account, remembering to `GET /api/account/csrf/` first and send `X-CSRFToken` on every mutating request):

  - `GET /api/account/profile/` (as the staff user) — confirm `is_staff: true` in the response.
  - `GET /api/admin/stats/` — expect 200 with `total_sales`, `total_orders`, `total_products`, `total_customers`, and a 14-entry `revenue_series`.
  - `GET /api/admin/products/` — expect 200, includes both active and inactive products (compare against `GET /api/products/`, which should show fewer).
  - `POST /api/admin/products/` with `{"name": "Verification Widget", "price": "12.34", "stock": 5}` (as multipart or form-encoded) — expect 201, confirm `slug` was auto-derived (`verification-widget`).
  - `PATCH /api/admin/products/<id>/` on that product with `{"stock": 8}` — expect 200, confirm `stock` updated.
  - `GET /api/admin/orders/` — expect 200, paginated, includes `user_email` per row.
  - Using a separate (non-staff) session: place a real order via the existing customer checkout flow (add to cart, complete profile address if needed, `POST /api/orders/`).
  - Back in the staff session: `GET /api/admin/orders/` again — confirm the new order appears with the correct `user_email`.
  - `POST /api/admin/orders/<new-order-id>/deliver/` — expect 200, `status: "delivered"`.
  - Place a second order as the customer, then `POST /api/admin/orders/<second-order-id>/cancel/` as staff — expect 200, `status: "cancelled"`, and confirm the product's stock was restored (`GET /api/products/<slug>/`).
  - `GET /api/admin/customers/` — expect 200, the test customer appears with a correct `order_count` and `total_spent` reflecting only the delivered order (not the cancelled one).
  - As the non-staff customer session: attempt `GET /api/admin/stats/` — expect 401/403.

- [ ] **Step 7: Stop the backend server** (only if this task started it in Step 4 — leave it running if it was already running before this task began)

`kill $(cat <pidfile>) 2>/dev/null` — if that doesn't cleanly stop it (a known Windows/git-bash autoreloader quirk from prior slices), fall back to PowerShell (`Get-NetTCPConnection -State Listen | Where-Object {$_.LocalPort -eq 8000}` then `Stop-Process -Id <pid> -Force`).

- [ ] **Step 8: Frontend compile-sanity check**

Run: `cd frontend && npm run build` — expect success with no errors. Then `rm -rf frontend/dist` (build artifact, already gitignored, just tidiness).

- [ ] **Step 9: If any step surfaced an actual bug**, fix it in the relevant file from Tasks 1-8, re-run the affected test suite, then commit (`fix: <describe the bug>`). If everything passed clean, there's nothing to commit for this task.

---
