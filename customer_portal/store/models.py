from decimal import Decimal, ROUND_HALF_UP
from django.conf import settings
from django.db import models
from django.utils import timezone


def round_half_up(value, decimals=0):
    q = Decimal('1') if decimals == 0 else Decimal(f'1.{"0" * decimals}')
    rounded = Decimal(str(float(value))).quantize(q, rounding=ROUND_HALF_UP)
    return int(rounded) if decimals == 0 else float(rounded)


class StoreMeta(models.Model):
    """Stores sequential customer token / order numbering."""

    next_order_number = models.IntegerField(default=114)
    kitchen_status = models.CharField(max_length=80, default='Kitchen Open • 10–15 min prep')

    class Meta:
        verbose_name_plural = 'Store Metadata'

    def __str__(self):
        return f'StoreMeta (Next Order: #{self.next_order_number})'


class MenuItem(models.Model):
    """Customer-facing 100% Pure Veg Frankie menu item."""

    CATEGORY_CHOICES = [
        ('Veg', 'Veg'),
        ('Paneer & Cheese', 'Paneer & Cheese'),
        ('Special', 'Special'),
        ('Jain Frankie', 'Jain Frankie'),
        ('Quesadillas', 'Quesadillas'),
        ('Fries', 'Fries'),
        ('Burgers', 'Burgers'),
    ]

    name = models.CharField(max_length=150)
    category = models.CharField(max_length=60, choices=CATEGORY_CHOICES, default='Veg')
    description = models.TextField(blank=True, default='')
    ingredients_text = models.TextField(blank=True, default='')
    selling_price = models.IntegerField(default=100)
    image_path = models.CharField(max_length=255, blank=True, default='')
    available_qty = models.IntegerField(default=30)
    is_bestseller = models.BooleanField(default=False)
    prep_minutes = models.IntegerField(default=10)
    spice_tag = models.CharField(max_length=30, default='Medium')
    display_order = models.IntegerField(default=0)

    class Meta:
        ordering = ['display_order', 'id']

    def __str__(self):
        return f'{self.name} (₹{self.selling_price})'


class CustomerOrder(models.Model):
    """Customer order record with 5-step live fulfillment tracking."""

    STATUS_CHOICES = [
        ('Preparing', 'Preparing'),
        ('Completed', 'Completed'),
        ('Cancelled', 'Cancelled'),
    ]

    TRACKER_STEPS = [
        {
            'step': 1,
            'key': 'received',
            'label': 'Order Received',
            'subtitle': 'Confirmed at counter',
        },
        {
            'step': 2,
            'key': 'preparing',
            'label': 'Order Preparing',
            'subtitle': 'Rolling & grilling fresh',
        },
        {
            'step': 3,
            'key': 'ready',
            'label': 'Order Ready',
            'subtitle': 'Ready at pickup counter',
        },
        {
            'step': 4,
            'key': 'packed',
            'label': 'Packed & Quality Check',
            'subtitle': 'Wrapped hot with chutneys',
        },
        {
            'step': 5,
            'key': 'completed',
            'label': 'Completed / Served',
            'subtitle': 'Handed to customer',
        },
    ]

    order_number = models.IntegerField(unique=True)
    order_type = models.CharField(max_length=50, default='Takeaway / Parcel')
    customer_name = models.CharField(max_length=120)
    customer_phone = models.CharField(max_length=30, blank=True, default='')
    table_or_note = models.CharField(max_length=200, blank=True, default='')
    payment_method = models.CharField(max_length=80, default='Cash on Delivery')
    order_date = models.DateField(default=timezone.localdate, db_index=True)
    time_label = models.CharField(max_length=30, default='10:00 am')
    subtotal = models.IntegerField(default=0)
    gst = models.IntegerField(default=0)
    total = models.IntegerField(default=0)
    status = models.CharField(max_length=30, choices=STATUS_CHOICES, default='Preparing')
    tracker_step = models.IntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-order_number']

    def __str__(self):
        return f'Order #{self.order_number} ({self.customer_name}) - ₹{self.total}'


class CustomerOrderItem(models.Model):
    """Line item inside a customer order."""

    order = models.ForeignKey(CustomerOrder, related_name='items', on_delete=models.CASCADE)
    menu_item = models.ForeignKey(MenuItem, null=True, blank=True, on_delete=models.SET_NULL)
    frankie_name = models.CharField(max_length=150)
    unit_price = models.IntegerField(default=0)
    quantity = models.IntegerField(default=1)
    spice_level = models.CharField(max_length=30, default='Medium')
    custom_note = models.CharField(max_length=200, blank=True, default='')
    line_total = models.IntegerField(default=0)

    class Meta:
        ordering = ['id']

    def __str__(self):
        return f'{self.quantity}x {self.frankie_name}'


class CustomerProfile(models.Model):
    """Links a Django User to a Firebase UID for customer authentication."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='customer_profile',
    )
    firebase_uid = models.CharField(max_length=128, unique=True, db_index=True)
    full_name = models.CharField(max_length=150, blank=True, default='')
    email = models.EmailField(blank=True, default='')
    photo_url = models.URLField(max_length=500, blank=True, default='')
    email_verified = models.BooleanField(default=False)
    is_approved = models.BooleanField(
        default=True,
        help_text='Enabled automatically for customers; Admins can uncheck to suspend an account.',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['is_approved', '-created_at']
        verbose_name = 'Customer Profile'
        verbose_name_plural = 'Customer Profiles'

    def __str__(self):
        state = 'Active' if self.is_approved else 'Suspended'
        return f'{self.display_name} ({state})'

    @property
    def display_name(self):
        return self.full_name.strip() or self.user.get_full_name().strip() or self.email or self.user.username

    def sync_user_active(self):
        """Keep Django User.is_active synced with email_verified & is_approved for non-superusers."""
        if self.user.is_superuser:
            return
        should_be_active = bool(self.is_approved and self.email_verified)
        if self.user.is_active != should_be_active:
            self.user.is_active = should_be_active
            self.user.save(update_fields=['is_active'])

    def save(self, *args, **kwargs):
        super().save(*args, **kwargs)
        self.sync_user_active()


class StoreFeedback(models.Model):
    """Customer feedback saved locally in standalone Customer Store mode."""

    external_ref = models.CharField(max_length=120, unique=True, null=True, blank=True)
    customer_name = models.CharField(max_length=150, default='Customer')
    customer_phone = models.CharField(max_length=40, blank=True, default='')
    customer_email = models.EmailField(blank=True, default='')
    rating = models.IntegerField(default=5)
    comment = models.TextField(blank=True, default='')
    order_number = models.IntegerField(null=True, blank=True)
    source = models.CharField(max_length=40, blank=True, default='Customer App')
    date_label = models.CharField(max_length=40, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-id']

    def __str__(self):
        return f'{self.rating}★ by {self.customer_name}'
