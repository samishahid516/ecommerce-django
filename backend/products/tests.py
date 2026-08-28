from decimal import Decimal

from django.test import TestCase
from rest_framework import status
from rest_framework.test import APITestCase

from .models import Product
from .services import adjust_stock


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


class AdjustStockTests(TestCase):
    def setUp(self):
        self.product = Product.objects.create(
            name='Widget', slug='widget', price=Decimal('9.99'), stock=10, active=True,
        )

    def test_adds_and_subtracts_stock(self):
        self.assertTrue(adjust_stock(self.product.pk, 3))
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, 13)

        self.assertTrue(adjust_stock(self.product.pk, -5))
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, 8)

    def test_adjustment_is_relative_to_the_current_row_not_a_stale_read(self):
        """The lost-update guard. A read-modify-write (`p.stock += n; p.save()`)
        would write a literal computed from `stale`'s snapshot and silently
        erase the concurrent change committed in between."""
        stale = Product.objects.get(pk=self.product.pk)
        self.assertEqual(stale.stock, 10)

        # A concurrent writer commits while `stale` is still held in memory.
        Product.objects.filter(pk=self.product.pk).update(stock=4)

        adjust_stock(stale.pk, 2)

        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, 6)  # 4 + 2, not the stale 10 + 2

    def test_require_sufficient_blocks_an_over_subtraction_and_writes_nothing(self):
        self.assertFalse(adjust_stock(self.product.pk, -11, require_sufficient=True))
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, 10)

    def test_require_sufficient_allows_draining_stock_to_exactly_zero(self):
        self.assertTrue(adjust_stock(self.product.pk, -10, require_sufficient=True))
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, 0)

    def test_returns_false_for_a_product_that_no_longer_exists(self):
        missing_pk = self.product.pk
        self.product.delete()
        self.assertFalse(adjust_stock(missing_pk, 1))
