import json

from django.conf import settings
from django.contrib.auth import get_user_model, login, logout
from django.db import transaction
from django.http import JsonResponse
from django.shortcuts import redirect, render
from django.utils.http import url_has_allowed_host_and_scheme
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_POST

from .decorators import (
    build_customer_user_payload,
    customer_login_required,
    is_customer_authorized,
)
from .firebase_auth import (
    FirebaseConfigError,
    FirebaseTokenError,
    get_firebase_setup_hint,
    is_firebase_web_configured,
    verify_firebase_token,
)
from .models import CustomerProfile
from .services import (
    OrderCancellationError,
    cancel_customer_order,
    get_menu_payload,
    get_order_by_number,
    lookup_orders,
    place_customer_order,
    submit_customer_feedback,
)


def _parse_json_body(request):
    try:
        return json.loads(request.body.decode('utf-8') or '{}')
    except (ValueError, UnicodeDecodeError):
        return {}


def _safe_next_url(request, raw_next=''):
    candidate = (raw_next or '').strip()
    if candidate and url_has_allowed_host_and_scheme(
        url=candidate,
        allowed_hosts={request.get_host()},
        require_https=request.is_secure(),
    ):
        return candidate
    return '/'


def _remember_session_order(request, order_number):
    saved = list(request.session.get('customer_order_numbers') or [])
    if order_number not in saved:
        saved.insert(0, order_number)
    request.session['customer_order_numbers'] = saved[:25]


# ==================== AUTHENTICATION VIEWS ====================
@ensure_csrf_cookie
@require_GET
def login_page(request):
    if is_customer_authorized(request.user):
        return redirect(_safe_next_url(request, request.GET.get('next', '')))
    return render(
        request,
        'store/login.html',
        {
            'firebase_web_config': settings.FIREBASE_WEB_CONFIG,
            'firebase_configured': is_firebase_web_configured(),
            'firebase_setup_hint': get_firebase_setup_hint(),
            'next_url': _safe_next_url(request, request.GET.get('next', '')),
        },
    )


@ensure_csrf_cookie
@require_GET
def signup_page(request):
    if is_customer_authorized(request.user):
        return redirect('/')
    return render(
        request,
        'store/signup.html',
        {
            'firebase_web_config': settings.FIREBASE_WEB_CONFIG,
            'firebase_configured': is_firebase_web_configured(),
            'firebase_setup_hint': get_firebase_setup_hint(),
            'next_url': '/',
        },
    )


@require_POST
def api_auth_session(request):
    """
    Exchange a verified Firebase ID token for a Django session.

    Strictly ignores any UID, email, name, or status flag passed outside the verified token.
    Requires a verified email (automatic with Google Sign-In) and grants immediate customer access.
    """
    data = _parse_json_body(request)
    id_token = data.get('id_token') or ''
    next_url = _safe_next_url(request, data.get('next') or '')

    try:
        decoded = verify_firebase_token(id_token)
    except FirebaseConfigError as exc:
        return JsonResponse({'ok': False, 'error': str(exc), 'code': 'firebase_not_configured'}, status=500)
    except FirebaseTokenError as exc:
        return JsonResponse({'ok': False, 'error': str(exc), 'code': exc.code}, status=401)

    # Claims come exclusively from the server-verified Firebase ID token
    firebase_uid = str(decoded['uid']).strip()
    verified_email = str(decoded.get('email') or '').strip().lower()
    email_verified = bool(decoded.get('email_verified'))
    display_name = str(decoded.get('name') or '').strip()[:150]
    photo_url = str(decoded.get('picture') or '').strip()[:500]

    User = get_user_model()
    with transaction.atomic():
        profile = CustomerProfile.objects.select_for_update().select_related('user').filter(
            firebase_uid=firebase_uid
        ).first()

        if profile is None:
            username = f'fb_{firebase_uid}'[:150]
            user, created = User.objects.get_or_create(
                username=username,
                defaults={
                    'email': verified_email,
                    'first_name': display_name.split(' ', 1)[0][:150] if display_name else '',
                    'last_name': display_name.split(' ', 1)[1][:150] if ' ' in display_name else '',
                    'is_active': bool(email_verified),
                },
            )
            if created:
                user.set_unusable_password()
                user.save(update_fields=['password'])

            profile = CustomerProfile.objects.create(
                user=user,
                firebase_uid=firebase_uid,
                full_name=display_name,
                email=verified_email,
                photo_url=photo_url,
                email_verified=email_verified,
                is_approved=True,
            )
        else:
            user = profile.user
            user_changed = []
            if verified_email and user.email != verified_email:
                user.email = verified_email
                user_changed.append('email')
            if display_name:
                first = display_name.split(' ', 1)[0][:150]
                last = display_name.split(' ', 1)[1][:150] if ' ' in display_name else ''
                if user.first_name != first:
                    user.first_name = first
                    user_changed.append('first_name')
                if user.last_name != last:
                    user.last_name = last
                    user_changed.append('last_name')
            if user_changed:
                user.save(update_fields=user_changed)

            if verified_email:
                profile.email = verified_email
            if display_name:
                profile.full_name = display_name
            if photo_url:
                profile.photo_url = photo_url
            profile.email_verified = email_verified
            profile.save()

    # Enforce verified email before logging in (Google accounts are already verified)
    if not profile.email_verified and not profile.user.is_superuser:
        logout(request)
        return JsonResponse(
            {
                'ok': False,
                'code': 'email_not_verified',
                'error': 'Please verify your email address from the link sent to your inbox, then sign in.',
            },
            status=403,
        )

    # Reject only if an Admin explicitly suspended this customer account
    if not (profile.is_approved or profile.user.is_superuser) or not profile.user.is_active:
        logout(request)
        return JsonResponse(
            {
                'ok': False,
                'code': 'account_disabled',
                'error': 'This customer account is currently disabled. Please contact Frankie Station support.',
            },
            status=403,
        )

    if request.user.is_authenticated and request.user.id != profile.user.id:
        request.session.pop('customer_order_numbers', None)

    login(request, profile.user, backend='django.contrib.auth.backends.ModelBackend')
    return JsonResponse(
        {
            'ok': True,
            'user': build_customer_user_payload(profile.user),
            'redirect_url': next_url,
        }
    )


@require_POST
def api_auth_logout(request):
    logout(request)
    return JsonResponse({'ok': True, 'redirect_url': '/login/'})


# ==================== PROTECTED CUSTOMER STOREFRONT ====================
@ensure_csrf_cookie
@require_GET
@customer_login_required(api=False)
def storefront(request, order_number=None):
    """Main customer storefront (Menu, Cart/Checkout, My Orders, Live Order Tracker)."""
    menu_data = get_menu_payload()
    session_nums = list(request.session.get('customer_order_numbers') or [])
    recent_orders = lookup_orders(order_numbers=session_nums)

    initial_tab = 'menu'
    initial_tracked = None
    if request.path.startswith('/track') or (
        request.path.startswith('/orders/') and '/track' in request.path
    ):
        initial_tab = 'track'
        if order_number is not None:
            initial_tracked = get_order_by_number(order_number)
            if initial_tracked:
                _remember_session_order(request, order_number)
    elif request.path.startswith('/orders'):
        initial_tab = 'orders'
    elif request.path.startswith('/account'):
        initial_tab = 'account'

    return render(
        request,
        'store/index.html',
        {
            'initial_menu': menu_data,
            'initial_orders': recent_orders,
            'initial_tab': initial_tab,
            'initial_tracked_order': initial_tracked,
            'current_user': build_customer_user_payload(request.user),
            'firebase_web_config': settings.FIREBASE_WEB_CONFIG,
            'firebase_configured': is_firebase_web_configured(),
            'payment_config': settings.PAYMENT_CONFIG,
        },
    )


@require_GET
@customer_login_required(api=True)
def api_menu(request):
    return JsonResponse({'ok': True, 'menu': get_menu_payload()})


@require_POST
@customer_login_required(api=True)
def api_place_order(request):
    data = _parse_json_body(request)
    try:
        order = place_customer_order(
            items=data.get('items') or [],
            customer_name=data.get('customer_name') or '',
            order_type=data.get('order_type') or 'Takeaway / Parcel',
            customer_phone=data.get('customer_phone') or '',
            table_or_note=data.get('table_or_note') or '',
            payment_method=data.get('payment_method') or 'Cash on Delivery',
        )
    except ValueError as exc:
        return JsonResponse({'ok': False, 'error': str(exc)}, status=400)

    _remember_session_order(request, order['order_number'])
    return JsonResponse({
        'ok': True,
        'order': order,
        'menu': get_menu_payload(),
    })


@require_POST
@customer_login_required(api=True)
def api_feedback(request):
    data = _parse_json_body(request)
    prof = getattr(request.user, 'customer_profile', None)
    fb = submit_customer_feedback(
        rating=data.get('rating') or 5,
        comment=data.get('comment') or '',
        customer_name=data.get('customer_name') or (prof.display_name if prof else request.user.get_full_name() or 'Customer'),
        customer_phone=data.get('customer_phone') or '',
        customer_email=data.get('customer_email') or request.user.email or '',
        order_number=data.get('order_number'),
        source=data.get('source') or 'Customer App',
        client_feedback_id=data.get('client_feedback_id') or '',
    )
    return JsonResponse({'ok': True, 'feedback': fb})


@require_GET
@customer_login_required(api=True)
def api_order_detail(request, order_number):
    order = get_order_by_number(order_number)
    if not order:
        return JsonResponse({'ok': False, 'error': f'Order #{order_number} was not found.'}, status=404)
    return JsonResponse({'ok': True, 'order': order})


@require_GET
@customer_login_required(api=True)
def api_orders_lookup(request):
    q = request.GET.get('q', '')
    nums_raw = request.GET.get('numbers', '')
    extra_nums = [x.strip() for x in nums_raw.split(',') if x.strip()]
    session_nums = list(request.session.get('customer_order_numbers') or [])
    combined = list(dict.fromkeys(extra_nums + [str(n) for n in session_nums]))
    orders = lookup_orders(order_numbers=combined, query=q)
    return JsonResponse({'ok': True, 'orders': orders})


@require_POST
@customer_login_required(api=True)
def api_cancel_order(request, order_number):
    try:
        order = cancel_customer_order(order_number)
    except OrderCancellationError as exc:
        payload = {'ok': False, 'code': exc.code, 'error': str(exc)}
        if exc.order is not None:
            payload['order'] = exc.order
        return JsonResponse(payload, status=exc.status_code)

    _remember_session_order(request, order['order_number'])
    return JsonResponse({
        'ok': True,
        'order': order,
        'menu': get_menu_payload(),
    })


@require_POST
@customer_login_required(api=True)
def api_feedback(request):
    data = _parse_json_body(request)
    prof = getattr(request.user, 'customer_profile', None)
    fb = submit_customer_feedback(
        rating=data.get('rating') or 5,
        comment=data.get('comment') or '',
        customer_name=data.get('customer_name') or (prof.display_name if prof else request.user.get_full_name() or 'Customer'),
        customer_phone=data.get('customer_phone') or '',
        customer_email=data.get('customer_email') or request.user.email or '',
        order_number=data.get('order_number'),
        source=data.get('source') or 'Customer App',
        client_feedback_id=data.get('client_feedback_id') or '',
    )
    return JsonResponse({'ok': True, 'feedback': fb})
