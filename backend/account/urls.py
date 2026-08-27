from django.urls import path

from .views import CsrfView, LoginView, LogoutView, ProfileView, RegisterView

urlpatterns = [
    path('csrf/', CsrfView.as_view(), name='account-csrf'),
    path('register/', RegisterView.as_view(), name='account-register'),
    path('login/', LoginView.as_view(), name='account-login'),
    path('logout/', LogoutView.as_view(), name='account-logout'),
    path('profile/', ProfileView.as_view(), name='account-profile'),
]
