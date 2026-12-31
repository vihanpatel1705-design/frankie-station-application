(function () {
  'use strict';

  if (!window.FrankieCloudBridge) return;

  window.FrankieCloudBridge.mount({
    storagePrefix: 'fs_netlify',
    imagePrefix: '/images/',
    authStorageKey: 'fs_netlify_auth_user_v1',
    loginPath: '/login.html',
    modeName: 'netlify_cloud_bridge',
    extraDomInit: function () {
      var logoutBtn = document.getElementById('btn-logout');
      if (logoutBtn) {
        logoutBtn.classList.remove('hidden');
        logoutBtn.addEventListener('click', function () {
          if (typeof window.frankieCustomerLogout === 'function') {
            window.frankieCustomerLogout();
          }
        });
      }
    },
  });
})();
