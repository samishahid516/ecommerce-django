from decimal import Decimal

from rest_framework import serializers

from products.models import Product
from products.serializers import ProductListSerializer

from .models import Cart, CartItem


def money(value):
    """Render a monetary amount the same way DRF renders a DecimalField: a
    2-decimal-place string. Keeps `line_total`/`total` consistent with `price`."""
    return f'{Decimal(value):.2f}'


class CartItemSerializer(serializers.ModelSerializer):
    product = ProductListSerializer(read_only=True)
    product_id = serializers.PrimaryKeyRelatedField(
        queryset=Product.objects.filter(active=True), source='product', write_only=True,
    )
    quantity = serializers.IntegerField(min_value=1, default=1)
    line_total = serializers.SerializerMethodField()

    class Meta:
        model = CartItem
        fields = ['id', 'product', 'product_id', 'quantity', 'line_total']

    def get_line_total(self, obj):
        return money(obj.product.price * obj.quantity)

    def validate(self, attrs):
        product = attrs.get('product') or getattr(self.instance, 'product', None)
        quantity = attrs.get('quantity', getattr(self.instance, 'quantity', None))
        if product is not None and quantity is not None and quantity > product.stock:
            raise serializers.ValidationError({'quantity': 'Requested quantity exceeds available stock.'})
        return attrs


class CartSerializer(serializers.ModelSerializer):
    items = CartItemSerializer(many=True, read_only=True)
    total = serializers.SerializerMethodField()

    class Meta:
        model = Cart
        fields = ['id', 'items', 'total']

    def get_total(self, obj):
        total = sum(
            (item.product.price * item.quantity for item in obj.items.all()),
            Decimal('0.00'),
        )
        return money(total)
