from django.db.models import Q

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
    serializer_class = ProductAdminSerializer
    permission_classes = [IsAdminUser]
    queryset = Product.objects.all().order_by('-created_at')

    def get_queryset(self):
        queryset = super().get_queryset()
        search = (self.request.query_params.get('search') or '').strip()
        if search:
            queryset = queryset.filter(
                Q(name__icontains=search)
                | Q(slug__icontains=search)
                | Q(description__icontains=search)
            )
        return queryset


class ProductAdminDetailView(RetrieveUpdateAPIView):
    queryset = Product.objects.all()
    serializer_class = ProductAdminSerializer
    permission_classes = [IsAdminUser]
