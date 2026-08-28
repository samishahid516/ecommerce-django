from django.urls import path

from .views import AdminOrderCancelView, AdminOrderDeliverView, AdminOrderDetailView, AdminOrderListView

urlpatterns = [
    path('', AdminOrderListView.as_view(), name='admin-order-list'),
    path('<int:pk>/', AdminOrderDetailView.as_view(), name='admin-order-detail'),
    path('<int:pk>/deliver/', AdminOrderDeliverView.as_view(), name='admin-order-deliver'),
    path('<int:pk>/cancel/', AdminOrderCancelView.as_view(), name='admin-order-cancel'),
]
