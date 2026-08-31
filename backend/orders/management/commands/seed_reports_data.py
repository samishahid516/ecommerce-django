from datetime import timedelta
from decimal import Decimal
from random import Random

from django.contrib.auth.models import User
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from account.models import Profile
from orders.models import Order, OrderItem
from products.models import Product
from products.services import adjust_stock

EXTRA_PRODUCTS = [
    ('In-Ear Earbuds', 'Wireless in-ear earbuds with noise canceling.', '59.99'),
    ('4K Action Camera', 'Compact action camera with waterproof case.', '89.00'),
    ('Fitness Tracker Band', 'Wristband fitness and heart-rate tracker.', '39.99'),
    ('Slim Power Bank', '10000mAh slim portable charger.', '29.99'),
    ('Mechanical Office Chair', 'Ergonomic mesh office chair.', '219.00'),
    ('Standing Desk', 'Adjustable electric standing desk.', '349.00'),
    ('Air Purifier', 'HEPA air purifier for medium rooms.', '129.99'),
    ('Robot Vacuum', 'Smart robot vacuum with mapping.', '249.00'),
    ('Espresso Drip Maker', 'Programmable drip coffee maker.', '74.99'),
    ('Cast Iron Skillet', 'Pre-seasoned cast iron skillet.', '32.99'),
    ('Non-stick Cookware Set', '10-piece non-stick cookware set.', '119.00'),
    ('Cotton Bed Sheet Set', 'King-size 100% cotton bed sheets.', '45.99'),
    ('Memory Foam Pillow', 'Cooling memory foam pillow pair.', '39.50'),
    ('Yoga Mat', 'Non-slip eco-friendly yoga mat.', '24.99'),
    ('Dumbbell Set', 'Adjustable dumbbell set with stand.', '159.00'),
    ('Resistance Bands Kit', 'Set of 5 resistance bands.', '19.99'),
    ('LED Desk Lamp', 'Dimmable LED desk lamp with USB port.', '27.50'),
    ('Wireless Charger Pad', 'Fast wireless charging pad.', '18.99'),
    ('Phone Case & Screen Guard', 'Silicone phone case with screen protector.', '15.99'),
    ('Bluetooth Earbuds Case', 'Replacement charging case for earbuds.', '22.00'),
]

FIRST_NAMES = [
    'Olivia', 'Liam', 'Emma', 'Noah', 'Ava', 'Ethan', 'Sophia', 'Lucas', 'Mia', 'Mason',
    'Isabella', 'James', 'Amelia', 'Benjamin', 'Harper', 'Elijah', 'Evelyn', 'Alexander',
    'Abigail', 'Daniel', 'Emily', 'Michael', 'Charlotte', 'Henry', 'Scarlett', 'Sebastian',
    'Grace', 'Jack', 'Chloe', 'Owen', 'Lily', 'Ryan', 'Zoe', 'Nathan', 'Aria', 'Adam',
    'Ella', 'Dylan', 'Nora', 'Caleb', 'Ruby', 'Julian', 'Alice', 'Leo', 'Hannah', 'Max',
    'Layla', 'Felix', 'Stella', 'Oscar', 'Maya', 'Victor', 'Clara', 'Hugo', 'Ivy', 'Felix',
    'Violet', 'Arthur', 'Naomi', 'George', 'Aurora', 'Finn', 'Luna', 'Theo', 'Sienna',
]
LAST_NAMES = [
    'Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis',
    'Rodriguez', 'Martinez', 'Hernandez', 'Lopez', 'Gonzalez', 'Wilson', 'Anderson',
    'Thomas', 'Taylor', 'Moore', 'Jackson', 'Martin', 'Lee', 'Perez', 'Thompson',
    'White', 'Harris', 'Sanchez', 'Clark', 'Ramirez', 'Lewis', 'Robinson', 'Walker',
    'Young', 'Allen', 'King', 'Wright', 'Scott', 'Torres', 'Nguyen', 'Hill', 'Flores',
    'Green', 'Adams', 'Nelson', 'Baker', 'Hall', 'Rivera', 'Campbell', 'Mitchell',
    'Carter', 'Roberts', 'Gomez', 'Phillips', 'Evans', 'Turner', 'Diaz', 'Parker',
]

CITIES = [
    ('New York', '10001'), ('Los Angeles', '90001'), ('Chicago', '60601'),
    ('Houston', '77001'), ('Phoenix', '85001'), ('Philadelphia', '19101'),
    ('San Antonio', '78201'), ('San Diego', '92101'), ('Dallas', '75201'),
    ('San Jose', '95101'), ('Austin', '73301'), ('Seattle', '98101'),
    ('Denver', '80201'), ('Boston', '02101'), ('Miami', '33101'),
]
COUNTRIES = ['USA', 'USA', 'USA', 'USA', 'Canada', 'Canada', 'UK', 'UK',
             'Australia', 'Germany', 'France', 'Spain', 'Mexico']


class Command(BaseCommand):
    help = 'Seeds a realistic store: extra products, customers, and dated orders for analytics.'

    def add_arguments(self, parser):
        parser.add_argument('--customers', type=int, default=50, help='Target number of customers.')
        parser.add_argument('--seed', type=int, default=42, help='Random seed for reproducibility.')
        parser.add_argument('--clear', action='store_true', help='Clear generated seed customers/orders first.')

    def handle(self, *args, **options):
        target = max(1, options['customers'])
        rng = Random(options['seed'])
        self._seed_products()
        self._top_up_stock()
        customers = self._seed_customers(target, rng)
        self._seed_orders(customers, rng)
        self._summary(target)

    def _seed_products(self):
        created = 0
        for name, desc, price in EXTRA_PRODUCTS:
            _, was_created = Product.objects.get_or_create(
                slug=self._slugify(name),
                defaults={
                    'name': name,
                    'description': desc,
                    'price': Decimal(price),
                    'stock': rng_stock(),
                    'active': True,
                },
            )
            if was_created:
                created += 1
        self.stdout.write(f'Products: ensured {Product.objects.count()} total '
                          f'({created} newly added).')

    def _top_up_stock(self):
        from random import SystemRandom
        sys_rng = SystemRandom()
        topped = 0
        for product in Product.objects.filter(active=True):
            if product.stock < 150:
                adjust_stock(product.pk, 120 - product.stock + sys_rng.randrange(0, 60))
                topped += 1
        self.stdout.write(f'Stock: topped up {topped} products to a healthy base level.')

    def _seed_customers(self, target, rng):
        existing = list(
            User.objects.filter(is_staff=False).exclude(email='msamishahid5@gmail.com')
        )
        customers = list(existing)
        need = target - len(existing)
        index = 0
        while need > 0:
            first = FIRST_NAMES[(rng.randrange(len(FIRST_NAMES)) + index) % len(FIRST_NAMES)]
            last = LAST_NAMES[(rng.randrange(len(LAST_NAMES)) + index) % len(LAST_NAMES)]
            email = f'{first}.{last}@example.com'.lower()
            if User.objects.filter(email=email).exists():
                index += 1
                continue
            user = User.objects.create_user(
                username=email,
                email=email,
                password='Customer@12345',
                first_name=first,
                last_name=last,
            )
            city, postal = CITIES[rng.randrange(len(CITIES))]
            Profile.objects.create(
                user=user,
                phone=f'555-01{rng.randrange(10)}{rng.randrange(10)}{rng.randrange(10)}',
                address_line1=f'{rng.randrange(99, 9999)} {["Maple","Oak","Cedar","Pine","Elm"][rng.randrange(5)]} St',
                address_line2='',
                city=city,
                postal_code=postal,
                country=COUNTRIES[rng.randrange(len(COUNTRIES))],
            )
            customers.append(user)
            need -= 1
            index += 1
        self.stdout.write(f'Customers: ensured {len(customers)} non-staff users '
                          f'({len(existing)} pre-existing).')
        return customers

    def _seed_orders(self, customers, rng):
        products = list(Product.objects.filter(active=True))
        if not products:
            raise CommandError('No active products to create orders against.')

        now = timezone.now()
        status_weights = [
            (Order.DELIVERED, 0.42),
            (Order.PENDING, 0.20),
            (Order.PROCESSING, 0.14),
            (Order.SHIPPED, 0.13),
            (Order.CANCELLED, 0.08),
            (Order.REFUNDED, 0.03),
        ]

        created = 0
        for customer in customers:
            if customer.orders.exists():
                continue
            profile = getattr(customer, 'profile', None)
            for _ in range(rng.randint(1, 4)):
                status = weighted_choice(status_weights, rng)
                days_ago = rng.randint(0, 29)
                created_at = now - timedelta(days=days_ago, hours=rng.randint(0, 23), minutes=rng.randint(0, 59))
                created_at = created_at.replace(microsecond=0)
                order = Order.objects.create(
                    user=customer,
                    status=Order.PENDING,
                    shipping_name=f'{customer.first_name} {customer.last_name}'.strip(),
                    shipping_phone=profile.phone if profile else '',
                    address_line1=(profile.address_line1 if profile else ''),
                    address_line2='',
                    city=(profile.city if profile else ''),
                    postal_code=(profile.postal_code if profile else ''),
                    country=(profile.country if profile else ''),
                )
                total = Decimal('0.00')
                item_count = rng.randint(1, 3)
                chosen = rng.sample(products, min(item_count, len(products)))
                for product in chosen:
                    qty = rng.randint(1, 3)
                    order_item_created = OrderItem.objects.create(
                        order=order,
                        product=product,
                        product_name=product.name,
                        unit_price=product.price,
                        quantity=qty,
                    )
                    total += order_item_created.unit_price * order_item_created.quantity
                    if status == Order.CANCELLED:
                        adjust_stock(product.pk, qty)
                    else:
                        adjust_stock(product.pk, -qty)
                Order.objects.filter(pk=order.pk).update(status=status, total=total, created_at=created_at)
                created += 1

        self.stdout.write(f'Orders: created {created} new dated orders (skipped customers with existing orders).')

    def _summary(self, target):
        from orders.models import Order as O
        self.stdout.write(self.style.SUCCESS('\nSeed data ready.'))
        self.stdout.write(f'  Customers (non-staff): {User.objects.filter(is_staff=False).count()}')
        self.stdout.write(f'  Products:               {Product.objects.count()}')
        self.stdout.write(f'  Orders:                 {O.objects.count()}')
        self.stdout.write('  Sample login:           any generated <first>.<last>@example.com / Customer@12345')

    def _slugify(self, name):
        return name.lower().replace(' ', '-').replace('&', 'and').replace("'", '')


def rng_stock():
    from random import SystemRandom
    return SystemRandom().randint(8, 80)

def weighted_choice(pairs, rng):
    total = sum(w for _, w in pairs)
    r = rng.random() * total
    upto = 0.0
    for value, weight in pairs:
        upto += weight
        if upto >= r:
            return value
    return pairs[-1][0]
