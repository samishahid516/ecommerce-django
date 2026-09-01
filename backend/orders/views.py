from datetime import timedelta
from decimal import Decimal

from django.contrib.auth.models import User
from django.db import transaction
from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDate
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.generics import ListAPIView, ListCreateAPIView, RetrieveAPIView
from rest_framework.permissions import IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from account.models import Profile
from cart.serializers import money
from cart.services import get_or_create_cart
from products.models import Product
from products.services import adjust_stock

from .models import Order, OrderItem
from .serializers import AdminOrderSerializer, OrderSerializer
from .services import OrderNotPendingError, cancel_order


def _shipping_name(user):
    return f'{user.first_name} {user.last_name}'.strip()


class OrderListCreateView(ListCreateAPIView):
    serializer_class = OrderSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return Order.objects.filter(user=self.request.user).order_by('-created_at')

    def create(self, request, *args, **kwargs):
        order = self._place_order(request)
        serializer = self.get_serializer(order)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    def _place_order(self, request):
        profile = Profile.objects.get_or_create(user=request.user)[0]
        if not (profile.address_line1 and profile.city and profile.postal_code and profile.country):
            raise serializers.ValidationError(
                'Please complete your shipping address in your account before checking out.'
            )

        cart = get_or_create_cart(request)
        items = list(cart.items.select_related('product'))
        if not items:
            raise serializers.ValidationError('Your cart is empty.')

        # Fast-fail with a clean error for the common case. This is NOT the
        # safety mechanism against concurrent checkouts (see below) -- it's
        # just a cheap upfront check so an obviously-doomed request doesn't
        # even open a transaction.
        for item in items:
            if item.quantity > item.product.stock:
                raise serializers.ValidationError(
                    f'{item.product.name} only has {item.product.stock} left in stock.'
                )

        with transaction.atomic():
            total = sum(
                (item.product.price * item.quantity for item in items), Decimal('0.00'),
            )
            order = Order.objects.create(
                user=request.user,
                shipping_name=_shipping_name(request.user),
                shipping_phone=profile.phone,
                address_line1=profile.address_line1,
                address_line2=profile.address_line2,
                city=profile.city,
                postal_code=profile.postal_code,
                country=profile.country,
                total=total,
            )
            for item in items:
                product = item.product
                # Atomic conditional decrement: only succeeds if stock is
                # still sufficient AT THE MOMENT OF THE UPDATE, closing the
                # TOCTOU race between the upfront check above and this write.
                # See products.services.adjust_stock for why this, and not
                # select_for_update(), is what makes it correct.
                if not adjust_stock(product.pk, -item.quantity, require_sufficient=True):
                    raise serializers.ValidationError(
                        f'{product.name} no longer has enough stock.'
                    )
                OrderItem.objects.create(
                    order=order,
                    product=product,
                    product_name=product.name,
                    unit_price=product.price,
                    quantity=item.quantity,
                )
            cart.items.all().delete()

        return order


class OrderDetailView(RetrieveAPIView):
    serializer_class = OrderSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return Order.objects.filter(user=self.request.user)


class OrderCancelView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        try:
            order = Order.objects.get(pk=pk, user=request.user)
        except Order.DoesNotExist:
            raise Http404

        try:
            order = cancel_order(order)
        except OrderNotPendingError:
            return Response(
                {'detail': 'Only a pending order can be cancelled.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(OrderSerializer(order).data)


class AdminOrderListView(ListAPIView):
    serializer_class = AdminOrderSerializer
    permission_classes = [IsAdminUser]

    def get_queryset(self):
        queryset = Order.objects.all().order_by('-created_at')
        search = (self.request.query_params.get('search') or '').strip()
        if search:
            queryset = queryset.filter(
                Q(id__icontains=search)
                | Q(user__email__icontains=search)
                | Q(shipping_name__icontains=search)
                | Q(city__icontains=search)
            )
        return queryset


class AdminOrderStatusView(APIView):
    permission_classes = [IsAdminUser]

    def post(self, request, pk):
        order = get_object_or_404(Order, pk=pk)
        value = (request.data.get('status') or '').strip()
        valid = dict(Order.STATUS_CHOICES)
        if value not in valid:
            return Response(
                {'detail': f'Invalid status. Choose one of: {", ".join(valid)}.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        order.status = value
        order.save(update_fields=['status'])
        return Response(AdminOrderSerializer(order).data)


class AdminOrderDetailView(RetrieveAPIView):
    queryset = Order.objects.all()
    serializer_class = AdminOrderSerializer
    permission_classes = [IsAdminUser]


class AdminOrderDeliverView(APIView):
    permission_classes = [IsAdminUser]

    def post(self, request, pk):
        order = get_object_or_404(Order, pk=pk)
        claimed = Order.objects.filter(pk=order.pk, status=Order.PENDING).update(
            status=Order.DELIVERED,
        )
        if claimed == 0:
            return Response(
                {'detail': 'Only a pending order can be marked delivered.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        order.refresh_from_db()
        return Response(AdminOrderSerializer(order).data)


class AdminOrderCancelView(APIView):
    permission_classes = [IsAdminUser]

    def post(self, request, pk):
        order = get_object_or_404(Order, pk=pk)
        try:
            order = cancel_order(order)
        except OrderNotPendingError:
            return Response(
                {'detail': 'Only a pending order can be cancelled.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(AdminOrderSerializer(order).data)


class AdminStatsView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        non_cancelled = Order.objects.exclude(status=Order.CANCELLED)

        total_sales = non_cancelled.aggregate(total=Sum('total'))['total'] or 0
        total_orders = Order.objects.count()
        total_products = Product.objects.count()
        total_customers = User.objects.filter(is_staff=False).count()

        today = timezone.localdate()
        start = today - timedelta(days=13)

        by_day = {
            row['day']: row
            for row in Order.objects.filter(created_at__date__gte=start).annotate(
                day=TruncDate('created_at'),
            ).values('day').annotate(
                revenue=Sum('total', filter=~Q(status=Order.CANCELLED)),
                order_count=Count('id'),
            )
        }

        revenue_series = []
        for offset in range(14):
            day = start + timedelta(days=offset)
            row = by_day.get(day)
            revenue_series.append({
                'date': day.isoformat(),
                'revenue': money(row['revenue']) if row and row['revenue'] else '0.00',
                'order_count': row['order_count'] if row else 0,
            })

        return Response({
            'total_sales': money(total_sales),
            'total_orders': total_orders,
            'total_products': total_products,
            'total_customers': total_customers,
            'revenue_series': revenue_series,
        })
