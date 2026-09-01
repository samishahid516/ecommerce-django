from django.urls import path

from .views import (
    AdminOrderCancelView,
    AdminOrderDeliverView,
    AdminOrderDetailView,
    AdminOrderListView,
    AdminOrderStatusView,
)

urlpatterns = [
    path('', AdminOrderListView.as_view(), name='admin-order-list'),
    path('<int:pk>/', AdminOrderDetailView.as_view(), name='admin-order-detail'),
    path('<int:pk>/status/', AdminOrderStatusView.as_view(), name='admin-order-status'),
    path('<int:pk>/deliver/', AdminOrderDeliverView.as_view(), name='admin-order-deliver'),
    path('<int:pk>/cancel/', AdminOrderCancelView.as_view(), name='admin-order-cancel'),
]
