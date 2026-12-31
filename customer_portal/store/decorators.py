"""Authentication and customer access-control decorators for Frankie Station Customer."""

from functools import wraps
from urllib.parse import urlencode

from django.contrib.auth import logout
from django.http import JsonResponse
from django.shortcuts import redirect

from .models import CustomerProfile


def get_customer_profile(user):
    """Return the user's CustomerProfile or None."""
    if not user or not user.is_authenticated:
        return None
    try:
        return user.customer_profile
    except CustomerProfile.DoesNotExist:
        return None


def is_customer_authorized(user):
    """
    True only when the user is signed in, active, and either:
    - a Django superuser, or
    - linked to a CustomerProfile with both email_verified=True and is_approved=True.
    """
    if not user or not user.is_authenticated or not user.is_active:
        return False
    if user.is_superuser:
        return True
    profile = get_customer_profile(user)
    return bool(profile and profile.is_approved and profile.email_verified)


def build_customer_user_payload(user):
    """Return safe serialized info about the signed-in user."""
    if not user or not user.is_authenticated:
        return None
    profile = get_customer_profile(user)
    if profile:
        uid = profile.firebase_uid or f'user_{user.id}'
        name = profile.display_name
        email = profile.email or user.email
        photo_url = profile.photo_url
    else:
        uid = f'user_{user.id}'
        name = user.get_full_name().strip() or user.email or user.username
        email = user.email
        photo_url = ''
    is_admin = bool(user.is_superuser or user.is_staff)
    return {
        'uid': uid,
        'name': name,
        'email': email,
        'photo_url': photo_url,
        'role': 'admin' if is_admin else 'customer',
        'role_label': 'Admin' if is_admin else 'Verified Member',
    }


def _unauthenticated_response(request, api=False):
    if api:
        return JsonResponse(
            {'ok': False, 'error': 'Authentication required. Please sign in.', 'code': 'unauthenticated'},
            status=401,
        )
    next_url = request.get_full_path()
    query = urlencode({'next': next_url}) if next_url and next_url != '/' else ''
    target = f'/login/?{query}' if query else '/login/'
    return redirect(target)


def customer_login_required(api=False):
    """Protect pages (redirect to /login/) and API endpoints (401 JSON)."""

    def decorator(view_func):
        @wraps(view_func)
        def wrapper(request, *args, **kwargs):
            if not is_customer_authorized(request.user):
                if request.user.is_authenticated:
                    logout(request)
                return _unauthenticated_response(request, api=api)
            return view_func(request, *args, **kwargs)

        return wrapper

    return decorator
