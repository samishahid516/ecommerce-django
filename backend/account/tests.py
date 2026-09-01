from decimal import Decimal

from django.contrib.auth.models import User
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from cart.models import Cart
from products.models import Product

from orders.models import Order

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

    def test_register_rejects_a_password_that_is_the_email_local_part(self):
        """UserAttributeSimilarityValidator only runs when it's handed a user,
        so this passes trivially if the password is validated without one."""
        response = self.client.post('/api/account/register/', {
            'name': 'Verylong Personname',
            'email': 'verylongpersonname@example.com',
            'password': 'verylongpersonname',
        }, format='json')

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('password', response.data)
        self.assertFalse(User.objects.filter(email='verylongpersonname@example.com').exists())

    def test_register_rejects_a_password_that_is_the_submitted_name(self):
        response = self.client.post('/api/account/register/', {
            'name': 'Bartholomew Smith',
            'email': 'shopper@example.com',
            'password': 'bartholomew',
        }, format='json')

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('password', response.data)
        self.assertFalse(User.objects.filter(email='shopper@example.com').exists())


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

    def test_login_with_a_duplicated_email_fails_generically_instead_of_500(self):
        """auth.User has no unique constraint on email, so two rows can share
        one. That must not turn login into a MultipleObjectsReturned 500."""
        User.objects.create_user(
            username='sami-two', email='sami@example.com', password='another-password-123',
        )

        response = self.client.post('/api/account/login/', {
            'email': 'sami@example.com', 'password': 'matches-neither-account',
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

    def test_patch_profile_with_a_non_string_name_does_not_crash(self):
        """`name` is a SerializerMethodField, so it never passes through field
        validation -- `update()` used to hand raw input straight to
        `split_name()`, which calls `.strip()` on it."""
        self.client.force_login(self.user)

        for bad_name in (123, ['a'], {'first': 'a'}, True):
            with self.subTest(name=bad_name):
                response = self.client.patch(
                    '/api/account/profile/', {'name': bad_name}, format='json',
                )
                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        self.user.refresh_from_db()
        self.assertEqual(self.user.first_name, 'Sami')
        self.assertEqual(self.user.last_name, 'Shahid')

    def test_patch_profile_rejects_an_overlong_name(self):
        self.client.force_login(self.user)

        response = self.client.patch('/api/account/profile/', {'name': 'x' * 400}, format='json')

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.user.refresh_from_db()
        self.assertEqual(self.user.first_name, 'Sami')


class ProfileWithoutARowTests(APITestCase):
    """Users created outside the register endpoint (`createsuperuser`, the
    Django admin) have no Profile row. The admin at :8000 shares cookies with
    the SPA at :5173, so that must not become a 500."""

    def test_get_profile_creates_a_missing_profile_instead_of_500ing(self):
        user = User.objects.create_user(
            username='admin-made', email='admin-made@example.com', password='a-strong-password-123',
            first_name='Admin', last_name='Made',
        )
        self.assertFalse(Profile.objects.filter(user=user).exists())
        self.client.force_login(user)

        response = self.client.get('/api/account/profile/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['email'], 'admin-made@example.com')
        self.assertTrue(Profile.objects.filter(user=user).exists())

    def test_patch_profile_creates_a_missing_profile_instead_of_500ing(self):
        user = User.objects.create_user(
            username='admin-made', email='admin-made@example.com', password='a-strong-password-123',
        )
        self.client.force_login(user)

        response = self.client.patch('/api/account/profile/', {'city': 'Lahore'}, format='json')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['city'], 'Lahore')

    def test_name_never_falls_back_to_the_internal_username(self):
        user = User.objects.create_user(
            username='sami-internal', email='nameless@example.com', password='a-strong-password-123',
        )
        Profile.objects.create(user=user)
        self.client.force_login(user)

        response = self.client.get('/api/account/profile/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertNotEqual(response.data['name'], 'sami-internal')
        self.assertEqual(response.data['name'], '')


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

    def test_anonymous_cannot_list_customers(self):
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


class AdminCustomerManagementTests(APITestCase):
    def setUp(self):
        self.staff = User.objects.create_user(
            username='staffer', email='staffer@example.com', password='testpass123', is_staff=True,
        )
        self.client.force_login(self.staff)

    def test_search_filters_by_name_or_email(self):
        User.objects.create_user(
            username='alice', email='alice@example.com', password='testpass123',
            first_name='Alice', last_name='Wonder',
        )
        User.objects.create_user(
            username='bob', email='bob@example.com', password='testpass123',
            first_name='Bob', last_name='Builder',
        )
        response = self.client.get('/api/admin/customers/?search=alice')
        emails = [row['email'] for row in response.data['results']]
        self.assertIn('alice@example.com', emails)
        self.assertNotIn('bob@example.com', emails)

        by_name = self.client.get('/api/admin/customers/?search=Builder')
        emails = [row['email'] for row in by_name.data['results']]
        self.assertIn('bob@example.com', emails)

    def test_create_customer_creates_user_and_profile(self):
        response = self.client.post(
            '/api/admin/customers/',
            {'name': 'New Customer', 'email': 'new@example.com', 'password': 'Customer@12345', 'city': 'Denver'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['name'], 'New Customer')
        self.assertEqual(response.data['email'], 'new@example.com')
        user = User.objects.get(username='new')
        self.assertFalse(user.is_staff)
        self.assertEqual(Profile.objects.get(user=user).city, 'Denver')
        self.assertTrue(user.check_password('Customer@12345'))

    def test_create_customer_requires_email_name_password(self):
        response = self.client.post('/api/admin/customers/', {'name': 'Only Name'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('email', response.data)
        self.assertIn('password', response.data)

    def test_create_customer_rejects_duplicate_email(self):
        User.objects.create_user(username='dup', email='dup@example.com', password='testpass123')
        response = self.client.post(
            '/api/admin/customers/',
            {'name': 'Dup', 'email': 'dup@example.com', 'password': 'Customer@12345'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_update_customer_renames_and_updates_profile(self):
        user = User.objects.create_user(
            username='oldie', email='oldie@example.com', password='testpass123',
            first_name='Old', last_name='Name',
        )
        Profile.objects.create(user=user, city='Boston')
        response = self.client.patch(
            f'/api/admin/customers/{user.pk}/',
            {'name': 'New Name', 'city': 'Seattle', 'email': 'renamed@example.com'},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['name'], 'New Name')
        self.assertEqual(response.data['email'], 'renamed@example.com')
        user.refresh_from_db()
        self.assertEqual(Profile.objects.get(user=user).city, 'Seattle')

    def test_delete_customer_removes_user(self):
        user = User.objects.create_user(
            username='victim', email='victim@example.com', password='testpass123',
        )
        response = self.client.delete(f'/api/admin/customers/{user.pk}/')
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(User.objects.filter(pk=user.pk).exists())

    def test_non_staff_cannot_manage_customers(self):
        other = User.objects.create_user(
            username='other', email='other@example.com', password='testpass123',
        )
        self.client.force_login(other)
        response = self.client.post(
            '/api/admin/customers/',
            {'name': 'Nope', 'email': 'nope@example.com', 'password': 'Customer@12345'},
            format='json',
        )
        self.assertIn(response.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))


class AdminCustomerDetailTests(APITestCase):
    def setUp(self):
        self.staff = User.objects.create_user(
            username='staffer', email='staffer@example.com', password='testpass123', is_staff=True,
        )
        self.client.force_login(self.staff)
        self.customer = User.objects.create_user(
            username='sami', email='sami@example.com', password='testpass123',
            first_name='Sami', last_name='Shahid',
        )
        Profile.objects.create(
            user=self.customer, phone='555-0100', address_line1='221B Baker St',
            city='London', postal_code='NW1', country='UK',
        )

    def test_detail_includes_profile_fields(self):
        response = self.client.get(f'/api/admin/customers/{self.customer.pk}/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['name'], 'Sami Shahid')
        self.assertEqual(response.data['email'], 'sami@example.com')
        self.assertEqual(response.data['phone'], '555-0100')
        self.assertEqual(response.data['address_line1'], '221B Baker St')
        self.assertEqual(response.data['city'], 'London')
        self.assertEqual(response.data['postal_code'], 'NW1')
        self.assertEqual(response.data['country'], 'UK')

    def test_detail_handles_a_customer_without_a_profile(self):
        bare = User.objects.create_user(username='bare', email='bare@example.com', password='testpass123')
        response = self.client.get(f'/api/admin/customers/{bare.pk}/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['city'], '')
        self.assertEqual(response.data['phone'], '')

    def test_orders_endpoint_returns_only_that_customer_orders(self):
        Order.objects.create(
            user=self.customer, address_line1='A', city='London', postal_code='NW1',
            country='UK', total=Decimal('19.98'), status=Order.DELIVERED,
        )
        other = User.objects.create_user(username='other', email='other@example.com', password='testpass123')
        Order.objects.create(
            user=other, address_line1='B', city='Paris', postal_code='75000',
            country='FR', total=Decimal('5.00'),
        )

        response = self.client.get(f'/api/admin/customers/{self.customer.pk}/orders/')

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['count'], 1)
        self.assertEqual(response.data['results'][0]['total'], '19.98')
        self.assertEqual(response.data['results'][0]['user_email'], 'sami@example.com')

    def test_non_staff_cannot_view_detail_or_orders(self):
        other = User.objects.create_user(username='loser', email='loser@example.com', password='testpass123')
        self.client.force_login(other)
        detail = self.client.get(f'/api/admin/customers/{self.customer.pk}/')
        orders = self.client.get(f'/api/admin/customers/{self.customer.pk}/orders/')
        self.assertIn(detail.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))
        self.assertIn(orders.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))
