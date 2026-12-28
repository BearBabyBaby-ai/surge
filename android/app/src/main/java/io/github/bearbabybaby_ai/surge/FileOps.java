package io.github.bearbabybaby_ai.surge;

import android.content.Context;
import android.media.MediaScannerConnection;
import android.os.Environment;
import android.os.StatFs;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** 手機檔案的讀取與增減（畫面和電腦連線共用）。 */
final class FileOps {
    static final String ROOT = Environment.getExternalStorageDirectory().getAbsolutePath();

    static String type(File f) {
        if (f.isDirectory()) return "folder";
        String n = f.getName().toLowerCase(Locale.ROOT);
        int i = n.lastIndexOf('.');
        String e = i >= 0 ? n.substring(i + 1) : "";
        switch (e) {
            case "jpg": case "jpeg": case "png": case "gif": case "webp": case "heic": case "heif": case "bmp": case "dng":
                return "image";
            case "mp4": case "mkv": case "mov": case "avi": case "3gp": case "webm": case "m4v": case "wmv":
                return "video";
            case "mp3": case "m4a": case "aac": case "wav": case "flac": case "ogg": case "amr": case "opus": case "wma":
                return "audio";
            case "pdf": case "doc": case "docx": case "xls": case "xlsx": case "ppt": case "pptx": case "txt": case "csv":
            case "rtf": case "odt": case "ods": case "odp": case "md": case "epub": case "html": case "htm": case "json": case "xml":
                return "doc";
            case "apk": case "apks": case "xapk":
                return "apk";
            case "zip": case "rar": case "7z": case "tar": case "gz": case "bz2": case "xz":
                return "zip";
            default:
                return "other";
        }
    }

    static JSONObject entry(File f) throws JSONException {
        JSONObject o = new JSONObject();
        o.put("name", f.getName());
        o.put("path", f.getAbsolutePath());
        boolean d = f.isDirectory();
        o.put("dir", d);
        o.put("size", d ? 0 : f.length());
        o.put("mtime", f.lastModified());
        o.put("type", type(f));
        if (d) {
            String[] c = f.list();
            o.put("count", c == null ? 0 : c.length);
        }
        return o;
    }

    static JSONArray list(String path, boolean hidden) throws JSONException { return list(path, hidden, false); }

    /** onlyDeletable：手機 App 自己看時，刪不掉的系統檔案與資料夾不列出。 */
    static JSONArray list(String path, boolean hidden, boolean onlyDeletable) throws JSONException {
        File dir = new File(path == null || path.isEmpty() ? ROOT : path);
        JSONArray a = new JSONArray();
        File[] fs = dir.listFiles();
        if (fs == null) return a;
        for (File f : fs) {
            if (!hidden && f.getName().startsWith(".")) continue;
            if (onlyDeletable && !deletable(f)) continue;
            a.put(entry(f));
        }
        return a;
    }

    /** 這個檔案或資料夾刪得掉嗎（系統資料夾 Android、Android/data、Android/obb 與沒有寫入權限的都算刪不掉）。 */
    static boolean deletable(File f) {
        String p = f.getAbsolutePath();
        if (f.getName().startsWith(".")) return false;
        if (p.equals(ROOT + "/Android") || p.startsWith(ROOT + "/Android/data") || p.startsWith(ROOT + "/Android/obb")) return false;
        File par = f.getParentFile();
        if (par == null || !par.canWrite()) return false;
        return f.canWrite();
    }

    /** 在資料夾（含子資料夾）找名稱含關鍵字的檔案。 */
    static JSONArray search(String path, String q) throws JSONException { return search(path, q, false); }

    static JSONArray search(String path, String q, boolean onlyDeletable) throws JSONException {
        JSONArray a = new JSONArray();
        String k = q.toLowerCase(Locale.ROOT);
        walkSearch(new File(path == null || path.isEmpty() ? ROOT : path), k, a, 0, onlyDeletable);
        return a;
    }

    private static void walkSearch(File d, String k, JSONArray out, int depth, boolean onlyDeletable) throws JSONException {
        if (depth > 24) return;
        File[] fs = d.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (f.getName().startsWith(".")) continue;
            if (onlyDeletable && !deletable(f)) continue;
            if (f.getName().toLowerCase(Locale.ROOT).contains(k)) out.put(entry(f));
            if (f.isDirectory()) walkSearch(f, k, out, depth + 1, onlyDeletable);
        }
    }

    static File unique(File dir, String name) {
        File f = new File(dir, name);
        if (!f.exists()) return f;
        String base = name, ext = "";
        int i = name.lastIndexOf('.');
        if (i > 0) { base = name.substring(0, i); ext = name.substring(i); }
        for (int n = 1; ; n++) {
            File g = new File(dir, base + " (" + n + ")" + ext);
            if (!g.exists()) return g;
        }
    }

    static boolean validName(String n) {
        return n != null && !n.trim().isEmpty() && !n.contains("/") && !n.equals(".") && !n.equals("..");
    }

    static String mkdir(Context c, String dir, String name) throws IOException {
        if (!validName(name)) throw new IOException("資料夾名稱不正確");
        File f = unique(new File(dir), name.trim());
        if (!f.mkdirs()) throw new IOException("無法新增資料夾");
        return f.getAbsolutePath();
    }

    static String rename(Context c, String path, String name) throws IOException {
        if (!validName(name)) throw new IOException("名稱不正確");
        File f = new File(path);
        File g = new File(f.getParentFile(), name.trim());
        if (g.exists()) throw new IOException("已經有同名的檔案");
        if (!f.renameTo(g)) throw new IOException("無法改名");
        scan(c, f.getAbsolutePath(), g.getAbsolutePath());
        return g.getAbsolutePath();
    }

    static long delete(Context c, JSONArray paths) throws JSONException, IOException {
        long n = 0;
        List<String> s = new ArrayList<>();
        for (int i = 0; i < paths.length(); i++) {
            File f = new File(paths.getString(i));
            n += size(f);
            if (!deleteRec(f)) throw new IOException("無法刪除：" + f.getName());
            s.add(f.getAbsolutePath());
        }
        scan(c, s.toArray(new String[0]));
        return n;
    }

    static boolean deleteRec(File f) {
        if (f.isDirectory()) {
            File[] fs = f.listFiles();
            if (fs != null) for (File g : fs) if (!deleteRec(g)) return false;
        }
        return f.delete() || !f.exists();
    }

    static long size(File f) {
        if (!f.isDirectory()) return f.length();
        long n = 0;
        File[] fs = f.listFiles();
        if (fs != null) for (File g : fs) n += size(g);
        return n;
    }

    /** 傳輸進度回報（got/total 為整批） */
    interface Prog { void on(String name, long got, long total); }

    static void copy(Context c, JSONArray paths, String dest, boolean move) throws JSONException, IOException { copy(c, paths, dest, move, null); }

    static void copy(Context c, JSONArray paths, String dest, boolean move, Prog prog) throws JSONException, IOException {
        File d = new File(dest);
        if (!d.isDirectory()) throw new IOException("目的地不是資料夾");
        List<String> s = new ArrayList<>();
        List<File[]> jobs = new ArrayList<>();
        for (int i = 0; i < paths.length(); i++) {
            File f = new File(paths.getString(i));
            if (d.getAbsolutePath().equals(f.getAbsolutePath()) || d.getAbsolutePath().startsWith(f.getAbsolutePath() + "/"))
                throw new IOException("不能放進自己裡面");
            File t = unique(d, f.getName());
            if (move && f.renameTo(t)) { s.add(f.getAbsolutePath()); s.add(t.getAbsolutePath()); continue; }
            jobs.add(new File[]{f, t});
        }
        long total = 0; for (File[] j : jobs) total += sizeRec(j[0]);
        long[] done = {0, 0}; // 已傳位元組、上次回報時間
        for (File[] j : jobs) {
            copyRec(j[0], j[1], prog, done, total);
            s.add(j[1].getAbsolutePath());
            if (move) { deleteRec(j[0]); s.add(j[0].getAbsolutePath()); }
        }
        if (prog != null && total > 0) prog.on("", total, total);
        scan(c, s.toArray(new String[0]));
    }

    static long sizeRec(File f) {
        if (f.isDirectory()) { long n = 0; File[] fs = f.listFiles(); if (fs != null) for (File g : fs) n += sizeRec(g); return n; }
        return f.length();
    }

    static void copyRec(File f, File t) throws IOException { copyRec(f, t, null, new long[]{0, 0}, 0); }

    static void copyRec(File f, File t, Prog prog, long[] done, long total) throws IOException {
        if (f.isDirectory()) {
            if (!t.mkdirs() && !t.isDirectory()) throw new IOException("無法建立資料夾");
            File[] fs = f.listFiles();
            if (fs != null) for (File g : fs) copyRec(g, new File(t, g.getName()), prog, done, total);
        } else {
            try (InputStream in = new FileInputStream(f); OutputStream out = new FileOutputStream(t)) {
                byte[] b = new byte[256 * 1024]; int r;
                while ((r = in.read(b)) > 0) {
                    out.write(b, 0, r); done[0] += r;
                    long now = System.currentTimeMillis();
                    if (prog != null && now - done[1] > 250) { done[1] = now; prog.on(f.getName(), done[0], total); }
                }
            }
            t.setLastModified(f.lastModified());
        }
    }

    /** 邊傳邊回報進度（每 250 毫秒一次） */
    static long pipe(InputStream in, OutputStream out, String name, long total, Prog prog) throws IOException {
        byte[] b = new byte[256 * 1024];
        long n = 0, last = 0;
        int r;
        while ((r = in.read(b)) > 0) {
            out.write(b, 0, r); n += r;
            long now = System.currentTimeMillis();
            if (prog != null && now - last > 250) { last = now; prog.on(name, n, total); }
        }
        if (prog != null) prog.on(name, n, total);
        return n;
    }

    static long pipe(InputStream in, OutputStream out) throws IOException {
        byte[] b = new byte[256 * 1024];
        long n = 0;
        int r;
        while ((r = in.read(b)) > 0) { out.write(b, 0, r); n += r; }
        return n;
    }

    static void scan(Context c, String... paths) {
        if (c == null || paths.length == 0) return;
        try { MediaScannerConnection.scanFile(c.getApplicationContext(), paths, null, null); } catch (Exception ignored) {}
    }

    static JSONObject space() throws JSONException {
        StatFs s = new StatFs(Environment.getDataDirectory().getAbsolutePath());
        JSONObject o = new JSONObject();
        o.put("total", s.getTotalBytes());
        o.put("free", s.getAvailableBytes());
        return o;
    }
}
