(function () {
  'use strict';

  if (!window.FrankieCloudBridge) return;

  var AUTH_STORAGE_KEY = 'fs_apk_auth_user_v1';

  function performApkLogout() {
    localStorage.removeItem(AUTH_STORAGE_KEY);
    localStorage.removeItem('fs_customer_active_tab_v1');
    localStorage.removeItem('fs_customer_tracked_order_v1');
    localStorage.removeItem('fs_customer_profile_v1');
    if (window.FrankieAndroidBridge && typeof window.FrankieAndroidBridge.clearGoogleCredentialState === 'function') {
      try {
        window.FrankieAndroidBridge.clearGoogleCredentialState();
      } catch (_err) {}
    }
    window.location.replace('login.html');
  }

  window.FrankieCloudBridge.mount({
    storagePrefix: 'fs_apk',
    imagePrefix: 'images/',
    authStorageKey: AUTH_STORAGE_KEY,
    loginPath: 'login.html',
    modeName: 'apk_cloud_bridge',
    onLogout: performApkLogout,
    customServerUrlGetter: function () {
      if (window.FrankieAndroidBridge && typeof window.FrankieAndroidBridge.getServerUrl === 'function') {
        return window.FrankieAndroidBridge.getServerUrl() || '';
      }
      return '';
    },
    extraDomInit: function () {
      if (window.location.protocol === 'file:') {
        var logoutBtn = document.getElementById('btn-logout');
        if (logoutBtn) {
          logoutBtn.classList.remove('hidden');
          logoutBtn.addEventListener('click', function () {
            performApkLogout();
          });
        }
      }

      if (window.FrankieAndroidBridge) {
        var settingsCard = document.getElementById('acc-settings-section') || document.querySelector('#view-account .acc-menu-card');
        if (settingsCard) {
          var currentUrl = window.FrankieAndroidBridge.getServerUrl ? window.FrankieAndroidBridge.getServerUrl() : '';
          var row = document.createElement('button');
          row.type = 'button';
          row.className = 'acc-menu-row';
          row.id = 'row-acc-android-server';
          row.innerHTML =
            '<span class="acc-row-left"><span class="acc-svg-badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg></span><span>Live POS Server URL (Optional Wi-Fi)</span></span>' +
            '<span class="acc-row-right"><span class="acc-row-count">' +
            (currentUrl ? 'Direct URL' : 'Cloud Sync') +
            '</span> ›</span>';
          row.addEventListener('click', function () {
            var existing = window.FrankieAndroidBridge.getServerUrl ? window.FrankieAndroidBridge.getServerUrl() : '';
            var next = window.prompt(
              'Enter your POS/Django Server URL (e.g. http://192.168.1.5:8000), or leave empty to use automatic Firebase Cloud Sync:',
              existing || ''
            );
            if (next !== null && window.FrankieAndroidBridge.setServerUrl) {
              window.FrankieAndroidBridge.setServerUrl(next.trim());
            }
          });
          var resetBtn = document.getElementById('row-acc-reset-prefs');
          if (resetBtn && resetBtn.parentNode === settingsCard) {
            settingsCard.insertBefore(row, resetBtn);
          } else {
            settingsCard.appendChild(row);
          }
        }
      }
    },
  });
})();
