"""Server-side Firebase ID token verification using the firebase-admin SDK."""

import logging
from pathlib import Path

from django.conf import settings

logger = logging.getLogger(__name__)


class FirebaseConfigError(Exception):
    """Raised when Firebase Admin SDK credentials are missing or misconfigured."""


class FirebaseTokenError(Exception):
    """Raised when a Firebase ID token is invalid, expired, or revoked."""

    def __init__(self, message, code='invalid_token'):
        super().__init__(message)
        self.code = code


_PLACEHOLDER_PREFIXES = ('your-', '123456789012')


def _is_placeholder(value):
    val = (value or '').strip().lower()
    if not val:
        return True
    return any(val.startswith(p) for p in _PLACEHOLDER_PREFIXES) or 'abcdef1234567890' in val


def is_firebase_web_configured():
    """Return True if the essential Firebase Web SDK env vars are populated with real values."""
    cfg = getattr(settings, 'FIREBASE_WEB_CONFIG', {}) or {}
    required = ('apiKey', 'authDomain', 'projectId', 'appId')
    return all(not _is_placeholder(cfg.get(k)) for k in required)


def get_firebase_setup_hint():
    """Return a safe setup hint when Firebase Web SDK config is incomplete."""
    if is_firebase_web_configured():
        return ''
    if not getattr(settings, 'DEBUG', False):
        return 'Firebase authentication is not configured on the server.'
    env_found = getattr(settings, 'ENV_FILE_FOUND', False)
    if not env_found:
        return (
            'No .env file found next to manage.py. Copy .env.example to .env, '
            'paste your Firebase Web App config & service account path, then restart runserver.'
        )
    cfg = getattr(settings, 'FIREBASE_WEB_CONFIG', {}) or {}
    env_names = {
        'apiKey': 'FIREBASE_API_KEY',
        'authDomain': 'FIREBASE_AUTH_DOMAIN',
        'projectId': 'FIREBASE_PROJECT_ID',
        'appId': 'FIREBASE_APP_ID',
    }
    missing = [env_names[k] for k in ('apiKey', 'authDomain', 'projectId', 'appId') if _is_placeholder(cfg.get(k))]
    return (
        'Update placeholder/missing values in .env (' + ', '.join(missing) + '), '
        'then restart python manage.py runserver.'
    )


def _resolve_service_account_path():
    raw = (getattr(settings, 'FIREBASE_SERVICE_ACCOUNT_PATH', '') or '').strip()
    if not raw:
        raise FirebaseConfigError(
            'FIREBASE_SERVICE_ACCOUNT_PATH is not configured in .env.'
        )
    path = Path(raw)
    if not path.is_absolute():
        path = Path(settings.BASE_DIR) / path
    if not path.is_file():
        raise FirebaseConfigError(
            f'Firebase service account file not found at: {path}'
        )
    return path


def _get_firebase_app():
    """Lazily initialize and return the default firebase_admin App."""
    try:
        import firebase_admin
        from firebase_admin import credentials
    except ImportError as exc:
        raise FirebaseConfigError(
            'firebase-admin is not installed. Run: pip install -r requirements.txt'
        ) from exc

    if firebase_admin._apps:
        return firebase_admin.get_app()

    sa_path = _resolve_service_account_path()
    try:
        cred = credentials.Certificate(str(sa_path))
        return firebase_admin.initialize_app(cred)
    except Exception as exc:
        raise FirebaseConfigError(
            'Could not initialize Firebase Admin SDK. Check your service account JSON file.'
        ) from exc


def verify_firebase_token(id_token):
    """
    Verify a Firebase ID token on the server with revocation checking enabled.

    Returns the decoded token claims dict from Firebase (never client-supplied data).
    Raises FirebaseConfigError or FirebaseTokenError on failure.
    """
    if not id_token or not isinstance(id_token, str):
        raise FirebaseTokenError('Missing authentication token.', code='missing_token')

    app = _get_firebase_app()
    from firebase_admin import auth as fb_auth

    try:
        decoded = fb_auth.verify_id_token(
            id_token,
            app=app,
            check_revoked=True,
            clock_skew_seconds=60,
        )
    except fb_auth.RevokedIdTokenError as exc:
        raise FirebaseTokenError(
            'Your session has been revoked. Please sign in again.',
            code='token_revoked',
        ) from exc
    except fb_auth.ExpiredIdTokenError as exc:
        raise FirebaseTokenError(
            'Your sign-in token expired. Please try signing in again.',
            code='token_expired',
        ) from exc
    except fb_auth.UserDisabledError as exc:
        raise FirebaseTokenError(
            'This account has been disabled in Firebase.',
            code='user_disabled',
        ) from exc
    except fb_auth.InvalidIdTokenError as exc:
        detail = str(exc)
        logger.warning('Firebase InvalidIdTokenError: %s', detail)
        msg = 'Invalid authentication token. Please sign in again.'
        if getattr(settings, 'DEBUG', False):
            low = detail.lower()
            if 'too early' in low:
                msg = 'Device clock is behind server time ("Token used too early"). Sync Windows date/time or try again.'
            elif 'aud' in low or 'project' in low:
                msg = f'Firebase project mismatch between .env and service account JSON: {detail}'
        raise FirebaseTokenError(msg, code='invalid_token') from exc
    except Exception as exc:
        logger.warning('Firebase token verification error (%s): %s', type(exc).__name__, exc)
        raise FirebaseTokenError(
            'Could not verify authentication token. Please try again.',
            code='verification_failed',
        ) from exc

    if not decoded.get('uid'):
        raise FirebaseTokenError('Verified token is missing user ID.', code='invalid_token')

    return decoded
