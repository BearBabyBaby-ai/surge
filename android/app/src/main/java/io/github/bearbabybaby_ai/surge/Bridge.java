package io.github.bearbabybaby_ai.surge;

import android.app.ActivityManager;
import android.app.AppOpsManager;
import android.app.usage.StorageStats;
import android.app.usage.StorageStatsManager;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import android.os.storage.StorageManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.core.content.FileProvider;

import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanner;
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** 畫面（JS）呼叫手機功能的橋接。每次呼叫非同步執行，結果用 __surgeCb(id, ok, data) 回傳。 */
public class Bridge {
    final MainActivity act;
    final WebView web;
    final Handler ui = new Handler(Looper.getMainLooper());
    final ExecutorService pool = Executors.newFixedThreadPool(4);
    Intent launch;
    String pendingShotId, pendingShotPath;
    static final String SHOT_DIR = "Pictures/Surge快速記錄";

    final GDrive gd;

    Bridge(MainActivity a, WebView w) { act = a; web = w; gd = new GDrive(a, this); }

    void setLaunchIntent(Intent i) { launch = i; }

    @JavascriptInterface
    public String launchInfo() {
        try {
            JSONObject o = new JSONObject();
            String a = launch == null ? "" : launch.getAction();
            o.put("pick", Intent.ACTION_GET_CONTENT.equals(a));
            String path = "";
            if (launch != null && Intent.ACTION_VIEW.equals(a) && launch.getData() != null) {
                String p = launch.getData().getPath();
                if (p != null && new File(p).isDirectory()) path = p;
            }
            o.put("path", path);
            return o.toString();
        } catch (Exception e) { return "{}"; }
    }

    /** 傳輸進度送到畫面（xfer 事件） */
    void xfer(String name, long got, long total, boolean overall) {
        try { JSONObject o = new JSONObject(); o.put("name", name); o.put("got", got); o.put("total", total); if (overall) o.put("overall", true); emit("xfer", o.toString()); } catch (Exception ignored) { }
    }
    final FileOps.Prog overallProg = (n, g, t) -> xfer(n, g, t, true);
    final FileOps.Prog fileProg = (n, g, t) -> xfer(n, g, t, false);

    void emit(String ev, String json) {
        ui.post(() -> web.evaluateJavascript("window.__surgeEvent&&__surgeEvent(" + JSONObject.quote(ev) + "," + json + ")", null));
    }

    void reply(String id, boolean ok, Object data) {
        String d;
        if (data == null) d = "null";
        else if (data instanceof JSONObject || data instanceof JSONArray) d = data.toString();
        else if (data instanceof Number || data instanceof Boolean) d = String.valueOf(data);
        else d = JSONObject.quote(String.valueOf(data));
        String js = "window.__surgeCb&&__surgeCb(" + JSONObject.quote(id) + "," + ok + "," + d + ")";
        ui.post(() -> web.evaluateJavascript(js, null));
    }

    interface Job { Object run(JSONObject a) throws Exception; }

    @JavascriptInterface
    public void call(String id, String method, String args) {
        pool.execute(() -> {
            try {
                JSONObject a = args == null || args.isEmpty() ? new JSONObject() : new JSONObject(args);
                Object r = dispatch(id, method, a);
                if (r != NO_REPLY) reply(id, true, r);
            } catch (Throwable e) {
                reply(id, false, e.getMessage() == null ? e.toString() : e.getMessage());
            }
        });
    }

    static final Object NO_REPLY = new Object();

    Object dispatch(String id, String m, JSONObject a) throws Exception {
        switch (m) {
            case "perm": return perm();
            case "reqAllFiles": reqAllFiles(); return true;
            case "reqUsage": act.startActivity(new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return true;
            case "memory": return memory();
            case "storage": return storage();
            case "category": return category(a.getString("cat"));
            case "list": return FileOps.list(a.optString("path"), a.optBoolean("hidden"), true);
            case "search": return FileOps.search(a.optString("path"), a.getString("q"), true);
            case "mkdir": return FileOps.mkdir(act, a.getString("dir"), a.getString("name"));
            case "rename": return FileOps.rename(act, a.getString("path"), a.getString("name"));
            case "delete": return FileOps.delete(act, a.getJSONArray("paths"));
            case "copy": FileOps.copy(act, a.getJSONArray("paths"), a.getString("dest"), false, overallProg); return true;
            case "move": FileOps.copy(act, a.getJSONArray("paths"), a.getString("dest"), true, overallProg); return true;
            case "open": open(a.getString("path")); return true;
            case "applyUpdate": ui.post(web::reload); return true;
            case "installApk": return act.installApk();
            case "pickResult": pickResult(a.getJSONArray("paths")); return true;
            case "upload": upload(a.getJSONArray("paths")); return true;
            case "apps": return apps();
            case "guardApps": return guardApps();
            case "guardFiles": return new GuardScan(act, (n, d) -> { try { JSONObject o = new JSONObject(); o.put("files", n); o.put("dir", d); emit("guardProg", o.toString()); } catch (Exception ignored) { } }).run();
            case "openAccessibility": act.startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return true;
            case "openSecurity": act.startActivity(new Intent(Settings.ACTION_SECURITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return true;
            case "uninstall": uninstall(a.getString("pkg")); return true;
            case "appSettings": act.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + a.getString("pkg"))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return true;
            case "boost": return boost();
            case "cacheScan": return cacheScan();
            case "cacheClean": return cacheClean();
            case "bigFiles": return bigFiles();
            case "cacheList": return cacheList(a.getString("kind"));
            case "recent": return recent();
            case "dupFiles": return dupFiles();
            case "scanQR": scanQR(id); return NO_REPLY;
            case "shot": shot(id); return NO_REPLY;
            case "saveNote": saveNote(a.getString("path"), a.getString("text")); return true;
            case "records": return records();
            case "copyText": copyText(a.getString("text")); return true;
            case "serverStart": return serverStart();
            case "serverStop": act.stopService(new Intent(act, ServerService.class)); ServerService.code = null; return debugOff();
            case "serverInfo": return serverInfo();
            case "openDevSettings": act.startActivity(new Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return true;
            case "pcDiscover": return pcDiscover();
            case "pcRequest": return pcRequest(a.getString("url"), a.optString("method", "GET"), a.optString("body", null), a.optString("code"));
            case "pcDownload": return pcDownload(a.getString("url"), a.getString("name"), a.optString("code"), a.optString("dir"));
            case "pcUpload": return pcUpload(a.getString("url"), a.getString("path"), a.optString("code"));
            case "pdfSave": return pdf().save(a);
            case "prnFind": return pdf().find();
            case "prnAdd": return pdf().add(a.getString("host"));
            case "prnBegin": return pdf().begin();
            case "prnPage": pdf().page(a.getString("job"), a.getInt("n"), a.getString("b64"), a.optBoolean("first")); return true;
            case "prnGo": return pdf().go(a);
            case "prnEnd": pdf().end(a.getString("job")); return true;
            case "pvDevice": return pvDevice();
            case "pvSave": return pvSave(a.optString("h"), a.getString("b64"), a.optBoolean("first"), a.optString("name"));
            case "pvClose": return pvClose(a.getString("h"));
            case "pvRemove": { File f = new File(a.getString("path")); if (f.getAbsolutePath().startsWith(pvDir().getAbsolutePath())) f.delete(); return true; }
            case "pvCall": CallService.set(act, a.optBoolean("on"), a.optBoolean("spk"), a.optString("name")); return true;
            case "pvMail": { String u = a.getString("url"); if (!u.startsWith("mailto:")) throw new Exception("只能開啟信件"); act.startActivity(new Intent(Intent.ACTION_SENDTO, Uri.parse(u)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return true; }
            case "gdStatus": return gd.status();
            case "gdLogin": return gd.login();
            case "gdLogout": gd.logout(); return true;
            case "gdReq": return gd.req(a.getString("method"), a.getString("url"), a.isNull("body") ? null : a.optString("body", null));
            case "gdUpload": gd.uploadPath(new File(a.getString("path")), a.getString("parent")); return true;
            case "gdDownload": return gd.download(a.getString("id"), a.getString("name"), a.getString("dir"));
            case "gdOpen": { String u = a.getString("url"); if (!u.startsWith("https://drive.google.com/") && !u.startsWith("https://docs.google.com/")) throw new Exception("只能開啟 Google 雲端硬碟的連結"); act.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(u)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return true; }
            default: throw new Exception("未知的功能：" + m);
        }
    }

    // ---------- 權限 ----------
    boolean allFiles() {
        if (Build.VERSION.SDK_INT >= 30) return Environment.isExternalStorageManager();
        return act.checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    boolean usage() {
        AppOpsManager ops = (AppOpsManager) act.getSystemService(Context.APP_OPS_SERVICE);
        int mode = Build.VERSION.SDK_INT >= 29
                ? ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), act.getPackageName())
                : ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), act.getPackageName());
        return mode == AppOpsManager.MODE_ALLOWED;
    }

    JSONObject perm() throws Exception {
        JSONObject o = new JSONObject();
        o.put("allFiles", allFiles());
        o.put("usage", usage());
        o.put("model", Build.MANUFACTURER + " " + Build.MODEL);
        return o;
    }

    void reqAllFiles() {
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                act.startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + act.getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (Exception e) {
                act.startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            }
        } else {
            ui.post(() -> act.requestPermissions(new String[]{android.Manifest.permission.READ_EXTERNAL_STORAGE, android.Manifest.permission.WRITE_EXTERNAL_STORAGE}, 9));
        }
    }

    // ---------- 記憶體、加速 ----------
    JSONObject memory() throws Exception {
        ActivityManager am = (ActivityManager) act.getSystemService(Context.ACTIVITY_SERVICE);
        ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
        am.getMemoryInfo(mi);
        JSONObject o = new JSONObject();
        o.put("total", mi.totalMem);
        o.put("avail", mi.availMem);
        return o;
    }

    JSONObject boost() throws Exception {
        ActivityManager am = (ActivityManager) act.getSystemService(Context.ACTIVITY_SERVICE);
        ActivityManager.MemoryInfo before = new ActivityManager.MemoryInfo();
        am.getMemoryInfo(before);
        PackageManager pm = act.getPackageManager();
        int n = 0;
        for (ApplicationInfo ai : pm.getInstalledApplications(0)) {
            if (ai.packageName.equals(act.getPackageName())) continue;
            if ((ai.flags & ApplicationInfo.FLAG_SYSTEM) != 0 && (ai.flags & ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) == 0) continue;
            try { am.killBackgroundProcesses(ai.packageName); n++; } catch (Exception ignored) {}
        }
        System.gc();
        Thread.sleep(800);
        ActivityManager.MemoryInfo after = new ActivityManager.MemoryInfo();
        am.getMemoryInfo(after);
        JSONObject o = new JSONObject();
        o.put("apps", n);
        o.put("freed", Math.max(0, after.availMem - before.availMem));
        o.put("total", after.totalMem);
        o.put("avail", after.availMem);
        return o;
    }

    // ---------- 容量與各類檔案 ----------
    static final String[] CATS = {"image", "video", "audio", "doc", "apk", "zip", "download"};

    JSONObject storage() throws Exception {
        JSONObject o = FileOps.space();
        long used = o.getLong("total") - o.getLong("free");
        o.put("used", used);
        JSONObject cats = new JSONObject();
        long sum = 0;
        for (String c : CATS) {
            long[] r = c.equals("download") ? folderStats(new File(FileOps.ROOT, "Download")) : mediaStats(c);
            JSONObject x = new JSONObject();
            x.put("size", r[0]);
            x.put("count", r[1]);
            cats.put(c, x);
            if (!c.equals("download")) sum += r[0];
        }
        long[] ap = appsTotal();
        JSONObject x = new JSONObject();
        x.put("size", ap[0]);
        x.put("count", ap[1]);
        cats.put("app", x);
        sum += ap[0];
        JSONObject oth = new JSONObject();
        oth.put("size", Math.max(0, used - sum));
        oth.put("count", -1);
        cats.put("other", oth);
        o.put("cats", cats);
        o.put("usage", usage());
        return o;
    }

    String catSelection(String c) {
        switch (c) {
            case "image": return MediaStore.Files.FileColumns.MEDIA_TYPE + "=" + MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE;
            case "video": return MediaStore.Files.FileColumns.MEDIA_TYPE + "=" + MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO;
            case "audio": return MediaStore.Files.FileColumns.MEDIA_TYPE + "=" + MediaStore.Files.FileColumns.MEDIA_TYPE_AUDIO;
            case "doc": return extSel("pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "rtf", "odt", "ods", "odp", "md", "epub");
            case "apk": return extSel("apk", "apks", "xapk");
            case "zip": return extSel("zip", "rar", "7z", "tar", "gz", "bz2", "xz");
        }
        return null;
    }

    String extSel(String... exts) {
        StringBuilder b = new StringBuilder("(");
        for (int i = 0; i < exts.length; i++) {
            if (i > 0) b.append(" OR ");
            b.append("LOWER(").append(MediaStore.Files.FileColumns.DATA).append(") LIKE '%.").append(exts[i]).append("'");
        }
        return b.append(")").toString();
    }

    long[] mediaStats(String c) {
        long s = 0, n = 0;
        String sel = catSelection(c);
        try (Cursor cu = act.getContentResolver().query(MediaStore.Files.getContentUri("external"),
                new String[]{MediaStore.Files.FileColumns.SIZE}, sel, null, null)) {
            if (cu != null) while (cu.moveToNext()) { s += cu.getLong(0); n++; }
        } catch (Exception ignored) {}
        return new long[]{s, n};
    }

    long[] folderStats(File d) {
        long[] r = {0, 0};
        walkStats(d, r, 0);
        return r;
    }

    void walkStats(File d, long[] r, int depth) {
        if (depth > 20) return;
        File[] fs = d.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (f.isDirectory()) walkStats(f, r, depth + 1);
            else { r[0] += f.length(); r[1]++; }
        }
    }

    long[] appsTotal() {
        long s = 0, n = 0;
        for (JSONObject a : appList(false)) { s += a.optLong("size"); n++; }
        return new long[]{s, n};
    }

    JSONArray category(String c) throws Exception {
        JSONArray out = new JSONArray();
        if (c.equals("download")) return FileOps.list(new File(FileOps.ROOT, "Download").getAbsolutePath(), false, true);
        String sel = catSelection(c);
        if (sel == null) return FileOps.list(FileOps.ROOT, false, true);
        try (Cursor cu = act.getContentResolver().query(MediaStore.Files.getContentUri("external"),
                new String[]{MediaStore.Files.FileColumns.DATA}, sel, null, MediaStore.Files.FileColumns.DATE_MODIFIED + " DESC")) {
            if (cu != null) while (cu.moveToNext()) {
                String p = cu.getString(0);
                if (p == null) continue;
                File f = new File(p);
                if (f.isFile() && FileOps.deletable(f)) out.put(FileOps.entry(f));
            }
        }
        return out;
    }

    // ---------- 開啟、上傳、選取回傳 ----------
    Uri uriFor(File f) {
        return FileProvider.getUriForFile(act, act.getPackageName() + ".files", f);
    }

    void open(String path) {
        File f = new File(path);
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uriFor(f), LocalContent.mime(f.getName()));
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        act.startActivity(Intent.createChooser(i, "開啟").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    void pickResult(JSONArray paths) throws Exception {
        Intent r = new Intent();
        Uri first = uriFor(new File(paths.getString(0)));
        r.setData(first);
        if (paths.length() > 1) {
            ClipData cd = ClipData.newRawUri("", first);
            for (int k = 1; k < paths.length(); k++) cd.addItem(new ClipData.Item(uriFor(new File(paths.getString(k)))));
            r.setClipData(cd);
        }
        r.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        ui.post(() -> { act.setResult(MainActivity.RESULT_OK, r); act.finish(); });
    }

    /** 上傳：交給 Google 雲端硬碟（手機沒有雲端硬碟就讓使用者選要傳到哪裡）。 */
    void upload(JSONArray paths) throws Exception {
        ArrayList<Uri> us = new ArrayList<>();
        for (int k = 0; k < paths.length(); k++) us.add(uriFor(new File(paths.getString(k))));
        Intent i = new Intent(us.size() == 1 ? Intent.ACTION_SEND : Intent.ACTION_SEND_MULTIPLE);
        i.setType("*/*");
        if (us.size() == 1) i.putExtra(Intent.EXTRA_STREAM, us.get(0));
        else i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, us);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        String drive = "com.google.android.apps.docs";
        boolean hasDrive;
        try { act.getPackageManager().getPackageInfo(drive, 0); hasDrive = true; } catch (Exception e) { hasDrive = false; }
        if (hasDrive) {
            i.setPackage(drive);
            act.startActivity(i);
        } else {
            act.startActivity(Intent.createChooser(i, "上傳到").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
    }

    void copyText(String t) {
        ui.post(() -> {
            android.content.ClipboardManager cm = (android.content.ClipboardManager) act.getSystemService(Context.CLIPBOARD_SERVICE);
            cm.setPrimaryClip(ClipData.newPlainText("Surge", t));
        });
    }

    // ---------- App ----------
    List<JSONObject> appList(boolean withNames) {
        List<JSONObject> out = new ArrayList<>();
        PackageManager pm = act.getPackageManager();
        StorageStatsManager ssm = (StorageStatsManager) act.getSystemService(Context.STORAGE_STATS_SERVICE);
        boolean u = usage();
        for (PackageInfo pi : pm.getInstalledPackages(0)) {
            ApplicationInfo ai = pi.applicationInfo;
            if (ai == null) continue;
            if ((ai.flags & ApplicationInfo.FLAG_SYSTEM) != 0 && (ai.flags & ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) == 0) continue;
            try {
                JSONObject o = new JSONObject();
                o.put("pkg", pi.packageName);
                if (withNames) o.put("name", String.valueOf(pm.getApplicationLabel(ai)));
                o.put("installed", pi.firstInstallTime);
                o.put("updated", pi.lastUpdateTime);
                long size = new File(ai.sourceDir).length(), cache = -1, data = -1;
                if (u) {
                    try {
                        StorageStats st = ssm.queryStatsForUid(StorageManager.UUID_DEFAULT, ai.uid);
                        size = st.getAppBytes() + st.getDataBytes();
                        cache = st.getCacheBytes();
                        data = st.getDataBytes();
                    } catch (Exception ignored) {}
                }
                o.put("size", size);
                o.put("cache", cache);
                o.put("data", data);
                o.put("self", pi.packageName.equals(act.getPackageName()));
                out.add(o);
            } catch (Exception ignored) {}
        }
        return out;
    }

    /** 防護深度檢查：已安裝 App 的來源、簽章、圖示，以及開著無障礙、通知讀取、裝置管理員的 App（判斷交給畫面端的規則） */
    JSONObject guardApps() throws Exception {
        PackageManager pm = act.getPackageManager();
        String self = act.getPackageName();
        JSONArray a = new JSONArray();
        for (PackageInfo pi : pm.getInstalledPackages(PackageManager.GET_PERMISSIONS)) {
            ApplicationInfo ai = pi.applicationInfo;
            if (ai == null) continue;
            boolean sys = (ai.flags & ApplicationInfo.FLAG_SYSTEM) != 0, upd = (ai.flags & ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0;
            try {
                JSONObject o = new JSONObject();
                o.put("sys", sys); o.put("upd", upd);
                if (!sys || upd) {
                    try {
                        PackageInfo dp = pm.getPackageInfo(pi.packageName, PackageManager.GET_SERVICES | PackageManager.GET_RECEIVERS);
                        boolean accD = false, admD = false;
                        if (dp.services != null) for (android.content.pm.ServiceInfo s : dp.services) if ("android.permission.BIND_ACCESSIBILITY_SERVICE".equals(s.permission)) accD = true;
                        if (dp.receivers != null) for (android.content.pm.ActivityInfo rc : dp.receivers) if ("android.permission.BIND_DEVICE_ADMIN".equals(rc.permission)) admD = true;
                        o.put("accD", accD); o.put("admD", admD);
                    } catch (Exception ignored) { }
                }
                o.put("pkg", pi.packageName);
                o.put("name", String.valueOf(pm.getApplicationLabel(ai)));
                o.put("installed", pi.firstInstallTime);
                String inst = null;
                try { inst = Build.VERSION.SDK_INT >= 30 ? pm.getInstallSourceInfo(pi.packageName).getInstallingPackageName() : pm.getInstallerPackageName(pi.packageName); } catch (Exception ignored) {}
                o.put("installer", inst == null ? "" : inst);
                o.put("own", pi.packageName.equals(self) || pm.checkSignatures(self, pi.packageName) == PackageManager.SIGNATURE_MATCH);
                o.put("launcher", pm.getLaunchIntentForPackage(pi.packageName) != null);
                boolean sms = false;
                boolean instP = false, overlay = false;
                if (pi.requestedPermissions != null) for (String x : pi.requestedPermissions) {
                    if ("android.permission.READ_SMS".equals(x) || "android.permission.RECEIVE_SMS".equals(x)) sms = true;
                    if ("android.permission.REQUEST_INSTALL_PACKAGES".equals(x)) instP = true;
                    if ("android.permission.SYSTEM_ALERT_WINDOW".equals(x)) overlay = true;
                }
                o.put("sms", sms); o.put("inst", instP); o.put("overlay", overlay);
                a.put(o);
            } catch (Exception ignored) {}
        }
        JSONObject r = new JSONObject();
        r.put("list", a);
        r.put("acc", pkgs(Settings.Secure.getString(act.getContentResolver(), "enabled_accessibility_services")));
        r.put("nl", pkgs(Settings.Secure.getString(act.getContentResolver(), "enabled_notification_listeners")));
        JSONArray adm = new JSONArray();
        try {
            android.app.admin.DevicePolicyManager dpm = (android.app.admin.DevicePolicyManager) act.getSystemService(Context.DEVICE_POLICY_SERVICE);
            List<android.content.ComponentName> l = dpm.getActiveAdmins();
            if (l != null) for (android.content.ComponentName c : l) adm.put(c.getPackageName());
        } catch (Exception ignored) {}
        r.put("admin", adm);
        return r;
    }
    static JSONArray pkgs(String v) {
        JSONArray a = new JSONArray();
        if (v == null) return a;
        for (String x : v.split(":")) { int i = x.indexOf('/'); if (i > 0) a.put(x.substring(0, i)); }
        return a;
    }

    JSONObject apps() throws Exception {
        JSONArray a = new JSONArray();
        for (JSONObject o : appList(true)) a.put(o);
        JSONObject r = new JSONObject();
        r.put("list", a);
        r.put("usage", usage());
        return r;
    }

    void uninstall(String pkg) {
        Intent i = new Intent(Intent.ACTION_DELETE, Uri.parse("package:" + pkg));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        act.startActivity(i);
    }

    // ---------- 清除暫存 ----------
    List<File> thumbDirs() {
        List<File> l = new ArrayList<>();
        for (String p : new String[]{"DCIM/.thumbnails", "Pictures/.thumbnails", "Movies/.thumbnails", "Music/.thumbnails"}) {
            File f = new File(FileOps.ROOT, p);
            if (f.isDirectory()) l.add(f);
        }
        return l;
    }

    List<File> emptyDirs() {
        List<File> l = new ArrayList<>();
        File[] top = new File(FileOps.ROOT).listFiles();
        if (top != null) for (File f : top) {
            if (!f.isDirectory() || f.getName().equals("Android")) continue;
            collectEmpty(f, l, 0);
        }
        return l;
    }

    // 只收真正空的資料夾（裡面什麼都沒有）
    boolean collectEmpty(File d, List<File> out, int depth) {
        if (depth > 16) return false;
        File[] fs = d.listFiles();
        if (fs == null) return false;
        boolean allEmpty = true;
        for (File f : fs) {
            if (f.isDirectory()) { if (!collectEmpty(f, out, depth + 1)) allEmpty = false; }
            else allEmpty = false;
        }
        if (allEmpty) out.add(d);
        return allEmpty;
    }

    /** 移除 App 後留下的資料夾：根目錄下名稱像套件名、但手機已沒裝這個 App。 */
    List<File> residualDirs() {
        List<File> l = new ArrayList<>();
        Set<String> inst = new HashSet<>();
        for (PackageInfo pi : act.getPackageManager().getInstalledPackages(0)) inst.add(pi.packageName.toLowerCase(Locale.ROOT));
        File[] top = new File(FileOps.ROOT).listFiles();
        if (top != null) for (File f : top) {
            String n = f.getName().toLowerCase(Locale.ROOT);
            if (!f.isDirectory() || !n.matches("[a-z][a-z0-9_]*(\\.[a-z0-9_]+){2,}")) continue;
            if (!inst.contains(n)) l.add(f);
        }
        return l;
    }

    JSONObject cacheScan() throws Exception {
        JSONObject o = new JSONObject();
        long th = 0; for (File f : thumbDirs()) th += FileOps.size(f);
        long res = 0; List<File> rd = residualDirs(); for (File f : rd) res += FileOps.size(f);
        long own = FileOps.size(act.getCacheDir()) + (act.getExternalCacheDir() == null ? 0 : FileOps.size(act.getExternalCacheDir()));
        long appCache = -1; int appN = 0;
        if (usage()) {
            appCache = 0;
            for (JSONObject a : appList(false)) { long c = a.optLong("cache"); if (c > 0) { appCache += c; appN++; } }
        }
        o.put("thumbs", th);
        o.put("residual", res);
        o.put("residualCount", rd.size());
        o.put("empty", emptyDirs().size());
        o.put("own", own);
        o.put("appCache", appCache);
        o.put("appCount", appN);
        o.put("usage", usage());
        return o;
    }

    JSONArray cacheList(String kind) throws Exception {
        List<File> l = kind.equals("thumbs") ? thumbDirs() : kind.equals("residual") ? residualDirs() : emptyDirs();
        JSONArray a = new JSONArray();
        for (File f : l) {
            JSONObject o = FileOps.entry(f);
            if (!kind.equals("empty")) { o.put("dir", false); o.put("size", FileOps.size(f)); o.put("type", "folder"); o.put("folder", true); }
            o.put("loc", f.getParent().replace(FileOps.ROOT, "內部儲存"));
            a.put(o);
        }
        return a;
    }

    /** 最近 7 天變動的檔案（依時間新到舊，全部列出）。 */
    JSONArray recent() throws Exception {
        JSONArray out = new JSONArray();
        long since = System.currentTimeMillis() / 1000 - 7L * 24 * 3600;
        try (Cursor cu = act.getContentResolver().query(MediaStore.Files.getContentUri("external"),
                new String[]{MediaStore.Files.FileColumns.DATA},
                MediaStore.Files.FileColumns.DATE_MODIFIED + ">? AND " + MediaStore.Files.FileColumns.SIZE + ">0",
                new String[]{String.valueOf(since)}, MediaStore.Files.FileColumns.DATE_MODIFIED + " DESC")) {
            if (cu != null) while (cu.moveToNext()) {
                String p = cu.getString(0);
                if (p == null || p.contains("/.") || p.contains("/Android/")) continue;
                File f = new File(p);
                if (f.isFile() && FileOps.deletable(f)) out.put(FileOps.entry(f));
            }
        }
        return out;
    }

    JSONObject cacheClean() throws Exception {
        long freed = 0;
        for (File d : thumbDirs()) {
            File[] fs = d.listFiles();
            if (fs != null) for (File f : fs) { freed += FileOps.size(f); FileOps.deleteRec(f); }
        }
        for (File f : residualDirs()) { freed += FileOps.size(f); FileOps.deleteRec(f); }
        int empty = 0;
        for (File f : emptyDirs()) if (f.delete()) empty++;
        File[] own = {act.getCacheDir(), act.getExternalCacheDir()};
        for (File d : own) {
            if (d == null) continue;
            File[] fs = d.listFiles();
            if (fs != null) for (File f : fs) { freed += FileOps.size(f); FileOps.deleteRec(f); }
        }
        JSONObject o = new JSONObject();
        o.put("freed", freed);
        o.put("empty", empty);
        return o;
    }

    // ---------- 大型、重複檔案 ----------
    void walkFiles(File d, List<File> out, long min, int depth) {
        if (depth > 24) return;
        File[] fs = d.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (f.getName().startsWith(".")) continue;
            if (!FileOps.deletable(f)) continue;
            if (f.isDirectory()) walkFiles(f, out, min, depth + 1);
            else if (f.length() >= min) out.add(f);
        }
    }

    JSONArray bigFiles() throws Exception {
        List<File> l = new ArrayList<>();
        walkFiles(new File(FileOps.ROOT), l, 500L * 1024 * 1024, 0);
        JSONArray a = new JSONArray();
        for (File f : l) a.put(FileOps.entry(f));
        return a;
    }

    JSONArray dupFiles() throws Exception {
        List<File> l = new ArrayList<>();
        walkFiles(new File(FileOps.ROOT), l, 512 * 1024, 0);
        Map<Long, List<File>> bySize = new HashMap<>();
        for (File f : l) bySize.computeIfAbsent(f.length(), k -> new ArrayList<>()).add(f);
        JSONArray groups = new JSONArray();
        for (List<File> g : bySize.values()) {
            if (g.size() < 2) continue;
            Map<String, List<File>> byHash = new HashMap<>();
            for (File f : g) byHash.computeIfAbsent(quickHash(f), k -> new ArrayList<>()).add(f);
            for (List<File> h : byHash.values()) {
                if (h.size() < 2) continue;
                JSONArray ga = new JSONArray();
                for (File f : h) ga.put(FileOps.entry(f));
                groups.put(ga);
            }
        }
        return groups;
    }

    String quickHash(File f) {
        try (FileInputStream in = new FileInputStream(f)) {
            MessageDigest md = MessageDigest.getInstance("MD5");
            byte[] b = new byte[65536];
            int r = in.read(b);
            if (r > 0) md.update(b, 0, r);
            long len = f.length();
            if (len > 131072) {
                in.getChannel().position(len - 65536);
                r = in.read(b);
                if (r > 0) md.update(b, 0, r);
            }
            StringBuilder s = new StringBuilder();
            for (byte x : md.digest()) s.append(String.format("%02x", x));
            return s.toString();
        } catch (Exception e) { return f.getAbsolutePath(); }
    }

    // ---------- QR Code 掃描 ----------
    void scanQR(String id) {
        ui.post(() -> {
            GmsBarcodeScannerOptions op = new GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_ALL_FORMATS).enableAutoZoom().build();
            GmsBarcodeScanner sc = GmsBarcodeScanning.getClient(act, op);
            sc.startScan()
                    .addOnSuccessListener(b -> {
                        try {
                            JSONObject o = new JSONObject();
                            o.put("text", b.getRawValue() == null ? "" : b.getRawValue());
                            o.put("url", b.getUrl() != null ? b.getUrl().getUrl() : (b.getValueType() == Barcode.TYPE_URL ? b.getRawValue() : ""));
                            o.put("time", System.currentTimeMillis());
                            reply(id, true, o);
                        } catch (Exception e) { reply(id, false, e.getMessage()); }
                    })
                    .addOnCanceledListener(() -> reply(id, false, "cancel"))
                    .addOnFailureListener(e -> reply(id, false, e.getMessage()));
        });
    }

    // ---------- 快速拍照記錄 ----------
    void shot(String id) throws Exception {
        File dir = new File(FileOps.ROOT, SHOT_DIR);
        if (!dir.isDirectory() && !dir.mkdirs()) throw new Exception("無法建立快速記錄資料夾");
        String name = "IMG_" + new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.ROOT).format(new Date()) + ".jpg";
        File f = new File(dir, name);
        pendingShotId = id;
        pendingShotPath = f.getAbsolutePath();
        Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        i.putExtra(MediaStore.EXTRA_OUTPUT, uriFor(f));
        i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        ui.post(() -> {
            try { act.startActivityForResult(i, MainActivity.REQ_CAMERA); }
            catch (Exception e) { reply(id, false, "找不到相機"); pendingShotId = null; }
        });
    }

    void onCameraResult(boolean ok) {
        String id = pendingShotId, p = pendingShotPath;
        pendingShotId = null;
        if (id == null) return;
        File f = new File(p);
        if (ok && f.isFile() && f.length() > 0) {
            FileOps.scan(act, p);
            try { reply(id, true, FileOps.entry(f)); } catch (Exception e) { reply(id, false, e.getMessage()); }
        } else {
            f.delete();
            reply(id, false, "cancel");
        }
    }

    void saveNote(String path, String text) throws Exception {
        File img = new File(path);
        String base = img.getName().replaceAll("\\.[^.]+$", "");
        File t = new File(img.getParentFile(), base + ".txt");
        if (text == null || text.trim().isEmpty()) { t.delete(); return; }
        try (OutputStream o = new FileOutputStream(t)) { o.write(text.getBytes(StandardCharsets.UTF_8)); }
        FileOps.scan(act, t.getAbsolutePath());
    }

    JSONArray records() throws Exception {
        JSONArray a = new JSONArray();
        File dir = new File(FileOps.ROOT, SHOT_DIR);
        File[] fs = dir.listFiles();
        if (fs == null) return a;
        for (File f : fs) {
            if (!f.isFile() || !FileOps.type(f).equals("image")) continue;
            JSONObject o = FileOps.entry(f);
            File t = new File(dir, f.getName().replaceAll("\\.[^.]+$", "") + ".txt");
            if (t.isFile()) {
                try (InputStream in = new FileInputStream(t)) {
                    byte[] b = new byte[(int) Math.min(t.length(), 65536)];
                    int r = in.read(b);
                    o.put("note", new String(b, 0, Math.max(0, r), StandardCharsets.UTF_8));
                }
            } else o.put("note", "");
            a.put(o);
        }
        return a;
    }

    // ---------- 讓電腦連線（手機當伺服器） ----------
    /** 關閉「讓電腦讀取這支手機」時一起關掉 USB 偵錯與無線偵錯（需電腦端用 USB 授權過一次）。 */
    JSONObject debugOff() throws Exception {
        JSONObject o = new JSONObject();
        if (act.checkSelfPermission("android.permission.WRITE_SECURE_SETTINGS") != PackageManager.PERMISSION_GRANTED) {
            o.put("debugOff", false); o.put("why", "notGranted"); return o;
        }
        android.content.ContentResolver cr = act.getContentResolver();
        try { Settings.Global.putInt(cr, "adb_wifi_enabled", 0); } catch (Exception ignored) { }
        try {
            Settings.Global.putInt(cr, Settings.Global.ADB_ENABLED, 0);
            o.put("debugOff", true);
        } catch (Exception e) {
            o.put("debugOff", false); o.put("why", String.valueOf(e.getMessage()));
        }
        return o;
    }

    JSONObject serverStart() throws Exception {
        Intent i = new Intent(act, ServerService.class);
        if (Build.VERSION.SDK_INT >= 26) act.startForegroundService(i); else act.startService(i);
        for (int k = 0; k < 30 && ServerService.code == null; k++) Thread.sleep(100);
        return serverInfo();
    }

    JSONObject serverInfo() throws Exception {
        JSONObject o = new JSONObject();
        o.put("on", ServerService.code != null);
        o.put("code", ServerService.code == null ? "" : ServerService.code);
        o.put("ip", Net.ip());
        o.put("port", PhoneServer.PORT);
        return o;
    }

    // ---------- 讀取電腦（電腦當伺服器） ----------
    JSONArray pcDiscover() throws Exception {
        JSONArray out = new JSONArray();
        Set<String> seen = new HashSet<>();
        try (DatagramSocket s = new DatagramSocket()) {
            s.setBroadcast(true);
            s.setSoTimeout(400);
            byte[] q = "SURGE-DISCOVER".getBytes(StandardCharsets.UTF_8);
            for (String b : Net.broadcasts()) {
                try { s.send(new DatagramPacket(q, q.length, InetAddress.getByName(b), Net.DISCOVERY_PORT)); } catch (Exception ignored) {}
            }
            long end = System.currentTimeMillis() + 1600;
            byte[] buf = new byte[2048];
            while (System.currentTimeMillis() < end) {
                try {
                    DatagramPacket p = new DatagramPacket(buf, buf.length);
                    s.receive(p);
                    JSONObject o = new JSONObject(new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8));
                    if (!"pc".equals(o.optString("device"))) continue;
                    String ip = p.getAddress().getHostAddress();
                    if (!seen.add(ip)) continue;
                    o.put("ip", ip);
                    out.put(o);
                } catch (java.net.SocketTimeoutException ignored) {
                } catch (Exception ignored) {}
            }
        }
        return out;
    }

    HttpURLConnection open(String url, String method, String code) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setRequestMethod(method);
        c.setConnectTimeout(5000);
        c.setReadTimeout(60000);
        if (code != null && !code.isEmpty()) c.setRequestProperty("X-Surge-Code", code);
        return c;
    }

    String readAll(InputStream in) throws Exception {
        java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
        FileOps.pipe(in, b);
        return b.toString("UTF-8");
    }

    Object pcRequest(String url, String method, String body, String code) throws Exception {
        HttpURLConnection c = open(url, method, code);
        if (body != null && !body.isEmpty()) {
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            try (OutputStream o = c.getOutputStream()) { o.write(body.getBytes(StandardCharsets.UTF_8)); }
        }
        int st = c.getResponseCode();
        String txt = readAll(st >= 400 ? c.getErrorStream() : c.getInputStream());
        if (st == 401) throw new Exception("配對碼不對");
        if (st >= 400) throw new Exception(txt.isEmpty() ? ("連線錯誤 " + st) : txt);
        return txt;
    }

    Object pcDownload(String url, String name, String code, String dirPath) throws Exception {
        File dir = dirPath == null || dirPath.isEmpty() ? new File(FileOps.ROOT, "Download/Surge")
                : dirPath.equals("cache") ? new File(act.getCacheDir(), "remote") : new File(dirPath);
        if (!dir.isDirectory() && !dir.mkdirs()) throw new Exception("無法建立下載資料夾");
        File f = FileOps.unique(dir, name);
        HttpURLConnection c = open(url, "GET", code);
        int st = c.getResponseCode();
        if (st == 401) throw new Exception("配對碼不對");
        if (st >= 400) throw new Exception("下載失敗 " + st);
        long total = c.getContentLengthLong();
        try (InputStream in = c.getInputStream(); OutputStream o = new FileOutputStream(f)) { FileOps.pipe(in, o, name, total, "cache".equals(dirPath) ? null : fileProg); }
        FileOps.scan(act, f.getAbsolutePath());
        return f.getAbsolutePath();
    }

    Object pcUpload(String url, String path, String code) throws Exception {
        File f = new File(path);
        HttpURLConnection c = open(url, "POST", code);
        c.setDoOutput(true);
        c.setFixedLengthStreamingMode(f.length());
        c.setRequestProperty("Content-Type", "application/octet-stream");
        try (InputStream in = new FileInputStream(f); OutputStream o = c.getOutputStream()) { FileOps.pipe(in, o, f.getName(), f.length(), fileProg); }
        int st = c.getResponseCode();
        if (st == 401) throw new Exception("配對碼不對");
        if (st >= 400) throw new Exception("上傳失敗 " + st);
        return true;
    }

    // ---------- PDF 工具：存檔、尋找印表機、列印 ----------
    private PdfHost pdfHost;
    private synchronized PdfHost pdf() { if (pdfHost == null) pdfHost = new PdfHost(act); return pdfHost; }

    // ---------- 私密：裝置識別碼、收到的檔案寫進 Download/Surge ----------
    private final Map<String, Object[]> pvOpen = new HashMap<>();
    private File pvDir() { File d = new File(Environment.getExternalStorageDirectory(), "Download/Surge"); d.mkdirs(); return d; }
    private Object pvDevice() throws Exception {
        JSONObject o = new JSONObject();
        String id = Settings.Secure.getString(act.getContentResolver(), Settings.Secure.ANDROID_ID);
        o.put("id", "and-" + (id == null ? "" : id));
        o.put("name", Build.MANUFACTURER + " " + Build.MODEL);
        try { o.put("version", act.getPackageManager().getPackageInfo(act.getPackageName(), 0).versionName); } catch (Exception e) { o.put("version", ""); }
        return o;
    }
    private synchronized Object pvSave(String h, String b64, boolean first, String name) throws Exception {
        if (first || h == null || h.isEmpty() || !pvOpen.containsKey(h)) {
            String n = (name == null || name.isEmpty() ? "檔案" : name).replaceAll("[\\\\/:*?\"<>|]", "_");
            if (n.length() > 180) n = n.substring(0, 180);
            File d = pvDir(); File f = new File(d, n);
            int dot = n.lastIndexOf('.'); String base = dot > 0 ? n.substring(0, dot) : n, ext = dot > 0 ? n.substring(dot) : "";
            for (int i = 1; f.exists(); i++) f = new File(d, base + " (" + i + ")" + ext);
            h = "h" + System.nanoTime();
            pvOpen.put(h, new Object[]{f, new FileOutputStream(f)});
        }
        ((FileOutputStream) pvOpen.get(h)[1]).write(android.util.Base64.decode(b64, android.util.Base64.DEFAULT));
        return h;
    }
    private synchronized Object pvClose(String h) throws Exception {
        Object[] o = pvOpen.remove(h); if (o == null) return JSONObject.NULL;
        ((FileOutputStream) o[1]).close();
        File f = (File) o[0];
        android.media.MediaScannerConnection.scanFile(act, new String[]{f.getAbsolutePath()}, null, null);
        return f.getAbsolutePath();
    }
}
