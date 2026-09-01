import io
from decimal import Decimal

from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from PIL import Image
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from .models import Product
from .services import adjust_stock


def make_image_file(name='test.png'):
    """A minimal real PNG, so ImageField validation accepts it."""
    buffer = io.BytesIO()
    Image.new('RGB', (1, 1), color='red').save(buffer, format='PNG')
    return SimpleUploadedFile(name, buffer.getvalue(), content_type='image/png')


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

    def test_non_staff_cannot_create_a_product(self):
        self.client.force_login(self.customer)

        response = self.client.post('/api/admin/products/', {
            'name': 'Gadget', 'price': '19.99', 'stock': 10,
        }, format='multipart')

        self.assertIn(response.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))

    def test_anonymous_cannot_list_admin_products(self):
        response = self.client.get('/api/admin/products/')
        self.assertIn(response.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))

    def test_blanking_slug_on_patch_backfills_a_generated_slug_instead_of_saving_blank(self):
        self.client.force_login(self.staff)

        response = self.client.patch(
            f'/api/admin/products/{self.inactive_product.id}/', {'slug': ''}, format='multipart',
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data['slug'])
        self.inactive_product.refresh_from_db()
        self.assertTrue(self.inactive_product.slug)
        self.assertEqual(self.inactive_product.slug, response.data['slug'])

    def test_product_search_by_name(self):
        self.client.force_login(self.staff)
        response = self.client.get('/api/admin/products/?search=Hidden')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 1)
        self.assertEqual(response.data['results'][0]['name'], 'Hidden Item')

    def test_product_search_by_slug(self):
        self.client.force_login(self.staff)
        response = self.client.get('/api/admin/products/?search=hidden-item')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 1)
        self.assertEqual(response.data['results'][0]['slug'], 'hidden-item')

    def test_empty_search_returns_all(self):
        self.client.force_login(self.staff)
        response = self.client.get('/api/admin/products/?search=')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertGreaterEqual(response.data['count'], 1)
