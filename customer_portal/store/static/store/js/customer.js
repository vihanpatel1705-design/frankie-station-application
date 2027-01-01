(function () {
  'use strict';

  const menuDataRaw = document.getElementById('initial-menu-data');
  const ordersDataRaw = document.getElementById('initial-orders-data');
  const tabDataRaw = document.getElementById('initial-tab-data');
  const trackedRaw = document.getElementById('initial-tracked-data');
  const userDataRaw = document.getElementById('initial-user-data');
  const paymentCfgRaw = document.getElementById('payment-config');

  let menuState = menuDataRaw ? JSON.parse(menuDataRaw.textContent) : { items: [] };
  let myOrders = ordersDataRaw ? JSON.parse(ordersDataRaw.textContent) : [];
  let activeTab = tabDataRaw ? JSON.parse(tabDataRaw.textContent) : 'menu';
  let trackedOrder = trackedRaw ? JSON.parse(trackedRaw.textContent) : null;
  let currentUser = userDataRaw ? JSON.parse(userDataRaw.textContent) : null;
  const paymentConfig = paymentCfgRaw ? JSON.parse(paymentCfgRaw.textContent) : {};

  const AUTH_SCOPED_USER = (() => {
    for (const k of ['fs_netlify_auth_user_v1', 'fs_apk_auth_user_v1']) {
      try {
        const raw = localStorage.getItem(k);
        const parsed = raw ? JSON.parse(raw) : null;
        if (parsed && (parsed.uid || parsed.email)) return parsed;
      } catch {
        // Ignore storage read errors
      }
    }
    return null;
  })();

  const USER_SCOPE_ID = String(
    (currentUser && (currentUser.uid || currentUser.email)) ||
      (AUTH_SCOPED_USER && (AUTH_SCOPED_USER.uid || AUTH_SCOPED_USER.email)) ||
      'guest'
  )
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_');

  const STORAGE_CART_KEY = `fs_customer_cart_v2_${USER_SCOPE_ID}`;
  const STORAGE_PROFILE_KEY = `fs_customer_profile_v2_${USER_SCOPE_ID}`;
  const STORAGE_ORDER_NUMS_KEY = `fs_customer_order_nums_v2_${USER_SCOPE_ID}`;
  const STORAGE_FAV_KEY = `fs_customer_favorites_v2_${USER_SCOPE_ID}`;
  const STORAGE_SETTINGS_KEY = 'fs_customer_settings_v1';
  const STORAGE_LOCATION_KEY = `fs_customer_location_v2_${USER_SCOPE_ID}`;
  const STORAGE_THEME_KEY = 'fs_customer_theme_v1';
  const STORAGE_FEEDBACK_KEY = `fs_customer_feedback_v2_${USER_SCOPE_ID}`;
  const SESSION_ACTIVE_TAB_KEY = `fs_customer_active_tab_v2_${USER_SCOPE_ID}`;
  const STORAGE_TRACKED_NUM_KEY = `fs_customer_tracked_num_v2_${USER_SCOPE_ID}`;

  try {
    localStorage.removeItem('fs_customer_order_nums_v1');
    localStorage.removeItem('fs_customer_profile_v1');
    localStorage.removeItem('fs_customer_active_tab_v1');
  } catch {
    // Ignore legacy cleanup failure
  }

  const PAYMENT_METHODS = [
    'Cash on Delivery',
    'UPI (GPay)',
    'Card (Credit / Debit Card)',
  ];
  const SPICE_LEVELS = ['Mild', 'Medium', 'Extra Spicy'];

  function normalizePaymentMethod(raw) {
    const val = String(raw || '').trim();
    if (!val || val === 'Pay at Counter (Cash / UPI)') return 'Cash on Delivery';
    if (val === 'UPI QR Instant') return 'UPI (GPay)';
    if (val === 'Card at Stall') return 'Card (Credit / Debit Card)';
    return val;
  }

  const savedProfile = loadJsonStorage(STORAGE_PROFILE_KEY, {});
  const savedSettings = loadJsonStorage(STORAGE_SETTINGS_KEY, {});
  const savedLocation = loadJsonStorage(STORAGE_LOCATION_KEY, {});
  const savedTheme = (() => {
    try {
      return localStorage.getItem(STORAGE_THEME_KEY) || 'beige';
    } catch {
      return 'beige';
    }
  })();

  const ui = {
    search: '',
    searchOpen: false,
    searchType: 'all',
    vegCheeseMode: 'all', // 'all' | 'veg' | 'cheese'
    iconFilter: 'all',    // 'all' | 'under99' | 'cheese' | 'special' | 'fast10' | 'favorites'
    spotlightTab: 'top_selling', // 'top_selling' | 'fast10'
    serviceTab: 'menu',
    orderType: savedSettings.defaultOrderType || 'Takeaway / Parcel',
    cart: loadJsonStorage(STORAGE_CART_KEY, []),
    savedOrderNums: loadJsonStorage(STORAGE_ORDER_NUMS_KEY, []),
    favorites: loadJsonStorage(STORAGE_FAV_KEY, []),
    profile: {
      name: savedProfile.name || '',
      phone: savedProfile.phone || '',
      email: savedProfile.email || '',
      dob: savedProfile.dob || '',
      gender: savedProfile.gender || '',
      note: savedProfile.note || '',
      defaultPayment: normalizePaymentMethod(savedProfile.defaultPayment || PAYMENT_METHODS[0]),
      defaultSpice: savedProfile.defaultSpice || 'Medium',
    },
    currentUser: currentUser,
    settings: {
      defaultOrderType: savedSettings.defaultOrderType || 'Takeaway / Parcel',
      autoRefresh: savedSettings.autoRefresh !== undefined ? Boolean(savedSettings.autoRefresh) : true,
      alerts: savedSettings.alerts !== undefined ? Boolean(savedSettings.alerts) : true,
      largeText: Boolean(savedSettings.largeText),
      reducedMotion: Boolean(savedSettings.reducedMotion),
    },
    theme: savedTheme,
    pendingTheme: savedTheme,
    fbRating: 5,
    fbOrderContext: null,
    feedbackList: loadJsonStorage(STORAGE_FEEDBACK_KEY, []),
    location: {
      title: savedLocation.title || 'Frankie Station',
      label: savedLocation.label || '',
      lat: savedLocation.lat !== undefined ? savedLocation.lat : null,
      lon: savedLocation.lon !== undefined ? savedLocation.lon : null,
      accuracy: savedLocation.accuracy !== undefined ? savedLocation.accuracy : null,
      source: savedLocation.source || '',
    },
    locating: false,
    modItemId: null,
    modCartIdx: null,
    modQty: 1,
    modSpice: 'Medium',
    modPrefs: [],
    lastReceiptOrder: null,
  };

  let trackerPollTimer = null;

  function loadJsonStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJsonStorage(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // Ignore private-mode storage limits
    }
  }

  function getCookie(name) {
    const cookies = document.cookie ? document.cookie.split(';') : [];
    for (let i = 0; i < cookies.length; i++) {
      const c = cookies[i].trim();
      if (c.startsWith(name + '=')) {
        return decodeURIComponent(c.substring(name.length + 1));
      }
    }
    return '';
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(msg, isError = false, options = {}) {
    const container = document.getElementById('toast-container');
    const hasClick = options && typeof options.onClick === 'function';
    const el = document.createElement(hasClick ? 'button' : 'div');
    if (hasClick) {
      el.type = 'button';
    }
    const variant = options.variant || (isError ? 'error' : '');
    el.className = 'toast' + (variant ? ' ' + variant : '') + (hasClick ? ' clickable' : '');
    el.textContent = msg;
    container.appendChild(el);
    let removed = false;
    const removeToast = () => {
      if (removed) return;
      removed = true;
      el.remove();
    };
    if (hasClick) {
      el.addEventListener('click', () => {
        removeToast();
        options.onClick();
      });
    }
    const duration = Number(options.duration || (hasClick ? 6500 : 3000));
    setTimeout(removeToast, duration);
  }

  let activeLoaders = 0;

  function showTopLoader() {
    activeLoaders += 1;
    const bar = document.getElementById('fs-top-loader');
    if (bar) bar.classList.add('is-active');
  }

  function hideTopLoader() {
    activeLoaders = Math.max(0, activeLoaders - 1);
    if (activeLoaders === 0) {
      const bar = document.getElementById('fs-top-loader');
      if (bar) bar.classList.remove('is-active');
    }
  }

  function showAppLoader(subText, badgeLabel = '') {
    const loader = document.getElementById('fs-app-loader');
    const subEl = document.getElementById('fs-loader-sub');
    const badgeEl = document.getElementById('fs-loader-badge');
    if (subEl && subText) {
      subEl.textContent = subText;
    }
    if (badgeEl) {
      if (badgeLabel) {
        badgeEl.textContent = badgeLabel;
        badgeEl.classList.remove('hidden');
      } else {
        badgeEl.classList.add('hidden');
      }
    }
    if (loader) {
      loader.classList.remove('is-hidden');
    }
  }

  function hideAppLoader(immediate = false) {
    const loader = document.getElementById('fs-app-loader');
    if (!loader || loader.classList.contains('is-hidden')) return;
    const closeNow = () => loader.classList.add('is-hidden');
    if (immediate) {
      closeNow();
    } else {
      setTimeout(closeNow, 180);
    }
  }

  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
  }

  function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
  }

  function isCheeseItem(item) {
    return (
      item.category === 'Paneer & Cheese' ||
      (item.ingredients_text || '').toLowerCase().includes('cheese') ||
      (item.name || '').toLowerCase().includes('cheese') ||
      (item.name || '').toLowerCase().includes('cheesy')
    );
  }

  function isVegWrapItem(item) {
    return (
      item.category === 'Veg' ||
      item.category === 'Jain Frankie' ||
      item.category === 'Fries' ||
      item.category === 'Burgers' ||
      item.category === 'Quesadillas'
    );
  }

  function fillProfileFormFields() {
    document.getElementById('prof-input-name').value = ui.profile.name || '';
    document.getElementById('prof-input-phone').value = ui.profile.phone || '';
    document.getElementById('prof-input-email').value = ui.profile.email || '';
    document.getElementById('prof-input-dob').value = ui.profile.dob || '';
    document.getElementById('prof-input-gender').value = ui.profile.gender || '';
    document.getElementById('prof-input-note').value = ui.profile.note || '';
    syncProfileToCheckout();
  }

  function switchTab(tab, options = {}) {
    const { preserveNavHighlight = false, persist = true, skipTrackFetch = false } = options;
    activeTab = tab;
    if (persist) {
      try {
        sessionStorage.setItem(SESSION_ACTIVE_TAB_KEY, tab);
      } catch {
        // Ignore storage errors
      }
    }
    const navTab = tab === 'profile' ? 'account' : tab;
    document.querySelectorAll('.top-nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === navTab));
    const cartNavBtn = document.getElementById('btn-header-cart');
    if (cartNavBtn) cartNavBtn.classList.toggle('active', tab === 'tray' || tab === 'payment');
    if (!preserveNavHighlight) {
      document.querySelectorAll('.mbn-btn[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === navTab));
      document.querySelectorAll('.mbn-btn[data-service-jump]').forEach((b) => b.classList.remove('active'));
    }
    document.querySelectorAll('.view-section').forEach((s) => s.classList.toggle('active', s.id === 'view-' + tab));
    updateMobileCartBarVisibility();

    if (tab === 'menu') {
      refreshMenuLive();
    }
    if (tab === 'track') {
      startTrackerPolling();
      renderTrackView();
      if (!skipTrackFetch && trackedOrder && trackedOrder.order_number) {
        fetchTrackOrder(trackedOrder.order_number, { silent: true });
      }
    } else {
      stopTrackerPolling();
    }
    if (tab === 'orders') {
      refreshOrdersLookup();
    }
    if (tab === 'account') {
      refreshOrdersLookup();
      renderAccountView();
    }
    if (tab === 'profile') {
      fillProfileFormFields();
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function startLiveCustomerPolling() {
    let ordersPollBusy = false;
    let lastOrdersPollMs = 0;
    async function pollOrdersIfNeeded() {
      if (document.visibilityState === 'hidden' || !ui.settings.autoRefresh) return;
      const hasActiveOrder = (myOrders || []).some((o) => o.status === 'Preparing' || o.cancel_requested);
      const isOrdersTab = activeTab === 'orders' || activeTab === 'account';
      if (!hasActiveOrder && !isOrdersTab) return;
      if (!hasActiveOrder && Date.now() - lastOrdersPollMs < 15000) return;
      if (!ordersPollBusy) {
        ordersPollBusy = true;
        try {
          lastOrdersPollMs = Date.now();
          await refreshOrdersLookup();
        } finally {
          ordersPollBusy = false;
        }
      }
    }

    setInterval(pollOrdersIfNeeded, 4000);

    setInterval(() => {
      if (document.visibilityState === 'hidden' || !ui.settings.autoRefresh) return;
      if (activeTab === 'menu') {
        refreshMenuLive();
      }
    }, 15000);

    function syncOnReturn() {
      if (document.visibilityState === 'hidden' || !ui.settings.autoRefresh) return;
      if (activeTab === 'track' && trackedOrder && trackedOrder.order_number) {
        fetchTrackOrder(trackedOrder.order_number, { silent: true });
      } else {
        pollOrdersIfNeeded();
      }
    }
    document.addEventListener('visibilitychange', syncOnReturn);
    window.addEventListener('focus', syncOnReturn);
  }

  let trackerPollBusy = false;
  function startTrackerPolling() {
    stopTrackerPolling();
    if (!ui.settings.autoRefresh) return;
    trackerPollTimer = setInterval(async () => {
      if (document.visibilityState === 'hidden' || trackerPollBusy) return;
      if (activeTab === 'track' && trackedOrder && trackedOrder.status === 'Preparing') {
        trackerPollBusy = true;
        try {
          await fetchTrackOrder(trackedOrder.order_number, { silent: true });
        } finally {
          trackerPollBusy = false;
        }
      }
    }, 3000);
  }

  function stopTrackerPolling() {
    if (trackerPollTimer) {
      clearInterval(trackerPollTimer);
      trackerPollTimer = null;
    }
  }

  /* ==================== PROFILE PREFERENCES & CHECKOUT PAYMENT ==================== */
  const payCheckoutState = {
    step: 'main', // 'main' | 'online' | 'upi' | 'gateway'
    onlineApp: 'gpay',
    inlineQrAppLabel: 'UPI (QR Scan)',
    gwMode: 'razorpay',
    awaitingNativeUpi: false,
    awaitingNativeMethod: 'UPI (Google Pay)',
    submitting: false,
    pendingOrderPayload: null,
  };

  function isMobileOrNativeAppDevice() {
    const hasNativeBridge = Boolean(
      window.FrankieAndroidBridge &&
      typeof window.FrankieAndroidBridge.launchUpiPayment === 'function'
    );
    if (hasNativeBridge) return true;
    return /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent || ''
    );
  }

  const ONLINE_APP_META = {
    gpay: { label: 'Google Pay UPI', shortName: 'Google Pay', methodLabel: 'UPI (Google Pay)', schemePrefix: 'tez://upi/pay', androidPkg: 'com.google.android.apps.nbu.paisa.user', badge: 'G', badgeCls: 'is-gpay' },
    paytm: { label: 'Paytm UPI', shortName: 'Paytm', methodLabel: 'UPI (Paytm)', schemePrefix: 'paytmmp://pay', androidPkg: 'net.one97.paytm', badge: 'P', badgeCls: 'is-paytm' },
    phonepe: { label: 'PhonePe UPI', shortName: 'PhonePe', methodLabel: 'UPI (PhonePe)', schemePrefix: 'phonepe://pay', androidPkg: 'com.phonepe.app', badge: 'पे', badgeCls: 'is-phonepe' },
    razorpay: { label: 'Razorpay', shortName: 'Razorpay', methodLabel: 'Razorpay (Online)', badge: 'R', androidPkg: '', badgeCls: 'is-rzp' },
    other: { label: 'Other UPI Apps', shortName: 'UPI App', methodLabel: 'UPI (Other App)', schemePrefix: 'upi://pay', androidPkg: '', badge: '₹', badgeCls: 'is-other' },
  };

  function getCheckoutBtnLabel() {
    const totals = getCheckoutCartTotals();
    return totals.count > 0 ? `Place Order • ₹${totals.total} →` : 'Place Order →';
  }

  function getCheckoutCartTotals() {
    let subtotal = 0;
    let count = 0;
    const itemsMap = new Map((menuState.items || []).map((i) => [i.id, i]));
    (ui.cart || []).forEach((ci) => {
      const m = itemsMap.get(Number(ci.menu_item_id ?? ci.item_id ?? ci.id));
      if (!m) return;
      subtotal += Number(m.selling_price || 0) * Number(ci.quantity || 0);
      count += Number(ci.quantity || 0);
    });
    const gst = Math.round(subtotal * 0.05);
    return { subtotal, gst, total: subtotal + gst, count };
  }

  let razorpayLoadPromise = null;
  function loadRazorpayCheckoutSdk() {
    if (window.Razorpay) return Promise.resolve(true);
    if (razorpayLoadPromise) return razorpayLoadPromise;
    razorpayLoadPromise = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'https://checkout.razorpay.com/v1/checkout.js';
      s.async = true;
      s.onload = () => resolve(Boolean(window.Razorpay));
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
    return razorpayLoadPromise;
  }

  function isPlaceholderUpiId(upi) {
    const v = String(upi || '').trim().toLowerCase();
    if (!v || !v.includes('@')) return true;
    return /^(apna-|your-|yourshop|yourbusiness|yourmerchant|the-real-|demo-|example|sample|test-shop)/.test(v);
  }

  function buildUpiParams(totalAmt, tokenNum, orderNote, appKey = 'gpay') {
    const rawShopId = String(paymentConfig.shopUpiId || '').trim();
    const shopId = isPlaceholderUpiId(rawShopId) ? '' : rawShopId;
    const shopName = String(paymentConfig.shopUpiName || 'Frankie Station').trim() || 'Frankie Station';
    const meta = ONLINE_APP_META[appKey] || ONLINE_APP_META.gpay;
    const amountStr = Number(totalAmt || 0).toFixed(2);
    const noteStr = (orderNote || `Frankie Station Token ${tokenNum || ''}`).trim();
    if (!shopId) {
      return {
        shopId: '',
        shopName,
        amountStr,
        query: '',
        standardUpiUri: '',
        androidIntentUri: '',
        mobileLaunchUri: '',
        hasRealUpi: false,
      };
    }
    // Use percent-encoding (%20 for spaces, never '+') per NPCI UPI Deep-Link Spec so GPay/Paytm show clean shop names
    const params = [
      ['pa', shopId],
      ['pn', shopName],
      ['tn', noteStr],
      ['am', amountStr],
      ['cu', 'INR'],
    ];
    const query = params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    const standardUpiUri = `upi://pay?${query}`;
    const androidIntentUri = meta.androidPkg
      ? `intent://pay?${query}#Intent;scheme=upi;package=${meta.androidPkg};end`
      : `intent://pay?${query}#Intent;scheme=upi;end`;
    const isAndroidUa = /Android/i.test(navigator.userAgent || '');
    const mobileLaunchUri = isAndroidUa
      ? androidIntentUri
      : `${meta.schemePrefix || 'upi://pay'}?${query}`;
    return {
      shopId,
      shopName,
      amountStr,
      query,
      standardUpiUri,
      androidIntentUri,
      mobileLaunchUri,
      hasRealUpi: true,
    };
  }

  function setPaymentModalStep(step) {
    payCheckoutState.step = step;
    const titleEl = document.getElementById('checkout-pay-title');
    const backBtn = document.getElementById('btn-pay-modal-back');
    const panels = {
      main: document.getElementById('pay-step-main'),
      online: document.getElementById('pay-step-online'),
      upi: document.getElementById('pay-step-upi-process'),
      gateway: document.getElementById('pay-step-gateway'),
    };
    Object.keys(panels).forEach((k) => {
      if (panels[k]) panels[k].classList.toggle('hidden', k !== step);
    });
    if (backBtn) backBtn.classList.remove('hidden');
    if (titleEl) {
      if (step === 'online') titleEl.textContent = 'Online Payments';
      else if (step === 'upi') {
        const meta = ONLINE_APP_META[payCheckoutState.onlineApp] || ONLINE_APP_META.gpay;
        titleEl.textContent = `Pay via ${meta.shortName || meta.label}`;
      } else if (step === 'gateway') {
        titleEl.textContent = payCheckoutState.gwMode === 'cards' ? 'Razorpay Card Checkout' : 'Razorpay Checkout';
      } else {
        titleEl.textContent = 'Choose Payment Method';
      }
    }
    if (step === 'online') {
      renderLaptopOnlineQr();
    }
  }

  function renderLaptopOnlineQr() {
    const wrapEl = document.getElementById('pay-laptop-qr-wrap');
    if (!wrapEl) return;
    if (isMobileOrNativeAppDevice()) {
      wrapEl.classList.add('hidden');
      return;
    }

    wrapEl.classList.remove('hidden');
    const appKey = ONLINE_APP_META[payCheckoutState.onlineApp] ? payCheckoutState.onlineApp : 'gpay';
    document.querySelectorAll('#view-payment [data-online-app]').forEach((tile) => {
      tile.classList.toggle('is-selected-qr', tile.dataset.onlineApp === appKey);
    });
    const meta = ONLINE_APP_META[appKey];
    const appShort = meta.shortName || meta.label;
    const totals = getCheckoutCartTotals();
    const nextToken = menuState.next_order_number || 114;
    const upiData = buildUpiParams(totals.total, nextToken, '', appKey);

    const badgeEl = document.getElementById('pay-laptop-qr-badge');
    const expandBtn = document.getElementById('btn-cust-expand-upi-qr');
    const svgBox = document.getElementById('pay-laptop-qr-svg');
    const amtEl = document.getElementById('pay-laptop-qr-amt');
    const payeeEl = document.getElementById('pay-laptop-qr-payee');
    const hintEl = document.getElementById('pay-laptop-qr-hint');
    const upiRow = document.getElementById('pay-laptop-upi-row');
    const upiCode = document.getElementById('pay-laptop-upi-code');
    const demoNote = document.getElementById('pay-laptop-qr-demo-note');
    const confirmBtn = document.getElementById('btn-pay-laptop-qr-confirm');

    if (badgeEl) badgeEl.textContent = `${appShort} • Scan & Pay`;
    if (amtEl) amtEl.textContent = `Pay ₹${totals.total}`;
    if (payeeEl) payeeEl.textContent = `To ${upiData.shopName} • Token #${nextToken}`;

    if (!upiData.hasRealUpi || !window.FrankiePosQr) {
      if (svgBox) svgBox.innerHTML = '<div class="pay-laptop-qr-missing">UPI Setup Needed</div>';
      if (expandBtn) expandBtn.classList.add('hidden');
      if (upiRow) upiRow.classList.add('hidden');
      if (hintEl) hintEl.textContent = 'Add SHOP_UPI_ID in .env to enable scannable QR code on laptop.';
      if (demoNote) {
        demoNote.classList.remove('hidden');
        demoNote.innerHTML = '<strong>UPI Setup Needed:</strong> Add your real merchant <code>SHOP_UPI_ID</code> in <code>.env</code> and rebuild so customers on laptop can scan the live QR code.';
      }
      if (confirmBtn) confirmBtn.textContent = 'Test Order via UPI QR (Demo) →';
      return;
    }

    if (demoNote) demoNote.classList.add('hidden');
    if (expandBtn) expandBtn.classList.remove('hidden');
    if (svgBox) svgBox.innerHTML = window.FrankiePosQr.renderSvg(upiData.standardUpiUri, 132);
    if (hintEl) hintEl.textContent = 'Scan with Google Pay, PhonePe, Paytm, or BHIM on your phone.';
    if (upiRow && upiCode) {
      upiRow.classList.remove('hidden');
      upiCode.textContent = upiData.shopId;
    }
    if (confirmBtn) {
      confirmBtn.textContent = `I've Paid ₹${totals.total} — Confirm & Get Token →`;
    }
  }

  function openCustQrPopupModal(appKey) {
    if (isMobileOrNativeAppDevice()) return false;
    const chosenKey = ONLINE_APP_META[appKey] ? appKey : (payCheckoutState.onlineApp || 'gpay');
    payCheckoutState.onlineApp = chosenKey;
    const meta = ONLINE_APP_META[chosenKey];
    payCheckoutState.inlineQrAppLabel = meta.methodLabel || 'UPI (QR Scan)';
    renderLaptopOnlineQr();

    const appShort = meta.shortName || meta.label;
    const totals = getCheckoutCartTotals();
    const nextToken = menuState.next_order_number || 114;
    const upiData = buildUpiParams(totals.total, nextToken, '', chosenKey);

    const titleEl = document.getElementById('cust-qr-modal-title');
    const subEl = document.getElementById('cust-qr-modal-sub');
    const amtEl = document.getElementById('cust-qr-modal-amt');
    const svgWrap = document.getElementById('cust-qr-modal-svg');
    const upiRow = document.getElementById('cust-qr-modal-upi-row');
    const upiCode = document.getElementById('cust-qr-modal-upi-id');
    const hintEl = document.getElementById('cust-qr-modal-hint');
    const confirmBtn = document.getElementById('btn-cust-qr-confirm');

    if (titleEl) titleEl.textContent = 'Scan & Pay via UPI';
    if (subEl) subEl.textContent = `${upiData.shopName} • ${appShort} • Token #${nextToken}`;
    if (amtEl) amtEl.textContent = `Pay ₹${totals.total}`;

    if (!upiData.hasRealUpi || !window.FrankiePosQr) {
      if (svgWrap) svgWrap.innerHTML = '<div class="pay-laptop-qr-missing">Set SHOP_UPI_ID in .env to show live QR</div>';
      if (upiRow) upiRow.classList.add('hidden');
      if (hintEl) hintEl.textContent = 'Merchant UPI ID is not configured yet.';
      if (confirmBtn) confirmBtn.textContent = `Test Order via ${appShort} (Demo) →`;
    } else {
      if (svgWrap) svgWrap.innerHTML = window.FrankiePosQr.renderSvg(upiData.standardUpiUri, 220);
      if (upiRow && upiCode) {
        upiRow.classList.remove('hidden');
        upiCode.textContent = upiData.shopId;
      }
      if (hintEl) {
        hintEl.textContent = `Open ${appShort} (or any UPI app) on your phone, scan this QR code, pay ₹${totals.total}, then click confirm below.`;
      }
      if (confirmBtn) confirmBtn.textContent = `I've Paid ₹${totals.total} — Confirm & Get Token →`;
    }

    openModal('modal-cust-upi-qr');
    return true;
  }

  function renderUpiProcessStep(appKey, options = {}) {
    const autoTriggerApp = Boolean(options.autoTriggerApp);
    payCheckoutState.onlineApp = ONLINE_APP_META[appKey] ? appKey : 'gpay';
    const meta = ONLINE_APP_META[payCheckoutState.onlineApp];
    const appShort = meta.shortName || meta.label;
    const totals = getCheckoutCartTotals();
    const nextToken = menuState.next_order_number || 114;
    const upiData = buildUpiParams(totals.total, nextToken, '', payCheckoutState.onlineApp);

    const pillEl = document.getElementById('pay-upi-selected-app-pill');
    const modeTagEl = document.getElementById('pay-upi-mode-tag');
    const badgeEl = document.getElementById('pay-upi-direct-badge');
    const qrBoxEl = document.getElementById('pay-upi-direct-qr');
    const statusEl = document.getElementById('pay-upi-intent-status');
    const amtEl = document.getElementById('pay-upi-qr-amt');
    const payeeEl = document.getElementById('pay-upi-qr-payee');
    const idRowEl = document.getElementById('pay-upi-id-row');
    const idCodeEl = document.getElementById('pay-upi-id-code');
    const demoNoteEl = document.getElementById('pay-upi-demo-note');
    const openAppEl = document.getElementById('btn-pay-upi-open-app');
    const confirmBtnEl = document.getElementById('btn-pay-upi-confirm');

    const hasNativeBridge = Boolean(
      window.FrankieAndroidBridge &&
      typeof window.FrankieAndroidBridge.launchUpiPayment === 'function'
    );
    const isAndroidWeb = /Android/i.test(navigator.userAgent || '') && !hasNativeBridge;
    const isMobileWeb = isMobileOrNativeAppDevice() && !hasNativeBridge;
    const isDesktopLaptop = !isMobileOrNativeAppDevice();

    if (pillEl) pillEl.textContent = meta.label || appShort;
    if (badgeEl) {
      badgeEl.textContent = meta.badge || '₹';
      badgeEl.className = `pay-upi-direct-badge ${meta.badgeCls || 'is-other'}`;
      badgeEl.classList.toggle('hidden', isDesktopLaptop && upiData.hasRealUpi && Boolean(window.FrankiePosQr));
    }
    if (qrBoxEl) {
      if (isDesktopLaptop && upiData.hasRealUpi && window.FrankiePosQr) {
        qrBoxEl.classList.remove('hidden');
        qrBoxEl.innerHTML = window.FrankiePosQr.renderSvg(upiData.standardUpiUri, 150);
      } else {
        qrBoxEl.classList.add('hidden');
        qrBoxEl.innerHTML = '';
      }
    }
    if (modeTagEl) {
      modeTagEl.textContent = !upiData.hasRealUpi ? 'Setup Needed' : (isDesktopLaptop ? 'Scan & Pay QR' : 'Direct UPI Intent');
      modeTagEl.classList.toggle('is-demo', !upiData.hasRealUpi);
    }
    if (amtEl) amtEl.textContent = `Pay ₹${totals.total}`;
    if (payeeEl) payeeEl.textContent = `To ${upiData.shopName} • Token #${nextToken}`;

    if (statusEl) {
      if (!upiData.hasRealUpi) {
        statusEl.textContent = `Merchant UPI ID is not configured yet — add SHOP_UPI_ID in .env so ${appShort} can open directly on your phone.`;
      } else if (hasNativeBridge || isMobileWeb) {
        statusEl.textContent = `Opening ${appShort} directly on your phone to enter your UPI PIN.`;
      } else {
        statusEl.textContent = `Scan this QR code with ${appShort} (or any UPI app) on your phone to pay.`;
      }
    }

    if (idRowEl && idCodeEl) {
      idRowEl.classList.toggle('hidden', !upiData.hasRealUpi);
      idCodeEl.textContent = upiData.shopId;
    }
    if (demoNoteEl) {
      if (!upiData.hasRealUpi) {
        demoNoteEl.classList.remove('hidden');
        demoNoteEl.innerHTML =
          `<strong>Direct Phone UPI Setup Needed:</strong> Add your real merchant <code>SHOP_UPI_ID</code> in <code>.env</code> (e.g. <code>yourbusiness@okhdfcbank</code>) and deploy, so clicking <strong>${appShort}</strong> opens your UPI PIN screen directly on your phone (no QR code needed). You can still test the order flow below.`;
      } else {
        demoNoteEl.classList.add('hidden');
      }
    }

    if (openAppEl) {
      const showOpenLink = upiData.hasRealUpi && (hasNativeBridge || isMobileWeb);
      openAppEl.classList.toggle('hidden', !showOpenLink);
      openAppEl.href = upiData.mobileLaunchUri || '#';
      openAppEl.textContent = `Open ${appShort} on Phone →`;
    }
    if (confirmBtnEl) {
      confirmBtnEl.textContent = upiData.hasRealUpi
        ? `I've Paid ₹${totals.total} — Confirm & Get Token →`
        : `Test Order via ${appShort} (Demo) →`;
    }

    // Populate modal summary strip cleanly even if entered directly via Place Order
    const ctx = payCheckoutState.pendingOrderPayload || {};
    const kickerEl = document.getElementById('pay-sum-kicker');
    const custEl = document.getElementById('pay-sum-customer');
    const totalEl = document.getElementById('pay-sum-total');
    if (kickerEl) kickerEl.textContent = `Token #${nextToken} • ${ui.orderType} • ${totals.count} roll${totals.count === 1 ? '' : 's'}`;
    if (custEl && ctx.custName) custEl.textContent = ctx.phone ? `${ctx.custName} • ${ctx.phone}` : ctx.custName;
    if (totalEl) totalEl.textContent = `₹${totals.total}`;

    // If inside Android APK with live SHOP_UPI_ID: directly launch native UPIIntent (auto-returns via onNativeUpiResult)
    if (autoTriggerApp && upiData.hasRealUpi && hasNativeBridge) {
      payCheckoutState.awaitingNativeUpi = true;
      payCheckoutState.awaitingNativeMethod = meta.methodLabel;
      switchTab('tray');
      const placeBtn = document.getElementById('btn-place-order');
      const ctaEl = document.getElementById('btn-checkout-cta');
      if (placeBtn) placeBtn.disabled = true;
      if (ctaEl) ctaEl.textContent = `Opening ${appShort}...`;
      try {
        window.FrankieAndroidBridge.launchUpiPayment(payCheckoutState.onlineApp, upiData.standardUpiUri);
        return;
      } catch {
        payCheckoutState.awaitingNativeUpi = false;
        if (placeBtn) placeBtn.disabled = false;
        if (ctaEl) ctaEl.textContent = getCheckoutBtnLabel();
      }
    }

    setPaymentModalStep('upi');
    switchTab('payment');

    // On Android / iOS mobile browsers with live SHOP_UPI_ID, immediately trigger the native UPIIntent deep-link
    if (autoTriggerApp && upiData.hasRealUpi && isMobileWeb && upiData.mobileLaunchUri) {
      try {
        if (isAndroidWeb) {
          window.location.href = upiData.mobileLaunchUri;
        } else {
          const a = document.createElement('a');
          a.href = upiData.mobileLaunchUri;
          a.style.display = 'none';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        }
      } catch {
        // Manual "Open App on Phone" link remains ready inside the modal
      }
    }
  }

  function renderGatewayStep(gwMode) {
    payCheckoutState.gwMode = gwMode === 'cards' ? 'cards' : 'razorpay';
    const totals = getCheckoutCartTotals();
    const shopName = String(paymentConfig.shopUpiName || 'Frankie Station').trim() || 'Frankie Station';
    const hasRzp = Boolean(String(paymentConfig.razorpayKeyId || '').trim());
    const isCards = payCheckoutState.gwMode === 'cards';

    const gwTitle = document.getElementById('pay-gw-title');
    const gwSub = document.getElementById('pay-gw-sub');
    const gwProvider = document.getElementById('pay-gw-provider');
    const gwMethodLbl = document.getElementById('pay-gw-method-label');
    const gwAmt = document.getElementById('pay-gw-amt');
    const demoNote = document.getElementById('pay-gw-demo-note');
    const submitBtn = document.getElementById('btn-pay-gw-submit');

    if (gwTitle) gwTitle.textContent = isCards ? 'Razorpay Card Checkout' : 'Razorpay Online Checkout';
    if (gwSub) {
      gwSub.textContent = isCards
        ? `Secured by Razorpay • Credit & Debit Cards • ${shopName}`
        : `Secured by Razorpay • UPI, Wallets, Cards & NetBanking • ${shopName}`;
    }
    if (gwProvider) gwProvider.textContent = hasRzp ? 'Razorpay Live/Test' : 'Razorpay (Preview Mode)';
    if (gwMethodLbl) {
      gwMethodLbl.textContent = isCards ? 'Card (Credit / Debit Card)' : 'Razorpay Checkout (All Online Options)';
    }
    if (gwAmt) gwAmt.textContent = `₹${totals.total}`;
    if (demoNote) demoNote.classList.toggle('hidden', hasRzp);

    if (submitBtn) {
      if (hasRzp) {
        submitBtn.textContent = isCards
          ? `Open Razorpay Card Checkout (₹${totals.total}) →`
          : `Open Razorpay Checkout (₹${totals.total}) →`;
      } else {
        submitBtn.textContent = isCards
          ? `Pay ₹${totals.total} via Razorpay Card (Demo) →`
          : `Pay ₹${totals.total} via Razorpay (Demo) →`;
      }
    }

    setPaymentModalStep('gateway');
  }

  function validateCustomerOrderInputs() {
    const nameEl = document.getElementById('cust-name');
    const phoneEl = document.getElementById('cust-phone');
    const custName = nameEl ? nameEl.value.trim() : '';
    const phone = phoneEl ? phoneEl.value.trim() : '';
    const phoneDigits = phone.replace(/\D+/g, '');

    if (!custName) {
      return { ok: false, error: 'Please enter your name for your order token!', focusEl: nameEl };
    }
    if (phoneDigits.length < 10) {
      return { ok: false, error: 'Please enter a valid 10-digit phone number!', focusEl: phoneEl };
    }
    return {
      ok: true,
      custName,
      phone,
      note: (document.getElementById('cust-note') || {}).value ? document.getElementById('cust-note').value.trim() : '',
      orderType: ui.orderType,
    };
  }

  function openCheckoutPaymentModal() {
    if (!ui.cart.length) return;
    const valid = validateCustomerOrderInputs();
    if (!valid.ok) {
      showToast(valid.error, true);
      if (valid.focusEl) valid.focusEl.focus();
      return;
    }
    const custName = valid.custName;
    const phone = valid.phone;
    const note = valid.note;
    const totals = getCheckoutCartTotals();
    const nextToken = menuState.next_order_number || 114;

    payCheckoutState.pendingOrderPayload = {
      custName,
      phone,
      note,
      orderType: ui.orderType,
    };

    const kickerEl = document.getElementById('pay-sum-kicker');
    const custEl = document.getElementById('pay-sum-customer');
    const totalEl = document.getElementById('pay-sum-total');
    if (kickerEl) kickerEl.textContent = `Token #${nextToken} • ${ui.orderType} • ${totals.count} roll${totals.count === 1 ? '' : 's'}`;
    if (custEl) custEl.textContent = phone ? `${custName} • ${phone}` : custName;
    if (totalEl) totalEl.textContent = `₹${totals.total}`;

    setPaymentModalStep('main');
    switchTab('payment');
  }

  function syncProfileToCheckout() {
    const nameEl = document.getElementById('cust-name');
    const phoneEl = document.getElementById('cust-phone');
    const noteEl = document.getElementById('cust-note');

    if (ui.profile.name && !nameEl.value) nameEl.value = ui.profile.name;
    if (ui.profile.phone && !phoneEl.value) phoneEl.value = ui.profile.phone;
    if (ui.profile.note && !noteEl.value) noteEl.value = ui.profile.note;

    const initials = (ui.profile.name || 'FS')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');
    document.getElementById('header-avatar-initials').textContent = initials || 'FS';
    const accAvatar = document.getElementById('acc-avatar-circle');
    if (accAvatar) accAvatar.textContent = initials || 'FS';
    const profAvatar = document.getElementById('prof-avatar-circle');
    if (profAvatar) profAvatar.textContent = (initials || 'F').slice(0, 1);
  }

  function persistProfile(partial = {}) {
    ui.profile = { ...ui.profile, ...partial };
    saveJsonStorage(STORAGE_PROFILE_KEY, ui.profile);
    syncProfileToCheckout();
    renderAccountView();
  }

  function renderLocationUI() {
    const titleEl = document.getElementById('header-loc-title');
    const subEl = document.getElementById('header-location-text');
    const accLocEl = document.getElementById('acc-loc-val');
    const statusCard = document.getElementById('loc-status-card');
    const statusTitle = document.getElementById('loc-status-title');
    const statusCoords = document.getElementById('loc-status-coords');

    const hasLoc = Boolean((ui.location.label || '').trim());
    if (titleEl) {
      titleEl.textContent = hasLoc ? ui.location.label : 'Frankie Station';
    }
    if (subEl) {
      if (!hasLoc) {
        subEl.textContent = 'Tap to detect live location • Pure Veg';
      } else if (ui.location.lat !== null && ui.location.lon !== null) {
        const accPart = ui.location.accuracy ? ` (±${Math.round(ui.location.accuracy)}m)` : '';
        subEl.textContent = `Live GPS • ${Number(ui.location.lat).toFixed(4)}, ${Number(ui.location.lon).toFixed(4)}${accPart}`;
      } else {
        subEl.textContent = 'Saved Customer Location • Pure Veg Kitchen';
      }
    }
    if (accLocEl) {
      accLocEl.textContent = hasLoc ? ui.location.label : 'Detect';
    }
    if (statusCard && statusTitle && statusCoords) {
      statusCard.classList.toggle('hidden', !hasLoc);
      if (hasLoc) {
        statusTitle.textContent = ui.location.source === 'gps' ? 'Live GPS Location Active' : 'Saved Location';
        statusCoords.textContent =
          ui.location.lat !== null && ui.location.lon !== null
            ? `${ui.location.label} • Lat ${Number(ui.location.lat).toFixed(5)}, Lon ${Number(ui.location.lon).toFixed(5)}`
            : ui.location.label;
      }
    }
  }

  function saveLocation(locData) {
    ui.location = {
      title: locData.title || locData.label || 'Frankie Station',
      label: locData.label || '',
      lat: locData.lat !== undefined ? locData.lat : null,
      lon: locData.lon !== undefined ? locData.lon : null,
      accuracy: locData.accuracy !== undefined ? locData.accuracy : null,
      source: locData.source || 'manual',
    };
    saveJsonStorage(STORAGE_LOCATION_KEY, ui.location);
    const manualInp = document.getElementById('loc-manual-input');
    if (manualInp) manualInp.value = ui.location.label || '';
    renderLocationUI();
  }

  function setLocatingState(isBusy) {
    ui.locating = isBusy;
    const btn = document.getElementById('btn-detect-gps');
    const lbl = document.getElementById('btn-detect-gps-label');
    if (btn) btn.disabled = isBusy;
    if (lbl) lbl.textContent = isBusy ? 'Detecting Live GPS...' : 'Use Current Live GPS Location';
  }

  window.onNativeLocationSuccess = function (lat, lon, accuracy, label) {
    setLocatingState(false);
    const numLat = Number(lat);
    const numLon = Number(lon);
    const cleanLabel =
      (label && String(label).trim()) ||
      (Number.isFinite(numLat) && Number.isFinite(numLon)
        ? `GPS (${numLat.toFixed(4)}, ${numLon.toFixed(4)})`
        : 'Live GPS Location');
    saveLocation({
      title: cleanLabel,
      label: cleanLabel,
      lat: Number.isFinite(numLat) ? numLat : null,
      lon: Number.isFinite(numLon) ? numLon : null,
      accuracy: Number.isFinite(Number(accuracy)) ? Number(accuracy) : null,
      source: 'gps',
    });
    showToast(`Live location set: ${cleanLabel}`);
  };

  window.onNativeLocationError = function (message) {
    setLocatingState(false);
    showToast(message || 'Unable to detect GPS location. Enter your area manually.', true);
  };

  function detectLiveLocation() {
    setLocatingState(true);
    if (window.FrankieAndroidBridge && typeof window.FrankieAndroidBridge.requestLiveLocation === 'function') {
      window.FrankieAndroidBridge.requestLiveLocation();
      return;
    }
    if (!navigator.geolocation) {
      setLocatingState(false);
      showToast('GPS is not supported in this browser. Enter your area manually.', true);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const acc = pos.coords.accuracy;
        let label = `GPS (${lat.toFixed(4)}, ${lon.toFixed(4)})`;
        try {
          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 3000);
          const resp = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`,
            { signal: ctrl.signal }
          );
          clearTimeout(tid);
          if (resp.ok) {
            const geo = await resp.json();
            const addr = geo.address || {};
            const parts = [
              addr.suburb || addr.neighbourhood || addr.road || addr.village || addr.town,
              addr.city || addr.state_district || addr.state,
            ].filter(Boolean);
            if (parts.length) label = parts.join(', ');
          }
        } catch {
          // Offline fallback uses numeric coordinates
        }
        window.onNativeLocationSuccess(lat, lon, acc, label);
      },
      (err) => {
        const msg =
          err && err.code === 1
            ? 'Location permission denied. Enter your area or stall note below.'
            : 'Unable to fetch GPS signal right now. Try entering area manually.';
        window.onNativeLocationError(msg);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }

  function resolveThemeValue(themeOpt) {
    if (themeOpt === 'system') {
      const darkPref = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      return darkPref ? 'dark' : 'beige';
    }
    return themeOpt || 'beige';
  }

  function applyTheme(themeOpt, persist = false) {
    ui.theme = themeOpt || 'beige';
    const resolved = resolveThemeValue(ui.theme);
    document.documentElement.dataset.theme = resolved === 'beige' ? '' : resolved;
    document.documentElement.style.colorScheme = resolved === 'dark' ? 'dark' : 'light';
    const themeColor = resolved === 'dark' ? '#120F0D' : resolved === 'light' ? '#FFFFFF' : '#F7F1E7';
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute('content', themeColor);
    });
    if (window.FrankieAndroidBridge && typeof window.FrankieAndroidBridge.setSystemTheme === 'function') {
      try {
        window.FrankieAndroidBridge.setSystemTheme(resolved);
      } catch {
        // Ignore bridge theme sync errors
      }
    }
    if (persist) {
      try {
        localStorage.setItem(STORAGE_THEME_KEY, ui.theme);
      } catch {
        // Ignore storage error
      }
    }
    const labelMap = {
      beige: 'Warm Beige',
      light: 'Light',
      dark: 'Dark',
      system: 'Device',
    };
    const themeValEl = document.getElementById('acc-theme-val');
    if (themeValEl) themeValEl.textContent = labelMap[ui.theme] || 'Warm Beige';
    document.querySelectorAll('.appearance-radio-row[data-theme-opt]').forEach((row) => {
      row.classList.toggle('active', row.dataset.themeOpt === ui.theme);
    });
  }

  try {
    if (window.matchMedia) {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', () => {
          if (ui.theme === 'system') applyTheme('system', false);
        });
      }
    }
  } catch {
    // Ignore media query listener errors
  }

  function applyAccessibilityUI() {
    document.documentElement.dataset.fontScale = ui.settings.largeText ? 'large' : '';
    document.documentElement.dataset.reducedMotion = ui.settings.reducedMotion ? 'true' : '';
    const lgPill = document.getElementById('pill-a11y-largetext');
    if (lgPill) lgPill.classList.toggle('on', Boolean(ui.settings.largeText));
    const rmPill = document.getElementById('pill-a11y-reducedmotion');
    if (rmPill) rmPill.classList.toggle('on', Boolean(ui.settings.reducedMotion));
    const a11yVal = document.getElementById('acc-a11y-val');
    if (a11yVal) {
      a11yVal.textContent = ui.settings.largeText || ui.settings.reducedMotion ? 'Custom' : 'Standard';
    }
  }

  function syncSettingsUI() {
    const orderVal = document.getElementById('set-ordertype-val');
    if (orderVal) {
      orderVal.textContent = ui.settings.defaultOrderType.startsWith('Dine') ? 'Dine-In' : 'Takeaway';
    }
    const autoPill = document.getElementById('pill-set-autorefresh');
    if (autoPill) autoPill.classList.toggle('on', Boolean(ui.settings.autoRefresh));
    const alertsPill = document.getElementById('pill-set-alerts');
    if (alertsPill) alertsPill.classList.toggle('on', Boolean(ui.settings.alerts));
    document.querySelectorAll('.order-type-btn').forEach((b) =>
      b.classList.toggle('active', b.dataset.type === ui.orderType)
    );
    applyAccessibilityUI();
  }

  function persistSettings(partial = {}) {
    ui.settings = { ...ui.settings, ...partial };
    if (partial.defaultOrderType) {
      ui.orderType = partial.defaultOrderType;
    }
    saveJsonStorage(STORAGE_SETTINGS_KEY, ui.settings);
    if (activeTab === 'track') startTrackerPolling();
    syncSettingsUI();
  }

  function renderAccountView() {
    const name = (ui.profile.name || '').trim() || 'Guest Customer';
    const metaParts = [];
    if (ui.profile.phone) metaParts.push(ui.profile.phone);
    if (ui.profile.email) metaParts.push(ui.profile.email);
    if (ui.profile.note) metaParts.push(`Default: ${ui.profile.note}`);

    document.getElementById('acc-display-name').textContent = name;
    document.getElementById('acc-display-meta').textContent =
      metaParts.length ? metaParts.join(' • ') : 'Tap Edit profile to save name, mobile & preferences';
    const roleBadgeEl = document.getElementById('acc-role-badge');
    if (roleBadgeEl) {
      if (ui.currentUser && ui.currentUser.role_label) {
        roleBadgeEl.textContent = ui.currentUser.role_label;
        roleBadgeEl.classList.remove('hidden');
      } else {
        roleBadgeEl.textContent = '';
        roleBadgeEl.classList.add('hidden');
      }
    }

    const orderCount = (myOrders || []).length;
    const totalSpent = (myOrders || []).reduce((acc, o) => acc + Number(o.total || 0), 0);
    document.getElementById('acc-club-main').textContent =
      orderCount > 0
        ? `${orderCount} order${orderCount === 1 ? '' : 's'} placed • ₹${totalSpent} ordered`
        : '0 orders placed from this device yet';

    const normPay = normalizePaymentMethod(ui.profile.defaultPayment);
    const shortPay = normPay.startsWith('UPI')
      ? 'UPI'
      : normPay.startsWith('Card')
      ? 'Card'
      : 'Cash on Delivery';
    document.getElementById('acc-payment-sub').textContent = shortPay;
    document.getElementById('acc-spice-sub').textContent = ui.profile.defaultSpice || 'Medium';
    document.getElementById('acc-orders-count').textContent = String(orderCount);
    document.getElementById('acc-fav-count').textContent = String((ui.favorites || []).length);
    const prefValEl = document.getElementById('acc-pref-val');
    if (prefValEl) prefValEl.textContent = ui.profile.defaultSpice || 'Medium';
    const payRowValEl = document.getElementById('acc-pay-row-val');
    if (payRowValEl) payRowValEl.textContent = shortPay;
    const vcValEl = document.getElementById('acc-vc-mode-val');
    if (vcValEl) {
      vcValEl.textContent =
        ui.vegCheeseMode === 'veg' ? 'Veg Only' : ui.vegCheeseMode === 'cheese' ? 'Cheese Only' : 'All (Veg + Cheese)';
    }
    const fbCountEl = document.getElementById('acc-feedback-count');
    if (fbCountEl) {
      fbCountEl.textContent = String((ui.feedbackList || []).length);
      fbCountEl.classList.toggle('hidden', (ui.feedbackList || []).length === 0);
    }
  }

  /* ==================== PURE VEG FILTER & FULL MENU DROPDOWN ==================== */
  const FILTER_DISPLAY_LABELS = {
    all: 'Full Menu',
    frankies: 'Frankie',
    jain: 'Jain Frankie',
    fries: 'Fries',
    burgers: 'Burger',
    quesadillas: 'Quesadillas',
    special: 'Special',
    under99: 'Under ₹99',
    cheese: 'Cheese',
    fast10: '10-Min',
    favorites: 'Saved',
  };

  function toggleFullMenuDropdown(forceState) {
    const drop = document.getElementById('full-menu-dropdown');
    const btn = document.getElementById('btn-service-full-menu');
    if (!drop) return;
    const shouldOpen = forceState === undefined ? drop.classList.contains('hidden') : Boolean(forceState);
    drop.classList.toggle('hidden', !shouldOpen);
    if (btn) btn.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
  }

  function toggleMenuCatPopup(forceState) {
    const pop = document.getElementById('menu-cat-popup');
    const btn = document.getElementById('btn-menu-cat-picker');
    if (!pop) return;
    const shouldOpen = forceState === undefined ? pop.classList.contains('hidden') : Boolean(forceState);
    pop.classList.toggle('hidden', !shouldOpen);
    if (btn) btn.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
  }

  function scrollDownToMenuGrid() {
    const headEl = document.querySelector('.menu-section-head');
    if (!headEl) return;
    const hdr = document.querySelector('.site-header');
    const offset = (hdr ? hdr.getBoundingClientRect().height : 58) + 8;
    const targetY = Math.max(0, headEl.getBoundingClientRect().top + window.scrollY - offset);
    window.scrollTo({
      top: targetY,
      behavior: ui.settings && ui.settings.reducedMotion ? 'auto' : 'smooth',
    });
  }

  function syncCategoryLabelsUI(filterKey) {
    const key = filterKey || 'all';
    const label = FILTER_DISPLAY_LABELS[key] || 'Full Menu';
    document.querySelectorAll('#full-menu-dropdown .fm-drop-item').forEach((item) => {
      item.classList.toggle('active', item.dataset.fmCat === key);
    });
    document.querySelectorAll('#menu-cat-popup .mc-pop-item').forEach((item) => {
      item.classList.toggle('active', item.dataset.fmCat === key);
    });
    const svcLbl = document.getElementById('service-menu-label');
    if (svcLbl) {
      svcLbl.textContent = label;
    }
    const pickerLbl = document.getElementById('menu-cat-picker-label');
    if (pickerLbl) {
      pickerLbl.textContent = key === 'all' ? 'Full Menu: All' : label;
    }
  }

  function selectFullMenuCategory(filterKey, { scrollToSection = false } = {}) {
    const key = filterKey || 'all';
    toggleFullMenuDropdown(false);
    toggleMenuCatPopup(false);
    syncCategoryLabelsUI(key);
    setVegCheeseMode('all');
    setIconFilter(key, { scrollToMenu: scrollToSection });
  }

  function setVegCheeseMode(mode) {
    const safeMode = mode === 'veg' ? 'veg' : mode === 'cheese' ? 'cheese' : 'all';
    ui.vegCheeseMode = safeMode;
    const card = document.getElementById('veg-cheese-switch');
    if (card) card.dataset.mode = safeMode;
    const capEl = document.getElementById('vc-mode-caption');
    if (capEl) capEl.textContent = safeMode === 'veg' ? 'VEG' : 'ALL';
    renderSpotlight();
    renderMenuGrid();
    renderSearchLivePanel();
    renderAccountView();
  }

  function setIconFilter(filterKey, { scrollToMenu = false } = {}) {
    ui.iconFilter = filterKey;
    document.querySelectorAll('#menu-category-pills .icon-filter-btn').forEach((btn) => {
      const isMatch = btn.dataset.filter === filterKey;
      btn.classList.toggle('active', isMatch);
      if (isMatch && filterKey !== 'all' && typeof btn.scrollIntoView === 'function') {
        try {
          btn.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
        } catch {
          // Ignore scroll fallback
        }
      }
    });
    syncCategoryLabelsUI(filterKey);

    const spotWrap = document.getElementById('spotlight-carousel');
    if (spotWrap) spotWrap.scrollLeft = 0;
    renderSpotlight();
    renderMenuGrid();
    if (scrollToMenu && filterKey !== 'all') {
      scrollDownToMenuGrid();
    }
  }

  function getFilteredItems() {
    const q = ui.search.trim().toLowerCase();
    return (menuState.items || []).filter((item) => {
      // Switchable VEG / CHEESE filter (no Non-Veg ever exists)
      if (ui.vegCheeseMode === 'veg' && !isVegWrapItem(item)) return false;
      if (ui.vegCheeseMode === 'cheese' && !isCheeseItem(item)) return false;

      // Icon filter strip
      if (ui.iconFilter === 'frankies' && !['Veg', 'Paneer & Cheese', 'Special'].includes(item.category)) return false;
      if (ui.iconFilter === 'jain' && item.category !== 'Jain Frankie') return false;
      if (ui.iconFilter === 'quesadillas' && item.category !== 'Quesadillas') return false;
      if (ui.iconFilter === 'fries' && item.category !== 'Fries') return false;
      if (ui.iconFilter === 'burgers' && item.category !== 'Burgers') return false;
      if (ui.iconFilter === 'under99' && item.selling_price > 99) return false;
      if (ui.iconFilter === 'cheese' && !isCheeseItem(item)) return false;
      if (
        ui.iconFilter === 'special' &&
        item.category !== 'Special' &&
        !(item.name || '').toLowerCase().includes('special') &&
        !(item.name || '').toLowerCase().includes('sp.')
      ) {
        return false;
      }
      if (ui.iconFilter === 'fast10' && (item.prep_minutes || 10) > 10) return false;
      if (ui.iconFilter === 'favorites' && !ui.favorites.includes(item.id)) return false;

      // Keyword search
      if (q) {
        const hay = `${item.name} ${item.description || ''} ${item.ingredients_text || ''} ${item.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function updateSpotlightNavState() {
    const wrap = document.getElementById('spotlight-carousel');
    const prevBtn = document.getElementById('btn-spotlight-prev');
    const nextBtn = document.getElementById('btn-spotlight-next');
    const progWrap = document.getElementById('spotlight-progress-wrap');
    const progThumb = document.getElementById('spotlight-progress-thumb');
    if (!wrap) return;

    const maxScroll = Math.max(0, wrap.scrollWidth - wrap.clientWidth);
    const canScroll = maxScroll > 4;
    if (prevBtn) prevBtn.disabled = !canScroll || wrap.scrollLeft <= 2;
    if (nextBtn) nextBtn.disabled = !canScroll || wrap.scrollLeft >= maxScroll - 2;

    if (progWrap && progThumb) {
      progWrap.classList.toggle('hidden', !canScroll);
      if (canScroll) {
        const ratio = Math.max(0, Math.min(1, wrap.scrollLeft / maxScroll));
        progThumb.style.transform = `translateX(${ratio * 32}px)`;
      } else {
        progThumb.style.transform = 'translateX(0px)';
      }
    }
  }

  function scrollSpotlightBy(dir) {
    const wrap = document.getElementById('spotlight-carousel');
    if (!wrap) return;
    const card = wrap.querySelector('.spot-card');
    const gap = 14;
    const cardW = card ? card.getBoundingClientRect().width + gap : 230;
    const cardsPerStep = Math.max(1, Math.floor((wrap.clientWidth * 0.78) / cardW));
    const delta = dir * cardsPerStep * cardW;
    const behavior = ui.settings && ui.settings.reducedMotion ? 'auto' : 'smooth';
    if (typeof wrap.scrollBy === 'function') {
      wrap.scrollBy({ left: delta, behavior });
    } else {
      wrap.scrollLeft += delta;
    }
  }

  function renderSpotlight() {
    const items = getFilteredItems();

    let list = [...items];
    if (ui.spotlightTab === 'top_selling') {
      list.sort((a, b) => Number(b.is_bestseller) - Number(a.is_bestseller) || a.selling_price - b.selling_price);
      document.getElementById('spotlight-hint').textContent = 'Most ordered Frankies at the station';
    } else {
      list = list.filter((it) => (it.prep_minutes || 10) <= 10);
      list.sort((a, b) => (a.prep_minutes || 10) - (b.prep_minutes || 10));
      document.getElementById('spotlight-hint').textContent = 'Ready off the tawa in 10 mins or less';
    }

    const wrap = document.getElementById('spotlight-carousel');
    const prevScrollLeft = wrap ? wrap.scrollLeft : 0;
    if (!list.length) {
      wrap.classList.add('is-empty');
      const catLabel = FILTER_DISPLAY_LABELS[ui.iconFilter] || 'Full Menu';
      const emptyTitle =
        ui.spotlightTab === 'fast10'
          ? `${catLabel === 'Full Menu' ? 'Signature specials' : catLabel} are cooked fresh to order`
          : `No ${catLabel.toLowerCase()} items in this view`;
      const emptySub =
        ui.spotlightTab === 'fast10'
          ? 'Freshly grilled in ~12 mins. Switch to Top Selling or browse Full Tawa Menu below.'
          : 'Tap All Menu to view every freshly cooked item at Frankie Station.';
      wrap.innerHTML = `
        <div class="spot-empty-state">
          <div class="spot-empty-copy">
            <div class="spot-empty-title">${escapeHtml(emptyTitle)}</div>
            <div class="spot-empty-sub">${escapeHtml(emptySub)}</div>
          </div>
          <button type="button" class="btn-outline btn-spot-empty-act" id="btn-spot-empty-switch">${ui.spotlightTab === 'fast10' ? 'Show Top Selling →' : 'Show Full Menu →'}</button>
        </div>
      `;
      updateSpotlightNavState();
      return;
    }

    wrap.classList.remove('is-empty');
    wrap.innerHTML = list
      .map((item) => {
        const isFav = ui.favorites.includes(item.id);
        const inCartQty = getItemQtyInCart(item.id);
        const topLabel = item.is_bestseller ? 'TOP SELLING' : isCheeseItem(item) ? 'CHEESE PICK' : 'PURE VEG';
        const priceBadge = item.selling_price <= 99 ? `ONLY ₹${item.selling_price}` : `AT ₹${item.selling_price}`;
        const addBtnLabel =
          item.category === 'Quesadillas'
            ? '+ Add Quesadilla'
            : item.category === 'Fries'
            ? '+ Add Fries'
            : item.category === 'Burgers'
            ? '+ Add Burger'
            : '+ Add Roll';
        const actionHtml =
          inCartQty > 0
            ? `
              <div class="stepper-pill spot-stepper">
                <button type="button" class="stepper-btn js-card-dec" data-id="${item.id}">−</button>
                <span class="stepper-val">${inCartQty}</span>
                <button type="button" class="stepper-btn js-card-inc" data-id="${item.id}">+</button>
              </div>
            `
            : `<button type="button" class="btn-add-food js-card-add" data-id="${item.id}" style="width:100%;" ${item.available_qty <= 0 ? 'disabled' : ''}>${item.available_qty <= 0 ? 'Sold Out' : addBtnLabel}</button>`;

        return `
          <article class="spot-card">
            <div class="spot-thumb-wrap">
              <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.name)}" />
              <span class="spot-top-badge">${topLabel}</span>
              <button
                type="button"
                class="spot-fav-btn ${isFav ? 'active' : ''} js-toggle-fav"
                data-id="${item.id}"
                aria-label="Favorite ${escapeHtml(item.name)}"
              >${isFav ? '♥' : '♡'}</button>
              <div class="spot-scrim">
                <div class="spot-offer-line">${priceBadge}</div>
                <div class="spot-disclaimer">*Actual product may vary</div>
              </div>
            </div>
            <div class="spot-body">
              <h3 class="spot-title">${escapeHtml(item.name)}</h3>
              <div class="spot-meta">🔥 ${item.prep_minutes || 10} min • ${ui.spotlightTab === 'fast10' ? 'Quick Grill' : 'Top Selling'}</div>
              <div class="spot-cat">${escapeHtml(item.category)} • ${item.available_qty} left</div>
              <div class="spot-action-wrap">${actionHtml}</div>
            </div>
          </article>
        `;
      })
      .join('');

    if (prevScrollLeft > 0) {
      wrap.scrollLeft = prevScrollLeft;
    }
    updateSpotlightNavState();
    window.requestAnimationFrame(updateSpotlightNavState);
  }

  function renderSearchLivePanel() {
    const panel = document.getElementById('search-live-panel');
    const resultsEl = document.getElementById('search-live-results');
    const titleEl = document.getElementById('search-live-title');
    if (!panel || !resultsEl) return;

    const shouldShow = ui.searchOpen || Boolean(ui.search.trim());
    panel.classList.toggle('hidden', !shouldShow);
    if (!shouldShow) return;

    const q = ui.search.trim().toLowerCase();
    const matches = (menuState.items || []).filter((item) => {
      if (ui.vegCheeseMode === 'veg' && !isVegWrapItem(item)) return false;
      if (ui.vegCheeseMode === 'cheese' && !isCheeseItem(item)) return false;
      if (ui.searchType !== 'all' && item.category !== ui.searchType) return false;
      if (!q) return true;
      const hay = `${item.name} ${item.category} ${item.ingredients_text || ''} ${item.description || ''}`.toLowerCase();
      return hay.includes(q);
    });

    titleEl.textContent = q
      ? `${matches.length} menu match${matches.length === 1 ? '' : 'es'} for "${ui.search.trim()}"`
      : `Full Menu & Categories (${matches.length} items)`;

    if (!matches.length) {
      resultsEl.innerHTML = `<div class="search-empty-msg">No Frankie matches that filter. Try another type tab above.</div>`;
      return;
    }

    resultsEl.innerHTML = matches
      .map((item) => {
        const qty = getItemQtyInCart(item.id);
        const btnHtml =
          qty > 0
            ? `<div class="stepper-pill"><button type="button" class="stepper-btn js-card-dec" data-id="${item.id}">−</button><span class="stepper-val">${qty}</span><button type="button" class="stepper-btn js-card-inc" data-id="${item.id}">+</button></div>`
            : `<button type="button" class="btn-add-food js-card-add" data-id="${item.id}" ${item.available_qty <= 0 ? 'disabled' : ''}>+ Add</button>`;
        return `
          <div class="search-result-row">
            <img class="search-res-img" src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.name)}" />
            <div class="search-res-info">
              <div class="search-res-name">${escapeHtml(item.name)}</div>
              <div class="search-res-meta">${escapeHtml(item.category)} • ⏱ ${item.prep_minutes || 10} min • ₹${item.selling_price}</div>
            </div>
            <div class="search-res-actions">
              ${btnHtml}
            </div>
          </div>
        `;
      })
      .join('');
  }

  /* ==================== CART MANAGEMENT ==================== */
  function getItemQtyInCart(itemId) {
    return ui.cart
      .filter((c) => c.menu_item_id === itemId)
      .reduce((acc, c) => acc + c.quantity, 0);
  }

  function pulseElement(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('badge-pop');
    void el.offsetWidth;
    el.classList.add('badge-pop');
  }

  function addItemToCart(itemId, qty = 1, spice = ui.profile.defaultSpice || 'Medium', customNote = '') {
    const item = menuState.items.find((m) => m.id === itemId);
    if (!item) return;

    const already = getItemQtyInCart(itemId);
    if (already + qty > item.available_qty) {
      showToast(`Only ${item.available_qty} ${item.name} available right now`, true);
      return;
    }

    const existing = ui.cart.find(
      (c) => c.menu_item_id === itemId && c.spice_level === spice && c.custom_note === customNote
    );
    if (existing) {
      existing.quantity += qty;
    } else {
      ui.cart.push({ menu_item_id: itemId, quantity: qty, spice_level: spice, custom_note: customNote });
    }
    saveJsonStorage(STORAGE_CART_KEY, ui.cart);
    renderSpotlight();
    renderMenuGrid();
    renderSearchLivePanel();
    renderCart();
    pulseElement('header-cart-badge');
    pulseElement('cart-total');
    pulseElement('mobile-bar-total');
  }

  function adjustCartEntry(idx, delta) {
    const entry = ui.cart[idx];
    if (!entry) return;
    if (delta > 0) {
      const item = menuState.items.find((m) => m.id === entry.menu_item_id);
      if (item && getItemQtyInCart(entry.menu_item_id) + 1 > item.available_qty) {
        showToast(`Only ${item.available_qty} ${item.name} available right now`, true);
        return;
      }
    }
    entry.quantity += delta;
    if (entry.quantity <= 0) {
      ui.cart.splice(idx, 1);
    }
    saveJsonStorage(STORAGE_CART_KEY, ui.cart);
    renderSpotlight();
    renderMenuGrid();
    renderSearchLivePanel();
    renderCart();
  }

  function decrementLastByItemId(itemId) {
    for (let i = ui.cart.length - 1; i >= 0; i--) {
      if (ui.cart[i].menu_item_id === itemId) {
        adjustCartEntry(i, -1);
        return;
      }
    }
  }

  /* ==================== RENDERING ==================== */
  function updateMobileCartBarVisibility() {
    const mobileBar = document.getElementById('mobile-cart-bar');
    if (!mobileBar) return;
    const hasItems = (ui.cart || []).some((c) => menuState.items.some((m) => m.id === c.menu_item_id));
    mobileBar.classList.toggle('hidden', !hasItems || activeTab !== 'menu');
    mobileBar.classList.toggle('in-tray-view', activeTab !== 'menu');
  }

  function renderAll() {
    document.getElementById('kitchen-status-text').textContent = menuState.kitchen_status || 'Kitchen Open';
    document.getElementById('cart-next-token').textContent = `Token #${menuState.next_order_number || 114}`;
    renderSpotlight();
    renderMenuGrid();
    renderSearchLivePanel();
    renderCart();
    renderTrackView();
    renderOrdersView();
    renderAccountView();
  }

  function renderMenuSectionEnder(filteredList) {
    const totalCount = (menuState.items || []).length;
    const shownCount = filteredList.length;
    const isFiltered =
      Boolean(ui.search.trim()) ||
      ui.vegCheeseMode !== 'all' ||
      ui.iconFilter !== 'all';

    const pillEl = document.getElementById('menu-ender-pill');
    const subEl = document.getElementById('menu-ender-sub');
    const resetBtn = document.getElementById('btn-ender-reset-filters');
    if (pillEl) {
      pillEl.textContent = isFiltered
        ? `✦ Showing ${shownCount} of ${totalCount} ✦`
        : `✦ End of Menu (${shownCount} Fresh Items) ✦`;
    }
    if (subEl) {
      subEl.textContent = isFiltered
        ? `Showing ${shownCount} matching item${shownCount === 1 ? '' : 's'} • Tap below to view all ${totalCount} items`
        : `All ${totalCount} Pure Veg Frankies, Jain Rolls, Quesadillas, Fries & Burgers shown above`;
    }
    if (resetBtn) {
      resetBtn.classList.toggle('hidden', !isFiltered);
    }
  }

  function renderMenuSkeletons(count = 4) {
    const grid = document.getElementById('menu-grid');
    if (!grid) return;
    grid.innerHTML = Array.from({ length: count })
      .map(
        () => `
        <div class="fs-skeleton-card" aria-hidden="true">
          <div class="fs-skel-block fs-skel-img"></div>
          <div class="fs-skel-block fs-skel-line-lg"></div>
          <div class="fs-skel-block fs-skel-line-md"></div>
          <div class="fs-skel-block fs-skel-line-sm"></div>
        </div>
      `
      )
      .join('');
  }

  function renderMenuGrid() {
    const list = getFilteredItems();

    const modeTitleMap = {
      all: 'All Pure Veg Menu Items',
      veg: 'Pure Veg Menu (Frankies, Jain, Quesadillas, Fries & Burgers)',
      cheese: 'Cheese & Malai Paneer Specials',
    };
    const iconTitleMap = {
      frankies: 'Pure Veg & Cheese Frankies',
      jain: 'Jain Frankies (No Onion • No Garlic • No Potato)',
      quesadillas: 'Loaded Quesadillas',
      fries: 'Crispy & Loaded Fries',
      burgers: 'Fresh Pure Veg Burgers',
      under99: 'Pocket Friendly Bites Under ₹99',
      cheese: 'Melted Cheese & Paneer Picks',
      special: 'Frankie Station Specials',
      fast10: '10-Min Quick Grill Items',
      favorites: 'Your Saved Favorites',
    };
    document.getElementById('menu-heading').textContent =
      iconTitleMap[ui.iconFilter] || modeTitleMap[ui.vegCheeseMode] || modeTitleMap.all;
    document.getElementById('menu-results-summary').textContent =
      `Showing ${list.length} freshly made item${list.length === 1 ? '' : 's'} (100% Pure Vegetarian)`;

    const grid = document.getElementById('menu-grid');
    if (!list.length) {
      grid.innerHTML = `<div style="grid-column:1/-1;background:#fffdf9;border:1px solid #e6d8c5;border-radius:16px;padding:30px;text-align:center;color:#7c6858;">No Frankies match your current Veg/Cheese or search filter. Click <strong>All</strong> above to see every roll!</div>`;
      renderMenuSectionEnder(list);
      return;
    }

    grid.innerHTML = list
      .map((item) => {
        const inCartQty = getItemQtyInCart(item.id);
        const stockCls = item.available_qty <= 0 ? 'out' : item.available_qty <= 5 ? 'low' : '';
        const stockText =
          item.available_qty <= 0
            ? 'Sold Out'
            : item.available_qty <= 5
            ? `Only ${item.available_qty} left`
            : `${item.available_qty} available`;

        const actionHtml =
          inCartQty > 0
            ? `
              <div class="stepper-pill">
                <button type="button" class="stepper-btn js-card-dec" data-id="${item.id}">−</button>
                <span class="stepper-val">${inCartQty}</span>
                <button type="button" class="stepper-btn js-card-inc" data-id="${item.id}">+</button>
              </div>
            `
            : `<button type="button" class="btn-add-food js-card-add" data-id="${item.id}" ${item.available_qty <= 0 ? 'disabled' : ''}>+ Add</button>`;

        return `
          <article class="food-card">
            <div class="food-img-wrap">
              <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.name)}" />
              ${item.is_bestseller ? `<span class="food-bestseller-tag">🔥 Top Selling</span>` : ''}
              <span class="food-img-disclaimer">*Image for illustration; actual product may vary</span>
              <span class="food-prep-tag">⏱ ${item.prep_minutes || 10} min</span>
            </div>
            <div class="food-body">
              <div class="food-meta-row">
                <span class="food-cat-wrap">
                  <span class="veg-symbol" aria-hidden="true"><span></span></span>
                  <span>${escapeHtml(item.category)}</span>
                  ${isCheeseItem(item) ? `<span class="cheese-pill-mini">CHEESE</span>` : ''}
                </span>
                <span class="stock-badge ${stockCls}">${stockText}</span>
              </div>
              <h3 class="food-title">${escapeHtml(item.name)}</h3>
              <p class="food-desc">${escapeHtml(item.description)}</p>
              <div class="food-footer">
                <span class="food-price">₹${item.selling_price}</span>
                <div class="food-actions">
                  ${actionHtml}
                </div>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
    renderMenuSectionEnder(list);
  }

  function renderCart() {
    ui.cart = ui.cart.filter((c) => menuState.items.some((m) => m.id === c.menu_item_id));
    const totalCount = ui.cart.reduce((acc, c) => acc + c.quantity, 0);
    const headerCartBtn = document.getElementById('btn-header-cart');
    const headerBadge = document.getElementById('header-cart-badge');
    const clearBtn = document.getElementById('btn-clear-cart');
    if (headerCartBtn) {
      headerCartBtn.classList.toggle('has-items', totalCount > 0);
    }
    if (headerBadge) {
      headerBadge.textContent = totalCount;
      headerBadge.classList.toggle('is-zero', totalCount <= 0);
    }
    if (clearBtn) {
      clearBtn.classList.toggle('hidden', totalCount <= 0);
    }

    const emptyCard = document.getElementById('tray-empty-card');
    const drawerEl = document.getElementById('cart-drawer');
    const container = document.getElementById('cart-items-list');
    const placeBtn = document.getElementById('btn-place-order');
    const ctaLabelEl = document.getElementById('btn-checkout-cta');
    const mobileBar = document.getElementById('mobile-cart-bar');
    const enderTrayBtn = document.getElementById('btn-ender-view-tray');
    if (enderTrayBtn) {
      enderTrayBtn.classList.toggle('hidden', totalCount <= 0);
      enderTrayBtn.textContent = totalCount > 0 ? `View Order Tray (${totalCount}) →` : 'View Order Tray →';
    }

    if (!ui.cart.length) {
      if (emptyCard) emptyCard.classList.remove('hidden');
      if (drawerEl) drawerEl.classList.add('hidden');
      if (container) container.innerHTML = '';
      document.getElementById('cart-subtotal').textContent = '₹0';
      document.getElementById('cart-gst').textContent = '₹0';
      document.getElementById('cart-total').textContent = '₹0';
      if (placeBtn) placeBtn.disabled = true;
      if (ctaLabelEl) ctaLabelEl.textContent = 'Place Order →';
      mobileBar.classList.add('hidden');
      return;
    }

    if (emptyCard) emptyCard.classList.add('hidden');
    if (drawerEl) drawerEl.classList.remove('hidden');

    let subtotal = 0;
    container.innerHTML = ui.cart
      .map((entry, idx) => {
        const item = menuState.items.find((m) => m.id === entry.menu_item_id);
        const lineTotal = item.selling_price * entry.quantity;
        subtotal += lineTotal;
        const spice = (entry.spice_level || 'Medium').trim() || 'Medium';
        const note = (entry.custom_note || '').trim();
        const isCustomized = Boolean(note) || spice !== 'Medium';
        const metaBits = [`₹${item.selling_price}`, spice];
        if (note) metaBits.push(note);
        return `
          <div class="cart-row">
            <div class="cart-row-left">
              <div class="cart-row-name">${escapeHtml(item.name)}</div>
              <div class="cart-row-meta ${isCustomized ? 'is-custom' : ''}">${escapeHtml(metaBits.join(' • '))}</div>
              <button
                type="button"
                class="btn-tray-customize js-tray-customize ${isCustomized ? 'is-customized' : ''}"
                data-idx="${idx}"
              >
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 20h9"/>
                  <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>
                </svg>
                <span>Customize Your Frankie</span>
              </button>
            </div>
            <div class="cart-row-right">
              <button type="button" class="stepper-btn js-cart-dec" data-idx="${idx}">−</button>
              <span class="stepper-val">${entry.quantity}</span>
              <button type="button" class="stepper-btn js-cart-inc" data-idx="${idx}">+</button>
              <span class="cart-line-total">₹${lineTotal}</span>
            </div>
          </div>
        `;
      })
      .join('');

    const gst = Math.round(subtotal * 0.05);
    const total = subtotal + gst;
    document.getElementById('cart-subtotal').textContent = `₹${subtotal}`;
    document.getElementById('cart-gst').textContent = `₹${gst}`;
    document.getElementById('cart-total').textContent = `₹${total}`;
    if (placeBtn) placeBtn.disabled = false;
    if (ctaLabelEl && !payCheckoutState.submitting && !payCheckoutState.awaitingNativeUpi) {
      ctaLabelEl.textContent = `Place Order • ₹${total} →`;
    }

    mobileBar.classList.remove('hidden');
    document.getElementById('mobile-bar-count').textContent = `${totalCount} item${totalCount === 1 ? '' : 's'}`;
    document.getElementById('mobile-bar-total').textContent = `₹${total}`;
    updateMobileCartBarVisibility();
  }

  function stepCheckSvg() {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
  }

  function stepSvg(stepNum) {
    if (stepNum === 1) {
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M8 7h8M8 11h8M8 15h5"/></svg>`;
    }
    if (stepNum === 2) {
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>`;
    }
    if (stepNum === 3) {
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/></svg>`;
    }
    if (stepNum === 4) {
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>`;
    }
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>`;
  }

  let trackerLoadingOrderNum = 0;

  function renderTrackView() {
    const chipsBar = document.getElementById('recent-tokens-bar');
    const knownNums = Array.from(new Set([...(ui.savedOrderNums || []), ...(myOrders || []).map((o) => o.order_number)])).slice(0, 6);
    chipsBar.innerHTML = knownNums.length
      ? `<span style="font-size:12px;font-weight:700;color:#7c6858;">Recent Orders:</span>` +
        knownNums
          .map(
            (n) =>
              `<button type="button" class="recent-token-chip ${trackedOrder && trackedOrder.order_number === n ? 'active' : ''} js-pick-track" data-order="${n}">#${n}</button>`
          )
          .join('')
      : '';

    const container = document.getElementById('tracker-stage-container');
    if (trackerLoadingOrderNum && (!trackedOrder || Number(trackedOrder.order_number) !== Number(trackerLoadingOrderNum))) {
      container.innerHTML = `
        <div class="tracker-card fs-tracker-loading-card" role="status" aria-live="polite">
          <div class="fs-tracker-loading-spin" aria-hidden="true"></div>
          <div class="fs-tracker-loading-title">Loading Live Order #${trackerLoadingOrderNum}</div>
          <div class="fs-tracker-loading-sub">Syncing real-time kitchen status...</div>
          <div class="fs-tracker-loading-bars">
            <div class="fs-skel-block fs-skel-line-lg" style="margin:0 auto;"></div>
            <div class="fs-skel-block fs-skel-line-sm" style="margin:0 auto;"></div>
          </div>
        </div>
      `;
      return;
    }

    if (!trackedOrder) {
      if (knownNums.length) {
        fetchTrackOrder(knownNums[0], { silent: true });
        return;
      }
      container.innerHTML = `<div class="tracker-card" style="text-align:center;color:#7c6858;padding:34px;">Enter an Order # above (e.g. <strong>113</strong>) to track your Frankie live.</div>`;
      return;
    }

    const stCls =
      trackedOrder.status === 'Preparing'
        ? 'status-preparing'
        : trackedOrder.status === 'Completed'
        ? 'status-completed'
        : 'status-cancelled';

    const curStep = trackedOrder.status === 'Completed' ? 5 : (trackedOrder.tracker_step || 1);
    const isCancelled = trackedOrder.status === 'Cancelled';
    const isCompleted = !isCancelled && (trackedOrder.status === 'Completed' || curStep >= 5);
    const segsHtml = [1, 2, 3, 4]
      .map((segIdx) => {
        const cls = isCancelled
          ? ''
          : isCompleted || segIdx + 1 < curStep
          ? 'completed'
          : segIdx + 1 === curStep
          ? 'active-in'
          : '';
        return `<div class="stepper-seg ${cls}"></div>`;
      })
      .join('');

    const customItemsHtml = (trackedOrder.items || [])
      .map((it) => {
        const spice = (it.spice_level || 'Medium').trim() || 'Medium';
        const note = (it.custom_note || '').trim();
        const extra = note ? `${spice} • ${note}` : spice;
        const isCustom = Boolean(note) || spice !== 'Medium';
        return `
          <div class="tracker-custom-row">
            <span class="tracker-custom-name">${it.quantity}× ${escapeHtml(it.frankie_name)}</span>
            <span class="tracker-custom-badge ${isCustom ? 'is-custom' : ''}">${escapeHtml(extra)}</span>
          </div>
        `;
      })
      .join('');

    const canCancelTracked = trackedOrder.status === 'Preparing' && trackedOrder.can_cancel !== false;
    const progressSectionHtml = isCancelled
      ? `
        <div class="cancelled-tracker-card">
          <div class="cancelled-tracker-steps">
            <div class="ct-node is-placed">
              <span class="step-circle">${stepCheckSvg()}</span>
              <span class="step-label">Order Placed</span>
              <span class="step-sub">Token #${trackedOrder.order_number} confirmed</span>
            </div>
            <div class="ct-line" aria-hidden="true"></div>
            <div class="ct-node is-cancelled">
              <span class="step-circle">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M18 6 6 18"/><path d="m6 6 12 12"/>
                </svg>
              </span>
              <span class="step-label">Order Cancelled</span>
              <span class="step-sub">Cancelled on App &amp; POS</span>
            </div>
          </div>

          <div class="cancelled-tracker-banner">
            <strong>Order #${trackedOrder.order_number} has been cancelled.</strong>
            <span>This order has been cancelled in the Customer App and Kitchen POS. Craving another fresh Frankie? Reorder in one tap below.</span>
          </div>

          <div class="cancelled-tracker-actions">
            <button type="button" class="btn-primary js-reorder-tracked" data-order="${trackedOrder.order_number}">↻ Reorder These Frankies</button>
            <button type="button" class="btn-outline js-cancelled-to-menu">Browse Menu</button>
          </div>
        </div>
      `
      : `
        <div class="stepper-wrap">
          <div class="stepper-track-segments">${segsHtml}</div>
          ${(
            (trackedOrder.steps && trackedOrder.steps.length
              ? trackedOrder.steps
              : [
                  { step: 1, label: 'Order Received', subtitle: 'Confirmed at counter' },
                  { step: 2, label: 'Order Preparing', subtitle: 'Rolling & grilling fresh' },
                  { step: 3, label: 'Order Ready', subtitle: 'Ready at pickup counter' },
                  { step: 4, label: 'Packed & Quality Check', subtitle: 'Wrapped hot with chutneys' },
                  { step: 5, label: 'Completed / Served', subtitle: 'Handed to customer' },
                ])
          )
            .map((st) => {
              const isDone = isCompleted || st.state === 'done' || st.step < curStep;
              const isCurr = !isDone && (st.state === 'current' || st.step === curStep);
              const cls = isDone ? 'done' : isCurr ? 'current' : '';
              const iconHtml = isDone ? stepCheckSvg() : stepSvg(st.step);
              return `
                <div class="step-node ${cls}">
                  <span class="step-circle">${iconHtml}</span>
                  <span class="step-label">${escapeHtml(st.label)}</span>
                  <span class="step-sub">${escapeHtml(st.subtitle)}</span>
                </div>
              `;
            })
            .join('')}
        </div>
      `;

    container.innerHTML = `
      <div class="tracker-card">
        <div class="tracker-head">
          <div>
            <div class="tracker-meta-badges">
              <span class="order-num-pill">Token #${trackedOrder.order_number}</span>
              <span class="status-pill ${stCls}">${escapeHtml(trackedOrder.status)}</span>
              <span style="font-size:12.5px;color:#7c6858;">${escapeHtml(trackedOrder.time_label)} • ${escapeHtml(trackedOrder.order_type)}</span>
            </div>
            <h3 class="section-heading">${isCancelled ? 'Order Cancelled' : `Order Status: Step ${curStep} of 5`}</h3>
          </div>
          <div class="tracker-head-actions">
            <button type="button" class="btn-outline" id="btn-refresh-track">↻ Refresh</button>
            <button type="button" class="btn-primary" id="btn-track-receipt">View Receipt (₹${trackedOrder.total})</button>
            ${
              canCancelTracked
                ? `<button type="button" class="btn-cancel-order js-cancel-track-order" data-order="${trackedOrder.order_number}">Cancel Order</button>`
                : ''
            }
            <button type="button" class="btn-feedback-mini js-open-order-feedback" data-order="${trackedOrder.order_number}">★ Feedback</button>
          </div>
        </div>

        <div class="tracker-info-grid">
          <div class="tracker-info-box">
            <div class="tracker-info-lbl">Customer Name</div>
            <div class="tracker-info-val">${escapeHtml(trackedOrder.customer_name)}</div>
          </div>
          <div class="tracker-info-box">
            <div class="tracker-info-lbl">Frankies Ordered</div>
            <div class="tracker-info-val">${escapeHtml(trackedOrder.items_summary)}</div>
          </div>
          <div class="tracker-info-box">
            <div class="tracker-info-lbl">Payment Method</div>
            <div class="tracker-info-val">${escapeHtml(trackedOrder.payment_method)}</div>
          </div>
          <div class="tracker-info-box tracker-info-box-custom">
            <div class="tracker-info-lbl">Customizations</div>
            <div class="tracker-info-custom-list">${customItemsHtml || '<span class="tracker-custom-badge">Standard (Medium)</span>'}</div>
          </div>
        </div>

        ${progressSectionHtml}
      </div>
    `;
  }

  function renderOrdersView() {
    const badge = document.getElementById('nav-orders-count');
    badge.textContent = myOrders.length;
    badge.classList.toggle('hidden', myOrders.length === 0);

    const grid = document.getElementById('my-orders-grid');
    if (!myOrders.length) {
      grid.innerHTML = `<div class="order-history-card" style="grid-column:1/-1;text-align:center;color:#7c6858;padding:34px;">No orders found yet. Order a fresh Frankie from the Menu or search by Order # above!</div>`;
      return;
    }

    const ordersEnderPill = document.getElementById('orders-ender-pill');
    if (ordersEnderPill) {
      ordersEnderPill.textContent = `✦ ${myOrders.length} Order${myOrders.length === 1 ? '' : 's'} Shown ✦`;
    }
    grid.innerHTML = myOrders
      .map((o) => {
        const stCls =
          o.status === 'Preparing'
            ? 'status-preparing'
            : o.status === 'Completed'
            ? 'status-completed'
            : 'status-cancelled';
        const canShowCancel = o.status === 'Preparing';
        return `
          <div class="order-history-card">
            <div class="order-card-top">
              <div style="display:flex;align-items:center;gap:8px;">
                <span class="order-num-pill">#${o.order_number}</span>
                <span class="status-pill ${stCls}">${escapeHtml(o.status)}</span>
              </div>
              <strong style="font-size:16px;">₹${o.total}</strong>
            </div>
            <div>
              <div style="font-weight:700;">${escapeHtml(o.customer_name)} • <span style="font-weight:500;color:#7c6858;">${escapeHtml(o.order_type)}</span></div>
              <div style="font-size:12.5px;color:#4b392c;margin-top:4px;">${escapeHtml(o.items_summary)}</div>
              <div style="font-size:11.5px;color:#a69282;margin-top:4px;">${escapeHtml(o.order_date)} • ${escapeHtml(o.time_label)} • ${o.status === 'Cancelled' ? 'Order Cancelled' : `Step ${o.tracker_step}/5`}</div>
            </div>
            <div class="order-card-actions">
              <button type="button" class="btn-primary js-track-order-card" data-order="${o.order_number}">Track Live</button>
              <button type="button" class="btn-outline js-receipt-order-card" data-order="${o.order_number}">Receipt</button>
              <button type="button" class="btn-outline js-reorder-card" data-order="${o.order_number}">↻ Reorder</button>
              ${
                canShowCancel
                  ? `<button type="button" class="btn-cancel-order js-cancel-order-card" data-order="${o.order_number}">Cancel Order</button>`
                  : ''
              }
              <button type="button" class="btn-feedback-mini js-open-order-feedback" data-order="${o.order_number}">★ Feedback</button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  /* ==================== RECEIPT & CUSTOMIZE MODALS ==================== */
  function showReceiptModal(order) {
    ui.lastReceiptOrder = order;
    document.getElementById('receipt-modal-title').textContent = `Token #${order.order_number} Receipt`;
    const customSummaryRows = [];
    const linesHtml = (order.items || [])
      .map((it) => {
        const spice = (it.spice_level || 'Medium').trim() || 'Medium';
        const note = (it.custom_note || '').trim();
        const extra = note ? `${spice} • ${note}` : spice;
        const isCustom = Boolean(note) || spice !== 'Medium';
        if (isCustom) {
          customSummaryRows.push(
            `<div class="receipt-custom-line"><strong>${it.quantity}× ${escapeHtml(it.frankie_name)}:</strong> ${escapeHtml(extra)}</div>`
          );
        }
        return `
          <div class="receipt-line">
            <span>
              <strong>${it.quantity}× ${escapeHtml(it.frankie_name)}</strong>
              ${extra ? `<div class="receipt-item-extra ${isCustom ? 'is-custom' : ''}">${escapeHtml(extra)}</div>` : ''}
            </span>
            <strong>₹${it.line_total}</strong>
          </div>
        `;
      })
      .join('');

    const customSummaryHtml = customSummaryRows.length
      ? `
        <div class="receipt-custom-summary">
          <div class="receipt-custom-title">Customizations Added</div>
          ${customSummaryRows.join('')}
        </div>
      `
      : '';

    const brandLogoEl = document.querySelector('.brand-icon .brand-logo-img');
    const brandLogoSrc = brandLogoEl ? brandLogoEl.getAttribute('src') : '';
    const brandLogoTag = brandLogoSrc
      ? `<img src="${escapeHtml(brandLogoSrc)}" alt="Frankie Station" class="receipt-logo-img" />`
      : '';

    document.getElementById('receipt-paper').innerHTML = `
      <div class="receipt-brand">${brandLogoTag}<span>FRANKIE STATION</span></div>
      <div class="receipt-token-big">Token #${order.order_number} • ${escapeHtml(order.status)}</div>
      <div class="receipt-meta">${escapeHtml(order.customer_name)} • ${escapeHtml(order.order_type)}</div>
      <div class="receipt-meta">${escapeHtml(order.time_label)} • ${escapeHtml(order.payment_method)}</div>
      ${order.table_or_note ? `<div class="receipt-meta">Note: ${escapeHtml(order.table_or_note)}</div>` : ''}
      <div class="receipt-items-box">${linesHtml}</div>
      ${customSummaryHtml}
      <div class="receipt-line receipt-line-muted">
        <span>Subtotal</span>
        <span>₹${order.subtotal}</span>
      </div>
      <div class="receipt-line receipt-line-muted">
        <span>GST (5%)</span>
        <span>₹${order.gst}</span>
      </div>
      <div class="receipt-divider"></div>
      <div class="receipt-grand">
        <span>Grand Total</span>
        <span>₹${order.total}</span>
      </div>
    `;
    openModal('modal-receipt');
  }

  function openCustomizeModal(itemId, cartIdx = null) {
    const entry = cartIdx !== null && cartIdx !== undefined ? ui.cart[cartIdx] : null;
    const targetId = entry ? entry.menu_item_id : itemId;
    const item = menuState.items.find((m) => m.id === targetId);
    if (!item) return;

    const knownPrefs = Array.from(document.querySelectorAll('#mod-pref-chips .pref-chip')).map((c) => c.dataset.pref);
    const parsedPrefs = [];
    const leftoverNotes = [];
    if (entry && entry.custom_note) {
      String(entry.custom_note)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((tok) => {
          if (knownPrefs.includes(tok)) {
            if (!parsedPrefs.includes(tok)) parsedPrefs.push(tok);
          } else {
            leftoverNotes.push(tok);
          }
        });
    }

    ui.modItemId = item.id;
    ui.modCartIdx = entry ? cartIdx : null;
    ui.modQty = entry ? Math.max(1, Number(entry.quantity || 1)) : 1;
    ui.modSpice = entry
      ? (entry.spice_level || 'Medium')
      : (ui.profile.defaultSpice || (item.spice_tag === 'Spicy' ? 'Extra Spicy' : item.spice_tag || 'Medium'));
    ui.modPrefs = parsedPrefs;

    document.getElementById('cust-modal-title').textContent = `Customize ${item.name}`;
    document.getElementById('mod-item-img').src = item.image_url;
    document.getElementById('mod-item-img').alt = item.name;
    document.getElementById('mod-item-name').textContent = item.name;
    document.getElementById('mod-item-price').textContent = `₹${item.selling_price}`;
    document.getElementById('mod-item-desc').textContent = item.ingredients_text || item.description;
    document.getElementById('mod-custom-note').value = leftoverNotes.join(', ');
    document.getElementById('mod-qty-val').textContent = String(ui.modQty);
    const actionPrefix = entry ? 'Save Customization' : 'Add to Cart';
    document.getElementById('mod-add-btn').textContent = `${actionPrefix} — ₹${item.selling_price * ui.modQty}`;

    document.querySelectorAll('#mod-spice-pills .spice-pill').forEach((p) => {
      p.classList.toggle('active', p.dataset.spice === ui.modSpice);
    });
    document.querySelectorAll('#mod-pref-chips .pref-chip').forEach((c) => {
      c.classList.toggle('active', parsedPrefs.includes(c.dataset.pref));
    });
    openModal('modal-customize');
  }

  /* ==================== API CALLS ==================== */
  function handleUnauthorizedResponse(res) {
    if (res && res.status === 401) {
      window.location.href = '/login/';
      return true;
    }
    return false;
  }

  async function fetchTrackOrder(orderNum, { silent = false, showCardLoader = false } = {}) {
    if (!silent) showTopLoader();
    if (!silent || showCardLoader) {
      trackerLoadingOrderNum = Number(orderNum || 0);
      if (activeTab === 'track' && (!trackedOrder || Number(trackedOrder.order_number) !== trackerLoadingOrderNum)) {
        renderTrackView();
      }
    }
    try {
      const res = await fetch(`/api/orders/${orderNum}/`);
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (!silent) showToast(data.error || `Order #${orderNum} not found`, true);
        return;
      }
      trackedOrder = data.order;
      const isOwnOrder =
        (myOrders || []).some(
          (o) =>
            o.order_number === data.order.order_number ||
            (data.order.cloud_doc_id && o.cloud_doc_id === data.order.cloud_doc_id)
        ) ||
        Boolean(
          data.order.cloud_doc_id &&
            (!data.order.customer_uid || (currentUser && data.order.customer_uid === currentUser.uid))
        );
      if (isOwnOrder) {
        myOrders = [
          data.order,
          ...(myOrders || []).filter(
            (o) =>
              o.order_number !== data.order.order_number &&
              !(data.order.cloud_doc_id && o.cloud_doc_id === data.order.cloud_doc_id)
          ),
        ];
      }
      document.getElementById('track-order-input').value = trackedOrder.order_number;
      try {
        localStorage.setItem(STORAGE_TRACKED_NUM_KEY, String(trackedOrder.order_number));
      } catch {
        // Ignore storage error
      }
      if (isOwnOrder && !ui.savedOrderNums.includes(trackedOrder.order_number)) {
        ui.savedOrderNums = [trackedOrder.order_number, ...ui.savedOrderNums].slice(0, 20);
        saveJsonStorage(STORAGE_ORDER_NUMS_KEY, ui.savedOrderNums);
      }
      trackerLoadingOrderNum = 0;
      renderTrackView();
      if (activeTab === 'orders') renderOrdersView();
    } catch {
      if (!silent) showToast('Could not fetch order status', true);
    } finally {
      trackerLoadingOrderNum = 0;
      if (activeTab === 'track' && !trackedOrder) {
        renderTrackView();
      }
      if (!silent) hideTopLoader();
    }
  }

  async function refreshMenuLive({ showLoader = false } = {}) {
    if (showLoader) showTopLoader();
    if (!menuState.items || !menuState.items.length) renderMenuSkeletons(4);
    try {
      const res = await fetch('/api/menu/');
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json();
      if (res.ok && data && data.ok && data.menu && Array.isArray(data.menu.items)) {
        menuState = data.menu;
        const ks = document.getElementById('kitchen-status-text');
        const nt = document.getElementById('cart-next-token');
        if (ks) ks.textContent = menuState.kitchen_status || 'Kitchen Open';
        if (nt) nt.textContent = `Token #${menuState.next_order_number || 114}`;
        renderSpotlight();
        renderMenuGrid();
        renderSearchLivePanel();
        renderCart();
      }
    } catch {
      // Ignore transient network hiccup
    } finally {
      if (showLoader) hideTopLoader();
    }
  }

  async function refreshOrdersLookup(q = '', { showLoader = false } = {}) {
    if (showLoader) showTopLoader();
    const numsParam = (ui.savedOrderNums || []).join(',');
    try {
      const res = await fetch(`/api/orders/lookup/?q=${encodeURIComponent(q)}&numbers=${encodeURIComponent(numsParam)}`);
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json();
      if (res.ok && data.ok) {
        myOrders = data.orders || [];
        const updatedNums = myOrders.map((o) => o.order_number).filter(Boolean);
        if (updatedNums.length) {
          ui.savedOrderNums = Array.from(new Set([...updatedNums, ...(ui.savedOrderNums || [])])).slice(0, 20);
          saveJsonStorage(STORAGE_ORDER_NUMS_KEY, ui.savedOrderNums);
        }
        if (trackedOrder) {
          const matchTracked = myOrders.find(
            (o) =>
              o.order_number === trackedOrder.order_number ||
              (trackedOrder.cloud_doc_id && o.cloud_doc_id && o.cloud_doc_id === trackedOrder.cloud_doc_id)
          );
          if (matchTracked) {
            trackedOrder = matchTracked;
            const trInp = document.getElementById('track-order-input');
            if (trInp) trInp.value = trackedOrder.order_number;
            if (activeTab === 'track') renderTrackView();
          }
        }
        renderOrdersView();
        renderAccountView();
      }
    } catch {
      // Ignore network hiccup
    } finally {
      if (showLoader) hideTopLoader();
    }
  }

  /* ==================== EVENT BINDING ==================== */
  function activateQuickGrillMode() {
    switchTab('menu', { preserveNavHighlight: true });
    document.querySelectorAll('.mbn-btn[data-tab], .mbn-btn[data-service-jump]').forEach((b) =>
      b.classList.toggle('active', b.dataset.serviceJump === 'fast10')
    );
    document.querySelectorAll('.service-tab').forEach((t) =>
      t.classList.toggle('active', t.dataset.service === 'fast10')
    );
    ui.spotlightTab = 'fast10';
    document.querySelectorAll('#spotlight-switcher .seg-btn').forEach((b) =>
      b.classList.toggle('active', b.dataset.spot === 'fast10')
    );
    setVegCheeseMode('all');
    setIconFilter('fast10');
    const spotSec = document.querySelector('.spotlight-section');
    if (spotSec) {
      spotSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function openMenuTopSelling() {
    switchTab('menu');
    toggleFullMenuDropdown(false);
    document.querySelectorAll('.service-tab').forEach((t) =>
      t.classList.toggle('active', t.dataset.service === 'menu')
    );
    ui.spotlightTab = 'top_selling';
    document.querySelectorAll('#spotlight-switcher .seg-btn').forEach((b) =>
      b.classList.toggle('active', b.dataset.spot === 'top_selling')
    );
    selectFullMenuCategory('all', { scrollToSection: false });
    const strip = document.getElementById('menu-category-pills');
    if (strip) strip.scrollLeft = 0;
  }

  function bindEvents() {
    document.querySelectorAll('.top-nav-btn, .mbn-btn[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.tab === 'menu') {
          openMenuTopSelling();
        } else {
          switchTab(btn.dataset.tab);
        }
      });
    });
    document.querySelector('[data-nav="menu"]').addEventListener('click', (e) => {
      e.preventDefault();
      openMenuTopSelling();
    });

    document.getElementById('btn-open-account').addEventListener('click', () => switchTab('account'));
    document.getElementById('btn-header-cart').addEventListener('click', () => switchTab('tray'));
    document.getElementById('btn-mobile-view-cart').addEventListener('click', () => switchTab('tray'));
    const trayBackBtn = document.getElementById('btn-tray-back');
    if (trayBackBtn) trayBackBtn.addEventListener('click', () => switchTab('menu'));
    const trayAddMoreBtn = document.getElementById('btn-tray-add-more');
    if (trayAddMoreBtn) trayAddMoreBtn.addEventListener('click', () => switchTab('menu'));
    const trayBrowseMenuBtn = document.getElementById('btn-tray-browse-menu');
    if (trayBrowseMenuBtn) trayBrowseMenuBtn.addEventListener('click', () => switchTab('menu'));

    // Service Folder Tabs & Full Menu Dropdown
    document.querySelectorAll('.service-tab').forEach((tab) => {
      tab.addEventListener('click', (e) => {
        const svc = tab.dataset.service;
        if (svc === 'menu') {
          e.stopPropagation();
          const wasMenuTab = activeTab === 'menu';
          switchTab('menu');
          document.querySelectorAll('.service-tab').forEach((t) => t.classList.toggle('active', t.dataset.service === 'menu'));
          toggleFullMenuDropdown(wasMenuTab ? undefined : true);
        } else if (svc === 'fast10') {
          toggleFullMenuDropdown(false);
          activateQuickGrillMode();
        } else if (svc === 'dinein') {
          toggleFullMenuDropdown(false);
          document.querySelectorAll('.service-tab').forEach((t) => t.classList.toggle('active', t === tab));
          ui.orderType = 'Dine-In / Stall';
          document.querySelectorAll('.order-type-btn').forEach((b) =>
            b.classList.toggle('active', b.dataset.type === 'Dine-In / Stall')
          );
          switchTab('tray');
          showToast('Order tray set to Dine-In / Stall');
        } else if (svc === 'track') {
          toggleFullMenuDropdown(false);
          document.querySelectorAll('.service-tab').forEach((t) => t.classList.toggle('active', t === tab));
          switchTab('track');
        }
      });
    });

    const fullMenuDrop = document.getElementById('full-menu-dropdown');
    if (fullMenuDrop) {
      fullMenuDrop.addEventListener('click', (e) => {
        const item = e.target.closest('.fm-drop-item[data-fm-cat]');
        if (!item) return;
        selectFullMenuCategory(item.dataset.fmCat, { scrollToSection: true });
      });
    }

    const menuCatBtn = document.getElementById('btn-menu-cat-picker');
    if (menuCatBtn) {
      menuCatBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleFullMenuDropdown(false);
        toggleMenuCatPopup();
      });
    }

    const menuCatPopup = document.getElementById('menu-cat-popup');
    if (menuCatPopup) {
      menuCatPopup.addEventListener('click', (e) => {
        const item = e.target.closest('.mc-pop-item[data-fm-cat]');
        if (!item) return;
        selectFullMenuCategory(item.dataset.fmCat, { scrollToSection: true });
      });
    }

    document.addEventListener('click', (e) => {
      const dd = document.getElementById('full-menu-dropdown');
      if (dd && !dd.classList.contains('hidden')) {
        if (!e.target.closest('#full-menu-dropdown') && !e.target.closest('#btn-service-full-menu')) {
          toggleFullMenuDropdown(false);
        }
      }
      const pop = document.getElementById('menu-cat-popup');
      if (pop && !pop.classList.contains('hidden')) {
        if (!e.target.closest('#menu-cat-picker')) {
          toggleMenuCatPopup(false);
        }
      }
    });

    document.querySelectorAll('.mbn-btn[data-service-jump]').forEach((btn) => {
      btn.addEventListener('click', activateQuickGrillMode);
    });

    // Search Input + Interactive Frankie Types Live Panel
    const searchInputEl = document.getElementById('menu-search');
    function openSearchPanel() {
      ui.searchOpen = true;
      renderSearchLivePanel();
    }
    searchInputEl.addEventListener('focus', openSearchPanel);
    document.getElementById('search-pill-box').addEventListener('click', () => {
      openSearchPanel();
      searchInputEl.focus();
    });
    searchInputEl.addEventListener('input', (e) => {
      ui.search = e.target.value;
      ui.searchOpen = true;
      const box = document.getElementById('search-pill-box');
      if (box) box.classList.toggle('has-value', Boolean(ui.search.trim()));
      renderSearchLivePanel();
      renderMenuGrid();
    });
    document.getElementById('btn-close-search').addEventListener('click', () => {
      ui.searchOpen = false;
      ui.search = '';
      ui.searchType = 'all';
      searchInputEl.value = '';
      const box = document.getElementById('search-pill-box');
      if (box) box.classList.remove('has-value');
      document.querySelectorAll('#search-type-chips .stype-chip').forEach((c) => c.classList.toggle('active', c.dataset.stype === 'all'));
      renderSearchLivePanel();
      renderMenuGrid();
    });
    document.getElementById('search-type-chips').addEventListener('click', (e) => {
      const chip = e.target.closest('.stype-chip');
      if (!chip) return;
      ui.searchType = chip.dataset.stype;
      document.querySelectorAll('#search-type-chips .stype-chip').forEach((c) => c.classList.toggle('active', c === chip));
      renderSearchLivePanel();
    });

    window.addEventListener('scroll', updateMobileCartBarVisibility, { passive: true });
    window.addEventListener('resize', updateMobileCartBarVisibility, { passive: true });

    // Switchable Pure Veg Controls (Guarded when static badge pill is rendered)
    function resetIconFilterForSwitch() {
      if (ui.iconFilter !== 'all') {
        ui.iconFilter = 'all';
        document.querySelectorAll('#menu-category-pills .icon-filter-btn').forEach((b) => {
          b.classList.toggle('active', b.dataset.filter === 'all');
        });
      }
    }

    document.querySelectorAll('.vc-label-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = ui.vegCheeseMode === 'veg' ? 'all' : 'veg';
        resetIconFilterForSwitch();
        setVegCheeseMode(nextMode);
      });
    });
    const vcCycleBtn = document.getElementById('btn-vc-cycle');
    if (vcCycleBtn) {
      vcCycleBtn.addEventListener('click', () => {
        const next = ui.vegCheeseMode === 'veg' ? 'all' : 'veg';
        resetIconFilterForSwitch();
        setVegCheeseMode(next);
      });
    }

    // Icon Filter Strip
    document.getElementById('menu-category-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('.icon-filter-btn[data-filter]');
      if (!btn) return;
      const key = btn.dataset.filter;
      toggleFullMenuDropdown(false);
      toggleMenuCatPopup(false);
      setVegCheeseMode('all');
      setIconFilter(key, { scrollToMenu: key !== 'all' });
    });

    // Empty Spotlight Switch Action
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#btn-spot-empty-switch')) return;
      if (ui.spotlightTab === 'fast10') {
        ui.spotlightTab = 'top_selling';
        document.querySelectorAll('#spotlight-switcher .seg-btn').forEach((b) =>
          b.classList.toggle('active', b.dataset.spot === 'top_selling')
        );
        renderSpotlight();
      } else {
        selectFullMenuCategory('all', { scrollToSection: false });
      }
    });

    // Hero Quick Track & Deal Mini-Cards
    document.getElementById('form-hero-track').addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById('hero-track-input').value.trim();
      if (!val) return;
      switchTab('track');
      fetchTrackOrder(Number(val));
    });

    document.querySelectorAll('.deal-mini-card').forEach((card) => {
      card.addEventListener('click', () => {
        const d = card.dataset.deal;
        if (d === 'under99') {
          setVegCheeseMode('all');
          setIconFilter('under99', { scrollToMenu: true });
        } else if (d === 'cheese') {
          setVegCheeseMode('cheese');
          setIconFilter('cheese', { scrollToMenu: true });
        } else if (d === 'veg') {
          setVegCheeseMode('veg');
          setIconFilter('all', { scrollToMenu: true });
        } else if (d === 'track113') {
          switchTab('track');
          fetchTrackOrder(113);
        }
      });
    });

    // Segmented Switcher: TOP SELLING / FOOD IN 10 MINS + Carousel Arrows
    document.getElementById('spotlight-switcher').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn[data-spot]');
      if (!btn) return;
      ui.spotlightTab = btn.dataset.spot;
      document.querySelectorAll('#spotlight-switcher .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      const spotWrap = document.getElementById('spotlight-carousel');
      if (spotWrap) spotWrap.scrollLeft = 0;
      renderSpotlight();
    });

    const spotPrevBtn = document.getElementById('btn-spotlight-prev');
    const spotNextBtn = document.getElementById('btn-spotlight-next');
    const spotCarouselEl = document.getElementById('spotlight-carousel');
    if (spotPrevBtn) spotPrevBtn.addEventListener('click', () => scrollSpotlightBy(-1));
    if (spotNextBtn) spotNextBtn.addEventListener('click', () => scrollSpotlightBy(1));
    if (spotCarouselEl) spotCarouselEl.addEventListener('scroll', updateSpotlightNavState, { passive: true });
    window.addEventListener('resize', updateSpotlightNavState);

    // Cart & Checkout Controls
    document.querySelectorAll('.order-type-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.orderType = btn.dataset.type;
        document.querySelectorAll('.order-type-btn').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    document.getElementById('btn-clear-cart').addEventListener('click', () => {
      ui.cart = [];
      saveJsonStorage(STORAGE_CART_KEY, ui.cart);
      renderMenuGrid();
      renderCart();
    });

    async function submitCustomerOrder(paymentMethod, busyBtnEl) {
      if (payCheckoutState.submitting || !ui.cart.length) return;
      const ctx = payCheckoutState.pendingOrderPayload || validateCustomerOrderInputs();
      if (!ctx.custName || String(ctx.phone || '').replace(/\D+/g, '').length < 10) {
        switchTab('tray');
        const msg = !ctx.custName ? 'Please enter your name for your order token!' : 'Please enter a valid 10-digit phone number!';
        showToast(msg, true);
        const focusEl = !ctx.custName ? document.getElementById('cust-name') : document.getElementById('cust-phone');
        if (focusEl) focusEl.focus();
        return;
      }

      const payment = String(paymentMethod || 'Cash on Delivery').trim() || 'Cash on Delivery';
      payCheckoutState.submitting = true;
      const prevBtnHtml = busyBtnEl ? busyBtnEl.innerHTML : '';
      if (busyBtnEl) {
        busyBtnEl.disabled = true;
        busyBtnEl.innerHTML = '<span class="fs-btn-spinner" aria-hidden="true"></span><span>Placing Order...</span>';
      }
      const placeBtn = document.getElementById('btn-place-order');
      if (placeBtn) placeBtn.disabled = true;
      showTopLoader();

      try {
        const res = await fetch('/api/orders/place/', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRFToken': getCookie('csrftoken'),
          },
          body: JSON.stringify({
            items: ui.cart,
            customer_name: ctx.custName,
            customer_phone: ctx.phone,
            table_or_note: ctx.note,
            order_type: ctx.orderType,
            payment_method: payment,
          }),
        });
        if (handleUnauthorizedResponse(res)) return;
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Could not place order');
        }

        ui.cart = [];
        saveJsonStorage(STORAGE_CART_KEY, ui.cart);
        document.getElementById('cust-note').value = ui.profile.note || '';
        menuState = data.menu || menuState;
        trackedOrder = data.order;
        try {
          localStorage.setItem(STORAGE_TRACKED_NUM_KEY, String(data.order.order_number));
        } catch {
          // Ignore storage error
        }

        ui.savedOrderNums = [data.order.order_number, ...(ui.savedOrderNums || [])]
          .filter((v, idx, arr) => arr.indexOf(v) === idx)
          .slice(0, 20);
        saveJsonStorage(STORAGE_ORDER_NUMS_KEY, ui.savedOrderNums);

        myOrders = [data.order, ...(myOrders || []).filter((o) => o.order_number !== data.order.order_number)];
        renderAll();
        closeModal('modal-cust-upi-qr');
        if (activeTab === 'payment' || activeTab === 'tray') {
          switchTab('track');
        }
        showReceiptModal(data.order);
        if (ui.settings.alerts && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate(25);
          } catch {
            // Ignore vibration restrictions
          }
        }
        showToast(`Order #${data.order.order_number} confirmed!`);
      } catch (err) {
        showToast(err.message, true);
      } finally {
        payCheckoutState.submitting = false;
        payCheckoutState.awaitingNativeUpi = false;
        hideTopLoader();
        if (busyBtnEl && busyBtnEl !== placeBtn) {
          busyBtnEl.disabled = false;
          busyBtnEl.innerHTML = prevBtnHtml;
        }
        const ctaLabelEl = document.getElementById('btn-checkout-cta');
        if (ctaLabelEl) ctaLabelEl.textContent = getCheckoutBtnLabel();
        renderCart();
      }
    }

    async function launchRazorpayCheckoutOrPreview(gwMode, busyBtn) {
      const keyId = String(paymentConfig.razorpayKeyId || '').trim();
      const isCards = gwMode === 'cards';
      const totals = getCheckoutCartTotals();
      const ctx = payCheckoutState.pendingOrderPayload || {};

      if (!keyId) {
        // Sync modal summary strip before opening gateway preview
        const kickerEl = document.getElementById('pay-sum-kicker');
        const custEl = document.getElementById('pay-sum-customer');
        const totalEl = document.getElementById('pay-sum-total');
        const nextToken = menuState.next_order_number || 114;
        if (kickerEl) kickerEl.textContent = `Token #${nextToken} • ${ui.orderType} • ${totals.count} roll${totals.count === 1 ? '' : 's'}`;
        if (custEl && ctx.custName) custEl.textContent = ctx.phone ? `${ctx.custName} • ${ctx.phone}` : ctx.custName;
        if (totalEl) totalEl.textContent = `₹${totals.total}`;
        renderGatewayStep(gwMode);
        switchTab('payment');
        return;
      }

      const prevHtml = busyBtn ? busyBtn.innerHTML : '';
      if (busyBtn) {
        busyBtn.disabled = true;
        const ctaSpan = busyBtn.querySelector('#btn-checkout-cta');
        if (ctaSpan) ctaSpan.textContent = 'Opening Razorpay...';
        else busyBtn.textContent = 'Opening Razorpay...';
      }
      const loaded = await loadRazorpayCheckoutSdk();
      if (busyBtn) {
        busyBtn.disabled = false;
        busyBtn.innerHTML = prevHtml;
      }

      if (!loaded || !window.Razorpay) {
        showToast('Could not load Razorpay Checkout. Check internet or switch payment method.', true);
        return;
      }

      const opts = {
        key: keyId,
        amount: Math.max(100, Math.round(totals.total * 100)),
        currency: 'INR',
        name: String(paymentConfig.shopUpiName || 'Frankie Station'),
        description: `Order Token #${menuState.next_order_number || ''}`,
        prefill: {
          name: ctx.custName || ui.profile.name || '',
          email: (currentUser && currentUser.email) || ui.profile.email || '',
          contact: ctx.phone || ui.profile.phone || '',
        },
        theme: { color: '#EA580C' },
        handler: (response) => {
          const pid = response && response.razorpay_payment_id ? ` • ${response.razorpay_payment_id}` : '';
          const label = isCards
            ? `Card (Credit / Debit Card${pid})`
            : `Razorpay (${response && response.razorpay_payment_id ? response.razorpay_payment_id : 'Paid'})`;
          submitCustomerOrder(label, busyBtn);
        },
        modal: {
          ondismiss: () => {
            showToast('Payment cancelled — tap Place Order to retry or switch payment.');
          },
        },
      };
      if (isCards) {
        opts.config = {
          display: {
            blocks: { card: { name: 'Pay using Card', instruments: [{ method: 'card' }] } },
            sequence: ['block.card'],
            preferences: { show_default_blocks: false },
          },
        };
      }
      try {
        const rzp = new window.Razorpay(opts);
        rzp.on('payment.failed', (resp) => {
          showToast((resp && resp.error && resp.error.description) || 'Payment failed', true);
        });
        rzp.open();
      } catch (err) {
        showToast('Unable to open Razorpay Checkout: ' + (err.message || err), true);
      }
    }

    // Single Place Order button -> always opens spacious Payment Selection Modal (Cash on Delivery / Online Payments / Cards)
    document.getElementById('btn-place-order').addEventListener('click', () => {
      if (!ui.cart.length) return;
      openCheckoutPaymentModal();
    });

    // Checkout Payment Page Navigation & Handlers
    const backPayBtn = document.getElementById('btn-pay-modal-back');
    if (backPayBtn) {
      backPayBtn.addEventListener('click', () => {
        if (payCheckoutState.step === 'upi') setPaymentModalStep('online');
        else if (payCheckoutState.step === 'gateway') setPaymentModalStep(payCheckoutState.gwMode === 'razorpay' ? 'online' : 'main');
        else if (payCheckoutState.step === 'main') switchTab('tray');
        else setPaymentModalStep('main');
      });
    }

    const codBtn = document.getElementById('btn-pay-choice-cod');
    if (codBtn) {
      codBtn.addEventListener('click', () => {
        submitCustomerOrder('Cash on Delivery', codBtn);
      });
    }

    const onlineChoiceBtn = document.getElementById('btn-pay-choice-online');
    if (onlineChoiceBtn) {
      onlineChoiceBtn.addEventListener('click', () => {
        payCheckoutState.onlineApp = 'gpay';
        payCheckoutState.inlineQrAppLabel = 'UPI (QR Scan)';
        setPaymentModalStep('online');
      });
    }

    const cardsChoiceBtn = document.getElementById('btn-pay-choice-cards');
    if (cardsChoiceBtn) {
      cardsChoiceBtn.addEventListener('click', () => {
        launchRazorpayCheckoutOrPreview('cards', cardsChoiceBtn);
      });
    }

    // Mobile phone / Android APK: launch native UPI app directly (unchanged).
    // Laptop / Desktop: pop up large Scan & Pay UPI QR code directly!
    document.querySelectorAll('#view-payment [data-online-app]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const appKey = btn.dataset.onlineApp;
        if (appKey === 'razorpay') {
          launchRazorpayCheckoutOrPreview('razorpay', btn);
        } else if (!isMobileOrNativeAppDevice()) {
          openCustQrPopupModal(appKey);
        } else {
          renderUpiProcessStep(appKey, { autoTriggerApp: true });
        }
      });
    });

    async function copyMerchantUpiId() {
      const upi = String(paymentConfig.shopUpiId || '').trim();
      if (!upi) return;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(upi);
          showToast(`Copied UPI ID: ${upi}`);
          return;
        }
      } catch {
        // Fallback toast below
      }
      showToast(`UPI ID: ${upi}`);
    }

    const copyUpiBtn = document.getElementById('btn-pay-copy-upi');
    if (copyUpiBtn) copyUpiBtn.addEventListener('click', copyMerchantUpiId);
    const copyLaptopUpiBtn = document.getElementById('btn-cust-copy-upi');
    if (copyLaptopUpiBtn) copyLaptopUpiBtn.addEventListener('click', copyMerchantUpiId);
    const copyModalUpiBtn = document.getElementById('btn-cust-modal-copy-upi');
    if (copyModalUpiBtn) copyModalUpiBtn.addEventListener('click', copyMerchantUpiId);

    const expandCustQrBtn = document.getElementById('btn-cust-expand-upi-qr');
    const inlineCustQrSvg = document.getElementById('pay-laptop-qr-svg');
    if (expandCustQrBtn) {
      expandCustQrBtn.addEventListener('click', () => openCustQrPopupModal(payCheckoutState.onlineApp || 'gpay'));
    }
    if (inlineCustQrSvg) {
      inlineCustQrSvg.addEventListener('click', () => openCustQrPopupModal(payCheckoutState.onlineApp || 'gpay'));
      inlineCustQrSvg.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openCustQrPopupModal(payCheckoutState.onlineApp || 'gpay');
        }
      });
    }

    const laptopQrConfirmBtn = document.getElementById('btn-pay-laptop-qr-confirm');
    if (laptopQrConfirmBtn) {
      laptopQrConfirmBtn.addEventListener('click', () => {
        submitCustomerOrder(payCheckoutState.inlineQrAppLabel || 'UPI (QR Scan)', laptopQrConfirmBtn);
      });
    }

    const modalQrConfirmBtn = document.getElementById('btn-cust-qr-confirm');
    if (modalQrConfirmBtn) {
      modalQrConfirmBtn.addEventListener('click', () => {
        const meta = ONLINE_APP_META[payCheckoutState.onlineApp] || ONLINE_APP_META.gpay;
        submitCustomerOrder(meta.methodLabel || 'UPI (QR Scan)', modalQrConfirmBtn);
      });
    }

    const custQrModalBackdrop = document.getElementById('modal-cust-upi-qr');
    if (custQrModalBackdrop) {
      custQrModalBackdrop.addEventListener('click', (e) => {
        if (e.target === custQrModalBackdrop) closeModal('modal-cust-upi-qr');
      });
    }

    const openUpiAppLink = document.getElementById('btn-pay-upi-open-app');
    if (openUpiAppLink) {
      openUpiAppLink.addEventListener('click', (e) => {
        const totals = getCheckoutCartTotals();
        const upiData = buildUpiParams(totals.total, menuState.next_order_number || 114, '', payCheckoutState.onlineApp);
        if (!upiData.hasRealUpi) {
          e.preventDefault();
          return;
        }
        if (window.FrankieAndroidBridge && typeof window.FrankieAndroidBridge.launchUpiPayment === 'function') {
          e.preventDefault();
          payCheckoutState.awaitingNativeUpi = true;
          payCheckoutState.awaitingNativeMethod = (ONLINE_APP_META[payCheckoutState.onlineApp] || ONLINE_APP_META.gpay).methodLabel;
          window.FrankieAndroidBridge.launchUpiPayment(payCheckoutState.onlineApp, upiData.standardUpiUri);
        }
      });
    }

    const confirmUpiBtn = document.getElementById('btn-pay-upi-confirm');
    if (confirmUpiBtn) {
      confirmUpiBtn.addEventListener('click', () => {
        const meta = ONLINE_APP_META[payCheckoutState.onlineApp] || ONLINE_APP_META.gpay;
        submitCustomerOrder(meta.methodLabel, confirmUpiBtn);
      });
    }

    const gwSubmitBtn = document.getElementById('btn-pay-gw-submit');
    if (gwSubmitBtn) {
      gwSubmitBtn.addEventListener('click', () => {
        const keyId = String(paymentConfig.razorpayKeyId || '').trim();
        const isCards = payCheckoutState.gwMode === 'cards';
        const fallbackMethod = isCards ? 'Card (Credit / Debit Card)' : 'Razorpay (Online)';
        if (!keyId) {
          submitCustomerOrder(fallbackMethod, gwSubmitBtn);
        } else {
          launchRazorpayCheckoutOrPreview(payCheckoutState.gwMode, gwSubmitBtn);
        }
      });
    }

    window.onNativeUpiResult = (status, rawMsg) => {
      const wasAwaiting = payCheckoutState.awaitingNativeUpi;
      const targetMethod = payCheckoutState.awaitingNativeMethod || (ONLINE_APP_META[payCheckoutState.onlineApp] || ONLINE_APP_META.gpay).methodLabel;
      payCheckoutState.awaitingNativeUpi = false;
      const placeBtn = document.getElementById('btn-place-order');
      const ctaLabelEl = document.getElementById('btn-checkout-cta');
      if (placeBtn && ui.cart.length) placeBtn.disabled = false;
      if (ctaLabelEl) ctaLabelEl.textContent = getCheckoutBtnLabel();

      if (!wasAwaiting && payCheckoutState.step !== 'upi') return;
      const st = String(status || '').trim().toUpperCase();
      if (st === 'SUCCESS') {
        submitCustomerOrder(targetMethod, document.getElementById('btn-pay-upi-confirm'));
      } else if (st === 'NO_APP') {
        renderUpiProcessStep(payCheckoutState.onlineApp, { autoTriggerApp: false });
        showToast('No UPI app found on this device — use Cash on Delivery, Cards, or Demo confirm below.', true);
      } else if (st === 'FAILURE' || st === 'FAILED' || st === 'CANCELLED') {
        showToast(rawMsg || 'UPI payment cancelled or failed — tap Place Order to try again.', true);
      }
    };

    // Account / Profile View Controls
    document.getElementById('btn-account-back').addEventListener('click', () => switchTab('menu'));
    document.getElementById('btn-account-help').addEventListener('click', () => openModal('modal-help'));
    document.getElementById('btn-acc-scroll-settings').addEventListener('click', () => {
      syncSettingsUI();
      openModal('modal-app-settings');
    });

    // Live Location Header & Modal Controls
    function openLocationModal() {
      const inp = document.getElementById('loc-manual-input');
      if (inp) inp.value = ui.location.label || '';
      renderLocationUI();
      openModal('modal-location');
    }
    document.getElementById('btn-live-location').addEventListener('click', openLocationModal);
    document.getElementById('row-acc-location').addEventListener('click', openLocationModal);
    document.getElementById('btn-detect-gps').addEventListener('click', detectLiveLocation);
    document.getElementById('form-manual-location').addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById('loc-manual-input').value.trim();
      if (!val) {
        showToast('Enter your area, street, or table note first', true);
        document.getElementById('loc-manual-input').focus();
        return;
      }
      saveLocation({ title: val, label: val, lat: null, lon: null, accuracy: null, source: 'manual' });
      closeModal('modal-location');
      showToast(`Location saved: ${val}`);
    });
    document.querySelectorAll('.js-loc-preset').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.loc;
        saveLocation({ title: val, label: val, lat: null, lon: null, accuracy: null, source: 'manual' });
        closeModal('modal-location');
        showToast(`Location saved: ${val}`);
      });
    });

    // App Settings Rows inside Account
    document.getElementById('row-set-ordertype').addEventListener('click', () => {
      const next = ui.settings.defaultOrderType === 'Takeaway / Parcel' ? 'Dine-In / Stall' : 'Takeaway / Parcel';
      persistSettings({ defaultOrderType: next });
      showToast(`Default order type: ${next}`);
    });
    document.getElementById('row-set-autorefresh').addEventListener('click', () => {
      const next = !ui.settings.autoRefresh;
      persistSettings({ autoRefresh: next });
      showToast(next ? 'Auto-refresh live tracker enabled (3s)' : 'Auto-refresh live tracker paused');
    });
    document.getElementById('row-set-vibration').addEventListener('click', () => {
      const next = !ui.settings.alerts;
      persistSettings({ alerts: next });
      showToast(next ? 'Order alerts enabled' : 'Order alerts muted');
    });

    function openProfilePage() {
      fillProfileFormFields();
      switchTab('profile');
    }

    document.getElementById('btn-toggle-edit-profile').addEventListener('click', openProfilePage);
    document.getElementById('btn-profile-back').addEventListener('click', () => switchTab('account'));
    document.getElementById('prof-avatar-edit-btn').addEventListener('click', () => {
      document.getElementById('prof-input-name').focus();
    });
    document.getElementById('btn-clear-prof-name').addEventListener('click', () => {
      const el = document.getElementById('prof-input-name');
      el.value = '';
      el.focus();
    });
    document.getElementById('btn-focus-prof-phone').addEventListener('click', () => {
      document.getElementById('prof-input-phone').focus();
    });
    document.getElementById('btn-focus-prof-email').addEventListener('click', () => {
      document.getElementById('prof-input-email').focus();
    });
    document.getElementById('form-profile-page').addEventListener('submit', (e) => {
      e.preventDefault();
      persistProfile({
        name: document.getElementById('prof-input-name').value.trim(),
        phone: document.getElementById('prof-input-phone').value.trim(),
        email: document.getElementById('prof-input-email').value.trim(),
        dob: document.getElementById('prof-input-dob').value || '',
        gender: document.getElementById('prof-input-gender').value || '',
        note: document.getElementById('prof-input-note').value.trim(),
      });
      document.getElementById('cust-name').value = ui.profile.name;
      document.getElementById('cust-phone').value = ui.profile.phone;
      document.getElementById('cust-note').value = ui.profile.note;
      switchTab('account');
      showToast('Profile details saved!');
    });

    document.getElementById('tile-acc-tracker').addEventListener('click', () => switchTab('track'));
    document.getElementById('tile-acc-payment').addEventListener('click', () => {
      const idx = PAYMENT_METHODS.indexOf(ui.profile.defaultPayment);
      const nextPay = PAYMENT_METHODS[(idx + 1) % PAYMENT_METHODS.length];
      persistProfile({ defaultPayment: nextPay });
      showToast(`Default payment set to ${nextPay}`);
    });
    document.getElementById('tile-acc-spice').addEventListener('click', () => {
      const idx = SPICE_LEVELS.indexOf(ui.profile.defaultSpice);
      const nextSpice = SPICE_LEVELS[(idx + 1) % SPICE_LEVELS.length];
      persistProfile({ defaultSpice: nextSpice });
      showToast(`Default spice set to ${nextSpice}`);
    });
    document.getElementById('tile-acc-edit').addEventListener('click', openProfilePage);

    // Preferences & Appearance Sheet Modals
    function syncPreferencesModal() {
      document.querySelectorAll('.js-pref-spice').forEach((p) =>
        p.classList.toggle('active', p.dataset.spice === (ui.profile.defaultSpice || 'Medium'))
      );
      document.querySelectorAll('.js-pref-pay').forEach((p) =>
        p.classList.toggle('active', p.dataset.pay === normalizePaymentMethod(ui.profile.defaultPayment || PAYMENT_METHODS[0]))
      );
      document.querySelectorAll('.js-pref-vc').forEach((p) =>
        p.classList.toggle('active', p.dataset.vc === ui.vegCheeseMode)
      );
    }

    document.getElementById('row-acc-manage-prefs').addEventListener('click', () => {
      syncPreferencesModal();
      openModal('modal-preferences');
    });
    document.getElementById('row-acc-payment-row').addEventListener('click', () => {
      syncPreferencesModal();
      openModal('modal-preferences');
    });
    document.querySelectorAll('.js-pref-spice').forEach((btn) => {
      btn.addEventListener('click', () => {
        persistProfile({ defaultSpice: btn.dataset.spice });
        syncPreferencesModal();
        showToast(`Default spice set to ${btn.dataset.spice}`);
      });
    });
    document.querySelectorAll('.js-pref-pay').forEach((btn) => {
      btn.addEventListener('click', () => {
        persistProfile({ defaultPayment: btn.dataset.pay });
        syncPreferencesModal();
        showToast(`Default payment set to ${btn.dataset.pay}`);
      });
    });
    document.querySelectorAll('.js-pref-vc').forEach((btn) => {
      btn.addEventListener('click', () => {
        setVegCheeseMode(btn.dataset.vc);
        syncPreferencesModal();
      });
    });

    document.getElementById('row-acc-appearance').addEventListener('click', () => {
      ui.pendingTheme = ui.theme;
      document.querySelectorAll('.appearance-radio-row[data-theme-opt]').forEach((row) => {
        row.classList.toggle('active', row.dataset.themeOpt === ui.pendingTheme);
      });
      openModal('modal-appearance');
    });
    document.querySelectorAll('.appearance-radio-row[data-theme-opt]').forEach((row) => {
      row.addEventListener('click', () => {
        ui.pendingTheme = row.dataset.themeOpt;
        document.querySelectorAll('.appearance-radio-row[data-theme-opt]').forEach((r) => {
          r.classList.toggle('active', r === row);
        });
      });
    });
    document.getElementById('btn-save-appearance').addEventListener('click', () => {
      applyTheme(ui.pendingTheme, true);
      closeModal('modal-appearance');
      showToast('Appearance preference saved');
    });

    // "More" Card Controls
    function renderFeedbackHistory() {
      const listEl = document.getElementById('fb-history-list');
      const secEl = document.getElementById('fb-history-section');
      if (!listEl || !secEl) return;
      if (!ui.feedbackList.length) {
        secEl.classList.add('hidden');
        listEl.innerHTML = '';
        return;
      }
      secEl.classList.remove('hidden');
      listEl.innerHTML = ui.feedbackList
        .map(
          (f) => `
          <div class="fb-history-item">
            <div class="fb-history-head">
              <span style="font-weight:800;color:#d97706;">${'★'.repeat(f.rating)}${'☆'.repeat(5 - f.rating)}</span>
              <span style="font-weight:600;color:#7c6858;font-size:11px;">${escapeHtml(f.date || '')}</span>
              ${f.order_number ? `<span class="fb-token-pill">Token #${Number(f.order_number)}</span>` : ''}
              <span class="fb-sync-pill ${f.synced ? 'is-synced' : ''}">${f.synced ? '✓ Sent to POS' : 'Saved locally'}</span>
            </div>
            <div style="margin-top:4px;">${escapeHtml(f.comment || 'No comment added')}</div>
          </div>
        `
        )
        .join('');
    }

    async function postFeedbackToServer(entry) {
      try {
        const res = await fetch('/api/feedback/', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRFToken': getCookie('csrftoken'),
          },
          body: JSON.stringify({
            client_feedback_id: entry.id,
            rating: entry.rating,
            comment: entry.comment,
            customer_name: entry.customer_name || ui.profile.name || (currentUser && currentUser.name) || 'Customer',
            customer_phone: entry.customer_phone || ui.profile.phone || '',
            order_number: entry.order_number || null,
            source: window.FrankieAndroidBridge ? 'Android App' : 'Customer Web App',
            date_label: entry.date_label || '',
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok && data.synced !== false) {
          const hit = (ui.feedbackList || []).find((x) => x.id === entry.id);
          if (hit) {
            hit.synced = true;
            saveJsonStorage(STORAGE_FEEDBACK_KEY, ui.feedbackList);
            renderFeedbackHistory();
          }
          return true;
        }
      } catch {
        // Keep local entry queued for retry when online
      }
      return false;
    }

    async function syncUnsentFeedbackQueue() {
      const pending = (ui.feedbackList || []).filter((f) => f && f.id && f.synced === false);
      for (let i = 0; i < pending.length; i += 1) {
        await postFeedbackToServer(pending[i]);
      }
    }

    window.addEventListener('online', () => {
      syncUnsentFeedbackQueue();
    });
    setTimeout(syncUnsentFeedbackQueue, 1200);

    function openFeedbackModal(orderCtx = null) {
      ui.fbOrderContext = orderCtx && Number(orderCtx.order_number) > 0
        ? {
            order_number: Number(orderCtx.order_number),
            customer_name: orderCtx.customer_name || '',
            customer_phone: orderCtx.customer_phone || '',
          }
        : null;
      const titleEl = document.getElementById('feedback-modal-title');
      if (titleEl) {
        titleEl.textContent = ui.fbOrderContext
          ? `Feedback • Token #${ui.fbOrderContext.order_number}`
          : 'Send Feedback';
      }
      renderFeedbackHistory();
      openModal('modal-feedback');
    }

    document.getElementById('row-more-your-feedback').addEventListener('click', () => {
      openFeedbackModal(null);
    });
    document.querySelectorAll('.fb-star-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.fbRating = Number(btn.dataset.star || 5);
        document.querySelectorAll('.fb-star-btn').forEach((b) => {
          b.classList.toggle('active', Number(b.dataset.star) <= ui.fbRating);
        });
      });
    });
    document.getElementById('form-feedback').addEventListener('submit', async (e) => {
      e.preventDefault();
      const comment = document.getElementById('fb-comment-input').value.trim();
      const ctxOrd = ui.fbOrderContext || (myOrders || [])[0] || trackedOrder || null;
      const ordNum = ctxOrd && Number(ctxOrd.order_number) > 0 ? Number(ctxOrd.order_number) : null;
      const now = new Date();
      const entry = {
        id: `fb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        rating: ui.fbRating || 5,
        comment: comment || 'Great Frankie & fast service!',
        date: now.toLocaleDateString(),
        date_label: now.toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
        customer_name: (ctxOrd && ctxOrd.customer_name) || ui.profile.name || (currentUser && currentUser.name) || 'Customer',
        customer_phone: (ctxOrd && ctxOrd.customer_phone) || ui.profile.phone || '',
        order_number: ordNum,
        synced: false,
      };
      ui.fbOrderContext = null;
      ui.feedbackList = [entry, ...(ui.feedbackList || [])].slice(0, 15);
      saveJsonStorage(STORAGE_FEEDBACK_KEY, ui.feedbackList);
      document.getElementById('fb-comment-input').value = '';
      renderFeedbackHistory();
      renderAccountView();
      closeModal('modal-feedback');
      const syncedNow = await postFeedbackToServer(entry);
      showToast(syncedNow ? 'Thank you! Feedback sent to Frankie Station!' : 'Thank you! Feedback saved & will sync when online.');
    });

    document.getElementById('row-more-about').addEventListener('click', () => openModal('modal-about'));
    document.getElementById('row-more-accessibility').addEventListener('click', () => {
      applyAccessibilityUI();
      openModal('modal-accessibility');
    });
    document.getElementById('row-a11y-largetext').addEventListener('click', () => {
      persistSettings({ largeText: !ui.settings.largeText });
    });
    document.getElementById('row-a11y-reducedmotion').addEventListener('click', () => {
      persistSettings({ reducedMotion: !ui.settings.reducedMotion });
    });
    document.getElementById('row-more-logout').addEventListener('click', () => {
      try {
        localStorage.removeItem(STORAGE_ACTIVE_TAB_KEY);
        localStorage.removeItem(STORAGE_TRACKED_NUM_KEY);
      } catch {
        // Ignore cleanup failure
      }
      if (typeof window.frankieCustomerLogout === 'function') {
        window.frankieCustomerLogout();
        return;
      }
      ui.cart = [];
      saveJsonStorage(STORAGE_CART_KEY, []);
      persistProfile({
        name: '',
        phone: '',
        email: '',
        dob: '',
        gender: '',
        note: '',
      });
      document.getElementById('cust-name').value = '';
      document.getElementById('cust-phone').value = '';
      document.getElementById('cust-note').value = '';
      renderAll();
      switchTab('menu');
      showToast('Signed out of customer session');
    });

    document.getElementById('acc-club-card').addEventListener('click', () => openModal('modal-help'));
    document.getElementById('row-acc-vc-mode').addEventListener('click', () => {
      const next = ui.vegCheeseMode === 'all' ? 'veg' : ui.vegCheeseMode === 'veg' ? 'cheese' : 'all';
      setVegCheeseMode(next);
      const lbl = next === 'veg' ? 'Veg Only' : next === 'cheese' ? 'Cheese Only' : 'All (Veg + Cheese)';
      showToast(`Menu filter switched to ${lbl}`);
    });
    document.getElementById('row-acc-orders').addEventListener('click', () => switchTab('orders'));
    document.getElementById('row-acc-favorites').addEventListener('click', () => {
      switchTab('menu');
      setVegCheeseMode('all');
      setIconFilter('favorites');
    });
    document.getElementById('row-acc-kitchen').addEventListener('click', () => openModal('modal-help'));
    document.getElementById('row-acc-veg-info').addEventListener('click', () => openModal('modal-help'));
    document.getElementById('row-acc-reset-prefs').addEventListener('click', () => {
      ui.cart = [];
      ui.favorites = [];
      saveJsonStorage(STORAGE_CART_KEY, []);
      saveJsonStorage(STORAGE_FAV_KEY, []);
      saveJsonStorage(STORAGE_SETTINGS_KEY, {});
      saveJsonStorage(STORAGE_LOCATION_KEY, {});
      ui.settings = {
        defaultOrderType: 'Takeaway / Parcel',
        autoRefresh: true,
        alerts: true,
        largeText: false,
        reducedMotion: false,
      };
      ui.orderType = 'Takeaway / Parcel';
      ui.location = { title: 'Frankie Station', label: '', lat: null, lon: null, accuracy: null, source: '' };
      ui.feedbackList = [];
      saveJsonStorage(STORAGE_FEEDBACK_KEY, []);
      applyTheme('beige', true);
      persistProfile({
        name: '',
        phone: '',
        email: '',
        dob: '',
        gender: '',
        note: '',
        defaultPayment: PAYMENT_METHODS[0],
        defaultSpice: 'Medium',
      });
      document.getElementById('cust-name').value = '';
      document.getElementById('cust-phone').value = '';
      document.getElementById('cust-note').value = '';
      syncSettingsUI();
      renderLocationUI();
      renderAll();
      closeModal('modal-app-settings');
      showToast('Saved app preferences & location cleared');
    });

    // Customize Modal Controls
    document.getElementById('mod-spice-pills').addEventListener('click', (e) => {
      const pill = e.target.closest('.spice-pill');
      if (!pill) return;
      ui.modSpice = pill.dataset.spice;
      document.querySelectorAll('#mod-spice-pills .spice-pill').forEach((p) => p.classList.toggle('active', p === pill));
    });
    document.getElementById('mod-pref-chips').addEventListener('click', (e) => {
      const chip = e.target.closest('.pref-chip');
      if (!chip) return;
      const pref = chip.dataset.pref;
      if (ui.modPrefs.includes(pref)) {
        ui.modPrefs = ui.modPrefs.filter((p) => p !== pref);
        chip.classList.remove('active');
      } else {
        ui.modPrefs.push(pref);
        chip.classList.add('active');
      }
    });
    document.getElementById('mod-qty-dec').addEventListener('click', () => {
      ui.modQty = Math.max(1, ui.modQty - 1);
      const item = menuState.items.find((m) => m.id === ui.modItemId);
      document.getElementById('mod-qty-val').textContent = ui.modQty;
      const prefix = ui.modCartIdx !== null ? 'Save Customization' : 'Add to Cart';
      if (item) document.getElementById('mod-add-btn').textContent = `${prefix} — ₹${item.selling_price * ui.modQty}`;
    });
    document.getElementById('mod-qty-inc').addEventListener('click', () => {
      const item = menuState.items.find((m) => m.id === ui.modItemId);
      const existingRowQty = ui.modCartIdx !== null && ui.cart[ui.modCartIdx] ? Number(ui.cart[ui.modCartIdx].quantity || 0) : 0;
      const otherCartQty = item ? Math.max(0, getItemQtyInCart(item.id) - existingRowQty) : 0;
      if (item && otherCartQty + ui.modQty + 1 > item.available_qty) {
        showToast(`Only ${item.available_qty} available right now`, true);
        return;
      }
      ui.modQty += 1;
      document.getElementById('mod-qty-val').textContent = ui.modQty;
      const prefix = ui.modCartIdx !== null ? 'Save Customization' : 'Add to Cart';
      if (item) document.getElementById('mod-add-btn').textContent = `${prefix} — ₹${item.selling_price * ui.modQty}`;
    });
    document.getElementById('form-customize').addEventListener('submit', (e) => {
      e.preventDefault();
      const customText = document.getElementById('mod-custom-note').value.trim();
      const combinedNote = [...ui.modPrefs, customText].filter(Boolean).join(', ');
      if (ui.modCartIdx !== null && ui.cart[ui.modCartIdx]) {
        const entry = ui.cart[ui.modCartIdx];
        entry.quantity = ui.modQty;
        entry.spice_level = ui.modSpice;
        entry.custom_note = combinedNote;
        const dupIdx = ui.cart.findIndex(
          (c, i) =>
            i !== ui.modCartIdx &&
            c.menu_item_id === entry.menu_item_id &&
            c.spice_level === entry.spice_level &&
            c.custom_note === entry.custom_note
        );
        if (dupIdx !== -1) {
          ui.cart[dupIdx].quantity += entry.quantity;
          ui.cart.splice(ui.modCartIdx, 1);
        }
        saveJsonStorage(STORAGE_CART_KEY, ui.cart);
        renderSpotlight();
        renderMenuGrid();
        renderSearchLivePanel();
        renderCart();
        closeModal('modal-customize');
        ui.modCartIdx = null;
        showToast('Saved Frankie customization in tray');
      } else {
        addItemToCart(ui.modItemId, ui.modQty, ui.modSpice, combinedNote);
        closeModal('modal-customize');
        showToast('Added customized Frankie to tray');
      }
    });

    // Receipt Modal Buttons
    const receiptOrdersBtn = document.getElementById('btn-receipt-orders');
    if (receiptOrdersBtn) {
      receiptOrdersBtn.addEventListener('click', () => {
        closeModal('modal-receipt');
        if (ui.lastReceiptOrder) {
          trackedOrder = ui.lastReceiptOrder;
          try {
            localStorage.setItem(STORAGE_TRACKED_NUM_KEY, String(trackedOrder.order_number));
          } catch {
            // Ignore storage error
          }
        }
        switchTab('orders');
      });
    }

    // Track Search & Orders Search
    document.getElementById('form-track-lookup').addEventListener('submit', (e) => {
      e.preventDefault();
      const num = document.getElementById('track-order-input').value.trim();
      if (num) fetchTrackOrder(Number(num));
    });
    document.getElementById('form-orders-search').addEventListener('submit', (e) => {
      e.preventDefault();
      refreshOrdersLookup(document.getElementById('orders-search-input').value.trim(), { showLoader: true });
    });

    // Section Ender Buttons
    const enderResetBtn = document.getElementById('btn-ender-reset-filters');
    if (enderResetBtn) {
      enderResetBtn.addEventListener('click', () => {
        ui.search = '';
        ui.searchType = 'all';
        const sInp = document.getElementById('menu-search');
        if (sInp) sInp.value = '';
        setVegCheeseMode('all');
        setIconFilter('all');
        const headEl = document.querySelector('.menu-section-head');
        if (headEl) headEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
    const enderTopBtn = document.getElementById('btn-ender-top');
    if (enderTopBtn) {
      enderTopBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    }
    const enderTrayBtn = document.getElementById('btn-ender-view-tray');
    if (enderTrayBtn) {
      enderTrayBtn.addEventListener('click', () => switchTab('tray'));
    }
    const ordersEnderMenuBtn = document.getElementById('btn-orders-ender-menu');
    if (ordersEnderMenuBtn) {
      ordersEnderMenuBtn.addEventListener('click', () => switchTab('menu'));
    }

    // Close Modal Buttons
    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });

    // Delegated Clicks
    document.addEventListener('click', (e) => {
      const target = e.target;

      const favBtn = target.closest('.js-toggle-fav');
      if (favBtn) {
        const fid = Number(favBtn.dataset.id);
        if (ui.favorites.includes(fid)) {
          ui.favorites = ui.favorites.filter((x) => x !== fid);
        } else {
          ui.favorites.push(fid);
        }
        saveJsonStorage(STORAGE_FAV_KEY, ui.favorites);
        renderSpotlight();
        renderAccountView();
        if (ui.iconFilter === 'favorites') renderMenuGrid();
        return;
      }

      const addCard = target.closest('.js-card-add');
      if (addCard) {
        addItemToCart(Number(addCard.dataset.id), 1, ui.profile.defaultSpice || 'Medium', '');
        return;
      }
      const incCard = target.closest('.js-card-inc');
      if (incCard) {
        addItemToCart(Number(incCard.dataset.id), 1, ui.profile.defaultSpice || 'Medium', '');
        return;
      }
      const decCard = target.closest('.js-card-dec');
      if (decCard) {
        decrementLastByItemId(Number(decCard.dataset.id));
        return;
      }
      const trayCustBtn = target.closest('.js-tray-customize');
      if (trayCustBtn) {
        const idx = Number(trayCustBtn.dataset.idx);
        const entry = ui.cart[idx];
        if (entry) openCustomizeModal(entry.menu_item_id, idx);
        return;
      }
      const custBtn = target.closest('.js-open-customize');
      if (custBtn) {
        openCustomizeModal(Number(custBtn.dataset.id));
        return;
      }
      const cartInc = target.closest('.js-cart-inc');
      if (cartInc) {
        adjustCartEntry(Number(cartInc.dataset.idx), 1);
        return;
      }
      const cartDec = target.closest('.js-cart-dec');
      if (cartDec) {
        adjustCartEntry(Number(cartDec.dataset.idx), -1);
        return;
      }
      const pickTrack = target.closest('.js-pick-track');
      if (pickTrack) {
        fetchTrackOrder(Number(pickTrack.dataset.order));
        return;
      }
      if (target.closest('#btn-refresh-track') && trackedOrder) {
        fetchTrackOrder(trackedOrder.order_number);
        return;
      }
      if (target.closest('#btn-track-receipt') && trackedOrder) {
        showReceiptModal(trackedOrder);
        return;
      }
      const trackOrd = target.closest('.js-track-order-card');
      if (trackOrd) {
        switchTab('track');
        fetchTrackOrder(Number(trackOrd.dataset.order));
        return;
      }
      const recOrd = target.closest('.js-receipt-order-card');
      if (recOrd) {
        const ord = myOrders.find((o) => o.order_number === Number(recOrd.dataset.order));
        if (ord) showReceiptModal(ord);
        return;
      }
      const fbOrdBtn = target.closest('.js-open-order-feedback');
      if (fbOrdBtn) {
        const ordNum = Number(fbOrdBtn.dataset.order || 0);
        const ord =
          (trackedOrder && Number(trackedOrder.order_number) === ordNum ? trackedOrder : null) ||
          myOrders.find((o) => Number(o.order_number) === ordNum) ||
          { order_number: ordNum };
        openFeedbackModal(ord);
        return;
      }
      const reord = target.closest('.js-reorder-card');
      if (reord) {
        const ord = myOrders.find((o) => o.order_number === Number(reord.dataset.order));
        if (ord && ord.items) {
          ord.items.forEach((it) => {
            if (it.menu_item_id) {
              addItemToCart(it.menu_item_id, it.quantity, it.spice_level || 'Medium', it.custom_note || '');
            }
          });
          switchTab('tray');
          showToast(`Added items from Order #${ord.order_number} to tray!`);
        }
        return;
      }
      const reordTracked = target.closest('.js-reorder-tracked');
      if (reordTracked) {
        const ord =
          (trackedOrder && trackedOrder.order_number === Number(reordTracked.dataset.order) ? trackedOrder : null) ||
          myOrders.find((o) => o.order_number === Number(reordTracked.dataset.order));
        if (ord && ord.items) {
          ord.items.forEach((it) => {
            if (it.menu_item_id) {
              addItemToCart(it.menu_item_id, it.quantity, it.spice_level || 'Medium', it.custom_note || '');
            }
          });
          switchTab('tray');
          showToast(`Added items from Order #${ord.order_number} to tray!`);
        }
        return;
      }
      if (target.closest('.js-cancelled-to-menu')) {
        switchTab('menu');
        return;
      }
      const cancelBtn = target.closest('.js-cancel-order-card, .js-cancel-track-order');
      if (cancelBtn) {
        handleCancelOrderClick(cancelBtn);
      }
    });
  }

  async function handleCancelOrderClick(cancelBtn) {
    const orderNum = Number(cancelBtn.dataset.order);
    if (!orderNum || cancelBtn.disabled) return;
    const origText = cancelBtn.textContent;
    cancelBtn.disabled = true;
    cancelBtn.innerHTML = '<span class="fs-btn-spinner" aria-hidden="true"></span><span>Cancelling...</span>';
    showTopLoader();

    try {
      const res = await fetch(`/api/orders/${orderNum}/cancel/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRFToken': getCookie('csrftoken'),
        },
        body: '{}',
      });
      if (handleUnauthorizedResponse(res)) return;
      const data = await res.json();

      if (data.order) {
        myOrders = (myOrders || []).map((o) => (o.order_number === orderNum ? data.order : o));
        if (trackedOrder && trackedOrder.order_number === orderNum) {
          trackedOrder = data.order;
        }
      }

      if (!res.ok || !data.ok) {
        renderAll();
        throw new Error(data.error || `Could not cancel Order #${orderNum}`);
      }

      if (data.menu) {
        menuState = data.menu;
      }
      renderAll();
      showToast(`Order #${orderNum} cancelled.`);
    } catch (err) {
      showToast(err.message || `Could not cancel Order #${orderNum}`, true);
    } finally {
      hideTopLoader();
      cancelBtn.disabled = false;
      cancelBtn.textContent = origText;
    }
  }

  function startMicroAnimations() {
    // 1. Zomato-style rotating animated search suggestions
    const words = [
      'Veg Aloo Frankie',
      'Jain Paneer Frankie',
      'Cheese Quesadilla',
      'Peri Peri Fries',
      'Double Cheese Burger',
      'Frankie Station Sp.',
    ];
    let wordIdx = 0;
    const hintEl = document.getElementById('search-anim-hint');
    const wordEl = document.getElementById('search-anim-word');
    if (wordEl) {
      wordEl.textContent = words[0];
      setInterval(() => {
        if (ui.search.trim()) return;
        wordIdx = (wordIdx + 1) % words.length;
        wordEl.textContent = words[wordIdx];
        if (hintEl) {
          hintEl.classList.remove('is-swapping');
          void hintEl.offsetWidth;
          hintEl.classList.add('is-swapping');
        }
      }, 2800);
    }

    // 2. Beige Banner 3-slide carousel with clickable dot indicators
    const slides = [
      {
        kicker: 'CRAFTED FRESH IN BEIGE-GOLD TAWA BUTTER • NO NON-VEG',
        title: 'Fresh Frankies, Quesadillas, Fries & Burgers',
        sub: 'Explore Pure Veg & Jain Frankies, crispy Quesadillas, loaded Fries & Burgers — customize your spice and track live!',
      },
      {
        kicker: 'JAIN FRANKIES • LOADED QUESADILLAS • BURGERS & FRIES',
        title: 'Zero Onion/Garlic Jain Rolls & Mexican Bites',
        sub: 'Dedicated Jain preparation plus sizzling Quesadillas, Peri-Peri & Mac-Cheese Fries, and crispy Veg Burgers.',
      },
      {
        kicker: 'LIVE KITCHEN TOKEN TRACKING • 8–12 MINS PREP',
        title: 'Order Fast & Watch Every Step Live',
        sub: 'Pick Takeaway or Dine-In, get an instant digital token, and follow steps 1 to 5 in real time.',
      },
    ];
    let slideIdx = 0;

    function applyHeroSlide(idx) {
      slideIdx = idx % slides.length;
      const s = slides[slideIdx];
      const copy = document.querySelector('.hero-copy');
      const k = document.getElementById('hero-slide-kicker');
      const t = document.getElementById('hero-slide-title');
      const b = document.getElementById('hero-slide-sub');
      if (k && t && b) {
        k.textContent = s.kicker;
        t.textContent = s.title;
        b.textContent = s.sub;
        if (copy) {
          copy.classList.remove('is-sliding');
          void copy.offsetWidth;
          copy.classList.add('is-sliding');
        }
      }
      document.querySelectorAll('#hero-carousel-dots .hero-dot').forEach((dot, i) => {
        dot.classList.toggle('active', i === slideIdx);
      });
    }

    document.querySelectorAll('#hero-carousel-dots .hero-dot').forEach((dot) => {
      dot.addEventListener('click', () => applyHeroSlide(Number(dot.dataset.slide || 0)));
    });
    setInterval(() => {
      if (activeTab === 'menu') {
        applyHeroSlide(slideIdx + 1);
      }
    }, 5200);
  }

  if (ui.currentUser) {
    if (!ui.profile.name && ui.currentUser.name) ui.profile.name = ui.currentUser.name;
    if (!ui.profile.email && ui.currentUser.email) ui.profile.email = ui.currentUser.email;
  }

  // Keep user on same tab ONLY on an in-session page reload; fresh app open always starts on Menu unless deep-linked
  function extractDeepLinkOrderNumber(rawUrlLike) {
    const src = String(rawUrlLike || '');
    const mPath = src.match(/\/(?:orders\/(\d+)\/track|track\/(\d+))/i);
    if (mPath) return Number(mPath[1] || mPath[2]);
    const qIdx = src.indexOf('?');
    if (qIdx !== -1) {
      try {
        const sp = new URLSearchParams(src.slice(qIdx));
        const qVal = sp.get('track') || sp.get('order');
        if (qVal && /^\d+$/.test(qVal.trim())) return Number(qVal.trim());
      } catch {
        // Ignore query parse error
      }
    }
    return 0;
  }

  let deepLinkOrderNum = extractDeepLinkOrderNumber(window.location.pathname + window.location.search);
  if (!deepLinkOrderNum) {
    try {
      const pendingDeepLink = sessionStorage.getItem('fs_pending_deep_link') || '';
      if (pendingDeepLink) {
        deepLinkOrderNum = extractDeepLinkOrderNumber(pendingDeepLink);
        sessionStorage.removeItem('fs_pending_deep_link');
      }
    } catch {
      // Ignore storage error
    }
  } else {
    try {
      sessionStorage.removeItem('fs_pending_deep_link');
    } catch {
      // Ignore storage error
    }
  }

  const pathnameNow = String(window.location.pathname || '/');
  const explicitRoute =
    Boolean(deepLinkOrderNum) ||
    pathnameNow.startsWith('/track') ||
    pathnameNow.startsWith('/orders') ||
    pathnameNow.startsWith('/account');
  if (deepLinkOrderNum) {
    activeTab = 'track';
    if (!trackedOrder || Number(trackedOrder.order_number) !== Number(deepLinkOrderNum)) {
      const matchLocal = (myOrders || []).find(
        (o) => Number(o.order_number) === Number(deepLinkOrderNum) || Number(o.provisional_number) === Number(deepLinkOrderNum)
      );
      trackedOrder = matchLocal || null;
    }
  } else if (!explicitRoute) {
    const navEntries =
      window.performance && typeof window.performance.getEntriesByType === 'function'
        ? window.performance.getEntriesByType('navigation')
        : [];
    const navEntry = navEntries && navEntries.length ? navEntries[0] : null;
    const isReload = Boolean(
      (navEntry && navEntry.type === 'reload') ||
        (window.performance && window.performance.navigation && window.performance.navigation.type === 1)
    );
    if (isReload) {
      try {
        const savedTab = sessionStorage.getItem(SESSION_ACTIVE_TAB_KEY);
        if (savedTab && ['menu', 'tray', 'track', 'orders', 'account', 'profile'].includes(savedTab)) {
          activeTab = savedTab;
        } else if (savedTab === 'payment') {
          activeTab = ui.cart && ui.cart.length ? 'tray' : 'menu';
        }
      } catch {
        // Ignore storage error
      }
    } else {
      activeTab = 'menu';
      try {
        sessionStorage.removeItem(SESSION_ACTIVE_TAB_KEY);
      } catch {
        // Ignore storage error
      }
    }
  }
  if (!deepLinkOrderNum && !trackedOrder) {
    try {
      const savedTracked = Number(localStorage.getItem(STORAGE_TRACKED_NUM_KEY) || 0);
      if (savedTracked) {
        trackedOrder =
          (myOrders || []).find(
            (o) => Number(o.order_number) === savedTracked || Number(o.provisional_number) === savedTracked
          ) || null;
      }
    } catch {
      // Ignore storage error
    }
  }

  let bootDeepLinkHandledAt = 0;
  let activeDeepLinkToken = 0;

  async function openDeepLinkTracker(orderNum, { isBoot = false } = {}) {
    const num = Number(orderNum || 0);
    if (!num) {
      switchTab('track');
      if (isBoot) hideAppLoader();
      return;
    }

    const token = ++activeDeepLinkToken;
    showAppLoader(`Opening Live Tracker for Order #${num}...`, 'Live Order Tracker');
    const inp = document.getElementById('track-order-input');
    if (inp) inp.value = String(num);

    if (!trackedOrder || Number(trackedOrder.order_number) !== num) {
      trackedOrder = null;
    }
    trackerLoadingOrderNum = num;
    switchTab('track', { skipTrackFetch: true });

    const minDelay = new Promise((resolve) => setTimeout(resolve, 220));
    const maxCap = new Promise((resolve) => setTimeout(resolve, 3500));
    await Promise.all([
      Promise.race([fetchTrackOrder(num, { showCardLoader: true }), maxCap]),
      minDelay,
    ]);
    if (token === activeDeepLinkToken) {
      hideAppLoader(true);
    }
  }

  window.openOrderTrackerFromLink = function (orderNum) {
    const num = Number(orderNum || 0);
    if (
      num &&
      bootDeepLinkHandledAt &&
      Date.now() - bootDeepLinkHandledAt < 1800 &&
      Number(deepLinkOrderNum) === num &&
      activeTab === 'track'
    ) {
      return;
    }
    openDeepLinkTracker(num, { isBoot: false });
  };

  applyTheme(ui.theme, false);
  syncProfileToCheckout();
  syncSettingsUI();
  renderLocationUI();
  renderAll();
  switchTab(activeTab || 'menu', { skipTrackFetch: Boolean(deepLinkOrderNum) });
  bindEvents();
  startMicroAnimations();
  startLiveCustomerPolling();
  if (deepLinkOrderNum) {
    bootDeepLinkHandledAt = Date.now();
    openDeepLinkTracker(deepLinkOrderNum, { isBoot: true });
  } else {
    hideAppLoader();
  }
})();
