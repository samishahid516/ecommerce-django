import re

from django.contrib.auth import authenticate
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from .models import Profile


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

    def validate_password(self, value):
        validate_password(value)
        return value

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
        try:
            user = User.objects.get(email__iexact=attrs['email'])
        except User.DoesNotExist:
            raise serializers.ValidationError('Invalid email or password.')
        authenticated = authenticate(request, username=user.username, password=attrs['password'])
        if authenticated is None:
            raise serializers.ValidationError('Invalid email or password.')
        attrs['user'] = authenticated
        return attrs


class ProfileSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    email = serializers.EmailField(source='user.email', read_only=True)

    class Meta:
        model = Profile
        fields = ['name', 'email', 'phone', 'address_line1', 'address_line2', 'city', 'postal_code', 'country']

    def get_name(self, obj):
        full_name = f'{obj.user.first_name} {obj.user.last_name}'.strip()
        return full_name or obj.user.username

    def update(self, instance, validated_data):
        # `name` is a SerializerMethodField (read-only, never in validated_data)
        # because it's derived from two User fields, not a Profile column. Read
        # it from the raw input directly so PATCH can still update it.
        name = self.initial_data.get('name')
        if name:
            first_name, last_name = split_name(name)
            instance.user.first_name = first_name
            instance.user.last_name = last_name
            instance.user.save(update_fields=['first_name', 'last_name'])
        return super().update(instance, validated_data)
