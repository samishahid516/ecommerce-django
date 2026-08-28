from decimal import Decimal

from django.db import transaction
from django.http import Http404
from rest_framework import serializers, status
from rest_framework.generics import ListCreateAPIView, RetrieveAPIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from account.models import Profile
from cart.services import get_or_create_cart

from .models import Order, OrderItem
from .serializers import OrderSerializer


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
                OrderItem.objects.create(
                    order=order,
                    product=item.product,
                    product_name=item.product.name,
                    unit_price=item.product.price,
                    quantity=item.quantity,
                )
                item.product.stock -= item.quantity
                item.product.save(update_fields=['stock'])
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

        if order.status != Order.PENDING:
            return Response(
                {'detail': 'Only a pending order can be cancelled.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            for item in order.items.select_related('product'):
                item.product.stock += item.quantity
                item.product.save(update_fields=['stock'])
            order.status = Order.CANCELLED
            order.save(update_fields=['status'])

        return Response(OrderSerializer(order).data)
