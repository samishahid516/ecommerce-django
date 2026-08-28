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
