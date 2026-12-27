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
    static final int REQ_CAMERA = 701;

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
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return LocalContent.handle(MainActivity.this, r.getUrl());
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (LocalContent.HOST.equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
                return true;
            }
        });
        bridge.setLaunchIntent(getIntent());
        web.loadUrl("https://" + LocalContent.HOST + "/app/index.html");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        bridge.setLaunchIntent(intent);
        bridge.emit("launch", bridge.launchInfo());
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (bridge != null) bridge.emit("resume", "{}");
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
    }
}
