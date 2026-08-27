from decimal import Decimal

from django.contrib.auth.models import User
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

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


class CsrfEnforcementTests(APITestCase):
    """The SPA runs on http://localhost:5173 and calls the API at
    http://localhost:8000, so real browsers send a cross-origin `Origin`
    header. Django's CSRF check rejects on `Origin` BEFORE comparing tokens,
    so `CSRF_TRUSTED_ORIGINS` must list the SPA origin or every authenticated
    mutation 403s in the browser. `enforce_csrf_checks=True` plus a real
    `Origin` header is what reproduces that here."""

    SPA_ORIGIN = 'http://localhost:5173'

    def test_authenticated_patch_from_the_spa_origin_succeeds(self):
        client = APIClient(enforce_csrf_checks=True)
        client.get('/api/account/csrf/')
        csrf_token = client.cookies['csrftoken'].value

        register_response = client.post('/api/account/register/', {
            'name': 'Sami Shahid',
            'email': 'csrf-test@example.com',
            'password': 'a-strong-password-123',
        }, format='json', HTTP_ORIGIN=self.SPA_ORIGIN, HTTP_X_CSRFTOKEN=csrf_token)
        self.assertEqual(register_response.status_code, status.HTTP_201_CREATED)

        # auth_login() calls rotate_token(), so re-read the rotated cookie.
        csrf_token = client.cookies['csrftoken'].value

        response = client.patch('/api/account/profile/', {'phone': '555-0100'}, format='json',
                                HTTP_ORIGIN=self.SPA_ORIGIN, HTTP_X_CSRFTOKEN=csrf_token)

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data['phone'], '555-0100')

    def test_authenticated_logout_from_the_spa_origin_succeeds(self):
        client = APIClient(enforce_csrf_checks=True)
        client.get('/api/account/csrf/')
        csrf_token = client.cookies['csrftoken'].value

        client.post('/api/account/register/', {
            'name': 'Sami Shahid',
            'email': 'csrf-logout@example.com',
            'password': 'a-strong-password-123',
        }, format='json', HTTP_ORIGIN=self.SPA_ORIGIN, HTTP_X_CSRFTOKEN=csrf_token)
        csrf_token = client.cookies['csrftoken'].value

        response = client.post('/api/account/logout/',
                               HTTP_ORIGIN=self.SPA_ORIGIN, HTTP_X_CSRFTOKEN=csrf_token)

        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)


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
