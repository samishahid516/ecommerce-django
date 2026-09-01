from decimal import Decimal
from unittest.mock import patch

from django.contrib.admin.sites import AdminSite
from django.contrib.auth.models import User
from django.test import RequestFactory, TestCase
from rest_framework import status
from rest_framework.test import APITestCase

from account.models import Profile
from products.models import Product

from .admin import OrderAdmin, OrderItemInline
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

    def test_order_items_snapshot_price_and_name_at_purchase_time(self):
        """The headline guarantee: editing a product later must never rewrite
        what a past order says was bought, for how much."""
        order_id = self.client.post('/api/orders/', format='json').data['id']

        self.product.name = 'Widget Mk II'
        self.product.price = Decimal('49.99')
        self.product.save(update_fields=['name', 'price'])

        response = self.client.get(f'/api/orders/{order_id}/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['items'][0]['product_name'], 'Widget')
        self.assertEqual(response.data['items'][0]['unit_price'], '9.99')
        self.assertEqual(response.data['items'][0]['line_total'], '19.98')
        self.assertEqual(response.data['total'], '19.98')

        item = OrderItem.objects.get(order_id=order_id)
        self.assertEqual(item.product_name, 'Widget')
        self.assertEqual(item.unit_price, Decimal('9.99'))

    def test_checkout_with_multiple_products_snapshots_and_decrements_each(self):
        gadget = Product.objects.create(
            name='Gadget', slug='gadget', price=Decimal('4.50'), stock=8, active=True,
        )
        self.client.post(
            '/api/cart/items/', {'product_id': gadget.id, 'quantity': 3}, format='json',
        )

        response = self.client.post('/api/orders/', format='json')

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        items = {item['product_name']: item for item in response.data['items']}
        self.assertEqual(set(items), {'Widget', 'Gadget'})
        self.assertEqual(items['Widget']['quantity'], 2)
        self.assertEqual(items['Widget']['unit_price'], '9.99')
        self.assertEqual(items['Widget']['line_total'], '19.98')
        self.assertEqual(items['Gadget']['quantity'], 3)
        self.assertEqual(items['Gadget']['unit_price'], '4.50')
        self.assertEqual(items['Gadget']['line_total'], '13.50')

        # The order total is the sum of every line, not just the first one.
        line_totals = sum(Decimal(item['line_total']) for item in response.data['items'])
        self.assertEqual(Decimal(response.data['total']), line_totals)
        self.assertEqual(response.data['total'], '33.48')

        self.product.refresh_from_db()
        gadget.refresh_from_db()
        self.assertEqual(self.product.stock, 3)
        self.assertEqual(gadget.stock, 5)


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

    def test_cancel_a_non_pending_order_returns_400_and_does_not_restore_again(self):
        order_id = self._place_order(self.user)
        self.client.force_login(self.user)
        self.client.post(f'/api/orders/{order_id}/cancel/')
        self.product.refresh_from_db()
        stock_after_first_cancel = self.product.stock

        response = self.client.post(f'/api/orders/{order_id}/cancel/')

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, stock_after_first_cancel)

    def test_concurrent_double_cancel_cancels_once_and_restores_stock_once(self):
        """Two cancels racing on the same order. Both read status == 'pending'
        and sail past the fast-fail check; only one may actually cancel and
        restore stock. Without the conditional status claim, both run the
        restore loop and stock is inflated by 2x the order quantity.

        The interleaving is made deterministic by handing the second request an
        Order instance whose status was read before the first request committed
        -- exactly the state a genuinely concurrent request would hold.
        """
        order_id = self._place_order(self.user)
        self.client.force_login(self.user)

        first = self.client.post(f'/api/orders/{order_id}/cancel/')
        self.assertEqual(first.status_code, status.HTTP_200_OK)
        self.product.refresh_from_db()
        stock_after_first_cancel = self.product.stock

        stale_order = Order.objects.get(pk=order_id)
        stale_order.status = Order.PENDING
        with patch.object(Order.objects, 'get', return_value=stale_order):
            second = self.client.post(f'/api/orders/{order_id}/cancel/')

        self.assertEqual(second.status_code, status.HTTP_400_BAD_REQUEST)
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, stock_after_first_cancel)
        self.assertEqual(Order.objects.get(pk=order_id).status, Order.CANCELLED)

    def test_cancel_never_read_modify_writes_a_product_row(self):
        """`item.product.stock += n; item.product.save()` reads a value and
        writes back a literal derived from it, so a checkout that commits in
        between has its decrement erased. The restore must be a DB-side
        relative UPDATE, which never calls Product.save()."""
        order_id = self._place_order(self.user)
        self.client.force_login(self.user)

        with patch.object(Product, 'save', autospec=True) as product_save:
            response = self.client.post(f'/api/orders/{order_id}/cancel/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        product_save.assert_not_called()
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, 10)

    def test_cancel_404s_for_another_users_order(self):
        order_id = self._place_order(self.other_user)
        stock_after_order = Product.objects.get(pk=self.product.pk).stock

        self.client.force_login(self.user)
        response = self.client.post(f'/api/orders/{order_id}/cancel/')

        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(Order.objects.get(pk=order_id).status, Order.PENDING)
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, stock_after_order)


class OrderAdminTests(TestCase):
    def setUp(self):
        self.admin = OrderAdmin(Order, AdminSite())
        self.request = RequestFactory().get('/admin/orders/order/')
        self.request.user = User.objects.create_superuser(
            username='staff', email='staff@example.com', password='testpass123',
        )
        self.order = Order.objects.create(
            user=self.request.user, address_line1='123 Main St', city='Lahore',
            postal_code='54000', country='Pakistan', total=Decimal('9.99'),
        )

    def test_line_items_cannot_be_deleted_from_the_inline(self):
        # Deleting a line item would desync the stored Order.total.
        self.assertFalse(OrderItemInline.can_delete)

    def test_status_dropdown_does_not_offer_cancelled(self):
        # Cancelling must restore stock, which only OrderCancelView does.
        field = self.admin.get_form(self.request, self.order).base_fields['status']
        values = [value for value, _ in field.choices if value]
        self.assertIn(Order.PENDING, values)
        self.assertIn(Order.DELIVERED, values)
        self.assertNotIn(Order.CANCELLED, values)

    def test_status_is_read_only_for_an_already_cancelled_order(self):
        self.order.status = Order.CANCELLED
        self.order.save(update_fields=['status'])

        self.assertIn('status', self.admin.get_readonly_fields(self.request, self.order))
        self.assertNotIn('status', self.admin.get_readonly_fields(self.request, None))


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

    def test_non_staff_cannot_view_admin_order_detail(self):
        self.client.force_login(self.customer)
        response = self.client.get(f'/api/admin/orders/{self.order.id}/')
        self.assertIn(response.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))

    def test_anonymous_cannot_view_admin_order_detail(self):
        response = self.client.get(f'/api/admin/orders/{self.order.id}/')
        self.assertIn(response.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))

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

    def test_staff_can_set_order_status(self):
        self.client.force_login(self.staff)
        response = self.client.post(
            f'/api/admin/orders/{self.order.id}/status/',
            {'status': 'shipped'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['status'], 'shipped')
        self.order.refresh_from_db()
        self.assertEqual(self.order.status, 'shipped')

    def test_invalid_status_returns_400(self):
        self.client.force_login(self.staff)
        response = self.client.post(
            f'/api/admin/orders/{self.order.id}/status/',
            {'status': 'bogus'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('Invalid status', response.data['detail'])

    def test_non_staff_cannot_change_status(self):
        self.client.force_login(self.customer)
        response = self.client.post(
            f'/api/admin/orders/{self.order.id}/status/',
            {'status': 'delivered'},
            format='json',
        )
        self.assertIn(response.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))

    def test_order_search_by_email(self):
        self.client.force_login(self.staff)
        response = self.client.get(f'/api/admin/orders/?search={self.customer.email[:6]}')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertGreaterEqual(response.data['count'], 1)
        self.assertEqual(response.data['results'][0]['user_email'], self.customer.email)

    def test_order_search_by_id(self):
        self.client.force_login(self.staff)
        response = self.client.get(f'/api/admin/orders/?search={self.order.id}')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 1)
        self.assertEqual(response.data['results'][0]['id'], self.order.id)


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

    def test_anonymous_cannot_view_stats(self):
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
