from django.contrib.auth import login as auth_login, logout as auth_logout
from django.contrib.auth.models import User
from django.db.models import Count, Q, Sum
from django.middleware.csrf import get_token
from rest_framework import status
from rest_framework.generics import ListAPIView, ListCreateAPIView, RetrieveUpdateDestroyAPIView
from rest_framework.permissions import AllowAny, IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from cart.services import merge_session_cart_into_user
from orders.models import Order
from orders.serializers import AdminOrderSerializer

from .models import Profile
from .serializers import (
    AdminCustomerDetailSerializer,
    AdminCustomerSerializer,
    AdminCustomerWriteSerializer,
    LoginSerializer,
    ProfileSerializer,
    RegisterSerializer,
)


class CsrfView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        get_token(request)
        return Response({})


class RegisterView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        merge_session_cart_into_user(request, user)
        auth_login(request, user)
        profile = Profile.objects.get_or_create(user=user)[0]
        return Response(ProfileSerializer(profile).data, status=status.HTTP_201_CREATED)


class LoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = LoginSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data['user']
        merge_session_cart_into_user(request, user)
        auth_login(request, user)
        profile = Profile.objects.get_or_create(user=user)[0]
        return Response(ProfileSerializer(profile).data)


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        auth_logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ProfileView(APIView):
    """`get_or_create`, not `get`: not every User has a Profile row. A
    superuser made with `createsuperuser`, or any user added straight through
    the admin, has none -- and because the admin at :8000 shares cookies with
    the SPA at :5173, a plain `.get()` would turn that into a 500 from the SPA
    instead of a working (if empty) profile."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        profile = Profile.objects.get_or_create(user=request.user)[0]
        return Response(ProfileSerializer(profile).data)

    def patch(self, request):
        profile = Profile.objects.get_or_create(user=request.user)[0]
        serializer = ProfileSerializer(profile, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class AdminCustomerListView(ListCreateAPIView):
    serializer_class = AdminCustomerSerializer
    permission_classes = [IsAdminUser]

    def get_queryset(self):
        queryset = User.objects.filter(is_staff=False).annotate(
            order_count=Count('orders'),
            total_spent=Sum('orders__total', filter=~Q(orders__status=Order.CANCELLED)),
        ).order_by('-date_joined')

        search = (self.request.query_params.get('search') or '').strip()
        if search:
            queryset = queryset.filter(
                Q(first_name__icontains=search)
                | Q(last_name__icontains=search)
                | Q(email__icontains=search)
            )
        return queryset

    def create(self, request, *args, **kwargs):
        write_serializer = AdminCustomerWriteSerializer(data=request.data)
        write_serializer.is_valid(raise_exception=True)
        user = write_serializer.save()
        read_serializer = AdminCustomerSerializer(self._annotated(user))
        return Response(read_serializer.data, status=status.HTTP_201_CREATED)

    def _annotated(self, user):
        return User.objects.filter(pk=user.pk).annotate(
            order_count=Count('orders'),
            total_spent=Sum('orders__total', filter=~Q(orders__status=Order.CANCELLED)),
        ).first()


class AdminCustomerDetailView(RetrieveUpdateDestroyAPIView):
    permission_classes = [IsAdminUser]

    def get_object(self):
        user = User.objects.filter(
            pk=self.kwargs['pk'],
            is_staff=False,
        ).annotate(
            order_count=Count('orders'),
            total_spent=Sum('orders__total', filter=~Q(orders__status=Order.CANCELLED)),
        ).first()
        if user is None:
            from rest_framework.exceptions import NotFound
            raise NotFound('Customer not found.')
        return user

    def retrieve(self, request, *args, **kwargs):
        user = self.get_object()
        return Response(AdminCustomerDetailSerializer(user).data)

    def partial_update(self, request, *args, **kwargs):
        user = User.objects.get(pk=self.kwargs['pk'], is_staff=False)
        write_serializer = AdminCustomerWriteSerializer(user, data=request.data, partial=True)
        write_serializer.is_valid(raise_exception=True)
        updated = write_serializer.save()
        return Response(AdminCustomerSerializer(self._reannotate(updated)).data)

    def destroy(self, request, *args, **kwargs):
        user = User.objects.filter(pk=self.kwargs['pk'], is_staff=False).first()
        if user is None:
            from rest_framework.exceptions import NotFound
            raise NotFound('Customer not found.')
        user.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    def _reannotate(self, user):
        return User.objects.filter(pk=user.pk).annotate(
            order_count=Count('orders'),
            total_spent=Sum('orders__total', filter=~Q(orders__status=Order.CANCELLED)),
        ).first()


class AdminCustomerOrdersView(ListAPIView):
    serializer_class = AdminOrderSerializer
    permission_classes = [IsAdminUser]

    def get_queryset(self):
        return Order.objects.filter(
            user__pk=self.kwargs['pk'],
            user__is_staff=False,
        ).order_by('-created_at')
