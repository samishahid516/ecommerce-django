import io
import tempfile
from decimal import Decimal

from django.contrib.auth.models import User
from django.contrib.sessions.backends.db import SessionStore
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings, RequestFactory, TestCase
from PIL import Image
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from products.models import Product

from .models import Cart, CartItem
from .services import merge_session_cart_into_user


def make_image_file(name='test.png'):
    """A minimal real PNG, so ImageField validation accepts it."""
    buffer = io.BytesIO()
    Image.new('RGB', (1, 1), color='red').save(buffer, format='PNG')
    return SimpleUploadedFile(name, buffer.getvalue(), content_type='image/png')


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


class CartMoneyFormattingTests(APITestCase):
    """`line_total` and `total` must render as 2-decimal strings, matching how
    DRF renders `price`, so the SPA can interpolate them directly."""

    def setUp(self):
        self.product = Product.objects.create(
            name='Widget', slug='widget', price=Decimal('9.99'), stock=10, active=True,
        )

    def test_line_total_and_total_are_two_decimal_strings(self):
        self.client.post(
            '/api/cart/items/', {'product_id': self.product.id, 'quantity': 2}, format='json',
        )
        response = self.client.get('/api/cart/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['items'][0]['line_total'], '19.98')
        self.assertEqual(response.data['total'], '19.98')

    def test_round_amounts_keep_trailing_zeros(self):
        product = Product.objects.create(
            name='Round', slug='round', price=Decimal('10.00'), stock=10, active=True,
        )
        response = self.client.post(
            '/api/cart/items/', {'product_id': product.id, 'quantity': 2}, format='json',
        )

        self.assertEqual(response.data['line_total'], '20.00')
        self.assertEqual(self.client.get('/api/cart/').data['total'], '20.00')

    def test_empty_cart_total_is_zero_string(self):
        response = self.client.get('/api/cart/')

        self.assertEqual(response.data['items'], [])
        self.assertEqual(response.data['total'], '0.00')


class CartQuantityValidationTests(APITestCase):
    """The design spec requires quantity >= 1."""

    def setUp(self):
        self.product = Product.objects.create(
            name='Widget', slug='widget', price=Decimal('9.99'), stock=10, active=True,
        )

    def test_post_with_zero_quantity_returns_400(self):
        response = self.client.post(
            '/api/cart/items/', {'product_id': self.product.id, 'quantity': 0}, format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('quantity', response.data)
        self.assertEqual(CartItem.objects.count(), 0)

    def test_post_with_negative_quantity_returns_400(self):
        response = self.client.post(
            '/api/cart/items/', {'product_id': self.product.id, 'quantity': -1}, format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(CartItem.objects.count(), 0)

    def test_patch_with_zero_quantity_returns_400(self):
        add_response = self.client.post(
            '/api/cart/items/', {'product_id': self.product.id, 'quantity': 2}, format='json',
        )
        item_id = add_response.data['id']

        response = self.client.patch(
            f'/api/cart/items/{item_id}/', {'quantity': 0}, format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('quantity', response.data)
        self.assertEqual(CartItem.objects.get(pk=item_id).quantity, 2)


@override_settings(MEDIA_ROOT=tempfile.mkdtemp())
class CartImageUrlTests(APITestCase):
    """Cart responses must build absolute image URLs, or the SPA (on :5173)
    resolves them against its own origin and shows a broken image."""

    def setUp(self):
        self.product = Product.objects.create(
            name='Widget', slug='widget', price=Decimal('9.99'), stock=10, active=True,
            image=make_image_file(),
        )

    def test_post_response_product_image_is_absolute(self):
        response = self.client.post(
            '/api/cart/items/', {'product_id': self.product.id, 'quantity': 1}, format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(response.data['product']['image'].startswith('http'))

    def test_cart_detail_product_image_is_absolute(self):
        self.client.post(
            '/api/cart/items/', {'product_id': self.product.id, 'quantity': 1}, format='json',
        )
        response = self.client.get('/api/cart/')

        self.assertTrue(response.data['items'][0]['product']['image'].startswith('http'))

    def test_patch_response_product_image_is_absolute(self):
        add_response = self.client.post(
            '/api/cart/items/', {'product_id': self.product.id, 'quantity': 1}, format='json',
        )
        response = self.client.patch(
            f'/api/cart/items/{add_response.data["id"]}/', {'quantity': 2}, format='json',
        )

        self.assertTrue(response.data['product']['image'].startswith('http'))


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
