from django.db.models import F

from .models import Product


def adjust_stock(product_id, delta, *, require_sufficient=False):
    """Atomically adjust a product's stock by `delta` (positive to add,
    negative to subtract). Returns True if the adjustment was applied.

    This is the ONE place that changes `Product.stock`. Every caller must go
    through it, because getting this right is subtle and the codebase has
    already shipped two independently-written copies of it that drifted apart:

    * It is a single DB-side UPDATE using an F() expression, never a Python
      read-modify-write (`p.stock += n; p.save()`). A read-modify-write reads
      a value, then writes back a literal computed from it -- so a concurrent
      writer that commits in between has its change silently erased (a lost
      update). F() makes the database compute the new value from whatever the
      row holds at write time, so concurrent adjustments compose correctly.

    * When `require_sufficient` is set, the "is there enough stock?" check
      lives in the UPDATE's own WHERE clause rather than in a preceding
      SELECT. A single UPDATE statement's check-and-write is atomic at the
      database level, which closes the TOCTOU window between checking and
      decrementing. It also means correctness does NOT depend on row locking:
      select_for_update() silently degrades to a plain unlocked SELECT on
      SQLite (this project's configured database -- Django's
      has_select_for_update feature flag is False for the sqlite3 backend),
      so a lock-based guard here would be a no-op. This one is not.

    Returning False means the adjustment did not happen and nothing was
    written -- either stock was insufficient, or the product no longer exists.
    Callers must treat False as a failure, not ignore it.
    """
    queryset = Product.objects.filter(pk=product_id)
    if require_sufficient:
        # stock >= -delta, i.e. subtracting `delta` cannot take stock negative.
        queryset = queryset.filter(stock__gte=-delta)
    return queryset.update(stock=F('stock') + delta) > 0
