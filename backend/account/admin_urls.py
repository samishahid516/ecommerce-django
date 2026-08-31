from django.urls import path

from .views import AdminCustomerDetailView, AdminCustomerListView

urlpatterns = [
    path('', AdminCustomerListView.as_view(), name='admin-customer-list'),
    path('<int:pk>/', AdminCustomerDetailView.as_view(), name='admin-customer-detail'),
]
