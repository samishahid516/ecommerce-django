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
