from django.db import transaction
from django.utils import timezone

from .catalog_data import IMAGE_SLUG_BY_NAME, MENU_BOARD_ITEMS
from .models import CustomerOrder, CustomerOrderItem, MenuItem, StoreMeta, round_half_up


IMAGE_BY_NAME = {
    name: f'/static/store/images/{slug}'
    for name, slug in IMAGE_SLUG_BY_NAME.items()
}


@transaction.atomic
def seed_customer_store(force=False):
    """Populate standalone customer store with full Frankie Station menu & sample trackable orders."""
    if not force and MenuItem.objects.exists():
        return

    CustomerOrderItem.objects.all().delete()
    CustomerOrder.objects.all().delete()
    MenuItem.objects.all().delete()
    StoreMeta.objects.all().delete()

    StoreMeta.objects.create(next_order_number=114, kitchen_status='Kitchen Open • 10–15 min prep')

    items_spec = [
        (
            'Classic Veg Aloo Frankie',
            'Veg',
            'Butter-toasted roti filled with spiced potato masala, crunchy cabbage & onions, tangy mint chutney & eggless garlic mayo.',
            'Frankie Roti / Wrap • Spiced Aloo Masala • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter • Eggless Garlic Mayo',
            70,
            '/static/store/images/classic-veg-aloo.jpg',
            39,
            True,
            8,
            'Medium',
            1,
        ),
        (
            'Schezwan Paneer Frankie',
            'Paneer & Cheese',
            'Soft malai paneer cubes tossed in fiery Schezwan sauce with crisp shredded veggies, fresh mint chutney & toasted butter wrap.',
            'Frankie Roti / Wrap • Malai Paneer Cubes • Spicy Schezwan Sauce • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter',
            120,
            '/static/store/images/schezwan-paneer.jpg',
            23,
            True,
            10,
            'Spicy',
            2,
        ),
        (
            'Cheese Mayo Veg Frankie',
            'Paneer & Cheese',
            'Creamy eggless garlic mayo and melted grated cheese layered generously over spiced aloo masala and crunchy slaw.',
            'Frankie Roti / Wrap • Spiced Aloo Masala • Processed Cheese (Grated) • Eggless Garlic Mayo • Shredded Cabbage & Onion • Mint Coriander Chutney • Signature Frankie Masala • Salted Butter',
            100,
            '/static/store/images/cheese-mayo-veg.jpg',
            39,
            False,
            10,
            'Mild',
            3,
        ),
        (
            'Tandoori Aloo Tikki Frankie',
            'Veg',
            'Smoky aloo tikki masala paired with spicy Schezwan kick, cooling mint coriander chutney, creamy mayo & toasted wrap.',
            'Frankie Roti / Wrap • Spiced Aloo Masala • Eggless Garlic Mayo • Mint Coriander Chutney • Shredded Cabbage & Onion • Signature Frankie Masala • Salted Butter • Spicy Schezwan Sauce',
            85,
            '/static/store/images/tandoori-aloo-tikki.jpg',
            37,
            False,
            10,
            'Spicy',
            4,
        ),
        (
            'Classic Chesse Overload Frankie',
            'Paneer & Cheese',
            'Pure melted cheese heaven wrapped with crunchy cabbage, red onions and our signature tangy street-style masala.',
            'Frankie Roti / Wrap • Processed Cheese (Grated) • Shredded Cabbage & Onion • Signature Frankie Masala',
            110,
            '/static/store/images/cheese-overload.jpg',
            74,
            False,
            9,
            'Mild',
            5,
        ),
        (
            'Franki Station Special',
            'Special',
            'Our #1 bestseller! Grilled malai paneer cubes + loaded melted cheese, crunchy slaw and extra signature Frankie masala.',
            'Frankie Roti / Wrap • Malai Paneer Cubes • Processed Cheese (Grated) • Shredded Cabbage & Onion • Signature Frankie Masala',
            150,
            '/static/store/images/station-special.jpg',
            74,
            True,
            12,
            'Medium',
            6,
        ),
        (
            'Classic Veg Frankie',
            'Veg',
            'Traditional Mumbai-style potato masala roll seasoned with signature Frankie spice mix and rich salted butter.',
            'Spiced Aloo Masala • Signature Frankie Masala • Salted Butter',
            110,
            '/static/store/images/classic-veg.jpg',
            342,
            False,
            8,
            'Medium',
            7,
        ),
    ]

    next_order_idx = 8
    for item in MENU_BOARD_ITEMS:
        ing_txt = ' • '.join(ing_name for ing_name, _ in item['bom'])
        items_spec.append((
            item['name'],
            item['category'],
            item['description'],
            ing_txt,
            item['selling_price'],
            f"/static/store/images/{item['image_slug']}",
            35,
            bool(item.get('is_bestseller')),
            int(item.get('prep_minutes') or 10),
            item.get('spice_tag') or 'Medium',
            next_order_idx,
        ))
        next_order_idx += 1

    menu_map = {}
    for name, cat, desc, ing_text, price, img, qty, best, mins, spice, order_idx in items_spec:
        menu_map[name] = MenuItem.objects.create(
            name=name,
            category=cat,
            description=desc,
            ingredients_text=ing_text,
            selling_price=price,
            image_path=img,
            available_qty=qty,
            is_bestseller=best,
            prep_minutes=mins,
            spice_tag=spice,
            display_order=order_idx,
        )

    today = timezone.localdate()

    o112 = CustomerOrder.objects.create(
        order_number=112,
        order_type='Takeaway / Parcel',
        customer_name='Aarav Patel',
        customer_phone='9876543210',
        table_or_note='Pickup counter',
        payment_method='UPI QR Instant',
        order_date=today,
        time_label='12:22 pm',
        subtotal=110,
        gst=round_half_up(110 * 0.05),
        total=110 + round_half_up(110 * 0.05),
        status='Completed',
        tracker_step=5,
    )
    CustomerOrderItem.objects.create(
        order=o112,
        menu_item=menu_map['Classic Veg Frankie'],
        frankie_name='Classic Veg Frankie',
        unit_price=110,
        quantity=1,
        spice_level='Medium',
        line_total=110,
    )

    o113 = CustomerOrder.objects.create(
        order_number=113,
        order_type='Takeaway / Parcel',
        customer_name='Walk-in Customer',
        customer_phone='',
        table_or_note='',
        payment_method='Pay at Counter (Cash / UPI)',
        order_date=today,
        time_label='12:39 pm',
        subtotal=110,
        gst=round_half_up(110 * 0.05),
        total=110 + round_half_up(110 * 0.05),
        status='Preparing',
        tracker_step=2,
    )
    CustomerOrderItem.objects.create(
        order=o113,
        menu_item=menu_map['Classic Chesse Overload Frankie'],
        frankie_name='Classic Chesse Overload Frankie',
        unit_price=110,
        quantity=1,
        spice_level='Mild',
        line_total=110,
    )
