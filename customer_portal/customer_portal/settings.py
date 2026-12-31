"""Django settings for Frankie Station Customer Portal."""

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent


def _load_env_file(env_path):
    if not env_path.is_file():
        return False
    try:
        from dotenv import load_dotenv

        load_dotenv(env_path)
        return True
    except ImportError:
        for _raw in env_path.read_text(encoding='utf-8-sig').splitlines():
            _line = _raw.strip()
            if not _line or _line.startswith('#') or '=' not in _line:
                continue
            _k, _v = _line.split('=', 1)
            _k = _k.strip()
            _v = _v.strip().strip('"').strip("'")
            if _k and _k not in os.environ:
                os.environ[_k] = _v
        return True


ENV_FILE_FOUND = _load_env_file(BASE_DIR / '.env') or _load_env_file(BASE_DIR.parent / '.env')


def _env_bool(name, default=False):
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in ('1', 'true', 'yes', 'on')


DEBUG = _env_bool('DJANGO_DEBUG', default=True)

SECRET_KEY = os.environ.get('DJANGO_SECRET_KEY') or (
    'django-insecure-frankie-station-customer-local-secret-key' if DEBUG else ''
)
if not SECRET_KEY:
    raise RuntimeError('DJANGO_SECRET_KEY must be set when DJANGO_DEBUG=False.')

ALLOWED_HOSTS = [
    h.strip()
    for h in os.environ.get('DJANGO_ALLOWED_HOSTS', '*').split(',')
    if h.strip()
]

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    'store',
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'customer_portal.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'customer_portal.wsgi.application'

DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.sqlite3',
        'NAME': BASE_DIR / 'db.sqlite3',
    }
}

AUTH_PASSWORD_VALIDATORS = []

LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'Asia/Kolkata'
USE_I18N = True
USE_TZ = True

STATIC_URL = '/static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'

MEDIA_URL = '/media/'
MEDIA_ROOT = BASE_DIR / 'media'

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# Authentication & Security
LOGIN_URL = '/login/'
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = 'Lax'
SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SAMESITE = 'Lax'
CSRF_COOKIE_SECURE = not DEBUG
# Required so Firebase Google signInWithPopup can communicate with the opener window
SECURE_CROSS_ORIGIN_OPENER_POLICY = 'same-origin-allow-popups'

# Firebase configuration (loaded strictly from environment variables / .env)
FIREBASE_WEB_CONFIG = {
    'apiKey': os.environ.get('FIREBASE_API_KEY', '').strip(),
    'authDomain': os.environ.get('FIREBASE_AUTH_DOMAIN', '').strip(),
    'projectId': os.environ.get('FIREBASE_PROJECT_ID', '').strip(),
    'storageBucket': os.environ.get('FIREBASE_STORAGE_BUCKET', '').strip(),
    'messagingSenderId': os.environ.get('FIREBASE_MESSAGING_SENDER_ID', '').strip(),
    'appId': os.environ.get('FIREBASE_APP_ID', '').strip(),
}

FIREBASE_SERVICE_ACCOUNT_PATH = os.environ.get('FIREBASE_SERVICE_ACCOUNT_PATH', '').strip()

# Optional path to Frankie Station POS SQLite DB (e.g. ../frankie_station_project/db.sqlite3)
# When set and present, customer orders sync directly with the POS Kitchen Queue & live stock!
POS_DB_PATH = os.environ.get('POS_DB_PATH', '').strip()

# Public Shop Payment Configuration (non-secret client config only)
PAYMENT_CONFIG = {
    'shopUpiId': os.environ.get('SHOP_UPI_ID', '').strip(),
    'shopUpiName': os.environ.get('SHOP_UPI_NAME', 'Frankie Station').strip() or 'Frankie Station',
    'razorpayKeyId': os.environ.get('RAZORPAY_KEY_ID', '').strip(),
}
