from rest_framework.generics import ListAPIView, ListCreateAPIView, RetrieveAPIView, RetrieveUpdateAPIView
from rest_framework.permissions import IsAdminUser

from .models import Product
from .serializers import ProductAdminSerializer, ProductDetailSerializer, ProductListSerializer


class ProductListView(ListAPIView):
    queryset = Product.objects.filter(active=True).order_by('name')
    serializer_class = ProductListSerializer


class ProductDetailView(RetrieveAPIView):
    queryset = Product.objects.filter(active=True)
    serializer_class = ProductDetailSerializer
    lookup_field = 'slug'


class ProductAdminListCreateView(ListCreateAPIView):
    queryset = Product.objects.all().order_by('-created_at')
    serializer_class = ProductAdminSerializer
    permission_classes = [IsAdminUser]


class ProductAdminDetailView(RetrieveUpdateAPIView):
    queryset = Product.objects.all()
    serializer_class = ProductAdminSerializer
    permission_classes = [IsAdminUser]
