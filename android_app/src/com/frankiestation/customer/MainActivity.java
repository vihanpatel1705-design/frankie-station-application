package com.frankiestation.customer;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.location.Address;
import android.location.Geocoder;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Looper;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;

public class MainActivity extends Activity {

    private static final String PREFS_NAME = "fs_customer_prefs";
    private static final String KEY_SERVER_URL = "live_server_url";
    private static final String KEY_PENDING_GOOGLE_USER = "pending_google_user_json";
    private static final String KEY_SYSTEM_THEME = "system_theme_mode";
    private static final String OFFLINE_URL = "file:///android_asset/www/index.html";
    private static final int REQ_LOCATION_CODE = 1001;
    private static final int REQ_UPI_PAY = 1002;

    private FrameLayout root;
    private WebView webView;
    private SharedPreferences prefs;
    private GeolocationPermissions.Callback pendingGeoCallback;
    private String pendingGeoOrigin;
    private boolean pendingNativeLocRequest = false;
    private GoogleAuthHelper googleAuthHelper;
    private NativeCredentialAuth nativeCredentialAuth;
    private boolean pageFinished = false;
    private boolean connectingManualServerUrl = false;
    private int pendingDeepLinkOrder = 0;

    @SuppressWarnings("deprecation")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);

        root = new FrameLayout(this);

        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                if (Build.VERSION.SDK_INT >= 30) {
                    Insets sys = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                    );
                    Insets ime = insets.getInsets(WindowInsets.Type.ime());
                    int bottomPad = Math.max(sys.bottom, ime.bottom);
                    v.setPadding(sys.left, sys.top, sys.right, bottomPad);
                    return WindowInsets.CONSUMED;
                } else {
                    v.setPadding(
                        insets.getSystemWindowInsetLeft(),
                        insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(),
                        insets.getSystemWindowInsetBottom()
                    );
                    return insets.consumeSystemWindowInsets();
                }
            }
        });

        webView = new WebView(this);
        applySystemBarTheme(prefs.getString(KEY_SYSTEM_THEME, "beige"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        if (Build.VERSION.SDK_INT >= 26) {
            root.setDefaultFocusHighlightEnabled(false);
            webView.setDefaultFocusHighlightEnabled(false);
        }

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(false);
        settings.setTextZoom(100);

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                if (hasLocationPermission()) {
                    callback.invoke(origin, true, false);
                } else {
                    pendingGeoOrigin = origin;
                    pendingGeoCallback = callback;
                    requestPermissions(
                        new String[]{
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION
                        },
                        REQ_LOCATION_CODE
                    );
                }
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request != null ? request.getUrl() : null;
                if (uri == null) return false;
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.US) : "";
                String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.US) : "";
                if ("upi".equals(scheme) || "tez".equals(scheme) || "phonepe".equals(scheme) || "paytmmp".equals(scheme)) {
                    String appKey = "other";
                    if ("tez".equals(scheme)) appKey = "gpay";
                    else if ("phonepe".equals(scheme)) appKey = "phonepe";
                    else if ("paytmmp".equals(scheme)) appKey = "paytm";
                    startNativeUpiIntent(appKey, uri.toString());
                    return true;
                }
                if ("frankiestation".equals(scheme) || "frankie-station-dc4a1.web.app".equals(host)) {
                    int ordNum = extractTrackOrderFromUri(uri);
                    if (ordNum > 0) {
                        pendingDeepLinkOrder = ordNum;
                        deliverDeepLinkOrderIfReady(view.getUrl());
                        return true;
                    }
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageFinished = true;
                deliverPendingGoogleAuthIfReady();
                deliverDeepLinkOrderIfReady(url);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    String failingUrl = request.getUrl() != null ? request.getUrl().toString() : "";
                    String currentUrl = view.getUrl() != null ? view.getUrl() : "";
                    String checkUrl = !failingUrl.isEmpty() ? failingUrl : currentUrl;
                    if (!checkUrl.startsWith("file:///")) {
                        prefs.edit().remove(KEY_SERVER_URL).apply();
                        if (connectingManualServerUrl) {
                            connectingManualServerUrl = false;
                            Toast.makeText(
                                MainActivity.this,
                                "Could not reach that Django server. Switched to Offline Mode.",
                                Toast.LENGTH_SHORT
                            ).show();
                        }
                        pageFinished = false;
                        view.loadUrl(OFFLINE_URL);
                    }
                }
            }
        });

        googleAuthHelper = new GoogleAuthHelper();
        nativeCredentialAuth = new NativeCredentialAuth();
        handleReturnIntent(getIntent());

        webView.addJavascriptInterface(new FrankieBridge(), "FrankieAndroidBridge");
        root.addView(
            webView,
            new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        );
        setContentView(root);
        root.requestApplyInsets();

        String savedUrl = prefs.getString(KEY_SERVER_URL, "").trim();
        String startUrl = (savedUrl.startsWith("http://") || savedUrl.startsWith("https://"))
            ? savedUrl
            : OFFLINE_URL;
        if (pendingDeepLinkOrder > 0) {
            startUrl = appendTrackQuery(startUrl, pendingDeepLinkOrder);
        }
        webView.loadUrl(startUrl);
    }

    private boolean hasLocationPermission() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_LOCATION_CODE) {
            boolean granted = false;
            if (grantResults != null) {
                for (int r : grantResults) {
                    if (r == PackageManager.PERMISSION_GRANTED) {
                        granted = true;
                        break;
                    }
                }
            }
            if (pendingGeoCallback != null) {
                pendingGeoCallback.invoke(pendingGeoOrigin, granted, false);
                pendingGeoCallback = null;
                pendingGeoOrigin = null;
            }
            if (pendingNativeLocRequest) {
                pendingNativeLocRequest = false;
                if (granted) {
                    fetchAndSendNativeLocation();
                } else {
                    sendLocationErrorToJs("Location permission denied. Enable it in phone Settings or enter area manually.");
                }
            }
        }
    }

    @SuppressWarnings({"MissingPermission", "deprecation"})
    private void fetchAndSendNativeLocation() {
        try {
            LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) {
                sendLocationErrorToJs("Location service unavailable on device.");
                return;
            }
            boolean gpsOn = lm.isProviderEnabled(LocationManager.GPS_PROVIDER);
            boolean netOn = lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
            if (!gpsOn && !netOn) {
                sendLocationErrorToJs("Phone GPS is turned off. Turn on Location or type your area manually.");
                return;
            }

            Location best = null;
            String[] providers = new String[]{
                LocationManager.GPS_PROVIDER,
                LocationManager.NETWORK_PROVIDER,
                LocationManager.PASSIVE_PROVIDER
            };
            for (String p : providers) {
                try {
                    Location cand = lm.getLastKnownLocation(p);
                    if (cand != null && (best == null || cand.getTime() > best.getTime())) {
                        best = cand;
                    }
                } catch (Exception ignored) {
                }
            }

            if (best != null) {
                resolveAndDeliverLocation(best);
                return;
            }

            String activeProvider = netOn ? LocationManager.NETWORK_PROVIDER : LocationManager.GPS_PROVIDER;
            lm.requestSingleUpdate(activeProvider, new LocationListener() {
                @Override
                public void onLocationChanged(Location location) {
                    if (location != null) {
                        resolveAndDeliverLocation(location);
                    } else {
                        sendLocationErrorToJs("Unable to read GPS fix yet. Please try again.");
                    }
                }
            }, Looper.getMainLooper());
        } catch (Exception e) {
            sendLocationErrorToJs("Could not detect live GPS. Try entering your location manually.");
        }
    }

    @SuppressWarnings("deprecation")
    private void resolveAndDeliverLocation(final Location loc) {
        final double lat = loc.getLatitude();
        final double lon = loc.getLongitude();
        final float acc = loc.getAccuracy();

        new Thread(() -> {
            String label = "";
            try {
                Geocoder geocoder = new Geocoder(MainActivity.this, Locale.getDefault());
                List<Address> list = geocoder.getFromLocation(lat, lon, 1);
                if (list != null && !list.isEmpty()) {
                    Address a = list.get(0);
                    StringBuilder sb = new StringBuilder();
                    String part1 = a.getSubLocality() != null ? a.getSubLocality() : a.getThoroughfare();
                    if (part1 == null || part1.isEmpty()) part1 = a.getFeatureName();
                    String part2 = a.getLocality() != null ? a.getLocality() : a.getSubAdminArea();
                    if (part1 != null && !part1.isEmpty()) sb.append(part1);
                    if (part2 != null && !part2.isEmpty() && !part2.equals(part1)) {
                        if (sb.length() > 0) sb.append(", ");
                        sb.append(part2);
                    }
                    label = sb.toString().trim();
                }
            } catch (Exception ignored) {
            }
            final String finalLabel = label;
            runOnUiThread(() -> sendLocationToJs(lat, lon, acc, finalLabel));
        }).start();
    }

    private void sendLocationToJs(double lat, double lon, float acc, String label) {
        if (webView == null) return;
        String safe = (label == null ? "" : label).replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ");
        String js = String.format(
            Locale.US,
            "if(window.onNativeLocationSuccess){window.onNativeLocationSuccess(%.6f,%.6f,%.1f,'%s');}",
            lat, lon, acc, safe
        );
        webView.evaluateJavascript(js, null);
    }

    private void sendLocationErrorToJs(String msg) {
        if (webView == null) return;
        String safe = (msg == null ? "Location error" : msg).replace("\\", "\\\\").replace("'", "\\'");
        String js = "if(window.onNativeLocationError){window.onNativeLocationError('" + safe + "');}";
        webView.evaluateJavascript(js, null);
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleReturnIntent(intent);
    }

    @SuppressWarnings("deprecation")
    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_UPI_PAY) {
            String rawResp = data != null ? data.getStringExtra("response") : "";
            String lower = rawResp != null ? rawResp.toLowerCase(Locale.US) : "";
            String status = "CANCELLED";
            if (resultCode == RESULT_OK && (lower.contains("status=success") || lower.contains("status=submitted"))) {
                status = "SUCCESS";
            } else if (lower.contains("status=failure") || lower.contains("status=failed")) {
                status = "FAILURE";
            }
            sendUpiResultToJs(status, rawResp != null ? rawResp : "");
        }
    }

    @SuppressWarnings("deprecation")
    private void startNativeUpiIntent(String appKey, String upiUri) {
        try {
            // Normalize custom app schemes to standard NPCI upi://pay so onActivityResult returns payment status reliably
            String normalized = upiUri != null ? upiUri.trim() : "";
            normalized = normalized.replaceFirst("^(tez|phonepe|paytmmp)://upi/pay", "upi://pay");
            normalized = normalized.replaceFirst("^(phonepe|paytmmp)://pay", "upi://pay");
            Uri uri = Uri.parse(normalized);
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            String pkg = null;
            if ("gpay".equals(appKey)) {
                pkg = "com.google.android.apps.nbu.paisa.user";
            } else if ("phonepe".equals(appKey)) {
                pkg = "com.phonepe.app";
            } else if ("paytm".equals(appKey)) {
                pkg = "net.one97.paytm";
            }
            PackageManager pm = getPackageManager();
            if (pkg != null) {
                intent.setPackage(pkg);
                if (intent.resolveActivity(pm) == null) {
                    intent = new Intent(Intent.ACTION_VIEW, uri);
                }
            }
            if (intent.resolveActivity(pm) == null) {
                sendUpiResultToJs("NO_APP", "No UPI app installed on this device.");
            } else if (pkg == null) {
                Intent chooser = Intent.createChooser(intent, "Pay with UPI App");
                startActivityForResult(chooser, REQ_UPI_PAY);
            } else {
                startActivityForResult(intent, REQ_UPI_PAY);
            }
        } catch (ActivityNotFoundException e) {
            sendUpiResultToJs("NO_APP", "No UPI app installed on this device.");
        } catch (Exception e) {
            sendUpiResultToJs("FAILURE", e.getMessage() != null ? e.getMessage() : "Could not launch UPI app");
        }
    }

    private void sendUpiResultToJs(String status, String msg) {
        if (webView == null) return;
        String s1 = (status == null ? "CANCELLED" : status).replace("\\", "\\\\").replace("'", "\\'");
        String s2 = (msg == null ? "" : msg).replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ");
        String js = "if(window.onNativeUpiResult){window.onNativeUpiResult('" + s1 + "','" + s2 + "');}";
        webView.evaluateJavascript(js, null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        deliverPendingGoogleAuthIfReady();
    }

    @Override
    protected void onDestroy() {
        if (googleAuthHelper != null) {
            googleAuthHelper.stop();
        }
        super.onDestroy();
    }

    private String appendTrackQuery(String baseUrl, int orderNum) {
        if (baseUrl == null || orderNum <= 0) return baseUrl;
        String sep = baseUrl.contains("?") ? "&" : "?";
        return baseUrl + sep + "track=" + orderNum;
    }

    private int extractTrackOrderFromUri(Uri uri) {
        if (uri == null) return 0;
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.US);
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.US);
        List<String> segs = uri.getPathSegments();
        if ("frankiestation".equals(scheme)) {
            if ("track".equals(host) && segs != null && !segs.isEmpty()) {
                try {
                    return Integer.parseInt(segs.get(0).replaceAll("[^0-9]", ""));
                } catch (Exception ignored) {
                }
            }
        }
        String qTrack = uri.getQueryParameter("track");
        if (qTrack != null && qTrack.matches("\\d+")) {
            try {
                return Integer.parseInt(qTrack);
            } catch (Exception ignored) {
            }
        }
        if (segs != null) {
            for (int i = 0; i < segs.size(); i++) {
                if ("orders".equalsIgnoreCase(segs.get(i)) && i + 1 < segs.size() && segs.get(i + 1).matches("\\d+")) {
                    try {
                        return Integer.parseInt(segs.get(i + 1));
                    } catch (Exception ignored) {
                    }
                }
                if ("track".equalsIgnoreCase(segs.get(i)) && i + 1 < segs.size() && segs.get(i + 1).matches("\\d+")) {
                    try {
                        return Integer.parseInt(segs.get(i + 1));
                    } catch (Exception ignored) {
                    }
                }
            }
        }
        return 0;
    }

    private void deliverDeepLinkOrderIfReady(String currentUrl) {
        if (webView == null || !pageFinished || pendingDeepLinkOrder <= 0) {
            return;
        }
        if (currentUrl != null && (currentUrl.contains("login.html") || currentUrl.contains("signup.html"))) {
            return;
        }
        int targetOrder = pendingDeepLinkOrder;
        pendingDeepLinkOrder = 0;
        String js = "if(window.openOrderTrackerFromLink){window.openOrderTrackerFromLink(" + targetOrder + ");}";
        webView.evaluateJavascript(js, null);
    }

    private void handleReturnIntent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data == null) return;
        if ("com.frankiestation.customer".equals(data.getScheme())) {
            String host = data.getHost() == null ? "" : data.getHost();
            if ("auth-cancel".equals(host)) {
                if (googleAuthHelper != null) {
                    googleAuthHelper.stop();
                }
                prefs.edit().remove(KEY_PENDING_GOOGLE_USER).apply();
                sendGoogleErrorToJs("Google Sign-In cancelled.");
            } else if ("auth-done".equals(host)) {
                if (googleAuthHelper != null) {
                    googleAuthHelper.stop();
                }
                deliverPendingGoogleAuthIfReady();
            }
            return;
        }
        int deepOrder = extractTrackOrderFromUri(data);
        if (deepOrder > 0) {
            pendingDeepLinkOrder = deepOrder;
            if (pageFinished && webView != null) {
                deliverDeepLinkOrderIfReady(webView.getUrl());
            }
        }
    }

    private void launchDirectCredentialGoogleAuth(String firebaseConfigJson) {
        if (nativeCredentialAuth == null) {
            nativeCredentialAuth = new NativeCredentialAuth();
        }
        prefs.edit().remove(KEY_PENDING_GOOGLE_USER).apply();
        nativeCredentialAuth.signIn(this, firebaseConfigJson, new NativeCredentialAuth.Callback() {
            @Override
            public void onSuccess(String verifiedUserJson) {
                prefs.edit().putString(KEY_PENDING_GOOGLE_USER, verifiedUserJson).commit();
                runOnUiThread(() -> deliverPendingGoogleAuthIfReady());
            }

            @Override
            public void onConfigNeeded(String reason) {
                runOnUiThread(() -> sendGoogleConfigNeededToJs(reason));
            }

            @Override
            public void onCancelled() {
                // Error details follow cleanly if needed
            }

            @Override
            public void onError(String message) {
                runOnUiThread(() -> sendGoogleErrorToJs(message));
            }
        });
    }

    private void launchBrowserGoogleAuth(String firebaseConfigJson) {
        if (googleAuthHelper == null) {
            googleAuthHelper = new GoogleAuthHelper();
        }
        prefs.edit().remove(KEY_PENDING_GOOGLE_USER).apply();
        googleAuthHelper.start(this, firebaseConfigJson, new GoogleAuthHelper.AuthCallback() {
            @Override
            public void onSuccess(String verifiedUserJson) {
                prefs.edit().putString(KEY_PENDING_GOOGLE_USER, verifiedUserJson).commit();
                runOnUiThread(() -> deliverPendingGoogleAuthIfReady());
            }

            @Override
            public void onError(String message) {
                runOnUiThread(() -> sendGoogleErrorToJs(message));
            }
        });
    }

    private void deliverPendingGoogleAuthIfReady() {
        if (webView == null || !pageFinished || prefs == null) {
            return;
        }
        String pending = prefs.getString(KEY_PENDING_GOOGLE_USER, "");
        if (pending == null || pending.isEmpty()) {
            return;
        }
        prefs.edit().remove(KEY_PENDING_GOOGLE_USER).apply();
        if (googleAuthHelper != null) {
            googleAuthHelper.stop();
        }
        String encoded = Base64.encodeToString(pending.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
        String js =
            "(function(){try{"
            + "var bin=atob('" + encoded + "');"
            + "var bytes=new Uint8Array(bin.length);for(var i=0;i<bin.length;i++){bytes[i]=bin.charCodeAt(i);}"
            + "var raw=(typeof TextDecoder!=='undefined')?new TextDecoder('utf-8').decode(bytes):bin;"
            + "if(window.onNativeGoogleAuthSuccess){window.onNativeGoogleAuthSuccess(raw);}"
            + "else{localStorage.setItem('fs_apk_auth_user_v1',raw);window.location.replace('index.html');}"
            + "}catch(e){if(window.onNativeGoogleAuthError){window.onNativeGoogleAuthError('Login callback error: '+e);}}})();";
        webView.evaluateJavascript(js, null);
    }

    private void sendGoogleErrorToJs(String msg) {
        if (webView == null || !pageFinished) return;
        String safe = (msg == null ? "" : msg)
            .replace("\\", "\\\\")
            .replace("'", "\\'")
            .replace("\n", " ");
        String js = "if(window.onNativeGoogleAuthError){window.onNativeGoogleAuthError('" + safe + "');}";
        webView.evaluateJavascript(js, null);
    }

    private void sendGoogleConfigNeededToJs(String reason) {
        if (webView == null || !pageFinished) return;
        String safe = (reason == null ? "" : reason)
            .replace("\\", "\\\\")
            .replace("'", "\\'")
            .replace("\n", " ");
        String js = "if(window.onNativeGoogleAuthConfigNeeded){window.onNativeGoogleAuthConfigNeeded('" + safe + "');}";
        webView.evaluateJavascript(js, null);
    }

    @SuppressWarnings("deprecation")
    private void applySystemBarTheme(String mode) {
        boolean isDark = "dark".equals(mode);
        boolean isLight = "light".equals(mode);
        int topColor = isDark
            ? Color.parseColor("#120F0D")
            : (isLight ? Color.parseColor("#FFFFFF") : Color.parseColor("#F1E3CE"));
        int navColor = isDark
            ? Color.parseColor("#120F0D")
            : (isLight ? Color.parseColor("#F8FAFC") : Color.parseColor("#F7F1E7"));

        getWindow().setStatusBarColor(topColor);
        getWindow().setNavigationBarColor(navColor);
        if (Build.VERSION.SDK_INT >= 29) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }
        if (root != null) {
            root.setBackgroundColor(navColor);
        }
        if (webView != null) {
            webView.setBackgroundColor(navColor);
        }

        View decor = getWindow().getDecorView();
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController ctrl = decor.getWindowInsetsController();
            if (ctrl != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                ctrl.setSystemBarsAppearance(isDark ? 0 : mask, mask);
            }
        } else if (Build.VERSION.SDK_INT >= 26) {
            int flags = decor.getSystemUiVisibility();
            int lightFlags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            decor.setSystemUiVisibility(isDark ? (flags & ~lightFlags) : (flags | lightFlags));
        } else if (Build.VERSION.SDK_INT >= 23) {
            int flags = decor.getSystemUiVisibility();
            decor.setSystemUiVisibility(
                isDark ? (flags & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR) : (flags | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR)
            );
        }
    }

    public class FrankieBridge {
        @JavascriptInterface
        public boolean startGoogleSignIn(final String firebaseConfigJson) {
            runOnUiThread(() -> launchDirectCredentialGoogleAuth(firebaseConfigJson));
            return true;
        }

        @JavascriptInterface
        public boolean startBrowserGoogleSignIn(final String firebaseConfigJson) {
            runOnUiThread(() -> launchBrowserGoogleAuth(firebaseConfigJson));
            return true;
        }

        @JavascriptInterface
        public void clearGoogleCredentialState() {
            if (nativeCredentialAuth != null) {
                nativeCredentialAuth.clearState(MainActivity.this);
            }
        }
        @JavascriptInterface
        public String getServerUrl() {
            return prefs.getString(KEY_SERVER_URL, "");
        }

        @JavascriptInterface
        public void setServerUrl(final String rawUrl) {
            final String cleaned = rawUrl == null ? "" : rawUrl.trim();
            if (!cleaned.isEmpty() && !cleaned.startsWith("http://") && !cleaned.startsWith("https://")) {
                runOnUiThread(() -> Toast.makeText(
                    MainActivity.this,
                    "URL must start with http:// or https://",
                    Toast.LENGTH_SHORT
                ).show());
                return;
            }
            prefs.edit().putString(KEY_SERVER_URL, cleaned).apply();
            runOnUiThread(() -> {
                if (cleaned.isEmpty()) {
                    connectingManualServerUrl = false;
                    Toast.makeText(MainActivity.this, "Switched to Offline Built-in Storefront", Toast.LENGTH_SHORT).show();
                    webView.loadUrl(OFFLINE_URL);
                } else {
                    connectingManualServerUrl = true;
                    Toast.makeText(MainActivity.this, "Connecting to " + cleaned, Toast.LENGTH_SHORT).show();
                    webView.loadUrl(cleaned);
                }
            });
        }

        @JavascriptInterface
        public void requestLiveLocation() {
            runOnUiThread(() -> {
                if (hasLocationPermission()) {
                    fetchAndSendNativeLocation();
                } else {
                    pendingNativeLocRequest = true;
                    requestPermissions(
                        new String[]{
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION
                        },
                        REQ_LOCATION_CODE
                    );
                }
            });
        }

        @JavascriptInterface
        public boolean launchUpiPayment(final String appKey, final String upiUri) {
            runOnUiThread(() -> startNativeUpiIntent(appKey, upiUri));
            return true;
        }

        @JavascriptInterface
        public void setSystemTheme(final String mode) {
            final String clean = "dark".equals(mode) ? "dark" : ("light".equals(mode) ? "light" : "beige");
            prefs.edit().putString(KEY_SYSTEM_THEME, clean).apply();
            runOnUiThread(() -> applySystemBarTheme(clean));
        }

        @JavascriptInterface
        public void printReceipt() {
            runOnUiThread(() -> {
                try {
                    PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                    if (pm != null && webView != null) {
                        PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter("Frankie Station Receipt");
                        pm.print("Frankie Station Receipt", adapter, new PrintAttributes.Builder().build());
                    }
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Print unavailable on this device", Toast.LENGTH_SHORT).show();
                }
            });
        }
    }
}
