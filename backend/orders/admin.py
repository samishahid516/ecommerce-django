from django.contrib import admin

from .models import Order, OrderItem


class OrderItemInline(admin.TabularInline):
    model = OrderItem
    extra = 0
    readonly_fields = ['product', 'product_name', 'unit_price', 'quantity']
    # Every field is read-only, but inlines allow deletion by default. Deleting
    # a line item from a placed order would leave Order.total (a stored value,
    # not a computed one) summing items that are no longer there.
    can_delete = False


@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = ['id', 'user', 'status', 'total', 'created_at']
    list_filter = ['status']
    inlines = [OrderItemInline]

    # Status transitions that move stock must go through the API, never this
    # form. Cancelling restores stock, and only OrderCancelView does that.
    EDITABLE_STATUS_CHOICES = [
        choice for choice in Order.STATUS_CHOICES if choice[0] != Order.CANCELLED
    ]

    def formfield_for_choice_field(self, db_field, request, **kwargs):
        # Staff may mark an order delivered from here, but NOT cancelled:
        # picking 'cancelled' from this dropdown would skip the stock restore
        # entirely and permanently lose that inventory.
        if db_field.name == 'status':
            kwargs['choices'] = self.EDITABLE_STATUS_CHOICES
        return super().formfield_for_choice_field(db_field, request, **kwargs)

    def get_readonly_fields(self, request, obj=None):
        readonly = list(super().get_readonly_fields(request, obj))
        if obj is not None and obj.status == Order.CANCELLED:
            # 'cancelled' isn't an offered choice, so leaving the field
            # editable here would render a select with nothing selected and
            # silently flip the order back to pending on save. Moving out of
            # cancelled would also need a stock re-decrement nothing performs.
            readonly.append('status')
        return readonly
