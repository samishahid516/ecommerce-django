from django.urls import include, path

urlpatterns = [
    path('products/', include('products.urls')),
    path('cart/', include('cart.urls')),
    path('account/', include('account.urls')),
    path('orders/', include('orders.urls')),
    path('admin/orders/', include('orders.admin_urls')),
    path('admin/products/', include('products.admin_urls')),
]
