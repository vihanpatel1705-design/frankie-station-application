"""Store data and ordering services (Standalone SQLite or live POS SQLite sync)."""

from collections import defaultdict
from contextlib import contextmanager
from datetime import datetime
import json
from pathlib import Path
import sqlite3

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from .models import CustomerOrder, CustomerOrderItem, MenuItem, StoreFeedback, StoreMeta, round_half_up
from .seed import IMAGE_BY_NAME, seed_customer_store

DEFAULT_DESCRIPTIONS = {
    'Classic Veg Aloo Frankie': 'Butter-toasted roti filled with spiced potato masala, crunchy cabbage & onions, tangy mint chutney & eggless garlic mayo.',
    'Schezwan Paneer Frankie': 'Soft malai paneer cubes tossed in fiery Schezwan sauce with crisp shredded veggies, fresh mint chutney & toasted butter wrap.',
    'Cheese Mayo Veg Frankie': 'Creamy eggless garlic mayo and melted grated cheese layered generously over spiced aloo masala and crunchy slaw.',
    'Tandoori Aloo Tikki Frankie': 'Smoky aloo tikki masala paired with spicy Schezwan kick, cooling mint coriander chutney, creamy mayo & toasted wrap.',
    'Classic Chesse Overload Frankie': 'Pure melted cheese heaven wrapped with crunchy cabbage, red onions and our signature tangy street-style masala.',
    'Franki Station Special': 'Our #1 bestseller! Grilled malai paneer cubes + loaded melted cheese, crunchy slaw and extra signature Frankie masala.',
    'Classic Veg Frankie': 'Traditional Mumbai-style potato masala roll seasoned with signature Frankie spice mix and rich salted butter.',
}

BESTSELLER_NAMES = {'Classic Veg Aloo Frankie', 'Schezwan Paneer Frankie', 'Franki Station Special'}


def _now_time_label():
    return timezone.localtime().strftime('%I:%M %p').lstrip('0').lower()


def _format_num(val):
    if abs(val - round(val)) < 1e-6:
        return str(int(round(val)))
    return f'{val:g}'


def _resolve_pos_db():
    raw = (getattr(settings, 'POS_DB_PATH', '') or '').strip()
    if not raw:
        return None
    p = Path(raw)
    if not p.is_absolute():
        p = Path(settings.BASE_DIR) / p
    if not p.is_file():
        return None
    return p


@contextmanager
def _pos_conn(db_path, timeout=5):
    """Open a SQLite connection to the POS DB and always close it on exit."""
    conn = sqlite3.connect(db_path, timeout=timeout)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
    finally:
        conn.close()


def is_pos_sync_active():
    db_path = _resolve_pos_db()
    if not db_path:
        return False
    try:
        with _pos_conn(db_path) as conn:
            row = conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name='pos_frankievariety'"
            ).fetchone()
            return bool(row)
    except sqlite3.Error:
        return False


def _ensure_standalone_seeded():
    if not MenuItem.objects.exists():
        seed_customer_store(force=False)


def _resolve_item_image(name, custom_url=''):
    if custom_url:
        return custom_url
    return IMAGE_BY_NAME.get(name, '/static/store/images/classic-veg-aloo.jpg')


def _serialize_tracker_steps(current_step, is_cancelled=False):
    out = []
    is_completed = not is_cancelled and current_step >= 5
    for st in CustomerOrder.TRACKER_STEPS:
        step = st['step']
        state = (
            'cancelled'
            if is_cancelled
            else 'done'
            if (is_completed or step < current_step)
            else 'current'
            if step == current_step
            else 'upcoming'
        )
        out.append({**st, 'state': state})
    return out


# ==================== MENU & ORDER READERS ====================
def get_menu_payload():
    """Return customer storefront menu items, categories, and kitchen status."""
    pos_db = _resolve_pos_db()
    if pos_db and is_pos_sync_active():
        with _pos_conn(pos_db) as conn:
            varieties = conn.execute(
                'SELECT id, name, category, selling_price, image_url FROM pos_frankievariety ORDER BY display_order, id'
            ).fetchall()
            recipe_rows = conn.execute(
                '''
                SELECT r.frankie_id, r.quantity, i.name AS ing_name, i.current_stock
                FROM pos_recipeitem r
                JOIN pos_ingredient i ON i.id = r.ingredient_id
                ORDER BY r.display_order, r.id
                '''
            ).fetchall()
            preparing_cnt = conn.execute(
                "SELECT COUNT(*) FROM pos_order WHERE status='Preparing'"
            ).fetchone()[0]
            meta_row = conn.execute('SELECT next_order_number FROM pos_stationmeta WHERE id=1').fetchone()
            max_ord = conn.execute('SELECT MAX(order_number) FROM pos_order').fetchone()[0] or 100
            next_num = max((meta_row['next_order_number'] if meta_row else 114), max_ord + 1)

        by_vid = defaultdict(list)
        for rr in recipe_rows:
            by_vid[rr['frankie_id']].append(rr)

        items = []
        for v in varieties:
            rlist = by_vid.get(v['id'], [])
            caps = [
                int(max(0.0, float(r['current_stock'])) // float(r['quantity']))
                for r in rlist
                if float(r['quantity']) > 0
            ]
            can_make = min(caps) if caps else 0
            img = _resolve_item_image(v['name'], v['image_url'] or '')
            items.append({
                'id': v['id'],
                'name': v['name'],
                'category': v['category'],
                'description': DEFAULT_DESCRIPTIONS.get(
                    v['name'],
                    'Freshly rolled vegetarian Frankie wrap grilled with salted butter and signature spices.',
                ),
                'ingredients_text': ' • '.join(r['ing_name'] for r in rlist),
                'selling_price': int(v['selling_price']),
                'image_url': img,
                'available_qty': can_make,
                'is_bestseller': v['name'] in BESTSELLER_NAMES,
                'prep_minutes': 10,
                'spice_tag': 'Spicy' if 'Schezwan' in v['name'] or 'Tandoori' in v['name'] else 'Medium',
            })

        return {
            'mode': 'pos_synced',
            'kitchen_status': f'Kitchen Live • {preparing_cnt} order(s) preparing',
            'preparing_count': preparing_cnt,
            'next_order_number': next_num,
            'items': items,
        }

    # Standalone SQLite Mode
    _ensure_standalone_seeded()
    meta, _ = StoreMeta.objects.get_or_create(pk=1)
    preparing_cnt = CustomerOrder.objects.filter(status='Preparing').count()
    max_ord = CustomerOrder.objects.order_by('-order_number').values_list('order_number', flat=True).first() or 100
    next_num = max(meta.next_order_number, max_ord + 1)

    items = [
        {
            'id': m.id,
            'name': m.name,
            'category': m.category,
            'description': m.description,
            'ingredients_text': m.ingredients_text,
            'selling_price': m.selling_price,
            'image_url': _resolve_item_image(m.name, m.image_path),
            'available_qty': m.available_qty,
            'is_bestseller': m.is_bestseller,
            'prep_minutes': m.prep_minutes,
            'spice_tag': m.spice_tag,
        }
        for m in MenuItem.objects.all()
    ]
    return {
        'mode': 'standalone',
        'kitchen_status': meta.kitchen_status,
        'preparing_count': preparing_cnt,
        'next_order_number': next_num,
        'items': items,
    }


def _format_order_customizations_summary(item_rows):
    parts = []
    for it in item_rows or []:
        spice = str(it.get('spice_level') or 'Medium').strip() or 'Medium'
        note = str(it.get('custom_note') or '').strip()
        if note or spice != 'Medium':
            qty = int(it.get('quantity') or 1)
            name = it.get('frankie_name') or 'Frankie'
            detail = f'{spice} • {note}' if note else spice
            parts.append(f'{qty}× {name}: {detail}')
    return ' | '.join(parts)


def _format_order_dict(order_row, item_rows):
    cur_step = 5 if order_row['status'] == 'Completed' else max(1, min(5, int(order_row['tracker_step'] or 1)))
    is_cancelled = order_row['status'] == 'Cancelled'
    progress_pct = 0 if is_cancelled else int(((cur_step - 1) / 4) * 100)
    return {
        'order_number': order_row['order_number'],
        'order_type': order_row['order_type'],
        'customer_name': order_row['customer_name'],
        'customer_phone': order_row.get('customer_phone', ''),
        'table_or_note': order_row.get('table_or_note', ''),
        'payment_method': order_row.get('payment_method', 'Cash on Delivery'),
        'order_date': order_row.get('order_date', ''),
        'time_label': order_row['time_label'],
        'subtotal': int(order_row['subtotal']),
        'gst': int(order_row['gst']),
        'total': int(order_row['total']),
        'status': order_row['status'],
        'tracker_step': cur_step,
        'progress_pct': progress_pct,
        'steps': _serialize_tracker_steps(cur_step, is_cancelled=is_cancelled),
        'items': item_rows,
        'items_summary': ', '.join(f"{it['quantity']}× {it['frankie_name']}" for it in item_rows),
        'customizations_summary': _format_order_customizations_summary(item_rows),
    }


def get_order_by_number(order_number):
    """Fetch a single customer or POS order for receipt/live tracker."""
    pos_db = _resolve_pos_db()
    if pos_db and is_pos_sync_active():
        with _pos_conn(pos_db) as conn:
            ord_row = conn.execute(
                'SELECT * FROM pos_order WHERE order_number = ?',
                (int(order_number),),
            ).fetchone()
            if not ord_row:
                return None
            pos_item_cols = {
                row['name'] for row in conn.execute("PRAGMA table_info('pos_orderitem')").fetchall()
            }
            if 'spice_level' in pos_item_cols and 'custom_note' in pos_item_cols:
                items = conn.execute(
                    'SELECT frankie_id, frankie_name, unit_price, quantity, line_total, spice_level, custom_note FROM pos_orderitem WHERE order_id = ? ORDER BY id',
                    (ord_row['id'],),
                ).fetchall()
            else:
                items = conn.execute(
                    'SELECT frankie_id, frankie_name, unit_price, quantity, line_total FROM pos_orderitem WHERE order_id = ? ORDER BY id',
                    (ord_row['id'],),
                ).fetchall()
            ord_keys = set(ord_row.keys())
            note = (ord_row['customer_note'] or '').strip()
            formatted_row = {
                'order_number': ord_row['order_number'],
                'order_type': ord_row['order_type'],
                'customer_name': note or ord_row['order_type'],
                'customer_phone': '',
                'table_or_note': note,
                'payment_method': (ord_row['payment_method'] if 'payment_method' in ord_keys and ord_row['payment_method'] else 'POS / Counter'),
                'order_date': str(ord_row['order_date'] or ''),
                'time_label': ord_row['time_label'],
                'subtotal': ord_row['subtotal'],
                'gst': ord_row['gst'],
                'total': ord_row['total'],
                'status': ord_row['status'],
                'tracker_step': ord_row['tracker_step'],
            }
            item_rows = [
                {
                    'menu_item_id': it['frankie_id'],
                    'frankie_name': it['frankie_name'],
                    'unit_price': int(it['unit_price']),
                    'quantity': int(it['quantity']),
                    'spice_level': (it['spice_level'] if 'spice_level' in pos_item_cols and it['spice_level'] else 'Medium'),
                    'custom_note': (it['custom_note'] if 'custom_note' in pos_item_cols and it['custom_note'] else ''),
                    'line_total': int(it['line_total']),
                }
                for it in items
            ]
            return _format_order_dict(formatted_row, item_rows)

    _ensure_standalone_seeded()
    order = CustomerOrder.objects.prefetch_related('items').filter(order_number=int(order_number)).first()
    if not order:
        return None
    item_rows = [
        {
            'menu_item_id': it.menu_item_id,
            'frankie_name': it.frankie_name,
            'unit_price': it.unit_price,
            'quantity': it.quantity,
            'spice_level': it.spice_level,
            'custom_note': it.custom_note,
            'line_total': it.line_total,
        }
        for it in order.items.all()
    ]
    return _format_order_dict(
        {
            'order_number': order.order_number,
            'order_type': order.order_type,
            'customer_name': order.customer_name,
            'customer_phone': order.customer_phone,
            'table_or_note': order.table_or_note,
            'payment_method': order.payment_method,
            'order_date': order.order_date.isoformat() if order.order_date else '',
            'time_label': order.time_label,
            'subtotal': order.subtotal,
            'gst': order.gst,
            'total': order.total,
            'status': order.status,
            'tracker_step': order.tracker_step,
        },
        item_rows,
    )


def lookup_orders(order_numbers=None, query=''):
    """Look up recent customer orders by list of order numbers and/or query (order #, name, phone)."""
    nums = []
    for n in (order_numbers or []):
        try:
            nums.append(int(n))
        except (TypeError, ValueError):
            continue

    q = (query or '').strip()
    if q.startswith('#'):
        q = q[1:].strip()

    if not nums and not q:
        return []

    pos_db = _resolve_pos_db()
    if pos_db and is_pos_sync_active():
        results = []
        with _pos_conn(pos_db) as conn:
            rows = conn.execute('SELECT * FROM pos_order ORDER BY order_number DESC LIMIT 50').fetchall()
            for r in rows:
                note = (r['customer_note'] or '').strip()
                match = False
                if nums and r['order_number'] in nums:
                    match = True
                if q and (
                    q == str(r['order_number'])
                    or q.lower() in note.lower()
                ):
                    match = True
                if match:
                    full = get_order_by_number(r['order_number'])
                    if full:
                        results.append(full)
        return results

    _ensure_standalone_seeded()
    qs = CustomerOrder.objects.prefetch_related('items').order_by('-order_number')
    results = []
    for o in qs[:50]:
        match = False
        if nums and o.order_number in nums:
            match = True
        if q and (
            q == str(o.order_number)
            or q.lower() in o.customer_name.lower()
            or (o.customer_phone and q in o.customer_phone)
        ):
            match = True
        if match:
            results.append(get_order_by_number(o.order_number))
    return results


# ==================== ORDER PLACEMENT ====================
def place_customer_order(items, customer_name, order_type='Takeaway / Parcel', customer_phone='', table_or_note='', payment_method='Cash on Delivery'):
    """
    Place a customer order atomically.
    - Validates live stock / availability
    - Calculates 5% GST
    - Deducts stock (BOM in POS sync mode, available_qty in standalone mode)
    - Returns serialized order dict ready for Receipt & Live Tracker
    """
    cust_name = (customer_name or '').strip()
    if not cust_name:
        raise ValueError('Please enter your name so we can call out your order token.')

    clean_items = []
    for entry in items or []:
        try:
            mid = int(entry.get('menu_item_id') or entry.get('variety_id'))
            qty = int(entry.get('quantity') or 0)
        except (TypeError, ValueError):
            continue
        if qty <= 0:
            continue
        clean_items.append({
            'id': mid,
            'qty': qty,
            'spice_level': (entry.get('spice_level') or 'Medium').strip()[:30],
            'custom_note': (entry.get('custom_note') or '').strip()[:200],
        })

    if not clean_items:
        raise ValueError('Your cart is empty. Add at least one Frankie to order.')

    order_type = (order_type or 'Takeaway / Parcel').strip()[:50]
    customer_phone = (customer_phone or '').strip()[:30]
    table_or_note = (table_or_note or '').strip()[:200]
    payment_method = (payment_method or 'Cash on Delivery').strip()[:80]

    pos_db = _resolve_pos_db()
    if pos_db and is_pos_sync_active():
        return _place_order_in_pos_db(
            pos_db,
            clean_items,
            cust_name,
            order_type,
            customer_phone,
            table_or_note,
            payment_method,
        )

    _ensure_standalone_seeded()
    with transaction.atomic():
        meta, _ = StoreMeta.objects.select_for_update().get_or_create(pk=1)
        max_ord = CustomerOrder.objects.order_by('-order_number').values_list('order_number', flat=True).first() or 100
        order_num = max(meta.next_order_number, max_ord + 1)

        agg_qty = defaultdict(int)
        for ci in clean_items:
            agg_qty[ci['id']] += ci['qty']

        menu_map = {
            m.id: m
            for m in MenuItem.objects.select_for_update().filter(id__in=list(agg_qty.keys()))
        }
        for mid, total_qty in agg_qty.items():
            m = menu_map.get(mid)
            if not m:
                raise ValueError('One of the selected menu items is no longer available.')
            if m.available_qty < total_qty:
                raise ValueError(f'Only {m.available_qty} left for {m.name}.')

        subtotal = 0
        for ci in clean_items:
            m = menu_map[ci['id']]
            subtotal += m.selling_price * ci['qty']

        for mid, total_qty in agg_qty.items():
            m = menu_map[mid]
            m.available_qty = max(0, m.available_qty - total_qty)
            m.save(update_fields=['available_qty'])

        gst = round_half_up(subtotal * 0.05)
        total = subtotal + gst
        time_lbl = _now_time_label()
        today = timezone.localdate()

        order = CustomerOrder.objects.create(
            order_number=order_num,
            order_type=order_type,
            customer_name=cust_name,
            customer_phone=customer_phone,
            table_or_note=table_or_note,
            payment_method=payment_method,
            order_date=today,
            time_label=time_lbl,
            subtotal=subtotal,
            gst=gst,
            total=total,
            status='Preparing',
            tracker_step=1,
        )

        for ci in clean_items:
            m = menu_map[ci['id']]
            CustomerOrderItem.objects.create(
                order=order,
                menu_item=m,
                frankie_name=m.name,
                unit_price=m.selling_price,
                quantity=ci['qty'],
                spice_level=ci['spice_level'],
                custom_note=ci['custom_note'],
                line_total=m.selling_price * ci['qty'],
            )

        meta.next_order_number = order_num + 1
        meta.save(update_fields=['next_order_number'])

    return get_order_by_number(order_num)


class OrderCancellationError(ValueError):
    """Raised when an order cannot be cancelled cleanly (already preparing, completed, or missing)."""

    def __init__(self, message, code='cannot_cancel', status_code=400, order=None):
        super().__init__(message)
        self.code = code
        self.status_code = status_code
        self.order = order


def cancel_customer_order(order_number):
    """
    Cancel a customer order only while it has not entered kitchen preparation (tracker_step <= 1).
    Once the order is in 'Order Preparing' or later (tracker_step >= 2), raises
    OrderCancellationError(code='order_preparing', status_code=409).
    """
    pos_db = _resolve_pos_db()
    if pos_db and is_pos_sync_active():
        return _cancel_order_in_pos_db(pos_db, int(order_number))

    _ensure_standalone_seeded()
    blocked_error = None
    with transaction.atomic():
        order = (
            CustomerOrder.objects.select_for_update()
            .prefetch_related('items')
            .filter(order_number=int(order_number))
            .first()
        )
        if not order:
            raise OrderCancellationError(
                f'Order #{order_number} was not found.',
                code='not_found',
                status_code=404,
            )

        if order.status == 'Cancelled':
            blocked_error = ('already_cancelled', 400, f'Order #{order_number} is already cancelled.')
        elif order.status == 'Completed':
            blocked_error = ('order_completed', 409, 'Order is already completed')
        else:
            order.status = 'Cancelled'
            order.save(update_fields=['status'])

    if blocked_error:
        code, status_code, msg = blocked_error
        raise OrderCancellationError(
            msg,
            code=code,
            status_code=status_code,
            order=get_order_by_number(order_number),
        )

    return get_order_by_number(order_number)


def _cancel_order_in_pos_db(pos_db, order_number):
    """Cancel a newly placed POS-synced order (step <= 1) and restore deducted BOM stock."""
    blocked_error = None
    with _pos_conn(pos_db, timeout=15) as conn:
        conn.isolation_level = None
        conn.execute('BEGIN IMMEDIATE')
        try:
            ord_row = conn.execute(
                'SELECT * FROM pos_order WHERE order_number = ?',
                (int(order_number),),
            ).fetchone()
            if not ord_row:
                conn.execute('ROLLBACK')
                raise OrderCancellationError(
                    f'Order #{order_number} was not found.',
                    code='not_found',
                    status_code=404,
                )

            cur_status = ord_row['status']
            if cur_status == 'Cancelled':
                conn.execute('ROLLBACK')
                blocked_error = ('already_cancelled', 400, f'Order #{order_number} is already cancelled.')
            elif cur_status == 'Completed':
                conn.execute('ROLLBACK')
                blocked_error = ('order_completed', 409, 'Order is already completed')
            else:
                try:
                    deducted = json.loads(ord_row['deducted_payload'] or '{}')
                except (TypeError, ValueError):
                    deducted = {}

                ing_cols = {
                    row['name'] for row in conn.execute("PRAGMA table_info('pos_ingredient')").fetchall()
                }
                meta_cols = {
                    row['name'] for row in conn.execute("PRAGMA table_info('pos_stationmeta')").fetchall()
                }
                wasted_parts = []
                loss_val = 0.0
                if isinstance(deducted, dict):
                    for ing_id_str, qty_val in deducted.items():
                        try:
                            ing_id = int(ing_id_str)
                            qty_float = float(qty_val or 0.0)
                        except (TypeError, ValueError):
                            continue
                        if qty_float <= 0:
                            continue
                        sel = 'id, name, unit, cost_per_unit' if 'cost_per_unit' in ing_cols else 'id, name, unit'
                        ir = conn.execute(
                            f'SELECT {sel} FROM pos_ingredient WHERE id = ?',
                            (ing_id,),
                        ).fetchone()
                        if ir:
                            unit_cost = float(ir['cost_per_unit']) if 'cost_per_unit' in ing_cols else 0.0
                            loss_val += qty_float * unit_cost
                            wasted_parts.append(f"{_format_num(qty_float)}{ir['unit']} {ir['name']}")

                loss_val = round(loss_val, 4)
                if loss_val > 0 and 'wastage_loss' in meta_cols:
                    meta_row = conn.execute('SELECT wastage_loss FROM pos_stationmeta WHERE id = 1').fetchone()
                    if meta_row:
                        new_loss = round(float(meta_row['wastage_loss'] or 0.0) + loss_val, 4)
                        conn.execute('UPDATE pos_stationmeta SET wastage_loss = ? WHERE id = 1', (new_loss,))

                conn.execute(
                    "UPDATE pos_order SET status = 'Cancelled' WHERE id = ?",
                    (ord_row['id'],),
                )
                now_utc = datetime.utcnow().strftime('%Y-%m-%d %H:%M:%S.%f')
                if wasted_parts:
                    desc = 'Wasted ' + ', '.join(wasted_parts)
                    if loss_val > 0:
                        desc += f' • Loss ₹{round_half_up(loss_val)}'
                else:
                    desc = f'Cancelled Order #{order_number} (recorded as wastage)'
                conn.execute(
                    '''
                    INSERT INTO pos_stocklog (
                        log_type, title, description, time_label, cost_impact, order_number, customer_label, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ''',
                    (
                        'Waste',
                        f'Order #{order_number} Cancelled (Customer App Wastage)',
                        desc,
                        _now_time_label(),
                        loss_val,
                        int(order_number),
                        (ord_row['customer_note'] or 'Customer')[:200],
                        now_utc,
                    ),
                )
                conn.execute('COMMIT')
        except Exception:
            try:
                conn.execute('ROLLBACK')
            except sqlite3.Error:
                pass
            raise

    if blocked_error:
        code, status_code, msg = blocked_error
        raise OrderCancellationError(
            msg,
            code=code,
            status_code=status_code,
            order=get_order_by_number(order_number),
        )

    return get_order_by_number(order_number)


def _place_order_in_pos_db(pos_db, clean_items, cust_name, order_type, customer_phone, table_or_note, payment_method):
    """Write customer order atomically into the POS SQLite database with full BOM stock deduction."""
    today_str = timezone.localdate().isoformat()
    time_lbl = _now_time_label()
    now_utc = datetime.utcnow().strftime('%Y-%m-%d %H:%M:%S.%f')

    note_parts = [cust_name]
    if table_or_note:
        note_parts.append(table_or_note)
    if customer_phone:
        note_parts.append(customer_phone)
    combined_note = ' • '.join(note_parts)[:200]

    with _pos_conn(pos_db, timeout=15) as conn:
        conn.isolation_level = None
        conn.execute('BEGIN IMMEDIATE')
        try:
            meta_row = conn.execute('SELECT next_order_number FROM pos_stationmeta WHERE id=1').fetchone()
            max_ord = conn.execute('SELECT MAX(order_number) FROM pos_order').fetchone()[0] or 100
            order_num = max((meta_row['next_order_number'] if meta_row else 114), max_ord + 1)

            vid_list = sorted({ci['id'] for ci in clean_items})
            placeholders = ','.join('?' for _ in vid_list)
            v_rows = conn.execute(
                f'SELECT id, name, selling_price FROM pos_frankievariety WHERE id IN ({placeholders})',
                vid_list,
            ).fetchall()
            v_map = {r['id']: r for r in v_rows}

            required_by_id = {}
            ordered_ing_ids = []
            order_lines = []
            subtotal = 0

            for ci in clean_items:
                v = v_map.get(ci['id'])
                if not v:
                    raise ValueError('One of the selected Frankie varieties is unavailable.')
                line_total = int(v['selling_price']) * ci['qty']
                subtotal += line_total
                order_lines.append(
                    (
                        v,
                        ci['qty'],
                        line_total,
                        (ci.get('spice_level') or 'Medium').strip()[:30] or 'Medium',
                        (ci.get('custom_note') or '').strip()[:200],
                    )
                )

                r_rows = conn.execute(
                    'SELECT ingredient_id, quantity FROM pos_recipeitem WHERE frankie_id = ? ORDER BY display_order, id',
                    (v['id'],),
                ).fetchall()
                for rr in r_rows:
                    iid = str(rr['ingredient_id'])
                    needed = float(rr['quantity']) * ci['qty']
                    if iid not in required_by_id:
                        required_by_id[iid] = 0.0
                        ordered_ing_ids.append(rr['ingredient_id'])
                    required_by_id[iid] += needed

            ing_map = {}
            if ordered_ing_ids:
                ing_ph = ','.join('?' for _ in ordered_ing_ids)
                for ir in conn.execute(
                    f'SELECT id, name, unit, current_stock FROM pos_ingredient WHERE id IN ({ing_ph})',
                    ordered_ing_ids,
                ).fetchall():
                    ing_map[str(ir['id'])] = ir

            for iid, needed in required_by_id.items():
                ir = ing_map[iid]
                if float(ir['current_stock']) + 1e-9 < needed:
                    raise ValueError(f"Sorry, {ir['name']} is currently low in the kitchen.")

            deducted_parts = []
            for ing_id in ordered_ing_ids:
                iid = str(ing_id)
                ir = ing_map[iid]
                needed = required_by_id[iid]
                new_stock = max(0.0, round(float(ir['current_stock']) - needed, 4))
                conn.execute('UPDATE pos_ingredient SET current_stock = ? WHERE id = ?', (new_stock, ing_id))
                deducted_parts.append(f"{_format_num(needed)}{ir['unit']} {ir['name']}")

            gst = round_half_up(subtotal * 0.05)
            total = subtotal + gst

            pos_cols = {
                row['name'] for row in conn.execute("PRAGMA table_info('pos_order')").fetchall()
            }
            pos_item_cols = {
                row['name'] for row in conn.execute("PRAGMA table_info('pos_orderitem')").fetchall()
            }
            insert_cols = [
                'order_number', 'order_type', 'customer_note', 'order_date', 'time_label',
                'subtotal', 'gst', 'total', 'status', 'tracker_step',
            ]
            insert_vals = [
                order_num, order_type, combined_note, today_str, time_lbl,
                subtotal, gst, total, 'Preparing', 1,
            ]
            if 'source' in pos_cols:
                insert_cols.append('source')
                insert_vals.append('Customer App')
            if 'payment_method' in pos_cols:
                insert_cols.append('payment_method')
                insert_vals.append((payment_method or 'Cash on Delivery')[:80])
            insert_cols.extend(['deducted_payload', 'created_at'])
            insert_vals.extend([json.dumps(required_by_id), now_utc])

            col_sql = ', '.join(insert_cols)
            ph_sql = ', '.join('?' for _ in insert_cols)
            cur = conn.execute(f'INSERT INTO pos_order ({col_sql}) VALUES ({ph_sql})', tuple(insert_vals))
            order_id = cur.lastrowid

            for v, qty, line_total, spice, c_note in order_lines:
                if 'spice_level' in pos_item_cols and 'custom_note' in pos_item_cols:
                    conn.execute(
                        '''
                        INSERT INTO pos_orderitem (order_id, frankie_id, frankie_name, unit_price, quantity, line_total, spice_level, custom_note)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        ''',
                        (order_id, v['id'], v['name'], int(v['selling_price']), qty, line_total, spice, c_note),
                    )
                else:
                    conn.execute(
                        '''
                        INSERT INTO pos_orderitem (order_id, frankie_id, frankie_name, unit_price, quantity, line_total)
                        VALUES (?, ?, ?, ?, ?, ?)
                        ''',
                        (order_id, v['id'], v['name'], int(v['selling_price']), qty, line_total),
                    )

            desc = ('Deducted ' + ', '.join(deducted_parts)) if deducted_parts else 'No BOM ingredients mapped'
            conn.execute(
                '''
                INSERT INTO pos_stocklog (
                    log_type, title, description, time_label, cost_impact, order_number, customer_label, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ''',
                (
                    'Order',
                    f'Order #{order_num} Placed (Customer App)',
                    desc,
                    time_lbl,
                    0.0,
                    order_num,
                    combined_note,
                    now_utc,
                ),
            )

            if meta_row:
                conn.execute('UPDATE pos_stationmeta SET next_order_number = ? WHERE id=1', (order_num + 1,))

            conn.execute('COMMIT')
        except Exception:
            conn.execute('ROLLBACK')
            raise

    return get_order_by_number(order_num)


def submit_customer_feedback(
    rating=5,
    comment='',
    customer_name='Customer',
    customer_phone='',
    customer_email='',
    order_number=None,
    source='Customer App',
    client_feedback_id='',
):
    """Save customer feedback into synced POS SQLite when available, else StoreFeedback."""
    try:
        clean_rating = max(1, min(5, int(float(rating or 5))))
    except (TypeError, ValueError):
        clean_rating = 5
    try:
        ord_num = int(order_number or 0)
    except (TypeError, ValueError):
        ord_num = 0
    ord_num = ord_num if ord_num > 0 else None

    clean_name = str(customer_name or 'Customer').strip()[:150] or 'Customer'
    clean_phone = str(customer_phone or '').strip()[:40]
    clean_email = str(customer_email or '').strip()[:254]
    clean_comment = str(comment or '').strip()[:1000]
    clean_source = str(source or 'Customer App').strip()[:40] or 'Customer App'
    ext_ref = str(client_feedback_id or '').strip()[:120] or None
    date_lbl = timezone.localtime().strftime('%d %b %Y, %I:%M %p').lstrip('0')

    db_path = _resolve_pos_db()
    if db_path:
        try:
            with _pos_conn(db_path) as conn:
                tbl = conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name='pos_customerfeedback'"
                ).fetchone()
                if tbl:
                    now_utc = timezone.now().strftime('%Y-%m-%d %H:%M:%S')
                    if ext_ref:
                        existing = conn.execute(
                            'SELECT id FROM pos_customerfeedback WHERE external_ref=?',
                            (ext_ref,),
                        ).fetchone()
                        if existing:
                            return {
                                'id': existing['id'],
                                'rating': clean_rating,
                                'comment': clean_comment,
                                'customer_name': clean_name,
                                'date_label': date_lbl,
                                'synced': True,
                            }
                    cur = conn.execute(
                        '''
                        INSERT INTO pos_customerfeedback (
                            external_ref, customer_name, customer_phone, customer_email,
                            rating, comment, order_number, source, date_label, created_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ''',
                        (
                            ext_ref, clean_name, clean_phone, clean_email,
                            clean_rating, clean_comment, ord_num, clean_source, date_lbl, now_utc,
                        ),
                    )
                    conn.commit()
                    return {
                        'id': cur.lastrowid,
                        'rating': clean_rating,
                        'comment': clean_comment,
                        'customer_name': clean_name,
                        'date_label': date_lbl,
                        'synced': True,
                    }
        except sqlite3.Error:
            pass

    defaults = {
        'customer_name': clean_name,
        'customer_phone': clean_phone,
        'customer_email': clean_email,
        'rating': clean_rating,
        'comment': clean_comment,
        'order_number': ord_num,
        'source': clean_source,
        'date_label': date_lbl,
    }
    if ext_ref:
        fb, _ = StoreFeedback.objects.get_or_create(external_ref=ext_ref, defaults=defaults)
    else:
        fb = StoreFeedback.objects.create(**defaults)
    return {
        'id': fb.id,
        'rating': fb.rating,
        'comment': fb.comment,
        'customer_name': fb.customer_name,
        'date_label': fb.date_label,
        'synced': True,
    }
