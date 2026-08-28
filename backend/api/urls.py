from django.urls import include, path

from orders.views import AdminStatsView

urlpatterns = [
    path('products/', include('products.urls')),
    path('cart/', include('cart.urls')),
    path('account/', include('account.urls')),
    path('orders/', include('orders.urls')),
    path('admin/orders/', include('orders.admin_urls')),
    path('admin/products/', include('products.admin_urls')),
    path('admin/customers/', include('account.admin_urls')),
    path('admin/stats/', AdminStatsView.as_view()),
]
