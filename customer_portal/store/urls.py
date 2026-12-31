from django.urls import path

from . import views

urlpatterns = [
    # Authentication pages & session endpoints
    path('login/', views.login_page, name='customer_login'),
    path('signup/', views.signup_page, name='customer_signup'),
    path('api/auth/session/', views.api_auth_session, name='api_customer_auth_session'),
    path('api/auth/logout/', views.api_auth_logout, name='api_customer_auth_logout'),

    # Protected Customer pages
    path('', views.storefront, name='customer_home'),
    path('track/', views.storefront, name='customer_track_search'),
    path('track/<int:order_number>/', views.storefront, name='customer_track_order'),
    path('orders/<int:order_number>/track/', views.storefront, name='customer_orders_track_deeplink'),
    path('orders/', views.storefront, name='customer_orders'),
    path('account/', views.storefront, name='customer_account'),

    # Protected APIs
    path('api/menu/', views.api_menu, name='api_customer_menu'),
    path('api/orders/place/', views.api_place_order, name='api_customer_place_order'),
    path('api/orders/lookup/', views.api_orders_lookup, name='api_customer_orders_lookup'),
    path('api/orders/<int:order_number>/cancel/', views.api_cancel_order, name='api_customer_cancel_order'),
    path('api/orders/<int:order_number>/', views.api_order_detail, name='api_customer_order_detail'),
    path('api/feedback/', views.api_feedback, name='api_customer_feedback'),
]
