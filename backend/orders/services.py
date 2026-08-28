from django.db import transaction

from products.services import adjust_stock

from .models import Order


class OrderNotPendingError(Exception):
    """Raised by cancel_order when the order isn't (or no longer is) pending."""


def cancel_order(order):
    """Cancel `order` if it's currently pending, restoring stock for each
    item. Raises OrderNotPendingError if the order is not pending -- this
    includes the case where a concurrent request already claimed the
    cancellation, which callers must treat as a real 400, not a bug.

    Correctness: claims the transition with a conditional UPDATE (checking
    rows affected), not a plain read-then-write, so exactly one concurrent
    caller wins the claim and only that caller restores stock. See
    products.services.adjust_stock for why stock itself is restored via a
    DB-side F() expression, not a Python read-modify-write.
    """
    with transaction.atomic():
        claimed = Order.objects.filter(pk=order.pk, status=Order.PENDING).update(
            status=Order.CANCELLED,
        )
        if claimed == 0:
            raise OrderNotPendingError
        for item in order.items.all():
            adjust_stock(item.product_id, item.quantity)
        order.refresh_from_db()
    return order
