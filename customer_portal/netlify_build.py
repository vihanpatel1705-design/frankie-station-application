import hashlib
import json
import os
import re
import shutil
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
STORE_DIR = BASE_DIR / 'store'
NETLIFY_SRC = BASE_DIR / 'netlify'
OUT_DIR = BASE_DIR / 'netlify_site'


def read_firebase_web_config():
    env_vals = {}
    env_path = BASE_DIR / '.env'
    if env_path.is_file():
        for raw_line in env_path.read_text(encoding='utf-8').splitlines():
            line = raw_line.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            k, v = line.split('=', 1)
            env_vals[k.strip()] = v.strip().strip('"').strip("'")

    def pick(key):
        return (os.environ.get(key) or env_vals.get(key) or '').strip()

    cfg = {
        'apiKey': pick('FIREBASE_API_KEY'),
        'authDomain': pick('FIREBASE_AUTH_DOMAIN'),
        'projectId': pick('FIREBASE_PROJECT_ID'),
        'storageBucket': pick('FIREBASE_STORAGE_BUCKET'),
        'messagingSenderId': pick('FIREBASE_MESSAGING_SENDER_ID'),
        'appId': pick('FIREBASE_APP_ID'),
    }
    configured = bool(cfg['apiKey'] and cfg['authDomain'] and cfg['projectId'] and cfg['appId'])
    hint = (
        'Add FIREBASE_API_KEY, FIREBASE_AUTH_DOMAIN, FIREBASE_PROJECT_ID, and FIREBASE_APP_ID '
        'in Netlify -> Site configuration -> Environment variables, then trigger a redeploy.'
    )
    pay_cfg = {
        'shopUpiId': pick('SHOP_UPI_ID'),
        'shopUpiName': pick('SHOP_UPI_NAME') or 'Frankie Station',
        'razorpayKeyId': pick('RAZORPAY_KEY_ID'),
    }
    return cfg, configured, hint, pay_cfg


def json_script(element_id, payload):
    encoded = json.dumps(payload).replace('</', '<\\/')
    return f'<script id="{element_id}" type="application/json">{encoded}</script>'


def build_netlify_site():
    if OUT_DIR.exists():
        shutil.rmtree(OUT_DIR)
    (OUT_DIR / 'css').mkdir(parents=True, exist_ok=True)
    (OUT_DIR / 'js').mkdir(parents=True, exist_ok=True)
    (OUT_DIR / 'images').mkdir(parents=True, exist_ok=True)

    shutil.copy2(STORE_DIR / 'static' / 'store' / 'css' / 'customer.css', OUT_DIR / 'css' / 'customer.css')
    shutil.copy2(STORE_DIR / 'static' / 'store' / 'js' / 'upi_qr.js', OUT_DIR / 'js' / 'upi_qr.js')
    shutil.copy2(STORE_DIR / 'static' / 'store' / 'js' / 'customer.js', OUT_DIR / 'js' / 'customer.js')
    shutil.copy2(NETLIFY_SRC / 'cloud_bridge.js', OUT_DIR / 'js' / 'cloud_bridge.js')
    shutil.copy2(NETLIFY_SRC / 'netlify_api.js', OUT_DIR / 'js' / 'netlify_api.js')
    shutil.copy2(NETLIFY_SRC / 'netlify_auth.js', OUT_DIR / 'js' / 'netlify_auth.js')

    h = hashlib.sha256()
    for built_asset in (
        OUT_DIR / 'css' / 'customer.css',
        OUT_DIR / 'js' / 'upi_qr.js',
        OUT_DIR / 'js' / 'customer.js',
        OUT_DIR / 'js' / 'cloud_bridge.js',
        OUT_DIR / 'js' / 'netlify_api.js',
        OUT_DIR / 'js' / 'netlify_auth.js',
    ):
        h.update(built_asset.read_bytes())
    asset_ver = h.hexdigest()[:10]

    for ext in ('*.jpg', '*.png'):
        for img in (STORE_DIR / 'static' / 'store' / 'images').glob(ext):
            shutil.copy2(img, OUT_DIR / 'images' / img.name)
    for icon in (NETLIFY_SRC / 'icons').glob('*.png'):
        shutil.copy2(icon, OUT_DIR / 'images' / icon.name)

    shutil.copy2(NETLIFY_SRC / 'manifest.webmanifest', OUT_DIR / 'manifest.webmanifest')
    shutil.copy2(NETLIFY_SRC / 'sw.js', OUT_DIR / 'sw.js')

    pwa_head_tags = (
        '  <meta name="mobile-web-app-capable" content="yes" />\n'
        '  <meta name="apple-mobile-web-app-capable" content="yes" />\n'
        '  <meta name="apple-mobile-web-app-title" content="Frankie Station" />\n'
        '  <link rel="manifest" href="/manifest.webmanifest" />\n'
        '  <link rel="icon" type="image/png" sizes="192x192" href="/images/icon-192.png" />\n'
        '  <link rel="apple-touch-icon" href="/images/icon-192.png" />'
    )
    sw_reg_script = (
        "  <script>if('serviceWorker' in navigator){"
        "window.addEventListener('load',function(){"
        "navigator.serviceWorker.register('/sw.js').catch(function(){});"
        "});}</script>"
    )

    fb_cfg, fb_configured, fb_hint, pay_cfg = read_firebase_web_config()

    # Build static storefront index.html
    idx = (STORE_DIR / 'templates' / 'store' / 'index.html').read_text(encoding='utf-8')
    idx = idx.replace('{% load static %}\n', '').replace('{% load static %}\r\n', '')
    idx = re.sub(r"\{%\s*static\s+'store/([^']+)'\s*%\}(?:\?v=[^\"'\s>]+)?", r'/\1', idx)
    early_guard = (
        '<script>(function(){try{'
        'var d=String(window.location.pathname||"")+String(window.location.search||"");'
        'if(/\\/(?:orders\\/\\d+\\/track|track\\/\\d+)/i.test(d)||/[?&](?:track|order)=\\d+/i.test(d)){'
        'try{sessionStorage.setItem("fs_pending_deep_link",d);}catch(_s){}'
        '}'
        'var r=localStorage.getItem("fs_netlify_auth_user_v1");'
        'var u=r?JSON.parse(r):null;if(!u||!u.uid||!u.emailVerified){window.location.replace("/login.html");}}'
        'catch(_e){window.location.replace("/login.html");}})();</script>'
    )
    idx = idx.replace('  <title>', '  ' + early_guard + '\n  <title>', 1)
    idx = idx.replace(
        '{{ firebase_web_config|json_script:"firebase-web-config" }}',
        json_script('firebase-web-config', fb_cfg),
    )
    idx = idx.replace(
        '{{ firebase_configured|json_script:"firebase-configured" }}',
        json_script('firebase-configured', fb_configured),
    )
    idx = idx.replace(
        '{{ payment_config|json_script:"payment-config" }}',
        json_script('payment-config', pay_cfg),
    )
    idx = re.sub(r'\s*\{\{\s*(?:initial_|current_user|firebase_)[^}]+\}\}\s*', '\n  ', idx)
    idx = re.sub(
        r'<script[^>]*src="/js/firebase_auth\.js"[^>]*></script>',
        f'<script type="module" src="/js/netlify_auth.js?v={asset_ver}"></script>',
        idx,
    )
    idx = idx.replace(
        '/css/customer.css',
        f'/css/customer.css?v={asset_ver}',
    )
    idx = idx.replace(
        '/js/upi_qr.js',
        f'/js/upi_qr.js?v={asset_ver}',
    )
    idx = idx.replace(
        '<script src="/js/customer.js"></script>',
        f'<script src="/js/cloud_bridge.js?v={asset_ver}"></script>\n  <script src="/js/netlify_api.js?v={asset_ver}"></script>\n  <script src="/js/customer.js?v={asset_ver}"></script>',
    )
    idx = idx.replace('</head>', pwa_head_tags + '\n</head>', 1)
    idx = idx.replace('</body>', sw_reg_script + '\n</body>', 1)
    (OUT_DIR / 'index.html').write_text(idx, encoding='utf-8')

    # Build static login.html and signup.html
    for page in ('login.html', 'signup.html'):
        pg = (STORE_DIR / 'templates' / 'store' / page).read_text(encoding='utf-8')
        pg = pg.replace('{% load static %}\n', '').replace('{% load static %}\r\n', '')
        pg = re.sub(r"\{%\s*static\s+'store/([^']+)'\s*%\}(?:\?v=[^\"'\s>]+)?", r'/\1', pg)
        pg = pg.replace('href="/signup/"', 'href="/signup.html"').replace('href="/login/"', 'href="/login.html"')
        pg = pg.replace(
            '{{ firebase_web_config|json_script:"firebase-web-config" }}',
            json_script('firebase-web-config', fb_cfg),
        )
        pg = pg.replace(
            '{{ firebase_configured|json_script:"firebase-configured" }}',
            json_script('firebase-configured', fb_configured),
        )
        pg = pg.replace(
            '{{ firebase_setup_hint|json_script:"firebase-setup-hint" }}',
            json_script('firebase-setup-hint', fb_hint),
        )
        pg = pg.replace(
            '{{ next_url|json_script:"auth-next-url" }}',
            json_script('auth-next-url', '/index.html'),
        )
        pg = pg.replace('/css/customer.css', f'/css/customer.css?v={asset_ver}')
        pg = re.sub(
            r'<script[^>]*src="/js/firebase_auth\.js"[^>]*></script>',
            f'<script type="module" src="/js/netlify_auth.js?v={asset_ver}"></script>',
            pg,
        )
        pg = pg.replace('</head>', pwa_head_tags + '\n</head>', 1)
        pg = pg.replace('</body>', sw_reg_script + '\n</body>', 1)
        (OUT_DIR / page).write_text(pg, encoding='utf-8')

    redirects = (
        '/login /login.html 200\n'
        '/login/ /login.html 200\n'
        '/signup /signup.html 200\n'
        '/signup/ /signup.html 200\n'
        '/track /index.html 200\n'
        '/track/* /index.html 200\n'
        '/orders/*/track /index.html 200\n'
        '/orders/*/track/ /index.html 200\n'
    )
    (OUT_DIR / '_redirects').write_text(redirects, encoding='utf-8')

    well_known_dir = OUT_DIR / '.well-known'
    well_known_dir.mkdir(parents=True, exist_ok=True)
    assetlinks_payload = [
        {
            'relation': ['delegate_permission/common.handle_all_urls'],
            'target': {
                'namespace': 'android_app',
                'package_name': 'com.frankiestation.customer',
                'sha256_cert_fingerprints': [
                    '53:39:50:05:FB:9C:8D:62:BD:94:7C:85:1F:EB:CF:9A:CA:3E:9F:5F:31:B1:57:63:0B:75:0E:68:B8:95:52:09',
                ],
            },
        }
    ]
    (well_known_dir / 'assetlinks.json').write_text(
        json.dumps(assetlinks_payload, indent=2),
        encoding='utf-8',
    )
    print(f'Built Netlify static site cleanly in {OUT_DIR} (firebase_configured={fb_configured})')


if __name__ == '__main__':
    build_netlify_site()
