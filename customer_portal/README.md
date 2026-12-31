# Frankie Station — Customer Ordering Portal

A customer-facing Django storefront, live order tracker, and Firebase-authenticated portal for **Frankie Station (100% Pure Veg)**, built with Python, Django, SQLite, Firebase Authentication + `firebase-admin`, vanilla JavaScript, and custom CSS.

## Key Features

- **Firebase Authentication (`/login/`, `/signup/`)**:
  - Email/Password sign-up & sign-in, password reset ("Forgot password?"), show/hide password toggle, and instant **Continue with Google** via Firebase JS Modular SDK (`v11.0.2`).
  - Server-side ID token verification via `firebase-admin` with revocation checking (`check_revoked=True`).
  - All pages (`/`, `/track/`, `/orders/`, `/account/`) require authentication; unauthenticated `/api/` endpoints return `401 JSON`.
  - Customer accounts signed in via **Continue with Google** (or verified email) enter immediately with **zero Admin approval wait**; Admins can still suspend any account in Django Admin under **Customer Profiles**.
- **Customer Menu Storefront (`/`)**:
  - Switchable `VEG` / `CHEESE` toggle (100% Pure Veg), `TOP SELLING` / `FOOD IN 10 MINS` spotlight, live search across Frankie types, interactive Customize modal, `Your Profile` screen, `Appearance` (Warm Beige / Light / Dark / Device), `App Settings`, `More`, and `Live Location`.
- **5-Step Live Order Tracker (`/track/` & `/track/<order_number>/`)** & **My Orders History (`/orders/`)** with GST receipts and Reorder.
- **Standalone Mode or Live POS Sync (`POS_DB_PATH`)**:
  - Works independently with its own `db.sqlite3`, or set `POS_DB_PATH=../frankie_station_project/db.sqlite3` in `.env` so orders flow straight into the Staff POS Queue and deduct BOM stock atomically.

---

## Firebase Console Setup

1. Open [Firebase Console](https://console.firebase.google.com/) and select your project (or create a Web App under **Project settings → Your apps**).
2. Copy the Firebase Web App config values (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`).
3. Enable sign-in methods under **Authentication → Sign-in method**:
   - **Email/Password**
   - **Google**
4. Under **Authentication → Settings → Authorized domains**, ensure `127.0.0.1` and `localhost` are listed.
5. Under **Project settings → Service accounts → Generate new private key**, download the Admin SDK JSON file and save it at `secrets/firebase-service-account.json` (never commit this file).

---

## Local Setup & Creating Your First Admin

Run from `frankie_station_customer`:

```bash
copy .env.example .env
pip install -r requirements.txt
python manage.py migrate
python manage.py seed_customer
```

Fill in your `.env` values (never commit `.env` or `secrets/`), then create your Django superuser / Firebase Admin:

```bash
# Option A: Classic Django Admin superuser (for approving users & managing menu items at /admin/)
python manage.py createsuperuser

# Option B: Link your Firebase Auth UID directly as an approved superuser Admin
python manage.py create_firebase_admin <FIREBASE_UID> <VERIFIED_EMAIL> --name="Store Owner"

# Start the server
python manage.py runserver 127.0.0.1:8001
```

Then open **http://127.0.0.1:8001/login/** (or **http://127.0.0.1:8001/admin/** to approve customer accounts and add MenuItems).

---

## Running Tests

```bash
python manage.py test -v 2
```
