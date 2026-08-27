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
