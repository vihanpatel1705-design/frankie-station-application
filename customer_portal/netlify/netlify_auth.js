const FIREBASE_APP_CDN = 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';
const FIREBASE_AUTH_CDN = 'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js';

const AUTH_STORAGE_KEY = 'fs_netlify_auth_user_v1';
const PROFILE_STORAGE_KEY = 'fs_customer_profile_v1';

let sdkPromise = null;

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
  const { cfg, configured, setupHint } = getFirebaseWebConfig();
  if (!configured) {
    throw new Error(setupHint || 'Firebase Web App config is not set in Netlify environment variables.');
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

async function saveStaticSession(user) {
  const provider =
    (user.providerData && user.providerData[0] && user.providerData[0].providerId) || 'password';
  const name =
    user.displayName || (user.email ? user.email.split('@')[0] : 'Customer');
  let idToken = '';
  try {
    idToken = await user.getIdToken();
  } catch {
    idToken = '';
  }
  const payload = {
    uid: user.uid,
    name,
    email: user.email || '',
    emailVerified: Boolean(user.emailVerified || provider === 'google.com'),
    role: 'customer',
    role_label: 'Verified Member',
    provider,
    idToken,
    refreshToken: user.refreshToken || '',
    tokenExpiresAt: Date.now() + 50 * 60 * 1000,
  };
  let prevUid = '';
  try {
    prevUid = (JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || '{}') || {}).uid || '';
  } catch {
    prevUid = '';
  }
  if (prevUid && prevUid !== payload.uid) {
    try {
      localStorage.removeItem('fs_customer_active_tab_v1');
    } catch {}
  }
  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(payload));
  try {
    const scopeId = String(payload.uid || payload.email || 'guest')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_');
    const scopedKey = `fs_customer_profile_v2_${scopeId}`;
    const prof = JSON.parse(localStorage.getItem(scopedKey) || '{}') || {};
    if (!prof.name) prof.name = payload.name;
    if (!prof.email) prof.email = payload.email;
    localStorage.setItem(scopedKey, JSON.stringify(prof));
  } catch {
    // Ignore local profile sync errors
  }
}

function clearStaticSession() {
  localStorage.removeItem(AUTH_STORAGE_KEY);
  try {
    localStorage.removeItem('fs_customer_active_tab_v1');
    localStorage.removeItem(PROFILE_STORAGE_KEY);
  } catch {
    // Ignore local profile cleanup errors
  }
}

function showAlert(type, title, message, extraNode = null) {
  const box = document.getElementById('auth-alert');
  const titleEl = document.getElementById('auth-alert-title');
  const msgEl = document.getElementById('auth-alert-msg');
  const extraEl = document.getElementById('auth-alert-extra');
  if (!box || !titleEl || !msgEl) return;

  box.className = `auth-alert alert-${type}`;
  titleEl.textContent = title;
  msgEl.textContent = message;
  if (extraEl) {
    extraEl.innerHTML = '';
    if (extraNode) extraEl.appendChild(extraNode);
  }
  box.classList.remove('hidden');
}

function hideAlert() {
  const box = document.getElementById('auth-alert');
  if (box) box.classList.add('hidden');
}

function setButtonLoading(btn, loading, loadingText) {
  if (!btn) return;
  if (!btn.dataset.originalHtml) {
    btn.dataset.originalHtml = btn.innerHTML;
  }
  if (loading) {
    btn.disabled = true;
    btn.innerHTML = `<span class="auth-spinner" aria-hidden="true"></span><span>${loadingText}</span>`;
  } else {
    btn.disabled = false;
    btn.innerHTML = btn.dataset.originalHtml;
  }
}

function bindPasswordToggles() {
  document.querySelectorAll('.js-toggle-password').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.target;
      const input = document.getElementById(targetId);
      if (!input) return;
      const reveal = input.type === 'password';
      input.type = reveal ? 'text' : 'password';
      btn.setAttribute('aria-pressed', reveal ? 'true' : 'false');
      btn.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
      const eyeOpen = btn.querySelector('.ico-eye-show');
      const eyeClosed = btn.querySelector('.ico-eye-hide');
      if (eyeOpen) eyeOpen.classList.toggle('hidden', reveal);
      if (eyeClosed) eyeClosed.classList.toggle('hidden', !reveal);
    });
  });
}

function friendlyFirebaseError(err) {
  const code = err?.code || '';
  const map = {
    'auth/invalid-email': 'Please enter a valid email address.',
    'auth/user-disabled': 'This account has been disabled.',
    'auth/user-not-found': 'No account found with that email address.',
    'auth/wrong-password': 'Incorrect password. Please try again or reset your password.',
    'auth/invalid-credential': 'Invalid email or password. Please check your credentials and try again.',
    'auth/email-already-in-use': 'An account with this email already exists. Try signing in instead.',
    'auth/weak-password': 'Password must be at least 6 characters long.',
    'auth/too-many-requests': 'Too many attempts. Please wait a moment before trying again.',
    'auth/popup-closed-by-user': 'Google sign-in popup was closed before completing.',
    'auth/popup-blocked': 'Popup was blocked by your browser. Allow popups for this site and try again.',
    'auth/cancelled-popup-request': 'Google sign-in was cancelled.',
    'auth/unauthorized-domain': `Add "${window.location.hostname}" to Firebase Console -> Authentication -> Settings -> Authorized domains.`,
    'auth/network-request-failed': 'Network error. Check your internet connection and try again.',
    'auth/operation-not-allowed': 'This sign-in method is not enabled in Firebase Console yet.',
  };
  return map[code] || String(err?.message || 'Authentication failed. Please try again.');
}

async function performNetlifyLogout() {
  try {
    const { auth, authMod } = await getFirebaseClient();
    await authMod.signOut(auth);
  } catch {
    // Ignore SDK errors during sign-out cleanup
  }
  clearStaticSession();
  window.location.replace('/login.html');
}

async function handleGoogleAuth(googleBtn) {
  hideAlert();
  setButtonLoading(googleBtn, true, 'Connecting to Google...');
  try {
    const { auth, authMod } = await getFirebaseClient();
    const provider = new authMod.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await authMod.signInWithPopup(auth, provider);
    if (!cred || !cred.user) {
      throw new Error('Google Sign-In did not return a user.');
    }
    await saveStaticSession(cred.user);
    window.location.replace('/index.html');
  } catch (err) {
    showAlert('error', 'Google Sign-In failed', friendlyFirebaseError(err));
  } finally {
    setButtonLoading(googleBtn, false);
  }
}

function initAuthPage() {
  bindPasswordToggles();

  const authMode = document.body?.dataset?.authPage || '';
  if (!authMode) {
    // Storefront page: expose real Firebase logout and keep idToken freshly synced if IndexedDB session active
    window.frankieCustomerLogout = performNetlifyLogout;
    getFirebaseClient()
      .then(({ auth, authMod }) => {
        authMod.onAuthStateChanged(auth, async (user) => {
          if (!user) return;
          const isGoogle = user.providerData?.some((p) => p.providerId === 'google.com');
          if (user.emailVerified || isGoogle) {
            await saveStaticSession(user);
          }
        });
      })
      .catch(() => {});
    return;
  }

  // If static session is already present, redirect cleanly to storefront
  try {
    const stored = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || 'null');
    if (stored && stored.uid && stored.emailVerified) {
      window.location.replace('/index.html');
      return;
    }
  } catch {
    // Ignore corrupt localStorage
  }

  const { configured, setupHint } = getFirebaseWebConfig();
  if (!configured) {
    showAlert(
      'warning',
      'Firebase config missing',
      setupHint || 'Add FIREBASE_API_KEY, FIREBASE_AUTH_DOMAIN, FIREBASE_PROJECT_ID, and FIREBASE_APP_ID in Netlify Environment Variables, then redeploy.'
    );
    const submitBtn = document.getElementById('auth-submit-btn');
    const googleBtn = document.getElementById('auth-google-btn');
    if (submitBtn) submitBtn.disabled = true;
    if (googleBtn) googleBtn.disabled = true;
    return;
  }

  getFirebaseClient()
    .then(({ auth, authMod }) => {
      authMod.onAuthStateChanged(auth, async (user) => {
        if (!user) return;
        const isGoogle = user.providerData?.some((p) => p.providerId === 'google.com');
        if (user.emailVerified || isGoogle) {
          await saveStaticSession(user);
          window.location.replace('/index.html');
        }
      });
    })
    .catch(() => {});

  const googleBtn = document.getElementById('auth-google-btn');
  if (googleBtn) {
    googleBtn.addEventListener('click', () => handleGoogleAuth(googleBtn));
  }

  if (authMode === 'login') {
    const form = document.getElementById('form-login');
    const submitBtn = document.getElementById('auth-submit-btn');
    const forgotToggle = document.getElementById('btn-toggle-forgot');
    const forgotPanel = document.getElementById('forgot-panel');
    const forgotForm = document.getElementById('form-forgot');
    const forgotCancel = document.getElementById('btn-cancel-forgot');
    const forgotBtn = document.getElementById('forgot-submit-btn');

    if (forgotToggle && forgotPanel) {
      forgotToggle.addEventListener('click', () => {
        forgotPanel.classList.toggle('hidden');
        const loginEmail = document.getElementById('auth-email')?.value?.trim() || '';
        const forgotInput = document.getElementById('forgot-email');
        if (!forgotPanel.classList.contains('hidden') && loginEmail && forgotInput) {
          forgotInput.value = loginEmail;
        }
      });
    }

    if (forgotCancel && forgotPanel) {
      forgotCancel.addEventListener('click', () => forgotPanel.classList.add('hidden'));
    }

    if (forgotForm) {
      forgotForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        hideAlert();
        const email = document.getElementById('forgot-email')?.value?.trim() || '';
        if (!email) {
          showAlert('error', 'Email required', 'Enter your account email to receive a password reset link.');
          return;
        }
        setButtonLoading(forgotBtn, true, 'Sending...');
        try {
          const { auth, authMod } = await getFirebaseClient();
          await authMod.sendPasswordResetEmail(auth, email);
          if (forgotPanel) forgotPanel.classList.add('hidden');
          showAlert('success', 'Password reset sent', `Check the inbox for ${email} and follow the Firebase reset link.`);
        } catch (err) {
          showAlert('error', 'Reset failed', friendlyFirebaseError(err));
        } finally {
          setButtonLoading(forgotBtn, false);
        }
      });
    }

    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        hideAlert();
        const email = document.getElementById('auth-email')?.value?.trim() || '';
        const password = document.getElementById('auth-password')?.value || '';
        if (!email || !password) {
          showAlert('error', 'Missing details', 'Please enter both your email and password.');
          return;
        }
        setButtonLoading(submitBtn, true, 'Signing in...');
        try {
          const { auth, authMod } = await getFirebaseClient();
          const cred = await authMod.signInWithEmailAndPassword(auth, email, password);
          await cred.user.reload();
          if (!cred.user.emailVerified) {
            const resendBtn = document.createElement('button');
            resendBtn.type = 'button';
            resendBtn.className = 'auth-inline-action';
            resendBtn.textContent = 'Resend verification email';
            resendBtn.addEventListener('click', async () => {
              resendBtn.disabled = true;
              resendBtn.textContent = 'Sending...';
              try {
                await authMod.sendEmailVerification(cred.user);
                showAlert('info', 'Verification email sent', `Check ${email} and click the verification link before signing in.`);
              } catch (err) {
                showAlert('error', 'Could not resend email', friendlyFirebaseError(err));
              } finally {
                try { await authMod.signOut(auth); } catch {}
              }
            });
            showAlert('warning', 'Verify your email first', `Open the verification link sent to ${email}, then sign in again.`, resendBtn);
            setButtonLoading(submitBtn, false);
            return;
          }
          await saveStaticSession(cred.user);
          window.location.replace('/index.html');
        } catch (err) {
          showAlert('error', 'Sign-in failed', friendlyFirebaseError(err));
          setButtonLoading(submitBtn, false);
        }
      });
    }
  } else if (authMode === 'signup') {
    const form = document.getElementById('form-signup');
    const submitBtn = document.getElementById('auth-submit-btn');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        hideAlert();
        const fullName = document.getElementById('auth-fullname')?.value?.trim() || '';
        const email = document.getElementById('auth-email')?.value?.trim() || '';
        const password = document.getElementById('auth-password')?.value || '';
        const confirm = document.getElementById('auth-confirm-password')?.value || '';
        if (!fullName) {
          showAlert('error', 'Full name required', 'Please enter your full name.');
          return;
        }
        if (!email) {
          showAlert('error', 'Email required', 'Please enter your email address.');
          return;
        }
        if (password.length < 6) {
          showAlert('error', 'Password too short', 'Use at least 6 characters for your password.');
          return;
        }
        if (password !== confirm) {
          showAlert('error', 'Passwords do not match', 'Confirm Password must match Password.');
          return;
        }

        setButtonLoading(submitBtn, true, 'Creating account...');
        try {
          const { auth, authMod } = await getFirebaseClient();
          const cred = await authMod.createUserWithEmailAndPassword(auth, email, password);
          await authMod.updateProfile(cred.user, { displayName: fullName });
          await authMod.sendEmailVerification(cred.user);
          await authMod.signOut(auth);
          form.reset();
          const loginLink = document.createElement('a');
          loginLink.href = '/login.html';
          loginLink.className = 'auth-inline-action';
          loginLink.style.display = 'inline-block';
          loginLink.style.textDecoration = 'none';
          loginLink.textContent = 'Go to Sign In ->';
          showAlert(
            'success',
            'Account created! Verify your email',
            `We sent a verification link to ${email}. Click that link in your inbox, then sign in.`,
            loginLink
          );
        } catch (err) {
          showAlert('error', 'Sign-up failed', friendlyFirebaseError(err));
        } finally {
          setButtonLoading(submitBtn, false);
        }
      });
    }
  }
}

document.addEventListener('DOMContentLoaded', initAuthPage);
