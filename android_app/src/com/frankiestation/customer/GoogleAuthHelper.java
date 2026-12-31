package com.frankiestation.customer;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Locale;

/**
 * Serves a transient loopback Google Sign-In page over http://localhost:<port>/google-auth
 * so real Google Chrome handles OAuth outside the Android WebView (avoiding disallowed_useragent),
 * then verifies the resulting Firebase ID token via accounts:lookup before returning to the app.
 */
final class GoogleAuthHelper {

    interface AuthCallback {
        void onSuccess(String verifiedUserJson);
        void onError(String message);
    }

    private ServerSocket serverSocket;
    private volatile boolean stopped = false;
    private String activeNonce = "";
    private String activeApiKey = "";
    private String activeProjectId = "";
    private String activeConfigJson = "{}";
    private AuthCallback activeCallback;

    synchronized void start(final Activity activity, final String firebaseConfigJson, final AuthCallback callback) {
        stop();

        String apiKey = "";
        try {
            JSONObject cfg = new JSONObject(firebaseConfigJson == null ? "{}" : firebaseConfigJson);
            apiKey = cfg.optString("apiKey", "").trim();
            if (apiKey.isEmpty() || cfg.optString("authDomain", "").trim().isEmpty()) {
                if (callback != null) {
                    callback.onError("Firebase Web App configuration is missing in this APK build.");
                }
                return;
            }
            activeConfigJson = cfg.toString();
            activeProjectId = cfg.optString("projectId", "").trim();
        } catch (Exception e) {
            if (callback != null) {
                callback.onError("Invalid Firebase configuration.");
            }
            return;
        }

        stopped = false;
        activeApiKey = apiKey;
        activeCallback = callback;
        activeNonce = generateNonce();

        final int port;
        try {
            serverSocket = new ServerSocket(0);
            serverSocket.setSoTimeout(300000);
            port = serverSocket.getLocalPort();
        } catch (IOException e) {
            if (callback != null) {
                callback.onError("Could not start local Google sign-in listener.");
            }
            stop();
            return;
        }

        Thread serverThread = new Thread(() -> runAcceptLoop(serverSocket), "fs-google-loopback");
        serverThread.setDaemon(true);
        serverThread.start();

        String launchUrl = "http://localhost:" + port + "/google-auth";
        openInChrome(activity, launchUrl, callback);
    }

    synchronized void stop() {
        stopped = true;
        if (serverSocket != null) {
            try {
                serverSocket.close();
            } catch (IOException ignored) {
            }
            serverSocket = null;
        }
    }

    private void openInChrome(Activity activity, String url, AuthCallback callback) {
        Uri uri = Uri.parse(url);
        Intent chromeIntent = new Intent(Intent.ACTION_VIEW, uri);
        chromeIntent.setPackage("com.android.chrome");
        chromeIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            activity.startActivity(chromeIntent);
            return;
        } catch (ActivityNotFoundException ignored) {
        }

        Intent browserIntent = new Intent(Intent.ACTION_VIEW, uri);
        browserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            activity.startActivity(browserIntent);
        } catch (Exception e) {
            if (callback != null) {
                callback.onError("No browser found on this device to open Google Sign-In.");
            }
            stop();
        }
    }

    private void runAcceptLoop(ServerSocket ss) {
        while (!stopped && ss != null && !ss.isClosed()) {
            try {
                final Socket client = ss.accept();
                InetAddress remote = client.getInetAddress();
                if (remote == null || !remote.isLoopbackAddress()) {
                    try {
                        client.close();
                    } catch (IOException ignored) {
                    }
                    continue;
                }
                Thread worker = new Thread(() -> handleClient(client), "fs-google-req");
                worker.setDaemon(true);
                worker.start();
            } catch (SocketTimeoutException e) {
                stop();
                break;
            } catch (IOException e) {
                if (!stopped && activeCallback != null) {
                    // Normal shutdown or socket closed
                }
                break;
            }
        }
    }

    private void handleClient(Socket client) {
        try {
            client.setSoTimeout(15000);
            InputStream in = client.getInputStream();
            OutputStream out = client.getOutputStream();

            String rawHeader = readUntilDoubleCrlf(in);
            if (rawHeader.isEmpty()) {
                return;
            }
            String[] lines = rawHeader.split("\r\n");
            String[] reqParts = lines[0].split(" ");
            String method = reqParts.length > 0 ? reqParts[0].toUpperCase(Locale.US) : "GET";
            String path = reqParts.length > 1 ? reqParts[1] : "/";
            int qIdx = path.indexOf('?');
            if (qIdx >= 0) {
                path = path.substring(0, qIdx);
            }

            int contentLength = 0;
            for (int i = 1; i < lines.length; i++) {
                String lower = lines[i].toLowerCase(Locale.US);
                if (lower.startsWith("content-length:")) {
                    try {
                        contentLength = Math.min(65536, Integer.parseInt(lines[i].substring(15).trim()));
                    } catch (NumberFormatException ignored) {
                    }
                }
            }

            if ("GET".equals(method) && "/google-auth".equals(path)) {
                byte[] htmlBytes = buildGoogleAuthHtml(activeConfigJson, activeNonce).getBytes(StandardCharsets.UTF_8);
                writeHttpResponse(out, 200, "OK", "text/html; charset=utf-8", htmlBytes);
            } else if ("POST".equals(method) && "/complete".equals(path)) {
                byte[] bodyBytes = readFixedBytes(in, contentLength);
                handleCompletePost(out, new String(bodyBytes, StandardCharsets.UTF_8));
            } else if ("GET".equals(method) && "/favicon.ico".equals(path)) {
                writeHttpResponse(out, 204, "No Content", "text/plain; charset=utf-8", new byte[0]);
            } else {
                writeHttpResponse(out, 404, "Not Found", "text/plain; charset=utf-8", "Not found".getBytes(StandardCharsets.UTF_8));
            }
        } catch (Exception ignored) {
        } finally {
            try {
                client.close();
            } catch (IOException ignored) {
            }
        }
    }

    private void handleCompletePost(OutputStream out, String bodyText) throws IOException {
        try {
            JSONObject payload = new JSONObject(bodyText == null || bodyText.trim().isEmpty() ? "{}" : bodyText);
            String nonce = payload.optString("nonce", "");
            String idToken = payload.optString("idToken", "").trim();
            String refreshToken = payload.optString("refreshToken", "").trim();

            if (!activeNonce.equals(nonce) || idToken.isEmpty()) {
                byte[] err = new JSONObject().put("ok", false).put("error", "Invalid Google sign-in session.").toString().getBytes(StandardCharsets.UTF_8);
                writeHttpResponse(out, 403, "Forbidden", "application/json; charset=utf-8", err);
                return;
            }

            JSONObject verified;
            try {
                verified = verifyIdTokenWithFirebase(idToken, refreshToken);
            } catch (IOException netErr) {
                // Backgrounded apps on some Android OEMs (e.g. ColorOS) lose DNS while Chrome is in foreground.
                // Hand the signed Firebase JWT back cleanly to foreground WebView to complete accounts:lookup.
                verified = buildPendingVerificationFromJwt(idToken, refreshToken);
            }
            if (activeCallback != null) {
                activeCallback.onSuccess(verified.toString());
            }

            byte[] okBytes = new JSONObject()
                .put("ok", true)
                .put("email", verified.optString("email", ""))
                .toString()
                .getBytes(StandardCharsets.UTF_8);
            writeHttpResponse(out, 200, "OK", "application/json; charset=utf-8", okBytes);
        } catch (Exception e) {
            String msg = e.getMessage() != null ? e.getMessage() : "Could not verify Google token.";
            byte[] errBytes;
            try {
                errBytes = new JSONObject().put("ok", false).put("error", msg).toString().getBytes(StandardCharsets.UTF_8);
            } catch (Exception ignored) {
                errBytes = "{\"ok\":false,\"error\":\"Verification failed\"}".getBytes(StandardCharsets.UTF_8);
            }
            writeHttpResponse(out, 401, "Unauthorized", "application/json; charset=utf-8", errBytes);
        }
    }

    private JSONObject verifyIdTokenWithFirebase(String idToken, String refreshToken) throws Exception {
        URL url = new URL("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + activeApiKey);
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(10000);
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");

        byte[] reqBytes = new JSONObject().put("idToken", idToken).toString().getBytes(StandardCharsets.UTF_8);
        try (OutputStream os = conn.getOutputStream()) {
            os.write(reqBytes);
        }

        int status = conn.getResponseCode();
        InputStream stream = status >= 200 && status < 300 ? conn.getInputStream() : conn.getErrorStream();
        String respStr = readAllUtf8(stream);
        conn.disconnect();

        if (status < 200 || status >= 300) {
            throw new IllegalStateException("Firebase token lookup failed (" + status + ").");
        }

        JSONObject respJson = new JSONObject(respStr);
        JSONArray users = respJson.optJSONArray("users");
        if (users == null || users.length() == 0) {
            throw new IllegalStateException("No Firebase user found for Google sign-in token.");
        }

        JSONObject rec = users.getJSONObject(0);
        String uid = rec.optString("localId", "").trim();
        String email = rec.optString("email", "").trim();
        String name = rec.optString("displayName", "").trim();
        if (name.isEmpty() && email.contains("@")) {
            name = email.substring(0, email.indexOf('@'));
        }
        if (name.isEmpty()) {
            name = "Customer";
        }
        if (uid.isEmpty()) {
            throw new IllegalStateException("Missing verified user ID.");
        }

        return new JSONObject()
            .put("uid", uid)
            .put("name", name)
            .put("email", email)
            .put("emailVerified", true)
            .put("role", "customer")
            .put("role_label", "Verified Member")
            .put("provider", "google.com")
            .put("idToken", idToken)
            .put("refreshToken", refreshToken == null ? "" : refreshToken);
    }

    private JSONObject buildPendingVerificationFromJwt(String idToken, String refreshToken) throws Exception {
        String[] parts = idToken.split("\\.");
        if (parts.length < 2) {
            throw new IllegalStateException("Malformed Firebase token.");
        }
        byte[] decoded = Base64.decode(parts[1], Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
        JSONObject claims = new JSONObject(new String(decoded, StandardCharsets.UTF_8));
        String aud = claims.optString("aud", "").trim();
        if (!activeProjectId.isEmpty() && !activeProjectId.equals(aud)) {
            throw new IllegalStateException("Firebase project mismatch on Google token.");
        }
        String uid = claims.optString("user_id", claims.optString("sub", "")).trim();
        String email = claims.optString("email", "").trim();
        String name = claims.optString("name", "").trim();
        if (name.isEmpty() && email.contains("@")) {
            name = email.substring(0, email.indexOf('@'));
        }
        if (name.isEmpty()) {
            name = "Customer";
        }
        if (uid.isEmpty()) {
            throw new IllegalStateException("Missing subject in Google token.");
        }
        return new JSONObject()
            .put("pendingVerify", true)
            .put("idToken", idToken)
            .put("refreshToken", refreshToken == null ? "" : refreshToken)
            .put("uid", uid)
            .put("name", name)
            .put("email", email)
            .put("emailVerified", true)
            .put("role", "customer")
            .put("role_label", "Verified Member")
            .put("provider", "google.com");
    }

    static String buildGoogleAuthHtml(String firebaseConfigJson, String nonce) {
        String safeCfg = (firebaseConfigJson == null || firebaseConfigJson.trim().isEmpty()) ? "{}" : firebaseConfigJson.trim();
        safeCfg = safeCfg.replace("</", "<\\/");
        String safeNonce = (nonce == null ? "" : nonce).replaceAll("[^A-Za-z0-9]", "");

        return "<!DOCTYPE html>\n"
            + "<html lang=\"en\">\n"
            + "<head>\n"
            + "  <meta charset=\"UTF-8\" />\n"
            + "  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0, maximum-scale=1.0\" />\n"
            + "  <title>Google Sign-In — Frankie Station</title>\n"
            + "  <style>\n"
            + "    *{box-sizing:border-box;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;}\n"
            + "    body{margin:0;min-height:100vh;background:#F7F1E7;color:#1C1917;display:flex;align-items:center;justify-content:center;padding:20px 16px;}\n"
            + "    .card{width:100%;max-width:420px;background:#FFFDF9;border:1px solid #E5D6C0;border-radius:22px;padding:24px 22px;box-shadow:0 18px 40px rgba(41,28,15,.12);}\n"
            + "    .brand{display:flex;align-items:center;gap:12px;margin-bottom:16px;}\n"
            + "    .flame{width:40px;height:40px;border-radius:12px;background:linear-gradient(135deg,#F97316,#EA580C);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:18px;flex-shrink:0;}\n"
            + "    .title{font-size:18px;font-weight:800;margin:0;}\n"
            + "    .sub{font-size:12.5px;color:#78716C;margin:2px 0 0;}\n"
            + "    h1{font-size:21px;font-weight:800;margin:0 0 6px;letter-spacing:-.02em;}\n"
            + "    .desc{font-size:13.5px;color:#57534E;line-height:1.45;margin:0 0 18px;}\n"
            + "    .btn-google{width:100%;min-height:48px;border-radius:13px;border:1px solid #D6C4AB;background:#fff;color:#1C1917;font-size:14.5px;font-weight:700;display:flex;align-items:center;justify-content:center;gap:10px;cursor:pointer;}\n"
            + "    .btn-google:disabled{opacity:.65;cursor:wait;}\n"
            + "    .btn-return{display:inline-flex;width:100%;min-height:46px;align-items:center;justify-content:center;border-radius:13px;background:#EA580C;color:#fff;font-size:14px;font-weight:700;text-decoration:none;margin-top:12px;}\n"
            + "    .cancel-link{display:block;text-align:center;margin-top:16px;font-size:13px;font-weight:600;color:#9A3412;text-decoration:none;}\n"
            + "    .status{margin-top:14px;padding:12px 14px;border-radius:12px;font-size:13px;line-height:1.45;display:none;}\n"
            + "    .status.err{display:block;background:#FFF1F2;border:1px solid #FECDD3;color:#9F1239;}\n"
            + "    .status.ok{display:block;background:#ECFDF5;border:1px solid #A7F3D0;color:#065F46;}\n"
            + "  </style>\n"
            + "</head>\n"
            + "<body>\n"
            + "  <main class=\"card\">\n"
            + "    <div class=\"brand\">\n"
            + "      <div class=\"flame\" aria-hidden=\"true\">\n"
            + "        <svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\"><path d=\"M12 2c.5 3.2-1.5 5.2-3 7-1.2 1.5-2 3-2 4.8A5 5 0 0 0 12 19a5 5 0 0 0 5-5.2c0-2.5-1.5-4.3-2.5-5.8-.5 1.3-1.4 2-2.2 2.2.4-2.1.3-4.8-.3-8.2Z\" fill=\"#fff\"/></svg>\n"
            + "      </div>\n"
            + "      <div><div class=\"title\">Frankie Station</div><div class=\"sub\">Secure Chrome Google Sign-In</div></div>\n"
            + "    </div>\n"
            + "    <h1>Continue with Google</h1>\n"
            + "    <p class=\"desc\">Tap below to choose your Google account in Chrome and automatically sign in to the Frankie Station app.</p>\n"
            + "    <button type=\"button\" class=\"btn-google\" id=\"btn-chrome-google\">\n"
            + "      <svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"#EA4335\" d=\"M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.6 12 2.6 6.8 2.6 2.6 6.8 2.6 12s4.2 9.4 9.4 9.4c5.4 0 9-3.8 9-9.1 0-.6-.1-1.1-.2-1.6H12Z\"/><path fill=\"#34A853\" d=\"M3.7 7.6 6.9 10c.9-2.5 3.2-4.3 6.1-4.3 1.9 0 3.1.8 3.8 1.5l2.6-2.5C17.8 3.2 15.1 2.1 12 2.1 8.1 2.1 4.8 4.4 3.7 7.6Z\"/><path fill=\"#FBBC05\" d=\"M12 21.4c3.1 0 5.7-1 7.6-2.8l-3.5-2.9c-1 .7-2.3 1.2-4.1 1.2-3.1 0-5.7-2.1-6.6-4.9l-3.3 2.5c1.6 3.9 5.5 6.9 9.9 6.9Z\"/><path fill=\"#4285F4\" d=\"M20.8 10.7H12v3.9h5.5c-.3 1.4-1.1 2.5-2.2 3.3l3.5 2.9c2-1.9 3.2-4.7 3.2-8.2 0-.7-.1-1.3-.2-1.9Z\"/></svg>\n"
            + "      <span id=\"btn-chrome-label\">Choose Google Account</span>\n"
            + "    </button>\n"
            + "    <div class=\"status\" id=\"status-box\"></div>\n"
            + "    <div id=\"done-actions\" style=\"display:none;\">\n"
            + "      <a class=\"btn-return\" href=\"com.frankiestation.customer://auth-done\">Return to Frankie Station App &rarr;</a>\n"
            + "    </div>\n"
            + "    <a class=\"cancel-link\" href=\"com.frankiestation.customer://auth-cancel\">Cancel and return to app</a>\n"
            + "  </main>\n"
            + "  <script type=\"module\">\n"
            + "    import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';\n"
            + "    import { getAuth, GoogleAuthProvider, signInWithPopup } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js';\n"
            + "    const CFG = " + safeCfg + ";\n"
            + "    const NONCE = '" + safeNonce + "';\n"
            + "    const app = initializeApp(CFG);\n"
            + "    const auth = getAuth(app);\n"
            + "    const btn = document.getElementById('btn-chrome-google');\n"
            + "    const lbl = document.getElementById('btn-chrome-label');\n"
            + "    const box = document.getElementById('status-box');\n"
            + "    const doneActions = document.getElementById('done-actions');\n"
            + "    function setErr(m){ box.className='status err'; box.textContent=m; }\n"
            + "    function setOk(m){ box.className='status ok'; box.textContent=m; }\n"
            + "    btn.addEventListener('click', () => {\n"
            + "      box.className='status'; box.textContent='';\n"
            + "      btn.disabled = true; lbl.textContent = 'Opening Google Sign-In...';\n"
            + "      const provider = new GoogleAuthProvider();\n"
            + "      provider.setCustomParameters({ prompt: 'select_account' });\n"
            + "      signInWithPopup(auth, provider)\n"
            + "        .then((cred) => cred.user.getIdToken().then((idToken) => ({ idToken, refreshToken: cred.user.refreshToken || '' })))\n"
            + "        .then(({ idToken, refreshToken }) => {\n"
            + "          lbl.textContent = 'Connecting to Frankie Station...';\n"
            + "          return fetch('/complete', {\n"
            + "            method: 'POST',\n"
            + "            headers: { 'Content-Type': 'application/json' },\n"
            + "            body: JSON.stringify({ nonce: NONCE, idToken: idToken, refreshToken: refreshToken })\n"
            + "          }).then((r) => r.json().then((d) => ({ ok: r.ok, data: d })));\n"
            + "        })\n"
            + "        .then(({ ok, data }) => {\n"
            + "          if (!ok || !data.ok) throw new Error((data && data.error) || 'Could not complete sign-in.');\n"
            + "          btn.style.display = 'none';\n"
            + "          doneActions.style.display = 'block';\n"
            + "          setOk('Signed in as ' + (data.email || 'Google user') + '! Returning to Frankie Station...');\n"
            + "          window.location.href = 'com.frankiestation.customer://auth-done';\n"
            + "        })\n"
            + "        .catch((err) => {\n"
            + "          btn.disabled = false; lbl.textContent = 'Choose Google Account';\n"
            + "          const code = (err && err.code) || '';\n"
            + "          if (code === 'auth/popup-blocked') {\n"
            + "            setErr('Chrome blocked the sign-in popup. Allow popups for localhost in Chrome site settings and tap Choose Google Account again.');\n"
            + "          } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {\n"
            + "            setErr('Sign-in window closed before finishing. Tap Choose Google Account to try again.');\n"
            + "          } else if (code === 'auth/unauthorized-domain') {\n"
            + "            setErr('Add localhost under Firebase Console -> Authentication -> Settings -> Authorized domains.');\n"
            + "          } else {\n"
            + "            setErr((err && err.message) || 'Google Sign-In failed. Please try again.');\n"
            + "          }\n"
            + "        });\n"
            + "    });\n"
            + "  </script>\n"
            + "</body>\n"
            + "</html>\n";
    }

    private static void writeHttpResponse(OutputStream out, int status, String reason, String contentType, byte[] body) throws IOException {
        String header =
            "HTTP/1.1 " + status + " " + reason + "\r\n"
            + "Content-Type: " + contentType + "\r\n"
            + "Content-Length: " + body.length + "\r\n"
            + "Cache-Control: no-store\r\n"
            + "Connection: close\r\n\r\n";
        out.write(header.getBytes(StandardCharsets.UTF_8));
        if (body.length > 0) {
            out.write(body);
        }
        out.flush();
    }

    private static String readUntilDoubleCrlf(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int b;
        int match = 0;
        while (buf.size() < 16384 && (b = in.read()) != -1) {
            buf.write(b);
            if ((match == 0 && b == '\r') || (match == 1 && b == '\n') || (match == 2 && b == '\r') || (match == 3 && b == '\n')) {
                match++;
                if (match == 4) {
                    break;
                }
            } else {
                match = (b == '\r') ? 1 : 0;
            }
        }
        return buf.toString(StandardCharsets.ISO_8859_1.name());
    }

    private static byte[] readFixedBytes(InputStream in, int length) throws IOException {
        if (length <= 0) return new byte[0];
        byte[] data = new byte[length];
        int offset = 0;
        while (offset < length) {
            int n = in.read(data, offset, length - offset);
            if (n == -1) break;
            offset += n;
        }
        if (offset == length) return data;
        byte[] trimmed = new byte[offset];
        System.arraycopy(data, 0, trimmed, 0, offset);
        return trimmed;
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

    private static String generateNonce() {
        byte[] bytes = new byte[16];
        new SecureRandom().nextBytes(bytes);
        StringBuilder sb = new StringBuilder(32);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b & 0xff));
        }
        return sb.toString();
    }
}
