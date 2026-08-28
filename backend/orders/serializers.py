from rest_framework import serializers

from cart.serializers import money

from .models import Order, OrderItem


class OrderItemSerializer(serializers.ModelSerializer):
    unit_price = serializers.SerializerMethodField()
    line_total = serializers.SerializerMethodField()

    class Meta:
        model = OrderItem
        fields = ['id', 'product_name', 'unit_price', 'quantity', 'line_total']

    def get_unit_price(self, obj):
        return money(obj.unit_price)

    def get_line_total(self, obj):
        return money(obj.unit_price * obj.quantity)


class OrderSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    total = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = [
            'id', 'status', 'created_at', 'items', 'total',
            'shipping_name', 'shipping_phone', 'address_line1', 'address_line2',
            'city', 'postal_code', 'country',
        ]

    def get_total(self, obj):
        return money(obj.total)


class AdminOrderSerializer(OrderSerializer):
    user_email = serializers.EmailField(source='user.email', read_only=True)

    class Meta(OrderSerializer.Meta):
        fields = OrderSerializer.Meta.fields + ['user_email']
