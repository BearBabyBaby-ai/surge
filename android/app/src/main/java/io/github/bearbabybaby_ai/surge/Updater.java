package io.github.bearbabybaby_ai.surge;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;

/**
 * 線上更新：只換畫面與功能邏輯的程式檔（assets 裡的 www），不用重下安裝檔。
 * 更新清單 update/web.json 放在 GitHub surge 程式庫；Java 底層有改時 NATIVE 加一，舊安裝檔就不套用、要重下安裝檔。
 * 更新檔只放在 Surge 自己的 App 資料夾（移除 App 就一起刪掉），重新安裝新版時會清掉。
 */
final class Updater {
    /** 底層編號：Java 程式有改就要加一，並同步改 update/web.json 的 phone.native */
    static final int NATIVE = 7;
    private static final String RAW = "https://raw.githubusercontent.com/BearBabyBaby-ai/surge/main/";
    private static JSONObject state = null;
    private static File dir;

    static synchronized void init(Context c) {
        dir = new File(c.getFilesDir(), "web-update");
        try { state = new JSONObject(new String(read(new FileInputStream(new File(dir, "state.json"))), StandardCharsets.UTF_8)); } catch (Exception e) { state = null; }
        long vc = versionCode(c);
        if (state != null && state.optLong("versionCode", -1) != vc) { delete(dir); state = null; }
    }

    /** 畫面要讀的 assets 檔（例如 www/phone.js）：有線上更新過的用更新檔 */
    static synchronized File override(String assetPath) {
        if (state == null || dir == null) return null;
        JSONObject f = state.optJSONObject("files");
        if (f == null || !f.has(assetPath)) return null;
        File o = new File(new File(dir, "files"), assetPath);
        return o.isFile() ? o : null;
    }

    static synchronized String version(Context c) {
        if (state != null && state.optString("version").length() > 0) return state.optString("version");
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName; } catch (Exception e) { return ""; }
    }

    /** 檢查並下載；有新檔案時回傳新版本號，沒有就回傳 null */
    static String check(Context c) throws Exception {
        JSONObject m = new JSONObject(new String(get(RAW + "update/web.json?t=" + System.currentTimeMillis()), StandardCharsets.UTF_8)).optJSONObject("phone");
        if (m == null || m.optInt("native", -1) != NATIVE) return null;
        JSONObject files = m.getJSONObject("files");
        List<String[]> need = new ArrayList<>();
        for (Iterator<String> it = files.keys(); it.hasNext(); ) {
            String key = it.next();
            JSONArray v = files.getJSONArray(key);
            String h = v.getString(0);
            String cur = null;
            try {
                File o = override(key);
                cur = sha(o != null ? read(new FileInputStream(o)) : read(c.getAssets().open(key)));
            } catch (Exception ignored) {}
            if (!h.equals(cur)) need.add(new String[]{key, h, v.getString(1)});
        }
        List<String> removed = new ArrayList<>();
        synchronized (Updater.class) {
            JSONObject sf = state != null ? state.optJSONObject("files") : null;
            if (sf != null) for (Iterator<String> it = sf.keys(); it.hasNext(); ) { String k = it.next(); if (!files.has(k)) removed.add(k); }
        }
        if (need.isEmpty() && removed.isEmpty()) return null;
        File stage = new File(dir, "stage"); delete(stage);
        for (String[] n : need) {
            StringBuilder u = new StringBuilder(RAW);
            String[] parts = n[2].split("/");
            for (int i = 0; i < parts.length; i++) { if (i > 0) u.append('/'); u.append(URLEncoder.encode(parts[i], "UTF-8").replace("+", "%20")); }
            byte[] b = get(u + "?h=" + n[1].substring(0, 12));
            if (!sha(b).equals(n[1])) throw new Exception("更新檔驗證不符：" + n[0]);
            File t = new File(stage, n[0]); t.getParentFile().mkdirs();
            try (FileOutputStream o = new FileOutputStream(t)) { o.write(b); }
        }
        // 全部下載、驗證完才換上
        synchronized (Updater.class) {
            JSONObject sf = state != null && state.optJSONObject("files") != null ? new JSONObject(state.getJSONObject("files").toString()) : new JSONObject();
            File fd = new File(dir, "files");
            for (String k : removed) { sf.remove(k); new File(fd, k).delete(); }
            for (String[] n : need) {
                File t = new File(fd, n[0]); t.getParentFile().mkdirs();
                byte[] b = read(new FileInputStream(new File(stage, n[0])));
                String bh = null; try { bh = sha(read(c.getAssets().open(n[0]))); } catch (Exception ignored) {}
                if (n[1].equals(bh)) { sf.remove(n[0]); t.delete(); continue; } // 跟內建一樣就不用留
                try (FileOutputStream o = new FileOutputStream(t)) { o.write(b); }
                sf.put(n[0], n[1]);
            }
            delete(stage);
            JSONObject ns = new JSONObject();
            ns.put("versionCode", versionCode(c));
            ns.put("version", m.optString("version"));
            ns.put("files", sf);
            dir.mkdirs();
            try (FileOutputStream o = new FileOutputStream(new File(dir, "state.json"))) { o.write(ns.toString().getBytes(StandardCharsets.UTF_8)); }
            state = ns;
        }
        return m.optString("version");
    }

    private static long versionCode(Context c) {
        try { return MainActivity.verCode(c.getPackageManager().getPackageInfo(c.getPackageName(), 0)); } catch (Exception e) { return -1; }
    }

    private static byte[] get(String url) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(15000); h.setReadTimeout(30000);
        h.setRequestProperty("User-Agent", "Surge"); h.setRequestProperty("Cache-Control", "no-cache");
        try {
            if (h.getResponseCode() != 200) throw new Exception("HTTP " + h.getResponseCode());
            return read(h.getInputStream());
        } finally { h.disconnect(); }
    }

    private static byte[] read(InputStream in) throws Exception {
        try (InputStream i = in) {
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] buf = new byte[65536]; int n;
            while ((n = i.read(buf)) > 0) o.write(buf, 0, n);
            return o.toByteArray();
        }
    }

    private static String sha(byte[] b) throws Exception {
        byte[] d = MessageDigest.getInstance("SHA-256").digest(b);
        StringBuilder s = new StringBuilder();
        for (byte x : d) s.append(String.format("%02x", x));
        return s.toString();
    }

    private static void delete(File f) {
        if (f == null || !f.exists()) return;
        File[] l = f.listFiles();
        if (l != null) for (File c : l) delete(c);
        f.delete();
    }

    // ---------- 新版 APK：底層有改時背景下載、核對後跳出 Android 安裝畫面（裝 APK 一定要使用者按「安裝」） ----------
    static File apkFile = null;

    /** 有比自己新的 APK 就下載到 App 自己的暫存資料夾、核對 SHA-256；回傳新版本號，沒有就回傳 null */
    static String checkApk(Context c) throws Exception {
        File d = new File(c.getCacheDir(), "apk-update");
        JSONObject m = new JSONObject(new String(get(RAW + "update/installer.json?t=" + System.currentTimeMillis()), StandardCharsets.UTF_8)).optJSONObject("phone");
        long cur = versionCode(c);
        if (m == null || m.optLong("versionCode", 0) <= cur) { delete(d); return null; }
        String file = m.getString("file"), hash = m.getString("sha256");
        long size = m.optLong("size", 0);
        if (!hash.matches("[0-9a-f]{64}") || !file.matches("Surge_[^/\\\\]+\\.apk")) return null;
        d.mkdirs();
        File[] old = d.listFiles(); if (old != null) for (File f : old) if (!f.getName().equals(file)) f.delete();
        File out = new File(d, file);
        boolean ok = false;
        try { ok = out.length() == size && hash.equals(shaFile(out)); } catch (Exception ignored) {}
        if (!ok) {
            File part = new File(d, file + ".part");
            HttpURLConnection h = (HttpURLConnection) new URL(RAW + "download/" + URLEncoder.encode(file, "UTF-8").replace("+", "%20")).openConnection();
            h.setConnectTimeout(15000); h.setReadTimeout(60000); h.setInstanceFollowRedirects(true);
            h.setRequestProperty("User-Agent", "Surge");
            try {
                if (h.getResponseCode() != 200) throw new Exception("HTTP " + h.getResponseCode());
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                try (InputStream i = h.getInputStream(); FileOutputStream o = new FileOutputStream(part)) {
                    byte[] buf = new byte[65536]; int n;
                    while ((n = i.read(buf)) > 0) { md.update(buf, 0, n); o.write(buf, 0, n); }
                }
                if ((size > 0 && part.length() != size) || !hash.equals(hex(md.digest()))) { part.delete(); throw new Exception("APK 核對不符"); }
                if (!part.renameTo(out)) throw new Exception("APK 存檔失敗");
            } finally { h.disconnect(); }
        }
        apkFile = out;
        return m.optString("version");
    }

    private static String shaFile(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream i = new FileInputStream(f)) { byte[] b = new byte[65536]; int n; while ((n = i.read(b)) > 0) md.update(b, 0, n); }
        return hex(md.digest());
    }

    private static String hex(byte[] d) {
        StringBuilder s = new StringBuilder();
        for (byte x : d) s.append(String.format("%02x", x));
        return s.toString();
    }
}
