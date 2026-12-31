package io.github.bearbabybaby_ai.surge;

import android.content.Context;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Environment;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * 問題檔案防護（手機）深度檢查：走遍整個內部儲存與 SD 卡（含隱藏資料夾），逐檔讀檔頭比對真實格式，
 * 打開 ZIP／RAR 讀裡面的檔名，分析安裝檔（APK）的套件、權限、無障礙服務、裝置管理員。
 * 只回傳可能有問題的候選檔（執行檔、壓縮檔、安裝檔、副檔名與內容不符），其他只計數；判斷規則在畫面端 guard-rules.js。
 */
class GuardScan {
    interface Prog { void on(int files, String dir); }

    static final Set<String> EXEC = set("exe", "scr", "pif", "com", "bat", "cmd", "vbs", "vbe", "js", "jse", "wsf", "wsh", "hta", "ps1", "lnk", "msi", "cpl", "jar", "reg", "url", "iso", "img", "vhd", "apk", "apks", "xapk", "apkm", "dll", "so", "dex");
    static final Set<String> ARCH = set("zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "xz", "cab", "arj", "lzh", "z");
    static final Set<String> MEDIA = set("jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "bmp", "mp4", "mov", "3gp", "mkv", "m4a", "mp3", "aac", "wav", "ogg", "opus", "flac", "amr", "webm", "avi");
    static final Set<String> WINEXE = set("exe", "dll", "scr", "com", "sys", "msi", "cpl", "ocx", "efi", "mui", "pif", "drv");
    static final Set<String> APKEXT = set("apk", "apks", "xapk", "apkm", "jar", "aab");
    static final Set<String> ELFOK = set("so", "elf", "bin", "odex", "oat", "o", "");
    static final Pattern DOUBLE = Pattern.compile("\\.[a-z0-9]{1,5}[\\s_.]*\\.(exe|scr|pif|com|bat|cmd|vbs|vbe|js|jse|wsf|wsh|hta|ps1|lnk|msi|cpl|jar|reg|iso|img|vhd|apk)$", Pattern.CASE_INSENSITIVE);

    static Set<String> set(String... a) { Set<String> s = new HashSet<>(); for (String x : a) s.add(x); return s; }

    final Context ctx;
    final Prog prog;
    final JSONArray out = new JSONArray();
    final Set<String> seenDirs = new HashSet<>();
    int files, dirs, unreadDirs, media, zips, rars, sevenz, apks, lastEmit;
    String own = "";

    GuardScan(Context c, Prog p) { ctx = c; prog = p; }

    static String ext(String n) { int i = n.lastIndexOf('.'); return i < 0 ? "" : n.substring(i + 1).toLowerCase(Locale.ROOT); }

    JSONObject run() throws Exception {
        JSONObject r = new JSONObject();
        boolean all = Build.VERSION.SDK_INT < 30 || Environment.isExternalStorageManager();
        r.put("allFiles", all);
        try {
            PackageInfo me = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), PackageManager.GET_SIGNATURES);
            if (me.signatures != null && me.signatures.length > 0) own = me.signatures[0].toCharsString();
        } catch (Exception ignored) { }
        JSONArray roots = new JSONArray();
        Set<String> rs = new HashSet<>();
        rs.add(FileOps.ROOT);
        File[] ext = ctx.getExternalFilesDirs(null);
        if (ext != null) for (File f : ext) {
            if (f == null) continue;
            String p = f.getAbsolutePath(); int i = p.indexOf("/Android/data/");
            if (i > 0) rs.add(p.substring(0, i));
        }
        for (String p : rs) {
            roots.put(p);
            walk(new File(p), p, 0);
        }
        r.put("roots", roots);
        r.put("list", out);
        r.put("files", files);
        r.put("dirs", dirs);
        r.put("unreadDirs", unreadDirs);
        r.put("media", media);
        r.put("zips", zips);
        r.put("rars", rars);
        r.put("sevenz", sevenz);
        r.put("apks", apks);
        return r;
    }

    void walk(File d, String root, int depth) {
        if (depth > 40) return;
        String p = d.getAbsolutePath();
        if (p.startsWith(root + "/Android/data") || p.startsWith(root + "/Android/obb") || p.endsWith("/.SurgeQuarantine")) return;
        try { if (!seenDirs.add(d.getCanonicalPath())) return; } catch (Exception e) { return; }
        File[] fs = d.listFiles();
        if (fs == null) { unreadDirs++; return; }
        dirs++;
        for (File f : fs) {
            if (f.isDirectory()) { walk(f, root, depth + 1); continue; }
            files++;
            if (files - lastEmit >= 1500) { lastEmit = files; prog.on(files, p.replace(FileOps.ROOT, "內部儲存")); }
            try { check(f); } catch (Throwable ignored) { }
        }
    }

    static String magic(File f) {
        byte[] b = new byte[16];
        int n;
        try (RandomAccessFile r = new RandomAccessFile(f, "r")) { n = r.read(b); } catch (Exception e) { return "?"; }
        if (n < 4) return "";
        if (b[0] == 'M' && b[1] == 'Z') return "mz";
        if (b[0] == 'P' && b[1] == 'K' && b[2] == 3 && b[3] == 4) return "pk";
        if (b[0] == 0x7f && b[1] == 'E' && b[2] == 'L' && b[3] == 'F') return "elf";
        if (n >= 7 && b[0] == 'R' && b[1] == 'a' && b[2] == 'r' && b[3] == '!' && b[4] == 0x1a && b[5] == 7) return "rar";
        if (n >= 6 && b[0] == '7' && b[1] == 'z' && (b[2] & 0xff) == 0xbc && (b[3] & 0xff) == 0xaf) return "7z";
        if (b[0] == 'd' && b[1] == 'e' && b[2] == 'x' && b[3] == '\n') return "dex";
        if ((b[0] & 0xff) == 0xff && (b[1] & 0xff) == 0xd8) return "media";
        if ((b[0] & 0xff) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return "media";
        if (b[0] == 'G' && b[1] == 'I' && b[2] == 'F') return "media";
        if (b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F') return "media";
        if (b[0] == 'I' && b[1] == 'D' && b[2] == '3') return "media";
        if ((b[0] & 0xff) == 0xff && ((b[1] & 0xff) & 0xe0) == 0xe0) return "media";
        if (b[0] == 'O' && b[1] == 'g' && b[2] == 'g' && b[3] == 'S') return "media";
        if (b[0] == 'f' && b[1] == 'L' && b[2] == 'a' && b[3] == 'C') return "media";
        if (b[0] == 'B' && b[1] == 'M') return "media";
        if (n >= 8 && b[4] == 'f' && b[5] == 't' && b[6] == 'y' && b[7] == 'p') return "media";
        if (b[0] == 0x1a && (b[1] & 0xff) == 0x45 && (b[2] & 0xff) == 0xdf && (b[3] & 0xff) == 0xa3) return "media";
        if (b[0] == '#' && b[1] == '!' && b[2] == 'A' && b[3] == 'M') return "media";
        return "";
    }

    void check(File f) throws Exception {
        String name = f.getName(), e = ext(name);
        long size = f.length();
        String mg = size >= 4 ? magic(f) : "";
        if (MEDIA.contains(e) && "media".equals(mg)) { media++; return; }
        boolean cand = EXEC.contains(e) || ARCH.contains(e) || DOUBLE.matcher(name).find()
                || mg.equals("mz") || mg.equals("pk") || mg.equals("elf") || mg.equals("rar") || mg.equals("7z") || mg.equals("dex");
        if (!cand) return;
        JSONObject o = new JSONObject();
        o.put("name", name); o.put("path", f.getAbsolutePath()); o.put("size", size); o.put("mtime", f.lastModified()); o.put("mg", mg);
        String dis = null;
        if (mg.equals("mz") && !WINEXE.contains(e)) dis = "偽裝的 Windows 執行檔（內容是程式，副檔名卻是「." + e + "」）";
        if (mg.equals("pk")) {
            JSONArray names = new JSONArray();
            boolean manifest = false, dexIn = false;
            try (ZipFile z = new ZipFile(f)) {
                Enumeration<? extends ZipEntry> en = z.entries();
                while (en.hasMoreElements()) {
                    String n = en.nextElement().getName();
                    if (n.equals("AndroidManifest.xml")) manifest = true;
                    if (n.startsWith("classes") && n.endsWith(".dex")) dexIn = true;
                    names.put(n);
                }
                zips++;
            } catch (Exception ignored) { o.put("zipErr", true); }
            o.put("z", names);
            if (manifest && dexIn) {
                apks++;
                o.put("apk", apkInfo(f));
                if (!APKEXT.contains(e)) dis = "偽裝的 App 安裝檔（內容是安裝檔，副檔名卻是「." + e + "」）";
            }
        }
        if (mg.equals("rar")) { o.put("z", rarNames(f)); rars++; }
        if (mg.equals("7z")) { sevenz++; o.put("z7", true); }
        if ((mg.equals("elf") || mg.equals("dex")) && (MEDIA.contains(e) || set("pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "zip").contains(e)))
            dis = "偽裝的手機執行程式（內容是程式，副檔名卻是「." + e + "」）";
        if (dis != null) o.put("dis", dis);
        out.put(o);
    }

    JSONObject apkInfo(File f) {
        JSONObject a = new JSONObject();
        try {
            PackageManager pm = ctx.getPackageManager();
            int fl = PackageManager.GET_PERMISSIONS | PackageManager.GET_SERVICES | PackageManager.GET_RECEIVERS | PackageManager.GET_SIGNATURES;
            PackageInfo pi = pm.getPackageArchiveInfo(f.getAbsolutePath(), fl);
            if (pi == null) { a.put("err", true); return a; }
            a.put("pkg", pi.packageName);
            if (pi.applicationInfo != null) {
                pi.applicationInfo.sourceDir = f.getAbsolutePath();
                pi.applicationInfo.publicSourceDir = f.getAbsolutePath();
                try { a.put("label", String.valueOf(pm.getApplicationLabel(pi.applicationInfo))); } catch (Exception ignored) { }
            }
            boolean sms = false, overlay = false, inst = false, boot = false;
            if (pi.requestedPermissions != null) for (String x : pi.requestedPermissions) {
                if (x.equals("android.permission.READ_SMS") || x.equals("android.permission.RECEIVE_SMS")) sms = true;
                if (x.equals("android.permission.SYSTEM_ALERT_WINDOW")) overlay = true;
                if (x.equals("android.permission.REQUEST_INSTALL_PACKAGES")) inst = true;
                if (x.equals("android.permission.RECEIVE_BOOT_COMPLETED")) boot = true;
            }
            boolean acc = false, admin = false;
            if (pi.services != null) for (ServiceInfo s : pi.services) if ("android.permission.BIND_ACCESSIBILITY_SERVICE".equals(s.permission)) acc = true;
            if (pi.receivers != null) for (ActivityInfo r : pi.receivers) if ("android.permission.BIND_DEVICE_ADMIN".equals(r.permission)) admin = true;
            a.put("sms", sms); a.put("overlay", overlay); a.put("inst", inst); a.put("boot", boot); a.put("acc", acc); a.put("admin", admin);
            a.put("own", pi.signatures != null && pi.signatures.length > 0 && pi.signatures[0].toCharsString().equals(own));
            try { pm.getPackageInfo(pi.packageName, 0); a.put("installed", true); } catch (Exception ex) { a.put("installed", false); }
        } catch (Throwable t) { try { a.put("err", true); } catch (Exception ignored) { } }
        return a;
    }

    // ---------- RAR（4 與 5 版，檔頭沒加密時讀得到檔名） ----------
    static long[] vint(byte[] b, int p) {
        long v = 0; int s = 0, i = p;
        while (i < b.length && i - p < 10) { int x = b[i++] & 0xff; v |= (long) (x & 0x7f) << s; s += 7; if ((x & 0x80) == 0) return new long[]{v, i}; }
        return null;
    }

    static JSONArray rarNames(File f) {
        JSONArray names = new JSONArray();
        try (RandomAccessFile r = new RandomAccessFile(f, "r")) {
            byte[] sig = new byte[8]; r.readFully(sig);
            long len = r.length();
            if (sig[6] == 1 && sig[7] == 0) { // RAR5
                long pos = 8;
                for (int k = 0; k < 200000 && pos + 7 < len; k++) {
                    r.seek(pos);
                    byte[] h = new byte[(int) Math.min(4096, len - pos)]; r.readFully(h);
                    long[] hs = vint(h, 4); if (hs == null) break;
                    int start = (int) hs[1]; long hsize = hs[0];
                    long[] t = vint(h, start); if (t == null) break;
                    long[] fl = vint(h, (int) t[1]); if (fl == null) break;
                    int q = (int) fl[1]; long data = 0;
                    if ((fl[0] & 1) != 0) { long[] ex = vint(h, q); if (ex == null) break; q = (int) ex[1]; }
                    if ((fl[0] & 2) != 0) { long[] ds = vint(h, q); if (ds == null) break; data = ds[0]; q = (int) ds[1]; }
                    if (t[0] == 4) { names.put("（檔名已加密）"); break; }
                    if (t[0] == 5) break;
                    if (t[0] == 2) {
                        long[] ff = vint(h, q); long[] us = vint(h, (int) ff[1]); long[] at = vint(h, (int) us[1]); q = (int) at[1];
                        if ((ff[0] & 2) != 0) q += 4;
                        if ((ff[0] & 4) != 0) q += 4;
                        long[] ci = vint(h, q); long[] ho = vint(h, (int) ci[1]); long[] nl = vint(h, (int) ho[1]);
                        int ns = (int) nl[1], nn = (int) nl[0];
                        if (ns + nn <= h.length) names.put(new String(h, ns, nn, StandardCharsets.UTF_8));
                    }
                    pos = pos + start + hsize + data;
                }
            } else { // RAR4
                long pos = 7;
                for (int k = 0; k < 200000 && pos + 7 <= len; k++) {
                    r.seek(pos);
                    byte[] h = new byte[(int) Math.min(4096, len - pos)]; r.readFully(h);
                    int type = h[2] & 0xff, flags = (h[3] & 0xff) | (h[4] & 0xff) << 8, hsize = (h[5] & 0xff) | (h[6] & 0xff) << 8;
                    if (hsize < 7) break;
                    long add = 0;
                    if ((flags & 0x8000) != 0 && h.length >= 11) add = (h[7] & 0xffL) | (h[8] & 0xffL) << 8 | (h[9] & 0xffL) << 16 | (h[10] & 0xffL) << 24;
                    if (type == 0x73 && (flags & 0x80) != 0) { names.put("（檔名已加密）"); break; }
                    if (type == 0x74 && h.length >= 32) {
                        int nsize = (h[26] & 0xff) | (h[27] & 0xff) << 8;
                        int ns = 32;
                        if ((flags & 0x100) != 0) { ns += 8; add |= ((h[32] & 0xffL) | (h[33] & 0xffL) << 8 | (h[34] & 0xffL) << 16 | (h[35] & 0xffL) << 24) << 32; }
                        if (ns + nsize <= h.length) {
                            int end = ns; while (end < ns + nsize && h[end] != 0) end++;
                            names.put(new String(h, ns, end - ns, (flags & 0x200) != 0 && end == ns + nsize ? StandardCharsets.UTF_8 : java.nio.charset.Charset.forName("Big5")));
                        }
                    }
                    if (type == 0x7b) break;
                    pos = pos + hsize + add;
                }
            }
        } catch (Throwable ignored) { }
        return names;
    }
}
