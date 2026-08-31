from datetime import timedelta
from decimal import Decimal

from django.contrib.auth.models import User
from django.core.management.base import BaseCommand
from django.utils import timezone

from account.models import Profile
from orders.models import Order, OrderItem
from products.models import Product
from products.services import adjust_stock

STAFF_EMAIL = 'admin@example.com'
STAFF_PASSWORD = 'Admin12345!'

CUSTOMERS = [
    {
        'email': 'customer@example.com',
        'password': 'Customer12345!',
        'first_name': 'Jordan',
        'last_name': 'Blake',
        'phone': '555-0101',
        'address_line1': '221B Baker Street',
        'city': 'Springfield',
        'postal_code': '62704',
        'country': 'USA',
    },
    {
        'email': 'jane@example.com',
        'password': 'Customer12345!',
        'first_name': 'Jane',
        'last_name': 'Ahmed',
        'phone': '555-0102',
        'address_line1': '48 Elm Street',
        'city': 'Rivertown',
        'postal_code': '30301',
        'country': 'USA',
    },
]

# (days ago, customer index, order status, [(product name, quantity), ...])
DEMO_ORDERS = [
    (12, 0, Order.DELIVERED, [('Wireless Headphones', 1)]),
    (10, 1, Order.DELIVERED, [('Smart Watch Pro', 1), ('Stainless Steel Water Bottle', 2)]),
    (9, 0, Order.CANCELLED, [('Espresso Machine', 1)]),
    (7, 1, Order.DELIVERED, [('Leather Backpack', 1)]),
    (5, 0, Order.DELIVERED, [('Portable Bluetooth Speaker', 1), ('Ceramic Plant Pot Set', 1)]),
    (3, 1, Order.PENDING, [('Smart Watch Pro', 1)]),
    (1, 0, Order.PENDING, [('Stainless Steel Water Bottle', 3)]),
    (0, 1, Order.DELIVERED, [('Wireless Headphones', 1), ('Espresso Machine', 1)]),
]

VERIFICATION_EMAIL_MARKERS = ['-verify', 'verify+', 'task4verify', 'task6-verify']
JUNK_PRODUCT_NAMES = ['Verification Widget']


class Command(BaseCommand):
    help = 'Seeds demo accounts, a product catalog, and sample orders for local browsing.'

    def handle(self, *args, **options):
        self._clean_verification_debris()
        self._ensure_staff()
        customers = [self._ensure_customer(c) for c in CUSTOMERS]
        self._ensure_orders(customers)
        self._summary()

    def _clean_verification_debris(self):
        removed_users, _ = User.objects.filter(
            email__iregex='|'.join(VERIFICATION_EMAIL_MARKERS),
        ).delete()
        removed_products, _ = Product.objects.filter(name__in=JUNK_PRODUCT_NAMES).delete()
        if removed_users or removed_products:
            self.stdout.write(f'Cleaned up {removed_users} leftover verification user row(s) '
                               f'and {removed_products} leftover test product row(s).')

    def _ensure_staff(self):
        user, created = User.objects.get_or_create(
            email=STAFF_EMAIL,
            defaults={'username': STAFF_EMAIL, 'is_staff': True},
        )
        user.username = STAFF_EMAIL
        user.is_staff = True
        user.set_password(STAFF_PASSWORD)
        user.save()
        Profile.objects.get_or_create(user=user)
        self.stdout.write(f"{'Created' if created else 'Updated'} staff account: {STAFF_EMAIL}")

    def _ensure_customer(self, spec):
        user, created = User.objects.get_or_create(
            email=spec['email'],
            defaults={
                'username': spec['email'],
                'first_name': spec['first_name'],
                'last_name': spec['last_name'],
            },
        )
        user.username = spec['email']
        user.first_name = spec['first_name']
        user.last_name = spec['last_name']
        user.set_password(spec['password'])
        user.save()
        Profile.objects.update_or_create(
            user=user,
            defaults={
                'phone': spec['phone'],
                'address_line1': spec['address_line1'],
                'city': spec['city'],
                'postal_code': spec['postal_code'],
                'country': spec['country'],
            },
        )
        self.stdout.write(f"{'Created' if created else 'Updated'} customer account: {spec['email']}")
        return user

    def _ensure_orders(self, customers):
        if Order.objects.filter(shipping_name__in=[
            f"{c['first_name']} {c['last_name']}" for c in CUSTOMERS
        ]).exists():
            self.stdout.write('Demo orders already present, skipping order creation.')
            return

        now = timezone.now()
        for days_ago, customer_index, status, items in DEMO_ORDERS:
            customer = customers[customer_index]
            profile = Profile.objects.get(user=customer)
            total = Decimal('0.00')
            order = Order.objects.create(
                user=customer,
                status=Order.PENDING,
                shipping_name=f'{customer.first_name} {customer.last_name}',
                shipping_phone=profile.phone,
                address_line1=profile.address_line1,
                city=profile.city,
                postal_code=profile.postal_code,
                country=profile.country,
            )
            for product_name, quantity in items:
                product = Product.objects.get(name=product_name)
                adjust_stock(product.pk, -quantity)
                OrderItem.objects.create(
                    order=order,
                    product=product,
                    product_name=product.name,
                    unit_price=product.price,
                    quantity=quantity,
                )
                total += product.price * quantity
                if status == Order.CANCELLED:
                    adjust_stock(product.pk, quantity)

            Order.objects.filter(pk=order.pk).update(
                status=status,
                total=total,
                created_at=now - timedelta(days=days_ago),
            )

        self.stdout.write(f'Created {len(DEMO_ORDERS)} demo orders.')

    def _summary(self):
        self.stdout.write(self.style.SUCCESS('\nDemo data ready.'))
        self.stdout.write(f'  Staff login:    {STAFF_EMAIL} / {STAFF_PASSWORD}')
        for c in CUSTOMERS:
            self.stdout.write(f"  Customer login: {c['email']} / {c['password']}")
