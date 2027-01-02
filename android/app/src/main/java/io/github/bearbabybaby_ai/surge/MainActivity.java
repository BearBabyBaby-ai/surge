package io.github.bearbabybaby_ai.surge;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** 整個畫面是 WebView（assets/www），手機功能由 Bridge 提供。 */
public class MainActivity extends Activity {
    WebView web;
    Bridge bridge;
    static final int REQ_CAMERA = 701, REQ_MIC = 702;
    android.webkit.PermissionRequest micAsk;

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setTextZoom(100);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setMediaPlaybackRequiresUserGesture(false);
        bridge = new Bridge(this, web);
        web.addJavascriptInterface(bridge, "SurgeNative");
        web.setWebChromeClient(new WebChromeClient() {
            /** 語音通話：只有 Surge 自己的畫面、而且只要麥克風才給；沒有權限時先問使用者 */
            @Override
            public void onPermissionRequest(android.webkit.PermissionRequest r) {
                runOnUiThread(() -> {
                    boolean mine = LocalContent.HOST.equals(r.getOrigin().getHost());
                    String[] rs = r.getResources();
                    if (!mine || rs.length != 1 || !android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(rs[0])) { r.deny(); return; }
                    if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED) { r.grant(rs); return; }
                    if (micAsk != null) micAsk.deny();
                    micAsk = r;
                    requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, REQ_MIC);
                });
            }
            @Override
            public void onPermissionRequestCanceled(android.webkit.PermissionRequest r) { if (micAsk == r) micAsk = null; }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return LocalContent.handle(MainActivity.this, r.getUrl(), r.getRequestHeaders());
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (LocalContent.HOST.equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
                return true;
            }
        });
        Updater.init(this);
        bridge.setLaunchIntent(getIntent());
        web.loadUrl("https://" + LocalContent.HOST + "/app/index.html");
        // 線上更新：開啟後檢查 GitHub 上的新畫面檔，下載驗證好才通知畫面
        new Thread(() -> {
            try { Thread.sleep(4000); String v = Updater.check(getApplicationContext()); if (v != null) bridge.emit("updateReady", new org.json.JSONObject().put("version", v).toString()); } catch (Exception ignored) {}
        }).start();
        // 新版 APK：底層有改時背景下載、核對好才通知畫面
        new Thread(() -> {
            try { Thread.sleep(7000); String v = Updater.checkApk(getApplicationContext()); if (v != null) bridge.emit("apkReady", new org.json.JSONObject().put("version", v).toString()); } catch (Exception ignored) {}
        }).start();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        bridge.setLaunchIntent(intent);
        bridge.emit("launch", bridge.launchInfo());
    }

    boolean apkPending = false;

    /** 跳出 Android 的安裝畫面；還沒允許 Surge 安裝應用程式時先開設定頁，回來後自動接著安裝 */
    String installApk() {
        java.io.File f = Updater.apkFile;
        if (f == null || !f.isFile()) return "none";
        if (android.os.Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
            apkPending = true;
            startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return "perm";
        }
        apkPending = false;
        Uri u = androidx.core.content.FileProvider.getUriForFile(this, getPackageName() + ".files", f);
        startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(u, "application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK));
        return "ok";
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (apkPending && android.os.Build.VERSION.SDK_INT >= 26 && getPackageManager().canRequestPackageInstalls()) installApk();
        if (bridge != null) bridge.emit("resume", "{}");
        new Thread(this::removeOldInstallers).start();
    }

    /** 安裝或更新好之後，把下載下來、版本不比現在新的 Surge 安裝檔（.apk）刪掉。 */
    void removeOldInstallers() {
        try {
            if (android.os.Build.VERSION.SDK_INT >= 30 && !android.os.Environment.isExternalStorageManager()) return;
            android.content.pm.PackageManager pm = getPackageManager();
            long cur = verCode(pm.getPackageInfo(getPackageName(), 0));
            java.io.File root = android.os.Environment.getExternalStorageDirectory();
            java.util.List<String> gone = new java.util.ArrayList<>();
            for (String d : new String[]{"", "Download", "Documents"}) scanApk(new java.io.File(root, d), d.isEmpty() ? 0 : 2, pm, cur, gone);
            if (!gone.isEmpty()) android.media.MediaScannerConnection.scanFile(this, gone.toArray(new String[0]), null, null);
        } catch (Exception ignored) { }
    }

    void scanApk(java.io.File dir, int depth, android.content.pm.PackageManager pm, long cur, java.util.List<String> gone) {
        java.io.File[] fs = dir.listFiles();
        if (fs == null) return;
        for (java.io.File f : fs) {
            if (f.isDirectory()) { if (depth > 0 && !f.getName().startsWith(".")) scanApk(f, depth - 1, pm, cur, gone); continue; }
            if (!f.getName().toLowerCase(java.util.Locale.ROOT).endsWith(".apk")) continue;
            android.content.pm.PackageInfo pi = pm.getPackageArchiveInfo(f.getAbsolutePath(), 0);
            if (pi == null || !getPackageName().equals(pi.packageName)) continue;
            if (verCode(pi) <= cur && f.delete()) gone.add(f.getAbsolutePath());
        }
    }

    static long verCode(android.content.pm.PackageInfo pi) {
        return android.os.Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] ps, int[] rs) {
        super.onRequestPermissionsResult(req, ps, rs);
        if (req != REQ_MIC || micAsk == null) return;
        android.webkit.PermissionRequest r = micAsk;
        micAsk = null;
        if (rs.length > 0 && rs[0] == android.content.pm.PackageManager.PERMISSION_GRANTED) r.grant(r.getResources()); else r.deny();
    }

    @Override
    protected void onDestroy() {
        CallService.set(this, false, false, "");
        super.onDestroy();
    }

    /** 手機返回鍵：交給畫面退回上一層，畫面沒有上一層才離開。 */
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.surgeBack?String(surgeBack()):'false'", v -> {
            if (!"\"true\"".equals(v) && !"true".equals(v)) MainActivity.super.onBackPressed();
        });
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_CAMERA) bridge.onCameraResult(res == RESULT_OK);
        if (req == GDrive.REQ_GAUTH) bridge.gd.onResult(res, data);
    }
}
