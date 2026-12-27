package io.github.bearbabybaby_ai.surge;

import android.app.PendingIntent;
import android.content.Intent;
import android.net.Uri;

import com.google.android.gms.auth.GoogleAuthUtil;
import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Tasks;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

/** 手機版：Google 雲端硬碟。使用者用自己的 Google 帳號授權，登入狀態由 Android 系統的 Google 服務保管，Surge 不另外存。 */
public class GDrive {
    static final String SCOPE = "https://www.googleapis.com/auth/drive";
    static final int REQ_GAUTH = 702;
    final MainActivity act;
    final Bridge bridge;
    String token;
    String email;
    CompletableFuture<Intent> pending;

    GDrive(MainActivity a, Bridge b) { act = a; bridge = b; }

    AuthorizationClient client() { return Identity.getAuthorizationClient(act); }
    AuthorizationRequest request() {
        return AuthorizationRequest.builder().setRequestedScopes(Collections.singletonList(new Scope(SCOPE))).build();
    }

    /** 不跳畫面取得權杖；沒授權過就回 null */
    String silent() throws Exception {
        AuthorizationResult r = Tasks.await(client().authorize(request()), 60, TimeUnit.SECONDS);
        if (r.hasResolution()) return null;
        token = r.getAccessToken();
        return token;
    }

    JSONObject status() throws Exception {
        if (silent() == null) { email = null; return null; }
        if (email == null) email = new JSONObject(req("GET", "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)", null)).getJSONObject("user").getString("emailAddress");
        JSONObject o = new JSONObject(); o.put("email", email); return o;
    }

    /** 跳出 Google 的帳號選擇與授權畫面，由使用者自己選帳號、自己同意 */
    JSONObject login() throws Exception {
        AuthorizationResult r = Tasks.await(client().authorize(request()), 60, TimeUnit.SECONDS);
        if (r.hasResolution()) {
            PendingIntent pi = r.getPendingIntent();
            pending = new CompletableFuture<>();
            act.runOnUiThread(() -> {
                try { act.startIntentSenderForResult(pi.getIntentSender(), REQ_GAUTH, null, 0, 0, 0); }
                catch (Exception e) { pending.completeExceptionally(e); }
            });
            Intent data = pending.get(5, TimeUnit.MINUTES);
            if (data == null) throw new Exception("已取消登入");
            r = client().getAuthorizationResultFromIntent(data);
        }
        token = r.getAccessToken();
        if (token == null) throw new Exception("Google 沒有給登入憑證，請再試一次");
        email = null;
        return status();
    }

    void onResult(int res, Intent data) {
        if (pending == null) return;
        pending.complete(res == android.app.Activity.RESULT_OK ? data : null);
    }

    void logout() throws Exception {
        String t = token;
        // 撤銷這支手機上 Surge 的雲端硬碟授權，再清掉系統暫存的權杖
        if (t != null) {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL("https://oauth2.googleapis.com/revoke?token=" + Uri.encode(t)).openConnection();
                c.setRequestMethod("POST"); c.setDoOutput(true); c.setFixedLengthStreamingMode(0);
                c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
                c.getOutputStream().close(); c.getResponseCode(); c.disconnect();
            } catch (Exception ignored) { }
            try { GoogleAuthUtil.clearToken(act, t); } catch (Exception ignored) { }
        }
        token = null; email = null;
    }

    String tok() throws Exception {
        if (token != null) return token;
        if (silent() == null) throw new Exception("請先登入 Google 雲端硬碟");
        return token;
    }

    static String readAll(InputStream in) throws Exception {
        if (in == null) return "";
        ByteArrayOutputStream bo = new ByteArrayOutputStream(); byte[] b = new byte[16384]; int n;
        while ((n = in.read(b)) > 0) bo.write(b, 0, n);
        in.close();
        return bo.toString("UTF-8");
    }
    static String errText(String t) {
        try { JSONObject o = new JSONObject(t); Object e = o.opt("error"); if (e instanceof JSONObject) return ((JSONObject) e).optString("message", t); return o.optString("error_description", t); } catch (Exception x) { return t; }
    }

    HttpURLConnection open(String method, String url, String ctype, long len) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20000); c.setReadTimeout(120000);
        if ("PATCH".equals(method)) { c.setRequestMethod("POST"); c.setRequestProperty("X-HTTP-Method-Override", "PATCH"); }
        else c.setRequestMethod(method);
        c.setRequestProperty("Authorization", "Bearer " + tok());
        if (ctype != null) c.setRequestProperty("Content-Type", ctype);
        if (len >= 0) { c.setDoOutput(true); c.setFixedLengthStreamingMode(len); }
        return c;
    }

    /** 雲端硬碟一般操作（只允許 Google 雲端硬碟網址） */
    String req(String method, String url, String body) throws Exception {
        if (!url.startsWith("https://www.googleapis.com/drive/v3/")) throw new Exception("只允許連到 Google 雲端硬碟");
        for (int attempt = 0; attempt < 2; attempt++) {
            byte[] b = body == null ? null : body.getBytes(StandardCharsets.UTF_8);
            HttpURLConnection c = open(method, url, b == null ? null : "application/json; charset=utf-8", b == null ? -1 : b.length);
            if (b != null) { OutputStream o = c.getOutputStream(); o.write(b); o.close(); }
            int code = c.getResponseCode();
            if (code == 401 && attempt == 0) { refreshToken(); continue; }
            String t = readAll(code >= 400 ? c.getErrorStream() : c.getInputStream());
            if (code >= 400) throw new Exception(errText(t));
            return t;
        }
        throw new Exception("Google 登入已失效，請重新登入");
    }

    void refreshToken() throws Exception {
        String old = token; token = null;
        try { if (old != null) GoogleAuthUtil.clearToken(act, old); } catch (Exception ignored) { }
        if (silent() == null) throw new Exception("Google 登入已失效，請重新登入");
    }

    /** 上傳一個檔案（續傳式），完成後核對大小 */
    void uploadFile(File f, String parentId) throws Exception {
        JSONObject meta = new JSONObject(); meta.put("name", f.getName()); meta.put("parents", new org.json.JSONArray().put(parentId));
        byte[] mb = meta.toString().getBytes(StandardCharsets.UTF_8);
        HttpURLConnection c = open("POST", "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size", "application/json; charset=utf-8", mb.length);
        c.setRequestProperty("X-Upload-Content-Length", String.valueOf(f.length()));
        OutputStream mo = c.getOutputStream(); mo.write(mb); mo.close();
        int code = c.getResponseCode();
        if (code == 401) { refreshToken(); uploadFile(f, parentId); return; }
        if (code >= 400) throw new Exception("上傳失敗：" + errText(readAll(c.getErrorStream())));
        String loc = c.getHeaderField("Location");
        HttpURLConnection u = (HttpURLConnection) new URL(loc).openConnection();
        u.setRequestMethod("PUT"); u.setDoOutput(true); u.setFixedLengthStreamingMode(f.length());
        u.setConnectTimeout(20000); u.setReadTimeout(0);
        long total = f.length(), sent = 0, last = 0;
        try (InputStream in = new FileInputStream(f); OutputStream out = u.getOutputStream()) {
            byte[] b = new byte[262144]; int n;
            while ((n = in.read(b)) > 0) { out.write(b, 0, n); sent += n;
                if (sent - last > 1048576 || sent == total) { last = sent; progress(f.getName(), sent, total); } }
        }
        int uc = u.getResponseCode();
        String t = readAll(uc >= 400 ? u.getErrorStream() : u.getInputStream());
        if (uc >= 400) throw new Exception("上傳失敗：" + errText(t));
        if (new JSONObject(t).optLong("size", -1) != total) throw new Exception(f.getName() + " 上傳後大小不符");
    }

    void uploadPath(File f, String parentId) throws Exception {
        if (!f.isDirectory()) { uploadFile(f, parentId); return; }
        JSONObject meta = new JSONObject(); meta.put("name", f.getName()); meta.put("mimeType", "application/vnd.google-apps.folder"); meta.put("parents", new org.json.JSONArray().put(parentId));
        String id = new JSONObject(req("POST", "https://www.googleapis.com/drive/v3/files?fields=id", meta.toString())).getString("id");
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) uploadPath(k, id);
    }

    String download(String id, String name, String dir) throws Exception {
        File d = new File(dir); d.mkdirs();
        File t = new File(d, name);
        String base = name, ext = ""; int dot = name.lastIndexOf('.');
        if (dot > 0) { base = name.substring(0, dot); ext = name.substring(dot); }
        for (int i = 1; t.exists(); i++) t = new File(d, base + " (" + i + ")" + ext);
        HttpURLConnection c = open("GET", "https://www.googleapis.com/drive/v3/files/" + Uri.encode(id) + "?alt=media", null, -1);
        int code = c.getResponseCode();
        if (code >= 400) throw new Exception("下載失敗：" + errText(readAll(c.getErrorStream())));
        long total = c.getContentLengthLong(), got = 0, last = 0;
        try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(t)) {
            byte[] b = new byte[262144]; int n;
            while ((n = in.read(b)) > 0) { out.write(b, 0, n); got += n; if (got - last > 1048576) { last = got; progress(name, got, total); } }
        }
        android.media.MediaScannerConnection.scanFile(act, new String[]{t.getAbsolutePath()}, null, null);
        return t.getAbsolutePath();
    }

    void progress(String name, long got, long total) {
        try { JSONObject o = new JSONObject(); o.put("name", name); o.put("got", got); o.put("total", total); bridge.emit("xfer", o.toString()); } catch (Exception ignored) { }
    }
}
