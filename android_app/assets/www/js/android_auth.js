(function () {
  'use strict';

  var AUTH_STORAGE_KEY = 'fs_apk_auth_user_v1';
  var PROFILE_STORAGE_PREFIX = 'fs_customer_profile_v2_';
  var ACTIVE_TAB_KEY = 'fs_customer_active_tab_v1';
  var TRACKED_NUM_KEY = 'fs_customer_tracked_order_v1';
  var ID_TOOLKIT_BASE = 'https://identitytoolkit.googleapis.com/v1/accounts:';

  function readJsonScript(id, fallbackVal) {
    var el = document.getElementById(id);
    if (!el) return fallbackVal;
    try {
      return JSON.parse(el.textContent);
    } catch (_err) {
      return fallbackVal;
    }
  }

  function readStoredAuthUser() {
    try {
      var raw = localStorage.getItem(AUTH_STORAGE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (parsed && parsed.uid && parsed.emailVerified) {
        return parsed;
      }
    } catch (_err) {
      return null;
    }
    return null;
  }

  function saveStoredAuthUser(userObj) {
    var prevUser = readStoredAuthUser();
    if (prevUser && prevUser.uid && userObj && userObj.uid && prevUser.uid !== userObj.uid) {
      localStorage.removeItem(ACTIVE_TAB_KEY);
      localStorage.removeItem(TRACKED_NUM_KEY);
    }
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(userObj));
    try {
      var profKey = (userObj && userObj.uid) ? (PROFILE_STORAGE_PREFIX + userObj.uid) : 'fs_customer_profile_v1';
      var existingProf = JSON.parse(localStorage.getItem(profKey) || '{}') || {};
      existingProf.name = existingProf.name || userObj.name || '';
      existingProf.email = existingProf.email || userObj.email || '';
      localStorage.setItem(profKey, JSON.stringify(existingProf));
      localStorage.removeItem('fs_customer_profile_v1');
    } catch (_err) {
      // Ignore local profile sync failure
    }
  }

  // Already signed in on standalone APK -> go straight to storefront
  if (window.location.protocol === 'file:' && readStoredAuthUser()) {
    window.location.replace('index.html');
    return;
  }

  var firebaseConfig = readJsonScript('firebase-web-config', {}) || {};
  var firebaseConfigured = Boolean(readJsonScript('firebase-configured', false)) && Boolean(firebaseConfig.apiKey);
  var setupHint = readJsonScript('firebase-setup-hint', '');

  function showAlert(type, title, msg, extraEl) {
    var box = document.getElementById('auth-alert');
    var titleEl = document.getElementById('auth-alert-title');
    var msgEl = document.getElementById('auth-alert-msg');
    var extraWrap = document.getElementById('auth-alert-extra');
    if (!box || !titleEl || !msgEl) return;

    box.className = 'auth-alert alert-' + (type || 'info');
    titleEl.textContent = title || '';
    msgEl.textContent = msg || '';
    if (extraWrap) {
      extraWrap.innerHTML = '';
      if (extraEl) extraWrap.appendChild(extraEl);
    }
    box.classList.remove('hidden');
  }

  function hideAlert() {
    var box = document.getElementById('auth-alert');
    if (box) box.classList.add('hidden');
  }

  function setButtonLoading(btn, loading, loadingLabel) {
    if (!btn) return;
    if (!btn.dataset.originalHtml) {
      btn.dataset.originalHtml = btn.innerHTML;
    }
    if (loading) {
      btn.disabled = true;
      btn.innerHTML = '<span class="auth-spinner" aria-hidden="true"></span><span>' + (loadingLabel || 'Please wait...') + '</span>';
    } else {
      btn.disabled = false;
      btn.innerHTML = btn.dataset.originalHtml;
    }
  }

  function bindPasswordToggles() {
    document.querySelectorAll('.js-toggle-password').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var targetId = btn.getAttribute('data-target');
        var input = document.getElementById(targetId);
        if (!input) return;
        var reveal = input.type === 'password';
        input.type = reveal ? 'text' : 'password';
        btn.setAttribute('aria-pressed', reveal ? 'true' : 'false');
        btn.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
        var showIcon = btn.querySelector('.ico-eye-show');
        var hideIcon = btn.querySelector('.ico-eye-hide');
        if (showIcon) showIcon.classList.toggle('hidden', reveal);
        if (hideIcon) hideIcon.classList.toggle('hidden', !reveal);
      });
    });
  }

  function mapFirebaseRestError(codeOrMsg) {
    var raw = String(codeOrMsg || '');
    var code = raw.split(':')[0].trim().toUpperCase();
    var map = {
      EMAIL_NOT_FOUND: 'No account found for that email address.',
      INVALID_PASSWORD: 'Incorrect email or password.',
      INVALID_LOGIN_CREDENTIALS: 'Incorrect email or password.',
      INVALID_EMAIL: 'Please enter a valid email address.',
      USER_DISABLED: 'This customer account has been disabled.',
      EMAIL_EXISTS: 'An account with this email already exists. Try signing in instead.',
      WEAK_PASSWORD: 'Password must be at least 6 characters long.',
      OPERATION_NOT_ALLOWED: 'Email/Password sign-in is disabled in Firebase Console.',
      TOO_MANY_ATTEMPTS_TRY_LATER: 'Too many attempts. Please wait a minute and try again.',
      INVALID_ID_TOKEN: 'Session expired. Please sign in again.',
      EXPIRED_OOB_CODE: 'This link has expired. Request a new one.',
      NETWORK_REQUEST_FAILED: 'Network error. Check your internet connection and try again.'
    };
    return map[code] || raw || 'Authentication failed. Please try again.';
  }

  function callIdentityToolkit(endpoint, payload) {
    var apiKey = firebaseConfig.apiKey || '';
    if (!apiKey) {
      return Promise.reject(new Error(setupHint || 'Firebase API key is missing in this APK build.'));
    }
    var url = ID_TOOLKIT_BASE + encodeURIComponent(endpoint) + '?key=' + encodeURIComponent(apiKey);
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {})
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var errCode = (data && data.error && data.error.message) ? data.error.message : 'REQUEST_FAILED';
          var err = new Error(mapFirebaseRestError(errCode));
          err.firebaseCode = errCode;
          throw err;
        }
        return data;
      });
    });
  }

  function bindApkServerSwitcher() {
    var toggleBtn = document.getElementById('btn-apk-server-toggle');
    var formWrap = document.getElementById('apk-server-form');
    var urlInput = document.getElementById('apk-server-url-input');
    var saveBtn = document.getElementById('btn-apk-server-save');
    var offlineBtn = document.getElementById('btn-apk-server-offline');

    if (!toggleBtn || !formWrap) return;

    var hasBridge = Boolean(window.FrankieAndroidBridge && typeof window.FrankieAndroidBridge.setServerUrl === 'function');
    if (hasBridge && urlInput && typeof window.FrankieAndroidBridge.getServerUrl === 'function') {
      urlInput.value = window.FrankieAndroidBridge.getServerUrl() || '';
    }

    toggleBtn.addEventListener('click', function () {
      formWrap.classList.toggle('hidden');
      if (!formWrap.classList.contains('hidden') && urlInput) {
        urlInput.focus();
      }
    });

    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        var cleaned = String((urlInput && urlInput.value) || '').trim();
        if (!cleaned || (!cleaned.startsWith('http://') && !cleaned.startsWith('https://'))) {
          showAlert('error', 'Invalid Server URL', 'Enter a Django URL starting with http:// or https:// (example: http://192.168.1.10:8000).');
          return;
        }
        if (hasBridge) {
          window.FrankieAndroidBridge.setServerUrl(cleaned);
        } else {
          showAlert('info', 'Android Bridge Required', 'Server sync switches inside the installed Android APK.');
        }
      });
    }

    if (offlineBtn) {
      offlineBtn.addEventListener('click', function () {
        if (hasBridge) {
          window.FrankieAndroidBridge.setServerUrl('');
        }
      });
    }
  }

  function setupGoogleMobileNotice() {
    window.onNativeGoogleAuthSuccess = function (userJsonStr) {
      var googleBtn = document.getElementById('auth-google-btn');
      try {
        var u = typeof userJsonStr === 'string' ? JSON.parse(userJsonStr) : userJsonStr;
        if (u && u.pendingVerify && u.idToken) {
          setButtonLoading(googleBtn, true, 'Completing Google Sign-In...');
          callIdentityToolkit('lookup', { idToken: u.idToken })
            .then(function (lookupData) {
              var users = (lookupData && lookupData.users) || [];
              var rec = users[0];
              if (!rec || !rec.localId) {
                throw new Error('Could not verify your Google account with Firebase.');
              }
              saveStoredAuthUser({
                uid: rec.localId,
                name: rec.displayName || u.name || (rec.email ? rec.email.split('@')[0] : 'Customer'),
                email: rec.email || u.email || '',
                emailVerified: true,
                role: 'customer',
                role_label: 'Verified Member',
                provider: 'google.com',
                idToken: u.idToken || '',
                refreshToken: u.refreshToken || '',
                tokenExpiresAt: Date.now() + 50 * 60 * 1000
              });
              window.location.replace('index.html');
            })
            .catch(function (err) {
              setButtonLoading(googleBtn, false);
              showAlert('error', 'Google Sign-In failed', (err && err.message) || 'Could not verify Google account.');
            });
          return;
        }
        setButtonLoading(googleBtn, false);
        if (!u || !u.uid) {
          showAlert('error', 'Google Sign-In failed', 'Missing verified Google user account.');
          return;
        }
        saveStoredAuthUser({
          uid: u.uid,
          name: u.name || (u.email ? u.email.split('@')[0] : 'Customer'),
          email: u.email || '',
          emailVerified: true,
          role: 'customer',
          role_label: u.role_label || 'Verified Member',
          provider: 'google.com',
          idToken: u.idToken || '',
          refreshToken: u.refreshToken || '',
          tokenExpiresAt: Date.now() + 50 * 60 * 1000
        });
        window.location.replace('index.html');
      } catch (_err) {
        setButtonLoading(googleBtn, false);
        showAlert('error', 'Google Sign-In failed', 'Could not read verified Google account.');
      }
    };

    window.onNativeGoogleAuthError = function (msg) {
      var googleBtn = document.getElementById('auth-google-btn');
      setButtonLoading(googleBtn, false);
      if (msg) {
        var extra = document.createElement('div');
        extra.style.display = 'flex';
        extra.style.flexWrap = 'wrap';
        extra.style.gap = '8px';
        extra.style.marginTop = '8px';

        if (window.FrankieAndroidBridge && typeof window.FrankieAndroidBridge.startBrowserGoogleSignIn === 'function') {
          var chromeBtn = document.createElement('button');
          chromeBtn.type = 'button';
          chromeBtn.className = 'auth-inline-action';
          chromeBtn.textContent = 'Continue via Google Chrome Instead';
          chromeBtn.addEventListener('click', function () {
            hideAlert();
            showAlert('info', 'Continue in Google Chrome', 'Tap "Choose Google Account" in Chrome, pick your Gmail, then return to this app.');
            window.FrankieAndroidBridge.startBrowserGoogleSignIn(JSON.stringify(firebaseConfig));
          });
          extra.appendChild(chromeBtn);
        }

        showAlert(
          'warning',
          'Google Sign-In Issue',
          String(msg) + ' If clicking an email closes immediately, check Firebase Console Android SHA-1 (AB:CC:8E:87:82:C9:18:E9:20:6B:45:C3:10:7A:79:B9:EF:0B:62:CC) or use Google Chrome below.',
          extra.childNodes.length ? extra : null
        );
      }
    };

    window.onNativeGoogleAuthConfigNeeded = function (_detail) {
      var googleBtn = document.getElementById('auth-google-btn');
      setButtonLoading(googleBtn, false);
      var extra = document.createElement('div');
      extra.style.display = 'flex';
      extra.style.flexWrap = 'wrap';
      extra.style.gap = '8px';
      extra.style.marginTop = '8px';

      if (window.FrankieAndroidBridge && typeof window.FrankieAndroidBridge.startBrowserGoogleSignIn === 'function') {
        var chromeBtn = document.createElement('button');
        chromeBtn.type = 'button';
        chromeBtn.className = 'auth-inline-action';
        chromeBtn.textContent = 'Continue via Google Chrome Right Now';
        chromeBtn.addEventListener('click', function () {
          hideAlert();
          showAlert('info', 'Continue in Google Chrome', 'Tap "Choose Google Account" in Chrome, then return to this app.');
          window.FrankieAndroidBridge.startBrowserGoogleSignIn(JSON.stringify(firebaseConfig));
        });
        extra.appendChild(chromeBtn);
      }

      showAlert(
        'warning',
        'Enable Direct In-App Picker in Firebase Console',
        'Add Android app "com.frankiestation.customer" with SHA-1 "AB:CC:8E:87:82:C9:18:E9:20:6B:45:C3:10:7A:79:B9:EF:0B:62:CC" in Firebase Console -> Project settings -> Your apps. Until then, tap below to sign in via Chrome or use Email/Password.',
        extra.childNodes.length ? extra : null
      );
    };

    var googleBtn = document.getElementById('auth-google-btn');
    if (!googleBtn) return;

    var hasNativeGoogle = Boolean(
      window.FrankieAndroidBridge && typeof window.FrankieAndroidBridge.startGoogleSignIn === 'function'
    );

    googleBtn.addEventListener('click', function () {
      hideAlert();
      if (hasNativeGoogle && firebaseConfigured) {
        setButtonLoading(googleBtn, true, 'Choose Google Account...');
        window.FrankieAndroidBridge.startGoogleSignIn(JSON.stringify(firebaseConfig));
        return;
      }

      var extra = document.createElement('div');
      extra.style.display = 'flex';
      extra.style.flexWrap = 'wrap';
      extra.style.gap = '8px';
      extra.style.marginTop = '8px';

      var forgotPanel = document.getElementById('forgot-panel');
      if (forgotPanel) {
        var resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.className = 'auth-inline-action';
        resetBtn.textContent = 'Set Password via Forgot Password';
        resetBtn.addEventListener('click', function () {
          forgotPanel.classList.remove('hidden');
          var loginEmail = document.getElementById('auth-email');
          var forgotEmail = document.getElementById('forgot-email');
          if (loginEmail && forgotEmail && loginEmail.value.trim()) {
            forgotEmail.value = loginEmail.value.trim();
          }
          if (forgotEmail) forgotEmail.focus();
        });
        extra.appendChild(resetBtn);
      }

      var serverForm = document.getElementById('apk-server-form');
      if (serverForm) {
        var srvBtn = document.createElement('button');
        srvBtn.type = 'button';
        srvBtn.className = 'auth-inline-action';
        srvBtn.textContent = 'Connect Live Django Server';
        srvBtn.addEventListener('click', function () {
          serverForm.classList.remove('hidden');
          var srvInput = document.getElementById('apk-server-url-input');
          if (srvInput) srvInput.focus();
        });
        extra.appendChild(srvBtn);
      }

      showAlert(
        'info',
        'Google Popup Unavailable in Browserless Mode',
        'Sign in above with Email & Password, or install the updated Android APK so Continue with Google opens Chrome automatically.',
        extra.childNodes.length ? extra : null
      );
    });
  }

  function handleLoginPage() {
    var form = document.getElementById('form-login');
    var submitBtn = document.getElementById('auth-submit-btn');
    var forgotToggle = document.getElementById('btn-toggle-forgot');
    var forgotPanel = document.getElementById('forgot-panel');
    var forgotForm = document.getElementById('form-forgot');
    var forgotCancel = document.getElementById('btn-cancel-forgot');
    var forgotBtn = document.getElementById('forgot-submit-btn');

    if (forgotToggle && forgotPanel) {
      forgotToggle.addEventListener('click', function () {
        forgotPanel.classList.toggle('hidden');
        var loginEmail = document.getElementById('auth-email');
        var forgotEmail = document.getElementById('forgot-email');
        if (!forgotPanel.classList.contains('hidden') && loginEmail && forgotEmail && loginEmail.value.trim()) {
          forgotEmail.value = loginEmail.value.trim();
        }
      });
    }

    if (forgotCancel && forgotPanel) {
      forgotCancel.addEventListener('click', function () {
        forgotPanel.classList.add('hidden');
      });
    }

    if (forgotForm) {
      forgotForm.addEventListener('submit', function (e) {
        e.preventDefault();
        hideAlert();
        var email = String((document.getElementById('forgot-email') || {}).value || '').trim();
        if (!email) {
          showAlert('error', 'Email required', 'Enter your account email to receive a password reset link.');
          return;
        }
        setButtonLoading(forgotBtn, true, 'Sending...');
        callIdentityToolkit('sendOobCode', {
          requestType: 'PASSWORD_RESET',
          email: email
        })
          .then(function () {
            if (forgotPanel) forgotPanel.classList.add('hidden');
            showAlert(
              'success',
              'Password reset link sent',
              'Check the inbox for ' + email + ' and follow the Firebase link to set your password.'
            );
          })
          .catch(function (err) {
            showAlert('error', 'Could not send reset email', err.message);
          })
          .finally(function () {
            setButtonLoading(forgotBtn, false);
          });
      });
    }

    if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      hideAlert();
      var email = String((document.getElementById('auth-email') || {}).value || '').trim();
      var password = String((document.getElementById('auth-password') || {}).value || '');
      if (!email || !password) {
        showAlert('error', 'Missing details', 'Please enter both your email and password.');
        return;
      }

      setButtonLoading(submitBtn, true, 'Signing in...');
      var signedInToken = '';
      var signedInRefresh = '';
      var fallbackName = email.split('@')[0];

      callIdentityToolkit('signInWithPassword', {
        email: email,
        password: password,
        returnSecureToken: true
      })
        .then(function (signInData) {
          signedInToken = signInData.idToken || '';
          signedInRefresh = signInData.refreshToken || '';
          fallbackName = signInData.displayName || fallbackName;
          return callIdentityToolkit('lookup', { idToken: signedInToken });
        })
        .then(function (lookupData) {
          var users = (lookupData && lookupData.users) || [];
          var userRec = users[0] || {};
          if (!userRec.emailVerified) {
            var resendBtn = document.createElement('button');
            resendBtn.type = 'button';
            resendBtn.className = 'auth-inline-action';
            resendBtn.textContent = 'Resend verification email';
            resendBtn.addEventListener('click', function () {
              resendBtn.disabled = true;
              resendBtn.textContent = 'Sending...';
              callIdentityToolkit('sendOobCode', {
                requestType: 'VERIFY_EMAIL',
                idToken: signedInToken
              })
                .then(function () {
                  showAlert('info', 'Verification email sent', 'Check your inbox for ' + (userRec.email || email) + ' and click the verification link, then sign in again.');
                })
                .catch(function (err) {
                  showAlert('error', 'Could not resend email', err.message);
                });
            });
            showAlert(
              'warning',
              'Verify your email first',
              'Please click the verification link sent to ' + (userRec.email || email) + ', then tap Sign In again.',
              resendBtn
            );
            setButtonLoading(submitBtn, false);
            return;
          }

          saveStoredAuthUser({
            uid: userRec.localId || '',
            name: userRec.displayName || fallbackName || 'Customer',
            email: userRec.email || email,
            emailVerified: true,
            role: 'customer',
            role_label: 'Verified Member',
            provider: 'password',
            idToken: signedInToken,
            refreshToken: signedInRefresh,
            tokenExpiresAt: Date.now() + 50 * 60 * 1000
          });
          window.location.replace('index.html');
        })
        .catch(function (err) {
          showAlert('error', 'Sign-in failed', err.message);
          setButtonLoading(submitBtn, false);
        });
    });
  }

  function handleSignupPage() {
    var form = document.getElementById('form-signup');
    var submitBtn = document.getElementById('auth-submit-btn');
    if (!form) return;

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      hideAlert();
      var fullName = String((document.getElementById('auth-fullname') || {}).value || '').trim();
      var email = String((document.getElementById('auth-email') || {}).value || '').trim();
      var password = String((document.getElementById('auth-password') || {}).value || '');
      var confirmPassword = String((document.getElementById('auth-confirm-password') || {}).value || '');

      if (!fullName) {
        showAlert('error', 'Full name required', 'Please enter your full name.');
        return;
      }
      if (!email) {
        showAlert('error', 'Email required', 'Please enter a valid email address.');
        return;
      }
      if (password.length < 6) {
        showAlert('error', 'Password too short', 'Use at least 6 characters for your password.');
        return;
      }
      if (password !== confirmPassword) {
        showAlert('error', 'Passwords do not match', 'Make sure Confirm Password matches your Password.');
        return;
      }

      setButtonLoading(submitBtn, true, 'Creating account...');
      var createdToken = '';

      callIdentityToolkit('signUp', {
        email: email,
        password: password,
        returnSecureToken: true
      })
        .then(function (data) {
          createdToken = data.idToken || '';
          return callIdentityToolkit('update', {
            idToken: createdToken,
            displayName: fullName,
            returnSecureToken: true
          });
        })
        .then(function (updated) {
          var latestToken = (updated && updated.idToken) || createdToken;
          return callIdentityToolkit('sendOobCode', {
            requestType: 'VERIFY_EMAIL',
            idToken: latestToken
          });
        })
        .then(function () {
          form.reset();
          var loginBtn = document.createElement('a');
          loginBtn.href = 'login.html';
          loginBtn.className = 'auth-inline-action';
          loginBtn.style.display = 'inline-block';
          loginBtn.style.textDecoration = 'none';
          loginBtn.textContent = 'Go to Sign In →';
          showAlert(
            'success',
            'Account created! Verify your email',
            'We sent a verification link to ' + email + '. Click that link in your inbox, then sign in to start ordering.',
            loginBtn
          );
        })
        .catch(function (err) {
          showAlert('error', 'Sign-up failed', err.message);
        })
        .finally(function () {
          setButtonLoading(submitBtn, false);
        });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    bindPasswordToggles();
    bindApkServerSwitcher();
    setupGoogleMobileNotice();

    if (!firebaseConfigured) {
      showAlert(
        'warning',
        'Firebase not configured',
        setupHint || 'Add Firebase Web App credentials in frankie_station_customer/.env and rebuild the APK.'
      );
      var submitBtn = document.getElementById('auth-submit-btn');
      if (submitBtn) submitBtn.disabled = true;
    }

    var pageMode = (document.body && document.body.dataset && document.body.dataset.authPage) || 'login';
    if (pageMode === 'signup') {
      handleSignupPage();
    } else {
      handleLoginPage();
    }
  });
})();
