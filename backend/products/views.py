from rest_framework.generics import ListAPIView, RetrieveAPIView

from .models import Product
from .serializers import ProductDetailSerializer, ProductListSerializer


class ProductListView(ListAPIView):
    queryset = Product.objects.filter(active=True).order_by('name')
    serializer_class = ProductListSerializer


class ProductDetailView(RetrieveAPIView):
    queryset = Product.objects.filter(active=True)
    serializer_class = ProductDetailSerializer
    lookup_field = 'slug'
