package io.github.bearbabybaby_ai.surge;

import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.media.ThumbnailUtils;
import android.net.Uri;
import android.os.Build;
import android.util.LruCache;
import android.util.Size;
import android.webkit.MimeTypeMap;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/** 畫面用的本機內容：程式畫面、縮圖、App 圖示、檔案預覽。只在記憶體暫存，不寫進手機。 */
final class LocalContent {
    static final String HOST = "surge.local";
    private static final LruCache<String, byte[]> CACHE = new LruCache<String, byte[]>(24 * 1024 * 1024) {
        @Override protected int sizeOf(String k, byte[] v) { return v.length; }
    };

    static WebResourceResponse handle(Context c, Uri u) {
        if (!HOST.equals(u.getHost())) return null;
        String p = u.getPath() == null ? "" : u.getPath();
        try {
            if (p.startsWith("/app/")) {
                String a = "www/" + p.substring(5);
                return resp(mime(a), c.getAssets().open(a), false);
            }
            if (p.equals("/thumb")) {
                String path = u.getQueryParameter("path");
                byte[] b = thumb(path, 320);
                if (b == null) return new WebResourceResponse("text/plain", "utf-8", 404, "none", cors(), new ByteArrayInputStream(new byte[0]));
                return resp("image/jpeg", new ByteArrayInputStream(b), true);
            }
            if (p.equals("/icon")) {
                byte[] b = icon(c, u.getQueryParameter("pkg"));
                if (b == null) return new WebResourceResponse("text/plain", "utf-8", 404, "none", cors(), new ByteArrayInputStream(new byte[0]));
                return resp("image/png", new ByteArrayInputStream(b), true);
            }
            if (p.equals("/file")) {
                File f = new File(u.getQueryParameter("path"));
                return resp(mime(f.getName()), new FileInputStream(f), false);
            }
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "none", cors(), new ByteArrayInputStream(new byte[0]));
        }
        return null;
    }

    private static Map<String, String> cors() {
        Map<String, String> h = new HashMap<>();
        h.put("Access-Control-Allow-Origin", "*");
        return h;
    }

    private static WebResourceResponse resp(String mime, InputStream in, boolean cache) {
        WebResourceResponse r = new WebResourceResponse(mime, "utf-8", in);
        Map<String, String> h = cors();
        if (cache) h.put("Cache-Control", "max-age=600");
        r.setResponseHeaders(h);
        return r;
    }

    static String mime(String name) {
        String n = name.toLowerCase();
        if (n.endsWith(".html")) return "text/html";
        if (n.endsWith(".js")) return "application/javascript";
        if (n.endsWith(".css")) return "text/css";
        if (n.endsWith(".svg")) return "image/svg+xml";
        if (n.endsWith(".woff2")) return "font/woff2";
        int i = n.lastIndexOf('.');
        String ext = i >= 0 ? n.substring(i + 1) : "";
        String m = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return m == null ? "application/octet-stream" : m;
    }

    /** 圖片、影片縮圖（JPEG）。 */
    static byte[] thumb(String path, int max) {
        if (path == null) return null;
        String key = path + "|" + max;
        byte[] hit = CACHE.get(key);
        if (hit != null) return hit;
        File f = new File(path);
        if (!f.isFile()) return null;
        String m = mime(f.getName());
        Bitmap bmp = null;
        try {
            if (m.startsWith("image/")) {
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inJustDecodeBounds = true;
                BitmapFactory.decodeFile(path, o);
                int s = 1;
                while (o.outWidth / (s * 2) >= max && o.outHeight / (s * 2) >= max) s *= 2;
                o = new BitmapFactory.Options();
                o.inSampleSize = s;
                bmp = BitmapFactory.decodeFile(path, o);
            } else if (m.startsWith("video/") && Build.VERSION.SDK_INT >= 29) {
                bmp = ThumbnailUtils.createVideoThumbnail(f, new Size(max, max), null);
            }
        } catch (Throwable ignored) {}
        if (bmp == null) return null;
        float sc = Math.min(1f, (float) max / Math.max(bmp.getWidth(), bmp.getHeight()));
        if (sc < 1f) bmp = Bitmap.createScaledBitmap(bmp, Math.max(1, (int) (bmp.getWidth() * sc)), Math.max(1, (int) (bmp.getHeight() * sc)), true);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, 82, out);
        byte[] b = out.toByteArray();
        CACHE.put(key, b);
        return b;
    }

    static byte[] icon(Context c, String pkg) {
        if (pkg == null) return null;
        String key = "icon|" + pkg;
        byte[] hit = CACHE.get(key);
        if (hit != null) return hit;
        try {
            Drawable d = c.getPackageManager().getApplicationIcon(pkg);
            Bitmap b = Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888);
            Canvas cv = new Canvas(b);
            d.setBounds(0, 0, 96, 96);
            d.draw(cv);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            b.compress(Bitmap.CompressFormat.PNG, 100, out);
            byte[] r = out.toByteArray();
            CACHE.put(key, r);
            return r;
        } catch (PackageManager.NameNotFoundException e) {
            return null;
        }
    }
}
