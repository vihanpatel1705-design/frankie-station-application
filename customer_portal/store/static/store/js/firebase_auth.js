const FIREBASE_APP_CDN = 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';
const FIREBASE_AUTH_CDN = 'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js';

let sdkPromise = null;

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

function readJsonScript(id, fallback = null) {
  const el = document.getElementById(id);
  if (!el) return fallback;
  try {
    return JSON.parse(el.textContent);
  } catch {
    return fallback;
  }
}

function getFirebaseWebConfig() {
  const cfg = readJsonScript('firebase-web-config', {});
  const serverFlag = readJsonScript('firebase-configured', null);
  const setupHint = readJsonScript('firebase-setup-hint', '');
  const placeholderPrefix = /^(your-|123456789012)/i;
  const hasRealKeys = Boolean(
    cfg &&
      cfg.apiKey &&
      cfg.authDomain &&
      cfg.projectId &&
      cfg.appId &&
      !placeholderPrefix.test(cfg.apiKey) &&
      !placeholderPrefix.test(cfg.projectId)
  );
  const configured = serverFlag === null ? hasRealKeys : Boolean(serverFlag && hasRealKeys);
  return { cfg, configured, setupHint };
}

async function getFirebaseClient() {
  const { cfg, configured } = getFirebaseWebConfig();
  if (!configured) {
    throw new Error('Firebase is not configured in .env yet.');
  }
  if (!sdkPromise) {
    sdkPromise = Promise.all([import(FIREBASE_APP_CDN), import(FIREBASE_AUTH_CDN)])
      .then(([appMod, authMod]) => {
        const app = appMod.getApps().length ? appMod.getApps()[0] : appMod.initializeApp(cfg);
        const auth = authMod.getAuth(app);
        return { app, auth, authMod };
      })
      .catch((err) => {
        sdkPromise = null;
        throw err;
      });
  }
  return sdkPromise;
}

function friendlyFirebaseError(err) {
  const code = err?.code || '';
  const map = {
    'auth/invalid-email': 'Please enter a valid email address.',
    'auth/user-disabled': 'This account has been disabled. Contact the Frankie Station Admin.',
    'auth/user-not-found': 'No account found with that email address.',
    'auth/wrong-password': 'Incorrect password. Please try again or reset your password.',
    'auth/invalid-credential': 'Invalid email or password. Please check your credentials and try again.',
    'auth/email-already-in-use': 'An account with this email already exists. Try signing in instead.',
    'auth/weak-password': 'Password must be at least 6 characters long.',
    'auth/too-many-requests': 'Too many attempts. Please wait a moment before trying again.',
    'auth/popup-closed-by-user': 'Google sign-in popup was closed before completing.',
    'auth/popup-blocked': 'Popup was blocked by your browser. Please allow popups for this site and try again.',
    'auth/cancelled-popup-request': 'Google sign-in was cancelled.',
    'auth/network-request-failed': 'Network error. Check your internet connection and try again.',
    'auth/operation-not-allowed': 'This sign-in method is not enabled in Firebase Console yet.',
  };
  if (map[code]) return map[code];
  const msg = String(err?.message || '');
  if (msg.includes('Failed to fetch dynamically imported module')) {
    return 'Could not load Firebase Auth SDK from gstatic.com. Check your internet connection.';
  }
  return msg || 'Authentication failed. Please try again.';
}

async function exchangeTokenForSession(idToken, nextUrl) {
  const res = await fetch('/api/auth/session/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': getCookie('csrftoken'),
    },
    body: JSON.stringify({
      id_token: idToken,
      next: nextUrl || '/',
    }),
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    data = { ok: false, error: 'Unexpected server response.' };
  }
  return { status: res.status, data };
}

function bindPasswordToggles() {
  document.querySelectorAll('.js-toggle-password').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.target;
      const input = document.getElementById(targetId);
      if (!input) return;
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.setAttribute('aria-pressed', String(!showing));
      btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
      const eyeShow = btn.querySelector('.ico-eye-show');
      const eyeHide = btn.querySelector('.ico-eye-hide');
      if (eyeShow && eyeHide) {
        eyeShow.classList.toggle('hidden', !showing);
        eyeHide.classList.toggle('hidden', showing);
      }
    });
  });
}

function setupAuthAlert() {
  const box = document.getElementById('auth-alert');
  const titleEl = document.getElementById('auth-alert-title');
  const msgEl = document.getElementById('auth-alert-msg');
  const extraEl = document.getElementById('auth-alert-extra');

  return {
    hide() {
      if (!box) return;
      box.classList.add('hidden');
      box.classList.remove('alert-error', 'alert-warning', 'alert-success', 'alert-info');
      if (extraEl) extraEl.innerHTML = '';
    },
    show(kind, title, message, extraHtml = '') {
      if (!box) return;
      box.classList.remove('hidden', 'alert-error', 'alert-warning', 'alert-success', 'alert-info');
      box.classList.add(`alert-${kind}`);
      if (titleEl) titleEl.textContent = title;
      if (msgEl) msgEl.textContent = message;
      if (extraEl) extraEl.innerHTML = extraHtml;
    },
  };
}

function setLoading(buttons, activeBtn, isLoading, loadingText) {
  buttons.forEach((btn) => {
    if (!btn) return;
    if (isLoading) {
      if (!btn.dataset.origHtml) {
        btn.dataset.origHtml = btn.innerHTML;
      }
      btn.disabled = true;
      if (btn === activeBtn && loadingText) {
        btn.innerHTML = `<span class="auth-spinner" aria-hidden="true"></span><span>${loadingText}</span>`;
      }
    } else {
      btn.disabled = false;
      if (btn.dataset.origHtml) {
        btn.innerHTML = btn.dataset.origHtml;
      }
    }
  });
}

function initAuthPage(mode) {
  bindPasswordToggles();
  const alert = setupAuthAlert();
  const { configured, setupHint } = getFirebaseWebConfig();
  const notConfiguredMsg =
    setupHint ||
    'Add your Firebase Web SDK keys and service account path to .env (see .env.example and README.md), then restart python manage.py runserver.';
  const nextUrl = readJsonScript('auth-next-url', '/') || '/';

  const submitBtn = document.getElementById('auth-submit-btn');
  const googleBtn = document.getElementById('auth-google-btn');
  const resetBtn = document.getElementById('forgot-submit-btn');
  const actionButtons = [submitBtn, googleBtn, resetBtn];

  if (!configured) {
    alert.show('warning', 'Firebase not configured', notConfiguredMsg);
  }

  async function completeSessionExchange(firebaseUser, auth, authMod, { isNewEmailSignup = false, emailForResend = '', skipForceRefresh = false } = {}) {
    if (!skipForceRefresh) {
      await firebaseUser.reload();
    }
    const idToken = await firebaseUser.getIdToken(!skipForceRefresh);
    const { status, data } = await exchangeTokenForSession(idToken, nextUrl);

    if (data.ok) {
      alert.show('success', 'Signed in', 'Redirecting to Frankie Station...');
      window.location.href = data.redirect_url || '/';
      return;
    }

    try {
      await authMod.signOut(auth);
    } catch {
      // Ignore client signout cleanup errors
    }

    if (data.code === 'account_disabled' || data.code === 'pending_approval') {
      alert.show(
        'error',
        'Account disabled',
        data.error || 'This customer account is currently disabled. Please contact Frankie Station support.'
      );
      return;
    }

    if (data.code === 'email_not_verified') {
      const resendBtnHtml =
        !isNewEmailSignup && emailForResend
          ? `<button type="button" class="auth-inline-action" id="btn-resend-verification">Resend verification email</button>`
          : '';
      alert.show(
        'warning',
        isNewEmailSignup ? 'Verify your email' : 'Email verification required',
        data.error || 'Please verify your email address from the link sent to your inbox, then sign in.',
        resendBtnHtml
      );
      const resendBtn = document.getElementById('btn-resend-verification');
      if (resendBtn) {
        resendBtn.addEventListener('click', async () => {
          const pwInput = document.getElementById('auth-password');
          const pw = pwInput ? pwInput.value : '';
          if (!pw) {
            alert.show('info', 'Enter your password', 'Enter your password above, then click Resend verification email.');
            return;
          }
          resendBtn.disabled = true;
          resendBtn.textContent = 'Sending...';
          try {
            const { auth: fbAuth, authMod: fbMod } = await getFirebaseClient();
            const cred = await fbMod.signInWithEmailAndPassword(fbAuth, emailForResend, pw);
            await fbMod.sendEmailVerification(cred.user);
            await fbMod.signOut(fbAuth);
            alert.show(
              'success',
              'Verification email sent',
              `We sent a fresh verification link to ${emailForResend}. Click it once and sign in right away.`
            );
          } catch (err) {
            alert.show('error', 'Could not resend email', friendlyFirebaseError(err));
          }
        });
      }
      return;
    }

    alert.show('error', status >= 500 ? 'Server configuration error' : 'Sign-in blocked', data.error || 'Unable to create session.');
  }

  // Email / Password Login
  const loginForm = document.getElementById('form-login');
  if (mode === 'login' && loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      alert.hide();
      if (!configured) {
        alert.show('error', 'Firebase not configured', notConfiguredMsg);
        return;
      }

      const email = document.getElementById('auth-email').value.trim();
      const password = document.getElementById('auth-password').value;
      if (!email || !password) {
        alert.show('error', 'Missing fields', 'Please enter both your email and password.');
        return;
      }

      setLoading(actionButtons, submitBtn, true, 'Signing in...');
      try {
        const { auth, authMod } = await getFirebaseClient();
        const cred = await authMod.signInWithEmailAndPassword(auth, email, password);
        await completeSessionExchange(cred.user, auth, authMod, { emailForResend: email });
      } catch (err) {
        alert.show('error', 'Sign-in failed', friendlyFirebaseError(err));
      } finally {
        setLoading(actionButtons, submitBtn, false);
      }
    });

    // Forgot Password toggle & submit
    const forgotToggle = document.getElementById('btn-toggle-forgot');
    const forgotPanel = document.getElementById('forgot-panel');
    const forgotCancel = document.getElementById('btn-cancel-forgot');
    const forgotForm = document.getElementById('form-forgot');
    const forgotEmail = document.getElementById('forgot-email');

    if (forgotToggle && forgotPanel) {
      forgotToggle.addEventListener('click', () => {
        const mainEmail = document.getElementById('auth-email').value.trim();
        if (mainEmail && forgotEmail && !forgotEmail.value) {
          forgotEmail.value = mainEmail;
        }
        forgotPanel.classList.toggle('hidden');
        if (!forgotPanel.classList.contains('hidden') && forgotEmail) {
          forgotEmail.focus();
        }
      });
    }
    if (forgotCancel && forgotPanel) {
      forgotCancel.addEventListener('click', () => forgotPanel.classList.add('hidden'));
    }
    if (forgotForm) {
      forgotForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        alert.hide();
        if (!configured) {
          alert.show('error', 'Firebase not configured', 'Please configure Firebase environment variables in .env first.');
          return;
        }
        const email = forgotEmail.value.trim();
        if (!email) {
          alert.show('error', 'Email required', 'Enter your account email to receive a password reset link.');
          return;
        }
        setLoading(actionButtons, resetBtn, true, 'Sending...');
        try {
          const { auth, authMod } = await getFirebaseClient();
          await authMod.sendPasswordResetEmail(auth, email);
          forgotPanel.classList.add('hidden');
          alert.show('success', 'Reset link sent', `If ${email} is registered, a password reset email is on its way.`);
        } catch (err) {
          alert.show('error', 'Reset failed', friendlyFirebaseError(err));
        } finally {
          setLoading(actionButtons, resetBtn, false);
        }
      });
    }
  }

  // Email / Password Sign Up
  const signupForm = document.getElementById('form-signup');
  if (mode === 'signup' && signupForm) {
    signupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      alert.hide();
      if (!configured) {
        alert.show('error', 'Firebase not configured', notConfiguredMsg);
        return;
      }

      const fullName = document.getElementById('auth-fullname').value.trim();
      const email = document.getElementById('auth-email').value.trim();
      const password = document.getElementById('auth-password').value;
      const confirmPassword = document.getElementById('auth-confirm-password').value;

      if (!fullName) {
        alert.show('error', 'Full name required', 'Please enter your full name.');
        return;
      }
      if (!email) {
        alert.show('error', 'Email required', 'Please enter your email address.');
        return;
      }
      if (password.length < 6) {
        alert.show('error', 'Weak password', 'Password must be at least 6 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        alert.show('error', 'Passwords do not match', 'Password and Confirm Password must match.');
        return;
      }

      setLoading(actionButtons, submitBtn, true, 'Creating account...');
      try {
        const { auth, authMod } = await getFirebaseClient();
        const cred = await authMod.createUserWithEmailAndPassword(auth, email, password);
        await authMod.updateProfile(cred.user, { displayName: fullName });
        await authMod.sendEmailVerification(cred.user);

        const idToken = await cred.user.getIdToken(true);
        await exchangeTokenForSession(idToken, '/');
        await authMod.signOut(auth);

        signupForm.reset();
        alert.show(
          'info',
          'Account created — verify your email',
          `We sent a verification link to ${email}. Click the link in your inbox, then sign in right away (or use Continue with Google).`
        );
      } catch (err) {
        alert.show('error', 'Sign-up failed', friendlyFirebaseError(err));
      } finally {
        setLoading(actionButtons, submitBtn, false);
      }
    });
  }

  // Continue with Google (shared for Login & Sign Up)
  if (googleBtn) {
    googleBtn.addEventListener('click', async () => {
      alert.hide();
      if (!configured) {
        alert.show('error', 'Firebase not configured', notConfiguredMsg);
        return;
      }
      setLoading(actionButtons, googleBtn, true, 'Connecting with Google...');
      try {
        const { auth, authMod } = await getFirebaseClient();
        const provider = new authMod.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const cred = await authMod.signInWithPopup(auth, provider);
        await completeSessionExchange(cred.user, auth, authMod, { skipForceRefresh: true });
      } catch (err) {
        alert.show('error', 'Google sign-in failed', friendlyFirebaseError(err));
      } finally {
        setLoading(actionButtons, googleBtn, false);
      }
    });
  }
}

async function performCustomerLogout(triggerBtn = null) {
  if (window.location.protocol === 'file:') {
    return false;
  }
  const { configured } = getFirebaseWebConfig();
  if (triggerBtn) {
    triggerBtn.disabled = true;
  }
  try {
    if (configured) {
      const { auth, authMod } = await Promise.race([
        getFirebaseClient(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 1500)),
      ]);
      await authMod.signOut(auth);
    }
  } catch {
    // Proceed to clear Django session regardless
  }
  try {
    localStorage.removeItem('fs_customer_active_tab_v1');
  } catch {}
  try {
    await fetch('/api/auth/logout/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRFToken': getCookie('csrftoken'),
      },
      body: '{}',
    });
  } finally {
    window.location.href = '/login/';
  }
  return true;
}

window.frankieCustomerLogout = performCustomerLogout;

function initCustomerLogoutButtons() {
  const headerLogoutBtn = document.getElementById('btn-logout');
  if (headerLogoutBtn) {
    headerLogoutBtn.addEventListener('click', () => {
      performCustomerLogout(headerLogoutBtn);
    });
  }
}

const pageMode = document.body?.dataset?.authPage;
if (pageMode === 'login' || pageMode === 'signup') {
  initAuthPage(pageMode);
} else {
  initCustomerLogoutButtons();
}
