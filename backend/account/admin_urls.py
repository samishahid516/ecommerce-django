from django.urls import path

from .views import (
    AdminCustomerDetailView,
    AdminCustomerListView,
    AdminCustomerOrdersView,
)

urlpatterns = [
    path('', AdminCustomerListView.as_view(), name='admin-customer-list'),
    path('<int:pk>/orders/', AdminCustomerOrdersView.as_view(), name='admin-customer-orders'),
    path('<int:pk>/', AdminCustomerDetailView.as_view(), name='admin-customer-detail'),
]
