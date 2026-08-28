import re

from django.contrib.auth import authenticate
from django.contrib.auth.hashers import make_password
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from cart.serializers import money

from .models import Profile

# django.contrib.auth.models.User caps first_name/last_name at 150 chars each.
NAME_MAX_LENGTH = 150


def unique_username_from_email(email):
    base = re.sub(r'[^a-zA-Z0-9_]', '', email.split('@')[0]) or 'user'
    username = base
    suffix = 1
    while User.objects.filter(username=username).exists():
        suffix += 1
        username = f'{base}{suffix}'
    return username


def split_name(name):
    parts = name.strip().split(' ', 1)
    first = parts[0]
    last = parts[1] if len(parts) > 1 else ''
    return first, last


class RegisterSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150)
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)

    def validate_email(self, value):
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError('An account with this email already exists.')
        return value

    def validate(self, attrs):
        # Validate the password here, not in a per-field `validate_password`,
        # so we can hand Django's validators the (unsaved) user the password
        # is for. UserAttributeSimilarityValidator returns immediately when
        # `user` is falsy, so without this it never runs at all and an account
        # could use its own email or name as its password.
        first_name, last_name = split_name(attrs['name'])
        candidate = User(
            username=unique_username_from_email(attrs['email']),
            email=attrs['email'],
            first_name=first_name,
            last_name=last_name,
        )
        try:
            validate_password(attrs['password'], user=candidate)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({'password': list(exc.messages)})
        return attrs

    def create(self, validated_data):
        first_name, last_name = split_name(validated_data['name'])
        username = unique_username_from_email(validated_data['email'])
        user = User.objects.create_user(
            username=username,
            email=validated_data['email'],
            password=validated_data['password'],
            first_name=first_name,
            last_name=last_name,
        )
        Profile.objects.create(user=user)
        return user


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        request = self.context['request']
        # `.filter().first()`, not `.get()`: auth.User has no unique constraint
        # on email, so two rows CAN share one and `.get()` would raise
        # MultipleObjectsReturned (a 500) instead of failing generically.
        user = User.objects.filter(email__iexact=attrs['email']).first()
        if user is None:
            # Burn time comparable to a real password hash check so the
            # unknown-email and wrong-password branches can't be told apart by
            # response time -- otherwise the identical error message below is
            # undone by a timing-based email-enumeration side channel. This is
            # what django.contrib.auth.backends.ModelBackend does too.
            make_password(attrs['password'])
            raise serializers.ValidationError('Invalid email or password.')
        authenticated = authenticate(request, username=user.username, password=attrs['password'])
        if authenticated is None:
            raise serializers.ValidationError('Invalid email or password.')
        attrs['user'] = authenticated
        return attrs


class ProfileSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    email = serializers.EmailField(source='user.email', read_only=True)
    is_staff = serializers.BooleanField(source='user.is_staff', read_only=True)

    class Meta:
        model = Profile
        fields = [
            'name', 'email', 'is_staff', 'phone', 'address_line1', 'address_line2',
            'city', 'postal_code', 'country',
        ]

    def get_name(self, obj):
        # Falls back to '' rather than `obj.user.username`: the internal
        # username is never exposed in any API response, and a user created
        # through the admin can legitimately have no first/last name.
        return f'{obj.user.first_name} {obj.user.last_name}'.strip()

    def validate(self, attrs):
        # `name` is a SerializerMethodField (read-only, never in
        # validated_data) because it's derived from two User fields, not a
        # Profile column -- so it skips field validation entirely and has to
        # be checked by hand here before `update()` reads the raw input.
        raw = getattr(self, 'initial_data', {})
        if isinstance(raw, dict) and 'name' in raw:
            name = raw['name']
            if not isinstance(name, str):
                raise serializers.ValidationError({'name': 'Name must be a string.'})
            if len(name.strip()) > NAME_MAX_LENGTH:
                raise serializers.ValidationError(
                    {'name': f'Name must be at most {NAME_MAX_LENGTH} characters.'}
                )
        return attrs

    def update(self, instance, validated_data):
        name = getattr(self, 'initial_data', {}).get('name')
        # `validate()` has already guaranteed a str within NAME_MAX_LENGTH;
        # the isinstance check keeps `update()` safe if it's ever called with
        # pre-validated data that never passed through `validate()`.
        if isinstance(name, str) and name.strip():
            first_name, last_name = split_name(name.strip())
            instance.user.first_name = first_name[:NAME_MAX_LENGTH]
            instance.user.last_name = last_name[:NAME_MAX_LENGTH]
            instance.user.save(update_fields=['first_name', 'last_name'])
        return super().update(instance, validated_data)


class AdminCustomerSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.SerializerMethodField()
    email = serializers.EmailField()
    date_joined = serializers.DateTimeField()
    order_count = serializers.IntegerField()
    total_spent = serializers.SerializerMethodField()

    def get_name(self, obj):
        return f'{obj.first_name} {obj.last_name}'.strip()

    def get_total_spent(self, obj):
        return money(obj.total_spent or 0)
