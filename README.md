# Frankie Station — Customer Application (Web Portal & Android App)

Official source repository for the **Frankie Station Customer Ordering Application**, including both the **Android Phone App** and the **Django + Firebase/Netlify Customer Web Portal**.

> Looking for the POS & Kitchen Manager Website repository? See [vihanpatel1705-design/frankie-station](https://github.com/vihanpatel1705-design/frankie-station).

---

## Repository Structure

- **`android_app/`** — Native Android application (`com.frankiestation.customer`) wrapping the live Customer Ordering UI with native Google Sign-In (`androidx.credentials` + loopback auth fallback), UPI payment app intents (GPay, PhonePe, Paytm, BHIM), deep-link order tracking (`frankiestation://track`, `https://frankie-station-dc4a1.web.app/orders/...`), offline fallback API bridge, and custom app icons.
- **`customer_portal/`** — Django Customer Ordering Portal + Firebase/Netlify static site builder (`netlify_build.py`) sharing menu, live stock, customer customizations, order cancellation before cooking starts, feedback, and order tracking.

---

## Running `customer_portal/` Locally

1. Navigate to `customer_portal/` and create a virtual environment / install dependencies:
   ```bash
   cd customer_portal
   pip install -r requirements.txt
   ```
2. Copy `.env.example` to `.env` and fill in your Firebase Web config, `FIREBASE_SERVICE_ACCOUNT_PATH`, optional `POS_DB_PATH`, and `SHOP_UPI_ID`.
3. Run migrations, tests, and the development server:
   ```bash
   python manage.py migrate
   python manage.py test
   python manage.py runserver
   ```
4. To build the static Firebase/Netlify web bundle (`netlify_site/`):
   ```bash
   python netlify_build.py
   ```

---

## Building `android_app/` (Android Studio / Gradle)

1. Open `android_app/` in Android Studio (or configure `android_app/local.properties` with your local `sdk.dir=...`).
2. Provide your signing keystore at `android_app/debug_release.jks` (keystores, `local.properties`, `.gradle/`, and `build/` are intentionally excluded from Git).
3. Build the release/debug APK using Gradle or Android Studio (`compileSdk = 36`, `minSdk = 24`, `targetSdk = 35`).

---

## Security Notes

- Local environment files (`.env`), Firebase Admin service account JSON files (`secrets/`), local SQLite databases (`db.sqlite3`), Android keystores (`*.jks`, `*.keystore`), and `local.properties` are excluded from version control.
