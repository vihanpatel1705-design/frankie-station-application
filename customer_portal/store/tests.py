from contextlib import closing
import json
import sqlite3
import sys
import tempfile
import types
from pathlib import Path
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import Client, TestCase, override_settings

from .firebase_auth import FirebaseTokenError, get_firebase_setup_hint, is_firebase_web_configured, verify_firebase_token
from .models import CustomerOrder, CustomerProfile, MenuItem, round_half_up
from .seed import seed_customer_store


def _create_customer_client(uid='uid-cust-1', email='cust@frankiestation.com', full_name='Riya Sharma'):
    User = get_user_model()
    user, created = User.objects.get_or_create(
        username=f'fb_{uid}',
        defaults={
            'email': email,
            'first_name': full_name.split(' ', 1)[0],
            'last_name': full_name.split(' ', 1)[1] if ' ' in full_name else '',
            'is_active': True,
        },
    )
    if created:
        user.set_unusable_password()
        user.save()
    profile = CustomerProfile.objects.create(
        user=user,
        firebase_uid=uid,
        full_name=full_name,
        email=email,
        email_verified=True,
        is_approved=True,
    )
    client = Client()
    client.force_login(user)
    return client, profile


class CustomerPortalStandaloneTests(TestCase):
    def setUp(self):
        seed_customer_store(force=True)
        self.client, self.customer_profile = _create_customer_client()

    def test_seeded_menu_and_orders_exist(self):
        self.assertGreaterEqual(MenuItem.objects.count(), 65)
        self.assertTrue(MenuItem.objects.filter(category='Jain Frankie', name='Cheese Chilli Paneer Jain Frankie', selling_price=130).exists())
        self.assertTrue(MenuItem.objects.filter(category='Quesadillas', name='Paneer Makhani Quesadilla', selling_price=230).exists())
        self.assertTrue(MenuItem.objects.filter(category='Fries', name='Peri Peri Fries', selling_price=130).exists())
        self.assertTrue(MenuItem.objects.filter(category='Burgers', name='Double Cheese Burger', selling_price=130).exists())
        self.assertTrue(CustomerOrder.objects.filter(order_number=112, status='Completed').exists())
        self.assertTrue(CustomerOrder.objects.filter(order_number=113, status='Preparing').exists())
        ord112 = self.client.get('/api/orders/112/').json()['order']
        self.assertEqual([s['state'] for s in ord112['steps']], ['done', 'done', 'done', 'done', 'done'])

    def test_storefront_routes_render(self):
        for url in ('/', '/track/', '/track/113/', '/orders/113/track/', '/orders/', '/account/'):
            resp = self.client.get(url)
            self.assertEqual(resp.status_code, 200, f'Expected 200 for {url}')
            self.assertContains(resp, 'Frankie Station')
            self.assertContains(resp, 'TOP SELLING')
            self.assertContains(resp, 'veg-cheese-switch')
            self.assertContains(resp, 'id="btn-acc-scroll-settings"')
            self.assertContains(resp, 'id="modal-app-settings"')
            self.assertContains(resp, 'Auto-Refresh Live Tracker (Live 3s)')
            self.assertNotContains(resp, 'id="payment-picker-box"')
            self.assertNotContains(resp, 'id="btn-pay-using-selector"')
            self.assertContains(resp, 'id="btn-place-order"')
            self.assertContains(resp, 'id="view-tray"')
            self.assertContains(resp, 'placeholder="Phone Number *"')
            self.assertNotContains(resp, 'Phone (Optional)')
            self.assertContains(resp, 'id="view-payment"')
            self.assertNotContains(resp, 'id="modal-checkout-payment"')
            self.assertContains(resp, 'Cash on Delivery')
            self.assertContains(resp, 'Online Payments')
            self.assertContains(resp, 'Google Pay')
            self.assertContains(resp, 'Paytm')
            self.assertContains(resp, 'PhonePe')
            self.assertContains(resp, 'Other UPI Apps')
            self.assertNotContains(resp, 'data-online-app="razorpay"')
            self.assertContains(resp, 'data-filter="jain"')
            self.assertContains(resp, 'data-filter="quesadillas"')
            self.assertContains(resp, 'data-filter="fries"')
            self.assertContains(resp, 'data-filter="burgers"')
            self.assertContains(resp, 'data-stype="Jain Frankie"')
            self.assertContains(resp, 'id="btn-pay-choice-cards"')
            self.assertContains(resp, 'Pay with Credit or Debit Card via Razorpay')
            self.assertContains(resp, 'id="pay-step-gateway"')
            self.assertNotContains(resp, 'id="pay-step-cards"')
            self.assertNotContains(resp, 'id="btn-card-choice-credit"')
            self.assertNotContains(resp, 'id="btn-card-choice-debit"')
            self.assertNotContains(resp, 'id="pay-step-card-form"')
            self.assertNotContains(resp, 'id="card-holder-name"')
            self.assertNotContains(resp, 'id="card-number-input"')
            self.assertNotContains(resp, 'id="card-expiry-input"')
            self.assertNotContains(resp, 'Nickname for card')
            self.assertNotContains(resp, 'id="card-nickname-grid"')
            self.assertNotContains(resp, 'id="btn-pay-card-submit"')
            self.assertNotContains(resp, '<select id="cust-payment"')
            self.assertNotContains(resp, 'Counter Cash/UPI')
            self.assertNotContains(resp, 'id="row-more-settings"')
            self.assertContains(resp, 'id="row-more-your-feedback"')
            self.assertNotContains(resp, 'id="row-more-send-feedback"')
            self.assertNotContains(resp, 'id="btn-print-receipt"')
            self.assertNotContains(resp, 'id="prof-input-anniversary"')
            self.assertNotContains(resp, 'id="btn-browse-past-orders"')
            self.assertNotContains(resp, 'BROWSE PAST ORDERS')
            self.assertNotContains(resp, 'id="btn-receipt-track"')
            self.assertNotContains(resp, 'Track Order Live')
            self.assertContains(resp, 'id="btn-receipt-orders"')
            self.assertContains(resp, 'View My Orders →')
            self.assertContains(resp, 'id="fs-app-loader"')
            self.assertContains(resp, 'id="fs-top-loader"')
            self.assertContains(resp, 'id="menu-section-ender"')
            self.assertContains(resp, 'id="orders-section-ender"')
            self.assertContains(resp, 'Riya Sharma')
            self.assertContains(resp, 'Verified Member')
            self.assertNotContains(resp, 'TOP RATED')
            self.assertNotContains(resp, 'Non-Veg Menu')

    def test_api_menu_returns_standalone_items(self):
        resp = self.client.get('/api/menu/')
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertTrue(data['ok'])
        self.assertEqual(data['menu']['mode'], 'standalone')
        self.assertGreaterEqual(len(data['menu']['items']), 65)
        self.assertEqual(data['menu']['next_order_number'], 114)

    def test_place_order_computes_gst_deducts_qty_and_tracks(self):
        aloo = MenuItem.objects.get(name='Classic Veg Aloo Frankie')
        special = MenuItem.objects.get(name='Franki Station Special')
        orig_aloo_qty = aloo.available_qty
        orig_special_qty = special.available_qty

        payload = {
            'customer_name': 'Riya Sharma',
            'customer_phone': '9898989898',
            'order_type': 'Dine-In / Table',
            'table_or_note': 'Table 4',
            'payment_method': 'UPI QR Instant',
            'items': [
                {
                    'menu_item_id': aloo.id,
                    'quantity': 2,
                    'spice_level': 'Medium',
                    'custom_note': 'Extra Crisp Roti',
                },
                {
                    'menu_item_id': special.id,
                    'quantity': 1,
                    'spice_level': 'Spicy',
                    'custom_note': '',
                },
            ],
        }

        resp = self.client.post(
            '/api/orders/place/',
            data=json.dumps(payload),
            content_type='application/json',
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertTrue(data['ok'])

        order = data['order']
        expected_subtotal = (aloo.selling_price * 2) + special.selling_price
        expected_gst = round_half_up(expected_subtotal * 0.05)
        self.assertEqual(order['order_number'], 114)
        self.assertEqual(order['customer_name'], 'Riya Sharma')
        self.assertEqual(order['subtotal'], expected_subtotal)
        self.assertEqual(order['gst'], expected_gst)
        self.assertEqual(order['total'], expected_subtotal + expected_gst)
        self.assertEqual(order['tracker_step'], 1)
        self.assertEqual(len(order['steps']), 5)
        self.assertEqual(len(order['items']), 2)

        aloo.refresh_from_db()
        special.refresh_from_db()
        self.assertEqual(aloo.available_qty, orig_aloo_qty - 2)
        self.assertEqual(special.available_qty, orig_special_qty - 1)

        # Remembered in session for My Orders
        self.assertIn(114, self.client.session.get('customer_order_numbers', []))

        # Detail and lookup endpoints return the placed order
        detail_resp = self.client.get('/api/orders/114/')
        self.assertEqual(detail_resp.status_code, 200)
        self.assertEqual(detail_resp.json()['order']['customer_name'], 'Riya Sharma')

        lookup_resp = self.client.get('/api/orders/lookup/?q=Riya')
        self.assertEqual(lookup_resp.status_code, 200)
        nums = [o['order_number'] for o in lookup_resp.json()['orders']]
        self.assertIn(114, nums)

    def test_place_order_validation_rejects_bad_inputs(self):
        aloo = MenuItem.objects.get(name='Classic Veg Aloo Frankie')
        orig_qty = aloo.available_qty

        # Missing customer name
        r1 = self.client.post(
            '/api/orders/place/',
            data=json.dumps({
                'customer_name': '   ',
                'items': [{'menu_item_id': aloo.id, 'quantity': 1}],
            }),
            content_type='application/json',
        )
        self.assertEqual(r1.status_code, 400)
        self.assertFalse(r1.json()['ok'])

        # Empty cart
        r2 = self.client.post(
            '/api/orders/place/',
            data=json.dumps({'customer_name': 'Riya', 'items': []}),
            content_type='application/json',
        )
        self.assertEqual(r2.status_code, 400)

        # Excess quantity above available_qty
        r3 = self.client.post(
            '/api/orders/place/',
            data=json.dumps({
                'customer_name': 'Riya',
                'items': [{'menu_item_id': aloo.id, 'quantity': orig_qty + 10}],
            }),
            content_type='application/json',
        )
        self.assertEqual(r3.status_code, 400)
        aloo.refresh_from_db()
        self.assertEqual(aloo.available_qty, orig_qty)

    def test_unknown_order_returns_404(self):
        resp = self.client.get('/api/orders/99999/')
        self.assertEqual(resp.status_code, 404)
        self.assertFalse(resp.json()['ok'])

    def test_cancel_order_allowed_while_preparing_and_blocked_when_completed(self):
        aloo = MenuItem.objects.get(name='Classic Veg Aloo Frankie')
        orig_qty = aloo.available_qty

        place_resp = self.client.post(
            '/api/orders/place/',
            data=json.dumps({
                'customer_name': 'Riya Sharma',
                'items': [{'menu_item_id': aloo.id, 'quantity': 2}],
            }),
            content_type='application/json',
        )
        self.assertEqual(place_resp.status_code, 200)
        new_num = place_resp.json()['order']['order_number']
        aloo.refresh_from_db()
        self.assertEqual(aloo.available_qty, orig_qty - 2)

        # Cancel right after placing (tracker_step == 1) -> succeeds and leaves stock deducted as wastage
        cancel_resp = self.client.post(f'/api/orders/{new_num}/cancel/', data='{}', content_type='application/json')
        self.assertEqual(cancel_resp.status_code, 200)
        cancel_data = cancel_resp.json()
        self.assertTrue(cancel_data['ok'])
        self.assertEqual(cancel_data['order']['status'], 'Cancelled')
        aloo.refresh_from_db()
        self.assertEqual(aloo.available_qty, orig_qty - 2)

        # Cancel when order is already preparing (#113, tracker_step >= 2) -> ALSO succeeds
        prep_resp = self.client.post('/api/orders/113/cancel/', data='{}', content_type='application/json')
        self.assertEqual(prep_resp.status_code, 200)
        prep_data = prep_resp.json()
        self.assertTrue(prep_data['ok'])
        self.assertEqual(prep_data['order']['status'], 'Cancelled')
        self.assertEqual(prep_data['order']['order_number'], 113)

        # Cancel when order is already completed (#112, Step 5) -> rejected 409
        comp_resp = self.client.post('/api/orders/112/cancel/', data='{}', content_type='application/json')
        self.assertEqual(comp_resp.status_code, 409)
        comp_data = comp_resp.json()
        self.assertFalse(comp_data['ok'])
        self.assertEqual(comp_data['code'], 'order_completed')


class CustomerPortalPosSyncTests(TestCase):
    def setUp(self):
        self.client, self.customer_profile = _create_customer_client(
            uid='uid-pos-sync',
            email='sync@frankiestation.com',
            full_name='Kiran Mehta',
        )
        self.tmpdir = tempfile.TemporaryDirectory()
        self.pos_db_path = Path(self.tmpdir.name) / 'pos_test.sqlite3'
        with closing(sqlite3.connect(self.pos_db_path)) as conn:
            conn.executescript(
                '''
                CREATE TABLE pos_stationmeta (
                    id INTEGER PRIMARY KEY,
                    next_order_number INTEGER NOT NULL,
                    wastage_loss REAL NOT NULL DEFAULT 0.0
                );
                CREATE TABLE pos_ingredient (
                    id INTEGER PRIMARY KEY,
                    name TEXT NOT NULL,
                    unit TEXT NOT NULL,
                    current_stock REAL NOT NULL,
                    cost_per_unit REAL NOT NULL DEFAULT 0.0
                );
                CREATE TABLE pos_frankievariety (
                    id INTEGER PRIMARY KEY,
                    name TEXT NOT NULL,
                    category TEXT NOT NULL,
                    selling_price INTEGER NOT NULL,
                    image_url TEXT NOT NULL,
                    display_order INTEGER NOT NULL
                );
                CREATE TABLE pos_recipeitem (
                    id INTEGER PRIMARY KEY,
                    frankie_id INTEGER NOT NULL,
                    ingredient_id INTEGER NOT NULL,
                    quantity REAL NOT NULL,
                    display_order INTEGER NOT NULL
                );
                CREATE TABLE pos_order (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    order_number INTEGER NOT NULL UNIQUE,
                    order_type TEXT NOT NULL,
                    customer_note TEXT NOT NULL,
                    order_date TEXT NOT NULL,
                    time_label TEXT NOT NULL,
                    subtotal INTEGER NOT NULL,
                    gst INTEGER NOT NULL,
                    total INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    tracker_step INTEGER NOT NULL,
                    deducted_payload TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE pos_orderitem (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    order_id INTEGER NOT NULL,
                    frankie_id INTEGER NOT NULL,
                    frankie_name TEXT NOT NULL,
                    unit_price INTEGER NOT NULL,
                    quantity INTEGER NOT NULL,
                    line_total INTEGER NOT NULL
                );
                CREATE TABLE pos_stocklog (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    log_type TEXT NOT NULL,
                    title TEXT NOT NULL,
                    description TEXT NOT NULL,
                    time_label TEXT NOT NULL,
                    cost_impact REAL NOT NULL,
                    order_number INTEGER NOT NULL,
                    customer_label TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                INSERT INTO pos_stationmeta (id, next_order_number, wastage_loss) VALUES (1, 115, 100.0);
                INSERT INTO pos_ingredient (id, name, unit, current_stock, cost_per_unit) VALUES (1, 'Frankie Roti / Wrap', 'pcs', 10.0, 4.5);
                INSERT INTO pos_ingredient (id, name, unit, current_stock, cost_per_unit) VALUES (2, 'Processed Cheese (Grated)', 'ml', 100.0, 0.55);
                INSERT INTO pos_frankievariety (id, name, category, selling_price, image_url, display_order)
                    VALUES (10, 'Classic Chesse Overload Frankie', 'Paneer & Cheese', 110, '', 1);
                INSERT INTO pos_recipeitem (id, frankie_id, ingredient_id, quantity, display_order) VALUES (1, 10, 1, 1.0, 1);
                INSERT INTO pos_recipeitem (id, frankie_id, ingredient_id, quantity, display_order) VALUES (2, 10, 2, 25.0, 2);
                '''
            )
            conn.commit()

    def tearDown(self):
        self.tmpdir.cleanup()

    def test_pos_sync_menu_order_placement_and_bom_deduction(self):
        with override_settings(POS_DB_PATH=str(self.pos_db_path)):
            menu_resp = self.client.get('/api/menu/')
            self.assertEqual(menu_resp.status_code, 200)
            menu = menu_resp.json()['menu']
            self.assertEqual(menu['mode'], 'pos_synced')
            self.assertEqual(menu['next_order_number'], 115)
            # 100ml cheese / 25ml per frankie = 4 available
            self.assertEqual(menu['items'][0]['available_qty'], 4)

            place_resp = self.client.post(
                '/api/orders/place/',
                data=json.dumps({
                    'customer_name': 'Kiran Mehta',
                    'customer_phone': '9123456789',
                    'order_type': 'Takeaway / Parcel',
                    'table_or_note': 'Extra napkins',
                    'items': [{'menu_item_id': 10, 'quantity': 2}],
                }),
                content_type='application/json',
            )
            self.assertEqual(place_resp.status_code, 200)
            order = place_resp.json()['order']
            self.assertEqual(order['order_number'], 115)
            self.assertEqual(order['subtotal'], 220)
            self.assertEqual(order['gst'], 11)
            self.assertEqual(order['total'], 231)

            with closing(sqlite3.connect(self.pos_db_path)) as conn:
                roti = conn.execute('SELECT current_stock FROM pos_ingredient WHERE id=1').fetchone()[0]
                cheese = conn.execute('SELECT current_stock FROM pos_ingredient WHERE id=2').fetchone()[0]
                next_num = conn.execute('SELECT next_order_number FROM pos_stationmeta WHERE id=1').fetchone()[0]
                log_count = conn.execute('SELECT COUNT(*) FROM pos_stocklog WHERE order_number=115').fetchone()[0]
                self.assertEqual(roti, 8.0)
                self.assertEqual(cheese, 50.0)
                self.assertEqual(next_num, 116)
                self.assertEqual(log_count, 1)

            # Ordering 3 more (needs 75ml cheese, only 50ml remaining) should fail cleanly & keep stock intact
            fail_resp = self.client.post(
                '/api/orders/place/',
                data=json.dumps({
                    'customer_name': 'Kiran Mehta',
                    'items': [{'menu_item_id': 10, 'quantity': 3}],
                }),
                content_type='application/json',
            )
            self.assertEqual(fail_resp.status_code, 400)
            self.assertFalse(fail_resp.json()['ok'])
            with closing(sqlite3.connect(self.pos_db_path)) as conn:
                cheese_after = conn.execute('SELECT current_stock FROM pos_ingredient WHERE id=2').fetchone()[0]
                self.assertEqual(cheese_after, 50.0)

            # Cancel step-1 order #115 -> keeps BOM ingredients deducted and logs cost under POS Wastage & Variance Loss
            cancel_pos = self.client.post('/api/orders/115/cancel/', data='{}', content_type='application/json')
            self.assertEqual(cancel_pos.status_code, 200)
            self.assertEqual(cancel_pos.json()['order']['status'], 'Cancelled')
            with closing(sqlite3.connect(self.pos_db_path)) as conn:
                roti_after = conn.execute('SELECT current_stock FROM pos_ingredient WHERE id=1').fetchone()[0]
                cheese_after_cancel = conn.execute('SELECT current_stock FROM pos_ingredient WHERE id=2').fetchone()[0]
                wastage_after = conn.execute('SELECT wastage_loss FROM pos_stationmeta WHERE id=1').fetchone()[0]
                waste_log = conn.execute("SELECT cost_impact FROM pos_stocklog WHERE order_number=115 AND log_type='Waste'").fetchone()
                self.assertEqual(roti_after, 8.0)
                self.assertEqual(cheese_after_cancel, 50.0)
                self.assertAlmostEqual(wastage_after, 136.5, places=2)
                self.assertIsNotNone(waste_log)
                self.assertAlmostEqual(waste_log[0], 36.5, places=2)

            # Place order #116, advance to Step 3 in POS DB, then cancel -> ALSO succeeds and adds wastage loss
            place_116 = self.client.post(
                '/api/orders/place/',
                data=json.dumps({
                    'customer_name': 'Kiran Mehta',
                    'order_type': 'Takeaway / Parcel',
                    'items': [{'menu_item_id': 10, 'quantity': 1}],
                }),
                content_type='application/json',
            )
            self.assertEqual(place_116.status_code, 200)
            with closing(sqlite3.connect(self.pos_db_path)) as conn:
                conn.execute('UPDATE pos_order SET tracker_step = 3 WHERE order_number = 116')
                conn.commit()
            cancel_116 = self.client.post('/api/orders/116/cancel/', data='{}', content_type='application/json')
            self.assertEqual(cancel_116.status_code, 200)
            self.assertEqual(cancel_116.json()['order']['status'], 'Cancelled')
            with closing(sqlite3.connect(self.pos_db_path)) as conn:
                wastage_116 = conn.execute('SELECT wastage_loss FROM pos_stationmeta WHERE id=1').fetchone()[0]
                waste_log_116 = conn.execute("SELECT cost_impact FROM pos_stocklog WHERE order_number=116 AND log_type='Waste'").fetchone()
                self.assertAlmostEqual(wastage_116, 154.75, places=2)
                self.assertIsNotNone(waste_log_116)
                self.assertAlmostEqual(waste_log_116[0], 18.25, places=2)


class FirebaseAuthCustomerTests(TestCase):
    def setUp(self):
        seed_customer_store(force=True)
        self.anon = Client()

    def test_unauthenticated_pages_redirect_and_apis_return_401(self):
        self.assertEqual(self.anon.get('/login/').status_code, 200)
        self.assertEqual(self.anon.get('/signup/').status_code, 200)

        resp_home = self.anon.get('/')
        self.assertEqual(resp_home.status_code, 302)
        self.assertEqual(resp_home['Location'], '/login/')

        for page_url in ('/track/', '/track/113/', '/orders/', '/account/'):
            res = self.anon.get(page_url)
            self.assertEqual(res.status_code, 302)
            self.assertIn('/login/?next=', res['Location'])

        api_endpoints = [
            ('get', '/api/menu/', None),
            ('get', '/api/orders/lookup/?q=113', None),
            ('get', '/api/orders/113/', None),
            ('post', '/api/orders/place/', {'items': []}),
            ('post', '/api/orders/113/cancel/', {}),
        ]
        for method, url, body in api_endpoints:
            res = (
                self.anon.get(url)
                if method == 'get'
                else self.anon.post(url, data=json.dumps(body or {}), content_type='application/json')
            )
            self.assertEqual(res.status_code, 401, f'Expected 401 for {url}, got {res.status_code}')
            self.assertFalse(res.json()['ok'])

    @patch('store.views.verify_firebase_token')
    def test_revoked_or_invalid_token_returns_401(self, mock_verify):
        mock_verify.side_effect = FirebaseTokenError('Your session has been revoked.', code='token_revoked')
        res = self.anon.post(
            '/api/auth/session/',
            data=json.dumps({'id_token': 'bad-token'}),
            content_type='application/json',
        )
        self.assertEqual(res.status_code, 401)
        self.assertEqual(res.json()['code'], 'token_revoked')
        self.assertFalse(CustomerProfile.objects.exists())

    @patch('store.views.verify_firebase_token')
    def test_google_verified_login_succeeds_immediately_and_ignores_client_claims(self, mock_verify):
        # 1. Google / verified email signs in immediately with NO admin approval wait
        mock_verify.return_value = {
            'uid': 'uid-google-1',
            'email': 'vihan.patel@gmail.com',
            'email_verified': True,
            'name': 'Vihan Patel',
        }
        res = self.anon.post(
            '/api/auth/session/',
            data=json.dumps({
                'id_token': 'tok-google',
                'uid': 'spoof-uid',
                'email': 'spoof@evil.com',
            }),
            content_type='application/json',
        )
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()['ok'])
        self.assertEqual(res.json()['user']['name'], 'Vihan Patel')

        profile = CustomerProfile.objects.get(firebase_uid='uid-google-1')
        self.assertEqual(profile.email, 'vihan.patel@gmail.com')
        self.assertTrue(profile.is_approved)
        self.assertTrue(profile.user.is_active)
        self.assertEqual(self.anon.get('/').status_code, 200)

        # Logout revokes Django session cleanly
        logout_res = self.anon.post('/api/auth/logout/', data='{}', content_type='application/json')
        self.assertEqual(logout_res.status_code, 200)
        self.assertEqual(self.anon.get('/api/menu/').status_code, 401)

    @patch('store.views.verify_firebase_token')
    def test_email_verification_and_optional_admin_suspension(self, mock_verify):
        # 1. Unverified email -> rejects 403 email_not_verified
        mock_verify.return_value = {
            'uid': 'uid-cust-new',
            'email': 'newcust@frankiestation.com',
            'email_verified': False,
            'name': 'Aarav Patel',
        }
        res = self.anon.post(
            '/api/auth/session/',
            data=json.dumps({'id_token': 'tok-unverified'}),
            content_type='application/json',
        )
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.json()['code'], 'email_not_verified')

        profile = CustomerProfile.objects.get(firebase_uid='uid-cust-new')
        self.assertTrue(profile.is_approved)
        self.assertFalse(profile.user.is_active)

        # 2. Email verified -> logs in immediately without waiting for Admin approval
        mock_verify.return_value = {
            'uid': 'uid-cust-new',
            'email': 'newcust@frankiestation.com',
            'email_verified': True,
            'name': 'Aarav Patel',
        }
        res2 = self.anon.post(
            '/api/auth/session/',
            data=json.dumps({'id_token': 'tok-verified'}),
            content_type='application/json',
        )
        self.assertEqual(res2.status_code, 200)
        self.assertTrue(res2.json()['ok'])
        profile.refresh_from_db()
        self.assertTrue(profile.email_verified)
        self.assertTrue(profile.user.is_active)

        # 3. If an Admin explicitly disables a customer account, session is blocked
        profile.is_approved = False
        profile.save()
        res3 = self.anon.post(
            '/api/auth/session/',
            data=json.dumps({'id_token': 'tok-disabled'}),
            content_type='application/json',
        )
        self.assertEqual(res3.status_code, 403)
        self.assertEqual(res3.json()['code'], 'account_disabled')

    def test_create_firebase_admin_command(self):
        call_command('create_firebase_admin', 'uid-cust-admin', 'owner@frankiestation.com', '--name=Store Owner')
        profile = CustomerProfile.objects.get(firebase_uid='uid-cust-admin')
        self.assertTrue(profile.is_approved)
        self.assertTrue(profile.email_verified)
        self.assertTrue(profile.user.is_active)
        self.assertTrue(profile.user.is_staff)
        self.assertTrue(profile.user.is_superuser)

    def test_verify_firebase_token_enforces_revocation_check(self):
        with override_settings(
            FIREBASE_WEB_CONFIG={
                'apiKey': 'your-firebase-web-api-key',
                'authDomain': 'your-project-id.firebaseapp.com',
                'projectId': 'your-project-id',
                'appId': '1:123456789012:web:abcdef1234567890',
            }
        ):
            self.assertFalse(is_firebase_web_configured())
            self.assertTrue(len(get_firebase_setup_hint()) > 0)

        with override_settings(
            FIREBASE_WEB_CONFIG={
                'apiKey': 'AIzaSyRealDemoKey123',
                'authDomain': 'frankie-station-dc4a1.firebaseapp.com',
                'projectId': 'frankie-station-dc4a1',
                'appId': '1:52486587085:web:40f9a3942bdd4ff9629f84',
            }
        ):
            self.assertTrue(is_firebase_web_configured())
            self.assertEqual(get_firebase_setup_hint(), '')

        class FakeRevokedError(Exception):
            pass

        class FakeExpiredError(Exception):
            pass

        class FakeDisabledError(Exception):
            pass

        class FakeInvalidError(Exception):
            pass

        calls = []

        def fake_verify_id_token(token, app=None, check_revoked=False, clock_skew_seconds=0):
            calls.append((token, check_revoked, clock_skew_seconds))
            if token == 'revoked-token':
                raise FakeRevokedError('revoked')
            return {'uid': 'uid-verified', 'email': 'a@b.com', 'email_verified': True}

        fake_auth_mod = types.SimpleNamespace(
            verify_id_token=fake_verify_id_token,
            RevokedIdTokenError=FakeRevokedError,
            ExpiredIdTokenError=FakeExpiredError,
            UserDisabledError=FakeDisabledError,
            InvalidIdTokenError=FakeInvalidError,
        )
        fake_fb_mod = types.SimpleNamespace(auth=fake_auth_mod)

        with patch('store.firebase_auth._get_firebase_app', return_value=object()), patch.dict(
            sys.modules, {'firebase_admin': fake_fb_mod, 'firebase_admin.auth': fake_auth_mod}
        ):
            decoded = verify_firebase_token('valid-token')
            self.assertEqual(decoded['uid'], 'uid-verified')
            self.assertEqual(calls[-1], ('valid-token', True, 60))

            with self.assertRaises(FirebaseTokenError) as ctx:
                verify_firebase_token('revoked-token')
            self.assertEqual(ctx.exception.code, 'token_revoked')
            self.assertEqual(calls[-1], ('revoked-token', True, 60))


class PosSqliteSourceColumnSyncTests(TestCase):
    def test_customer_order_sets_source_customer_app_in_migrated_pos_db(self):
        seed_customer_store(force=True)
        client, _ = _create_customer_client(uid='uid-pos-sync', email='sync@example.com', full_name='Meera Shah')

        with tempfile.TemporaryDirectory() as tmpdir:
            pos_db = Path(tmpdir) / 'pos.sqlite3'
            with closing(sqlite3.connect(pos_db)) as conn:
                conn.executescript('''
                    CREATE TABLE pos_ingredient (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        name TEXT, category TEXT, unit TEXT,
                        current_stock REAL, target_stock REAL, min_alert REAL,
                        cost_per_unit REAL, supplier TEXT, display_order INTEGER
                    );
                    CREATE TABLE pos_frankievariety (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        name TEXT, category TEXT, selling_price INTEGER,
                        image_url TEXT, display_order INTEGER
                    );
                    CREATE TABLE pos_recipeitem (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        frankie_id INTEGER, ingredient_id INTEGER,
                        quantity REAL, display_order INTEGER
                    );
                    CREATE TABLE pos_stationmeta (
                        id INTEGER PRIMARY KEY,
                        next_order_number INTEGER
                    );
                    CREATE TABLE pos_order (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        order_number INTEGER UNIQUE,
                        order_type TEXT,
                        customer_note TEXT,
                        order_date TEXT,
                        time_label TEXT,
                        subtotal INTEGER,
                        gst INTEGER,
                        total INTEGER,
                        status TEXT,
                        tracker_step INTEGER,
                        source TEXT,
                        external_ref TEXT UNIQUE,
                        deducted_payload TEXT,
                        created_at TEXT
                    );
                    CREATE TABLE pos_orderitem (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        order_id INTEGER, frankie_id INTEGER, frankie_name TEXT,
                        unit_price INTEGER, quantity INTEGER, line_total INTEGER
                    );
                    CREATE TABLE pos_stocklog (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        log_type TEXT, title TEXT, description TEXT,
                        time_label TEXT, cost_impact REAL,
                        order_number INTEGER, customer_label TEXT, created_at TEXT
                    );
                    INSERT INTO pos_stationmeta (id, next_order_number) VALUES (1, 120);
                    INSERT INTO pos_ingredient (id, name, category, unit, current_stock, target_stock, min_alert, cost_per_unit, supplier, display_order)
                        VALUES (1, 'Frankie Roti / Wrap', 'Roti', 'pcs', 50, 100, 10, 4.5, 'Bakery', 1);
                    INSERT INTO pos_frankievariety (id, name, category, selling_price, image_url, display_order)
                        VALUES (1, 'Classic Veg Aloo Frankie', 'Veg', 75, '', 1);
                    INSERT INTO pos_recipeitem (id, frankie_id, ingredient_id, quantity, display_order)
                        VALUES (1, 1, 1, 1.0, 1);
                ''')
                conn.commit()

            with override_settings(POS_DB_PATH=str(pos_db)):
                menu_res = client.get('/api/menu/')
                self.assertEqual(menu_res.status_code, 200)
                self.assertEqual(menu_res.json()['menu']['mode'], 'pos_synced')
                self.assertEqual(menu_res.json()['menu']['items'][0]['selling_price'], 75)

                place_res = client.post(
                    '/api/orders/place/',
                    data=json.dumps({
                        'customer_name': 'Meera Shah',
                        'order_type': 'Takeaway / Parcel',
                        'items': [{'menu_item_id': 1, 'quantity': 2}],
                    }),
                    content_type='application/json',
                )
                self.assertEqual(place_res.status_code, 200)
                self.assertEqual(place_res.json()['order']['order_number'], 120)

                with closing(sqlite3.connect(pos_db)) as conn:
                    conn.row_factory = sqlite3.Row
                    row = conn.execute('SELECT status, source, total FROM pos_order WHERE order_number=120').fetchone()
                    self.assertEqual(row['status'], 'Preparing')
                    self.assertEqual(row['source'], 'Customer App')
                    self.assertEqual(row['total'], 158)

    def test_api_orders_lookup_isolates_different_users(self):
        seed_customer_store(force=True)
        client1, _ = _create_customer_client(uid='uid-iso-1', email='user1@example.com', full_name='User One')
        client2, _ = _create_customer_client(uid='uid-iso-2', email='user2@example.com', full_name='User Two')
        aloo = MenuItem.objects.get(name='Classic Veg Aloo Frankie')

        place_res = client1.post(
            '/api/orders/place/',
            data=json.dumps({
                'customer_name': 'User One',
                'order_type': 'Takeaway / Parcel',
                'items': [{'menu_item_id': aloo.id, 'quantity': 1}],
            }),
            content_type='application/json',
        )
        self.assertEqual(place_res.status_code, 200)
        self.assertEqual(len(client1.get('/api/orders/lookup/').json()['orders']), 1)

        # Second logged-in customer with no orders of their own sees zero recent orders
        res2 = client2.get('/api/orders/lookup/')
        self.assertEqual(res2.status_code, 200)
        self.assertEqual(res2.json()['orders'], [])

    def test_place_order_preserves_customizations(self):
        seed_customer_store(force=True)
        client, _ = _create_customer_client(
            uid='uid-cust-custom-test',
            email='riya.custom@example.com',
            full_name='Riya Patel',
        )
        aloo = MenuItem.objects.get(name='Classic Veg Aloo Frankie')

        with override_settings(POS_DB_PATH=''):
            res = client.post(
                '/api/orders/place/',
                data=json.dumps({
                    'customer_name': 'Riya Patel',
                    'order_type': 'Takeaway / Parcel',
                    'payment_method': 'UPI (GPay)',
                    'items': [
                        {
                            'menu_item_id': aloo.id,
                            'quantity': 1,
                            'spice_level': 'Extra Spicy',
                            'custom_note': 'No Onion, Cut into 2',
                        }
                    ],
                }),
                content_type='application/json',
            )

        self.assertEqual(res.status_code, 200)
        order = res.json()['order']
        self.assertEqual(order['items'][0]['spice_level'], 'Extra Spicy')
        self.assertEqual(order['items'][0]['custom_note'], 'No Onion, Cut into 2')
        self.assertEqual(order['payment_method'], 'UPI (GPay)')
        self.assertIn('Extra Spicy • No Onion, Cut into 2', order['customizations_summary'])

    def test_deep_link_track_route_includes_live_tracker_loader(self):
        seed_customer_store(force=True)
        client, _ = _create_customer_client(
            uid='uid-cust-loader',
            email='loader@example.com',
            full_name='Asha Mehta',
        )
        res = client.get('/orders/130/track/')
        self.assertEqual(res.status_code, 200)
        html = res.content.decode('utf-8')
        self.assertIn('id="fs-app-loader"', html)
        self.assertIn('id="fs-loader-badge"', html)
        self.assertIn('Opening Live Tracker for Order #', html)

    def test_customer_feedback_submission_persists_in_store_and_bridge_has_route(self):
        from store.models import StoreFeedback

        seed_customer_store(force=True)
        client, _ = _create_customer_client(
            uid='uid-cust-feedback',
            email='fb@example.com',
            full_name='Devanshi Shah',
        )
        with override_settings(POS_DB_PATH=''):
            res = client.post(
                '/api/feedback/',
                data=json.dumps({
                    'client_feedback_id': 'fb_store_1',
                    'rating': 5,
                    'comment': 'Crisp roti and loaded cheese!',
                    'customer_name': 'Devanshi Shah',
                    'customer_phone': '9988776655',
                    'order_number': 142,
                    'source': 'Customer Web App',
                }),
                content_type='application/json',
            )
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body['ok'])
        self.assertEqual(StoreFeedback.objects.filter(external_ref='fb_store_1').count(), 1)
        saved = StoreFeedback.objects.get(external_ref='fb_store_1')
        self.assertEqual(saved.rating, 5)
        self.assertEqual(saved.order_number, 142)

        from pathlib import Path
        bridge_path = Path(__file__).resolve().parent.parent / 'netlify' / 'cloud_bridge.js'
        bridge_src = bridge_path.read_text(encoding='utf-8')
        self.assertIn('/api/feedback/', bridge_src)
        self.assertIn('/customer_feedback?documentId=', bridge_src)

    def test_laptop_online_payments_and_upi_app_qr_popup_preserve_mobile(self):
        from pathlib import Path

        seed_customer_store(force=True)
        client, _ = _create_customer_client(
            uid='uid-cust-laptop-qr',
            email='laptopqr@example.com',
            full_name='Karan Shah',
        )
        res = client.get('/')
        self.assertEqual(res.status_code, 200)
        html = res.content.decode('utf-8')
        self.assertIn('upi_qr.js', html)
        self.assertIn('id="pay-laptop-qr-wrap"', html)
        self.assertIn('id="pay-laptop-qr-svg"', html)
        self.assertIn('id="btn-pay-laptop-qr-confirm"', html)
        self.assertIn('id="modal-cust-upi-qr"', html)
        self.assertIn('id="cust-qr-modal-svg"', html)
        self.assertIn('id="btn-cust-qr-confirm"', html)

        js_src = (Path(__file__).resolve().parent / 'static' / 'store' / 'js' / 'customer.js').read_text(encoding='utf-8')
        self.assertIn('function isMobileOrNativeAppDevice()', js_src)
        self.assertIn('function renderLaptopOnlineQr()', js_src)
        self.assertIn('function openCustQrPopupModal(appKey)', js_src)
        self.assertIn('openCustQrPopupModal(appKey)', js_src)
        self.assertIn('FrankieAndroidBridge.launchUpiPayment', js_src)

        bridge_js = (Path(__file__).resolve().parent.parent / 'netlify' / 'cloud_bridge.js').read_text(encoding='utf-8')
        self.assertIn('Paneer Makhani Quesadilla', bridge_js)
        self.assertIn('Peri Peri Fries', bridge_js)
        self.assertIn('Double Cheese Burger', bridge_js)
        self.assertIn('Cheese Chilli Paneer Jain Frankie', bridge_js)
        self.assertIn("'_menu_v2'", bridge_js)

        # Official Frankie Station chef logo wired across templates & customer receipt modal
        tmpl_dir = Path(__file__).resolve().parent / 'templates' / 'store'
        for tpl_name in ('index.html', 'login.html', 'signup.html'):
            self.assertIn('frankie-logo', (tmpl_dir / tpl_name).read_text(encoding='utf-8'))
        self.assertIn('receipt-logo-img', js_src)
