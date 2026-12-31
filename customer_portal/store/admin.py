from django.contrib import admin, messages

from .models import CustomerOrder, CustomerOrderItem, CustomerProfile, MenuItem, StoreMeta


@admin.register(MenuItem)
class MenuItemAdmin(admin.ModelAdmin):
    list_display = ('name', 'category', 'selling_price', 'available_qty', 'is_bestseller', 'display_order')
    list_filter = ('category', 'is_bestseller')
    list_editable = ('selling_price', 'available_qty', 'is_bestseller')


class CustomerOrderItemInline(admin.TabularInline):
    model = CustomerOrderItem
    extra = 0


@admin.register(CustomerOrder)
class CustomerOrderAdmin(admin.ModelAdmin):
    list_display = ('order_number', 'customer_name', 'order_type', 'payment_method', 'total', 'status', 'tracker_step', 'time_label')
    list_filter = ('status', 'order_type', 'payment_method')
    list_editable = ('status', 'tracker_step')
    inlines = [CustomerOrderItemInline]


@admin.register(CustomerProfile)
class CustomerProfileAdmin(admin.ModelAdmin):
    list_display = (
        'display_name',
        'email',
        'email_verified',
        'is_approved',
        'firebase_uid',
        'updated_at',
    )
    list_filter = ('is_approved', 'email_verified')
    search_fields = ('full_name', 'email', 'firebase_uid', 'user__username')
    readonly_fields = ('firebase_uid', 'created_at', 'updated_at')
    list_editable = ('is_approved',)
    actions = ('approve_customers', 'revoke_approval')

    @admin.action(description='Approve selected customer accounts')
    def approve_customers(self, request, queryset):
        approved = 0
        skipped = 0
        for profile in queryset.select_related('user'):
            if not profile.email_verified:
                skipped += 1
                continue
            profile.is_approved = True
            profile.save()
            approved += 1
        self.message_user(
            request,
            f'Approved {approved} customer account(s).'
            + (f' Skipped {skipped} unverified email account(s).' if skipped else ''),
            level=messages.WARNING if skipped else messages.SUCCESS,
        )

    @admin.action(description='Revoke approval & deactivate selected accounts')
    def revoke_approval(self, request, queryset):
        count = 0
        for profile in queryset.select_related('user'):
            if profile.user.is_superuser:
                continue
            profile.is_approved = False
            profile.save()
            count += 1
        self.message_user(request, f'Deactivated {count} customer account(s).', level=messages.SUCCESS)

    def save_model(self, request, obj, form, change):
        if obj.is_approved and not obj.email_verified:
            self.message_user(
                request,
                f'Note: {obj.display_name} is marked Approved, but their email is not yet verified so the Django account will stay inactive until they verify their email.',
                level=messages.WARNING,
            )
        super().save_model(request, obj, form, change)


admin.site.register(StoreMeta)
