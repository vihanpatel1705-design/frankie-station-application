package com.frankiestation.customer;

import android.app.Activity;

import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;

import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Shows Google's native in-app "Choose an account" Credential Manager bottom sheet
 * directly inside the Android app and exchanges the returned Google ID token
 * with Firebase Identity Toolkit (accounts:signInWithIdp).
 */
final class NativeCredentialAuth {

    interface Callback {
        void onSuccess(String verifiedUserJson);
        void onConfigNeeded(String reason);
        void onCancelled();
        void onError(String message);
    }

    private static final String DEFAULT_WEB_CLIENT_ID =
        "52486587085-s2udfodebauii7kkhd6lc3714tghdq5p.apps.googleusercontent.com";

    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

    void signIn(final Activity activity, final String firebaseConfigJson, final Callback callback) {
        final String apiKey;
        final String authDomain;
        final String webClientId;
        try {
            JSONObject cfg = new JSONObject(firebaseConfigJson == null ? "{}" : firebaseConfigJson);
            apiKey = cfg.optString("apiKey", "").trim();
            authDomain = cfg.optString("authDomain", "").trim();
            String customClientId = cfg.optString("webClientId", "").trim();
            webClientId = !customClientId.isEmpty() ? customClientId : DEFAULT_WEB_CLIENT_ID;
            if (apiKey.isEmpty() || authDomain.isEmpty() || webClientId.isEmpty()) {
                if (callback != null) {
                    callback.onError("Firebase Web App configuration is missing in this APK build.");
                }
                return;
            }
        } catch (Exception e) {
            if (callback != null) {
                callback.onError("Invalid Firebase configuration.");
            }
            return;
        }

        try {
            CredentialManager credentialManager = CredentialManager.create(activity);
            GetSignInWithGoogleOption googleOption = new GetSignInWithGoogleOption.Builder(webClientId).build();
            GetCredentialRequest request = new GetCredentialRequest.Builder()
                .addCredentialOption(googleOption)
                .build();

            credentialManager.getCredentialAsync(
                activity,
                request,
                null,
                EXECUTOR,
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(GetCredentialResponse result) {
                        handleCredentialResult(result, apiKey, authDomain, callback);
                    }

                    @Override
                    public void onError(GetCredentialException e) {
                        if (callback == null) return;
                        String rawMsg = e.getMessage() != null ? e.getMessage().trim() : "";
                        String errType = e.getType() != null ? e.getType() : e.getClass().getSimpleName();
                        String upper = (rawMsg + " " + errType).toUpperCase(Locale.US);
                        if (upper.contains("28444")
                            || upper.contains("DEVELOPER")
                            || upper.contains("CONFIGURATION")
                            || upper.contains("UNCONFIGURED")
                            || upper.contains("PROVIDER_CONFIGURATION")) {
                            callback.onConfigNeeded(rawMsg.isEmpty() ? errType : rawMsg);
                            return;
                        }
                        if (e instanceof GetCredentialCancellationException) {
                            if (upper.contains("16") || upper.contains("REAUTH")) {
                                clearState(activity);
                            }
                            callback.onCancelled();
                            callback.onError("Google Sign-In aborted (" + (rawMsg.isEmpty() ? "cancelled" : rawMsg) + ").");
                            return;
                        }
                        callback.onError((rawMsg.isEmpty() ? errType : rawMsg) + " [" + e.getClass().getSimpleName() + "]");
                    }
                }
            );
        } catch (Exception e) {
            if (callback != null) {
                callback.onError(e.getMessage() != null ? e.getMessage() : "Could not open Google account chooser.");
            }
        }
    }

    void clearState(final Activity activity) {
        if (activity == null) return;
        try {
            CredentialManager cm = CredentialManager.create(activity);
            cm.clearCredentialStateAsync(
                new ClearCredentialStateRequest(),
                null,
                EXECUTOR,
                new CredentialManagerCallback<Void, ClearCredentialException>() {
                    @Override
                    public void onResult(Void unused) {
                    }

                    @Override
                    public void onError(ClearCredentialException e) {
                    }
                }
            );
        } catch (Throwable ignored) {
        }
    }

    private void handleCredentialResult(
        GetCredentialResponse result,
        String apiKey,
        String authDomain,
        Callback callback
    ) {
        try {
            Credential credential = result.getCredential();
            if (!(credential instanceof CustomCredential)) {
                if (callback != null) callback.onError("Unsupported credential type returned.");
                return;
            }
            CustomCredential custom = (CustomCredential) credential;
            if (!GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(custom.getType())) {
                if (callback != null) callback.onError("Unexpected credential type: " + custom.getType());
                return;
            }

            GoogleIdTokenCredential googleCred = GoogleIdTokenCredential.createFrom(custom.getData());
            String googleIdToken = googleCred.getIdToken();
            JSONObject verified = exchangeWithFirebase(apiKey, authDomain, googleIdToken, googleCred);
            if (callback != null) {
                callback.onSuccess(verified.toString());
            }
        } catch (GoogleIdTokenParsingException e) {
            if (callback != null) {
                callback.onError("Could not parse Google account credential: " + (e.getMessage() != null ? e.getMessage() : "invalid format"));
            }
        } catch (Throwable t) {
            if (callback != null) {
                callback.onError(t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName());
            }
        }
    }

    private JSONObject exchangeWithFirebase(
        String apiKey,
        String authDomain,
        String googleIdToken,
        GoogleIdTokenCredential fallbackCred
    ) throws Exception {
        URL url = new URL("https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=" + apiKey);
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(12000);
        conn.setReadTimeout(12000);
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");

        String postBody = "id_token=" + URLEncoder.encode(googleIdToken, "UTF-8") + "&providerId=google.com";
        JSONObject reqPayload = new JSONObject()
            .put("postBody", postBody)
            .put("requestUri", "http://localhost")
            .put("returnIdpCredential", true)
            .put("returnSecureToken", true);

        byte[] reqBytes = reqPayload.toString().getBytes(StandardCharsets.UTF_8);
        try (OutputStream os = conn.getOutputStream()) {
            os.write(reqBytes);
        }

        int status = conn.getResponseCode();
        InputStream stream = status >= 200 && status < 300 ? conn.getInputStream() : conn.getErrorStream();
        String respStr = readAllUtf8(stream);
        conn.disconnect();

        if (status < 200 || status >= 300) {
            throw new IllegalStateException("Firebase signInWithIdp failed (" + status + "): " + respStr);
        }

        JSONObject resp = new JSONObject(respStr);
        String uid = resp.optString("localId", "").trim();
        String email = resp.optString("email", "").trim();
        if (email.isEmpty() && fallbackCred.getId() != null) {
            email = fallbackCred.getId().trim();
        }
        String name = resp.optString("displayName", "").trim();
        if (name.isEmpty() && fallbackCred.getDisplayName() != null) {
            name = fallbackCred.getDisplayName().trim();
        }
        if (name.isEmpty() && email.contains("@")) {
            name = email.substring(0, email.indexOf('@'));
        }
        if (name.isEmpty()) {
            name = "Customer";
        }
        if (uid.isEmpty()) {
            throw new IllegalStateException("Missing verified Firebase user ID.");
        }

        return new JSONObject()
            .put("uid", uid)
            .put("name", name)
            .put("email", email)
            .put("emailVerified", true)
            .put("role", "customer")
            .put("role_label", "Verified Member")
            .put("provider", "google.com");
    }

    private static String readAllUtf8(InputStream in) throws IOException {
        if (in == null) return "";
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        byte[] tmp = new byte[4096];
        int n;
        while ((n = in.read(tmp)) != -1) {
            buf.write(tmp, 0, n);
        }
        return buf.toString(StandardCharsets.UTF_8.name());
    }
}
