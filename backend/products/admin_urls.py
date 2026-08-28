from django.urls import path

from .views import ProductAdminDetailView, ProductAdminListCreateView

urlpatterns = [
    path('', ProductAdminListCreateView.as_view(), name='admin-product-list-create'),
    path('<int:pk>/', ProductAdminDetailView.as_view(), name='admin-product-detail'),
]
