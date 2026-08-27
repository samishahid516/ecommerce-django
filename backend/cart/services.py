from django.db import transaction

from .models import Cart, CartItem


def get_or_create_cart(request):
    if request.user.is_authenticated:
        cart, _ = Cart.objects.get_or_create(user=request.user)
        return cart
    if not request.session.session_key:
        request.session.save()
    cart, _ = Cart.objects.get_or_create(session_key=request.session.session_key)
    return cart


def merge_session_cart_into_user(request, user):
    """Fold the anonymous session's cart (if any) into `user`'s cart. Must be
    called BEFORE django.contrib.auth.login(), which cycles the session key
    and would make the anonymous cart unreachable by session_key afterward."""
    session_key = request.session.session_key
    if not session_key:
        return
    try:
        anonymous_cart = Cart.objects.get(session_key=session_key, user__isnull=True)
    except Cart.DoesNotExist:
        return

    # All-or-nothing: a failure partway through the loop would otherwise leave
    # items split across two carts with the anonymous cart still present,
    # silently duplicating the shopper's state.
    with transaction.atomic():
        user_cart, _ = Cart.objects.get_or_create(user=user)
        for item in anonymous_cart.items.select_related('product'):
            existing = user_cart.items.filter(product=item.product).first()
            current_quantity = existing.quantity if existing else 0
            merged_quantity = min(current_quantity + item.quantity, item.product.stock)
            if merged_quantity < 1:
                continue
            if existing:
                existing.quantity = merged_quantity
                existing.save()
            else:
                CartItem.objects.create(cart=user_cart, product=item.product, quantity=merged_quantity)
        anonymous_cart.delete()
