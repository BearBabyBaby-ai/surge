package io.github.bearbabybaby_ai.surge;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 網路列印（IPP）：直接把整張紙的畫面送給印表機，不用裝驅動。
 * L5190 與一般支援 AirPrint／Mopria 的印表機都走這個協定。內容依印表機支援的格式送：PWG Raster、URF，都沒有就一頁一份 JPEG。
 * 這個檔案只用標準 Java，不碰 Android，方便在電腦上測試。
 */
public class Ipp {
    /** 提供每一頁的畫面：第 page 頁放大縮小成 w×h，依列取出 RGB */
    public interface Pages {
        void open(int page, int w, int h) throws Exception;
        void row(int y, int[] argb) throws Exception;
        void close();
        byte[] jpeg(int page) throws Exception;
    }

    public static class Printer {
        public String uri = "", name = "", model = "", reasons = "", queued = "";
        public boolean color, duplex, accepting = true;
        public int state;
        public String sheetBack = "normal";
        public List<String> formats = new ArrayList<>(), rasterTypes = new ArrayList<>(), urf = new ArrayList<>(), colorModes = new ArrayList<>(), ops = new ArrayList<>(), sizes = new ArrayList<>();
        public List<int[]> res = new ArrayList<>();
        public List<int[]> papers = new ArrayList<>(); // 0.01 mm
        public List<int[]> ranges = new ArrayList<>(); // 自訂紙張：寬最小、寬最大、高最小、高最大
    }

    public static class Job {
        public int[] order;          // 頁碼（從 1 開始），0 是空白頁
        public boolean color, duplex;
        public double wMm, hMm;
        public String title = "Surge";
    }

    // ---------- IPP 封包 ----------
    private final ByteArrayOutputStream buf = new ByteArrayOutputStream();
    private final DataOutputStream o = new DataOutputStream(buf);
    private static int reqId = 1;

    private Ipp(int op, String uri) throws IOException {
        o.writeShort(0x0200); o.writeShort(op); o.writeInt(reqId++);
        o.writeByte(0x01);
        str(0x47, "attributes-charset", "utf-8"); str(0x48, "attributes-natural-language", "en"); str(0x45, "printer-uri", uri);
    }

    private void str(int tag, String name, String v) throws IOException { raw(tag, name, v.getBytes(StandardCharsets.UTF_8)); }
    private void raw(int tag, String name, byte[] v) throws IOException {
        byte[] n = name.getBytes(StandardCharsets.UTF_8);
        o.writeByte(tag); o.writeShort(n.length); o.write(n); o.writeShort(v.length); o.write(v);
    }
    private void num(int tag, String name, int v) throws IOException { raw(tag, name, new byte[]{(byte) (v >> 24), (byte) (v >> 16), (byte) (v >> 8), (byte) v}); }
    private void bool(String name, boolean v) throws IOException { raw(0x22, name, new byte[]{(byte) (v ? 1 : 0)}); }

    private interface Body { void write(OutputStream s) throws Exception; }

    private static String http(String uri) {
        String u = uri.replaceFirst("^ipp://", "http://").replaceFirst("^ipps://", "https://");
        String rest = u.substring(u.indexOf("://") + 3);
        String host = rest.contains("/") ? rest.substring(0, rest.indexOf('/')) : rest;
        boolean port = host.startsWith("[") ? host.contains("]:") : host.contains(":");
        if (!port && u.startsWith("http://")) u = "http://" + host + ":631" + (rest.contains("/") ? rest.substring(rest.indexOf('/')) : "/");
        return u;
    }

    private Map<String, List<Object>> send(String uri, Body body, int timeout) throws Exception {
        o.writeByte(0x03);
        HttpURLConnection c = (HttpURLConnection) new URL(http(uri)).openConnection(java.net.Proxy.NO_PROXY);
        c.setConnectTimeout(6000); c.setReadTimeout(timeout);
        c.setRequestMethod("POST"); c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "application/ipp"); c.setRequestProperty("Accept-Encoding", "identity");
        if (body == null) c.setFixedLengthStreamingMode(buf.size()); else c.setChunkedStreamingMode(32768);
        try {
            OutputStream s = new BufferedOutputStream(c.getOutputStream(), 65536);
            s.write(buf.toByteArray());
            if (body != null) body.write(s);
            s.flush(); s.close();
            int code = c.getResponseCode();
            if (code != 200) throw new IOException("印表機沒有接受（HTTP " + code + "）");
            try (InputStream in = new BufferedInputStream(c.getInputStream())) { return parse(in); }
        } finally { c.disconnect(); }
    }

    private static Map<String, List<Object>> parse(InputStream is) throws IOException {
        DataInputStream in = new DataInputStream(is);
        Map<String, List<Object>> r = new LinkedHashMap<>();
        in.readShort(); int status = in.readUnsignedShort(); in.readInt();
        List<Object> st = new ArrayList<>(); st.add(status); r.put("#status", st);
        String name = ""; int depth = 0; String member = ""; int group = 0;
        while (true) {
            int tag = in.read();
            if (tag < 0 || tag == 0x03) break;
            if (tag < 0x10) { group = tag; name = ""; continue; }
            byte[] n = new byte[in.readUnsignedShort()]; in.readFully(n);
            byte[] v = new byte[in.readUnsignedShort()]; in.readFully(v);
            if (n.length > 0) name = new String(n, StandardCharsets.UTF_8);
            if (tag == 0x34) { depth++; continue; }
            if (tag == 0x37) { depth--; continue; }
            if (tag == 0x4A) { member = new String(v, StandardCharsets.UTF_8); continue; }
            Object val;
            if ((tag == 0x21 || tag == 0x23) && v.length == 4) val = i32(v, 0);
            else if (tag == 0x22) val = v.length > 0 && v[0] != 0;
            else if (tag == 0x32 && v.length == 9) { int a = i32(v, 0), b = i32(v, 4); if (v[8] == 4) { a = (int) Math.round(a * 2.54); b = (int) Math.round(b * 2.54); } val = new int[]{a, b}; }
            else if (tag == 0x33 && v.length == 8) val = new int[]{i32(v, 0), i32(v, 4)};
            else if (tag == 0x35 || tag == 0x36) { int l = (v[0] & 255) << 8 | v[1] & 255, t = (v[2 + l] & 255) << 8 | v[3 + l] & 255; val = new String(v, 4 + l, t, StandardCharsets.UTF_8); }
            else val = new String(v, StandardCharsets.UTF_8);
            String key = depth > 0 ? name + "/" + member : name;
            if (group == 0x02 && !key.startsWith("job-")) continue;
            List<Object> l = r.get(key); if (l == null) r.put(key, l = new ArrayList<>());
            l.add(val);
        }
        return r;
    }

    private static int i32(byte[] b, int p) { return (b[p] & 255) << 24 | (b[p + 1] & 255) << 16 | (b[p + 2] & 255) << 8 | b[p + 3] & 255; }
    private static String s(Map<String, List<Object>> m, String k) { List<Object> l = m.get(k); return l == null || l.isEmpty() ? "" : String.valueOf(l.get(0)); }
    private static List<String> ss(Map<String, List<Object>> m, String k) { List<String> r = new ArrayList<>(); List<Object> l = m.get(k); if (l != null) for (Object x : l) if (x instanceof String) r.add((String) x); return r; }

    private static void check(Map<String, List<Object>> r, String what) throws IOException {
        int st = (Integer) r.get("#status").get(0);
        if (st < 0x0100) return;
        String m = s(r, "status-message"), t;
        switch (st) {
            case 0x0403: case 0x0401: case 0x0402: t = "印表機不允許列印"; break;
            case 0x040A: t = "印表機不支援這種檔案格式"; break;
            case 0x040B: t = "印表機不支援這次選的紙張或設定"; break;
            case 0x0506: t = "印表機目前不接受列印"; break;
            case 0x0507: t = "印表機忙碌中，請稍後再試"; break;
            case 0x0504: t = "印表機發生錯誤，請看印表機面板"; break;
            default: t = what + "失敗（0x" + Integer.toHexString(st) + "）";
        }
        throw new IOException(t + (m.isEmpty() || m.startsWith("successful") ? "" : "：" + m));
    }

    // ---------- 查詢印表機 ----------
    public static Printer query(String uri) throws Exception {
        Ipp q = new Ipp(0x000B, uri);
        String[] want = {"printer-name", "printer-info", "printer-make-and-model", "printer-state", "printer-state-reasons", "printer-is-accepting-jobs", "document-format-supported", "color-supported", "print-color-mode-supported", "sides-supported", "media-supported", "media-size-supported",
                "pwg-raster-document-type-supported", "pwg-raster-document-resolution-supported", "pwg-raster-document-sheet-back", "urf-supported", "operations-supported"};
        for (int i = 0; i < want.length; i++) q.str(0x44, i == 0 ? "requested-attributes" : "", want[i]);
        Map<String, List<Object>> r = q.send(uri, null, 10000);
        check(r, "查詢印表機");
        Printer p = new Printer(); p.uri = uri;
        p.model = s(r, "printer-make-and-model"); p.name = s(r, "printer-info");
        if (p.name.isEmpty()) p.name = p.model.isEmpty() ? s(r, "printer-name") : p.model;
        p.formats = ss(r, "document-format-supported"); p.rasterTypes = ss(r, "pwg-raster-document-type-supported"); p.urf = ss(r, "urf-supported"); p.colorModes = ss(r, "print-color-mode-supported"); p.sizes = ss(r, "media-supported");
        p.color = "true".equals(s(r, "color-supported")) || p.colorModes.contains("color");
        for (String x : ss(r, "sides-supported")) if (x.startsWith("two-sided")) p.duplex = true;
        if (!s(r, "pwg-raster-document-sheet-back").isEmpty()) p.sheetBack = s(r, "pwg-raster-document-sheet-back");
        List<Object> l = r.get("pwg-raster-document-resolution-supported");
        if (l != null) for (Object x : l) if (x instanceof int[]) p.res.add((int[]) x);
        for (String n : p.sizes) { int[] z = sizeOf(n); if (z != null && !n.startsWith("custom_m")) p.papers.add(z); }
        List<Object> xs = r.get("media-size-supported/x-dimension"), ys = r.get("media-size-supported/y-dimension");
        if (xs != null && ys != null) for (int i = 0; i < Math.min(xs.size(), ys.size()); i++) {
            Object a = xs.get(i), b = ys.get(i);
            if (a instanceof Integer && b instanceof Integer) p.papers.add(new int[]{(Integer) a, (Integer) b});
            else p.ranges.add(new int[]{lo(a), hi(a), lo(b), hi(b)});
        }
        String st = s(r, "printer-state"); p.state = st.isEmpty() ? 3 : Integer.parseInt(st);
        p.accepting = !"false".equals(s(r, "printer-is-accepting-jobs"));
        StringBuilder sb = new StringBuilder();
        for (String x : ss(r, "printer-state-reasons")) { String t = reason(x); if (t != null && sb.indexOf(t) < 0) sb.append(sb.length() > 0 ? "、" : "").append(t); }
        p.reasons = sb.toString();
        List<Object> op = r.get("operations-supported"); if (op != null) for (Object x : op) p.ops.add(String.valueOf(x));
        return p;
    }

    private static int lo(Object a) { return a instanceof int[] ? ((int[]) a)[0] : (Integer) a; }
    private static int hi(Object a) { return a instanceof int[] ? ((int[]) a)[1] : (Integer) a; }

    static String reason(String r) {
        if (r.startsWith("media-empty") || r.startsWith("media-needed")) return "沒有紙";
        if (r.startsWith("media-jam")) return "卡紙";
        if (r.startsWith("marker-supply-empty") || r.startsWith("toner-empty")) return "墨水用完";
        if (r.startsWith("marker-supply-low") || r.startsWith("toner-low")) return "墨水快用完";
        if (r.startsWith("marker-waste-full")) return "廢墨滿了";
        if (r.startsWith("door-open") || r.startsWith("cover-open")) return "蓋子沒關";
        if (r.startsWith("paused") || r.startsWith("moving-to-paused")) return "已暫停";
        if (r.startsWith("offline") || r.startsWith("shutdown")) return "離線";
        return null;
    }

    /** iso_a4_210x297mm → 0.01 mm */
    static int[] sizeOf(String n) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("_([\\d.]+)x([\\d.]+)(mm|in)$").matcher(n.replaceAll("\\.(borderless|fullbleed)$", ""));
        if (!m.find()) return null;
        double k = m.group(3).equals("mm") ? 100 : 2540;
        return new int[]{(int) Math.round(Double.parseDouble(m.group(1)) * k), (int) Math.round(Double.parseDouble(m.group(2)) * k)};
    }

    // ---------- 送出列印 ----------
    private static final int DPI_MIN = 300;

    private static String mediaName(Printer p, int w, int h) {
        for (String n : p.sizes) { int[] z = sizeOf(n); if (z != null && !n.startsWith("custom_m") && Math.abs(z[0] - w) <= 100 && Math.abs(z[1] - h) <= 100) return n; }
        return null;
    }

    /** 每份工作共用的設定（彩色、單雙面、紙張、品質） */
    private void jobAttrs(Printer p, Job j, boolean duplex) throws IOException {
        o.writeByte(0x02);
        int w = (int) Math.round(j.wMm * 100), h = (int) Math.round(j.hMm * 100);
        String m = mediaName(p, w, h);
        if (m != null) str(0x44, "media", m);
        else {
            raw(0x34, "media-col", new byte[0]);
            raw(0x4A, "", "media-size".getBytes(StandardCharsets.UTF_8)); raw(0x34, "", new byte[0]);
            raw(0x4A, "", "x-dimension".getBytes(StandardCharsets.UTF_8)); num(0x21, "", w);
            raw(0x4A, "", "y-dimension".getBytes(StandardCharsets.UTF_8)); num(0x21, "", h);
            raw(0x37, "", new byte[0]); raw(0x37, "", new byte[0]);
        }
        if (duplex) str(0x44, "sides", "two-sided-long-edge"); else str(0x44, "sides", "one-sided");
        if (j.color && p.colorModes.contains("color")) str(0x44, "print-color-mode", "color");
        else if (!j.color && p.colorModes.contains("monochrome")) str(0x44, "print-color-mode", "monochrome");
        num(0x23, "print-quality", 4);
    }

    public static void print(Printer p, Job j, Pages pages) throws Exception {
        boolean pwg = p.formats.contains("image/pwg-raster"), urf = !pwg && p.formats.contains("image/urf") && !p.urf.isEmpty();
        if (!pwg && !urf) {
            if (!p.formats.contains("image/jpeg")) throw new IOException("這台印表機不能直接列印，請改用「Android 系統列印」");
            for (int n : j.order) { if (n == 0) continue; byte[] b = pages.jpeg(n); one(p, j, "image/jpeg", false, s -> s.write(b)); }
            return;
        }
        boolean g8 = pwg ? p.rasterTypes.contains("sgray_8") : p.urf.contains("W8"), c8 = pwg ? p.rasterTypes.contains("srgb_8") || p.rasterTypes.isEmpty() : p.urf.contains("SRGB24");
        boolean gray = g8 && (!j.color || !c8);
        int rx = 0, ry = 0;
        if (pwg) { for (int[] r : p.res) if (better(r[0], rx) && r[0] == r[1]) { rx = r[0]; ry = r[1]; } }
        else for (String u : p.urf) if (u.startsWith("RS")) for (String t : u.substring(2).split("-")) { int v = Integer.parseInt(t); if (better(v, rx)) { rx = v; ry = v; } }
        if (rx == 0) { rx = 300; ry = 300; }
        final int dx = rx, dy = ry, w = (int) Math.round(j.wMm / 25.4 * rx), h = (int) Math.round(j.hMm / 25.4 * ry);
        one(p, j, pwg ? "image/pwg-raster" : "image/urf", j.duplex, s -> raster(s, p, j, pages, pwg, gray, dx, dy, w, h));
    }

    /** 解析度挑 300 以上最接近的；都不到 300 就挑最大的 */
    private static boolean better(int v, int cur) { if (cur == 0) return true; if (v >= DPI_MIN && cur >= DPI_MIN) return v < cur; return v > cur && cur < DPI_MIN; }

    private static void one(Printer p, Job j, String fmt, boolean duplex, Body body) throws Exception {
        for (int i = 0; ; i++) {
            Ipp q = new Ipp(0x0002, p.uri);
            q.str(0x42, "requesting-user-name", "Surge"); q.str(0x42, "job-name", j.title.length() > 80 ? j.title.substring(0, 80) : j.title); q.bool("ipp-attribute-fidelity", false); q.str(0x49, "document-format", fmt);
            q.jobAttrs(p, j, duplex);
            Map<String, List<Object>> r = q.send(p.uri, body, 300000);
            int st = (Integer) r.get("#status").get(0);
            if (st == 0x0507 && i < 30) { Thread.sleep(4000); continue; } // 前一份還在印，等一下再送
            check(r, "列印"); return;
        }
    }

    private static void raster(OutputStream s, Printer p, Job j, Pages pages, boolean pwg, boolean gray, int rx, int ry, int w, int h) throws Exception {
        int bpp = gray ? 1 : 3, total = j.order.length;
        if (pwg) s.write("RaS2".getBytes(StandardCharsets.US_ASCII));
        else { s.write(new byte[]{'U', 'N', 'I', 'R', 'A', 'S', 'T', 0}); be(s, total); }
        byte[] line = new byte[w * bpp], prev = new byte[w * bpp]; int[] px = new int[w];
        for (int k = 0; k < total; k++) {
            int n = j.order[k]; boolean back = j.duplex && k % 2 == 1;
            boolean fx = back && "rotated".equals(p.sheetBack), fy = back && ("rotated".equals(p.sheetBack) || "flipped".equals(p.sheetBack));
            if (!pwg) { boolean r = p.urf.contains("DM3"); fx = back && r; fy = back && (r || p.urf.contains("DM2")); }
            if (pwg) s.write(pwgHeader(j, gray, rx, ry, w, h, total, fx, fy));
            else { s.write(new byte[]{(byte) (bpp * 8), (byte) (gray ? 0 : 1), (byte) (j.duplex ? 3 : 1), 4}); be(s, 0); be(s, 0); be(s, w); be(s, h); be(s, rx); be(s, 0); be(s, 0); }
            if (n > 0) pages.open(n, w, h);
            try {
                int rep = 0; boolean have = false;
                for (int y = 0; y < h; y++) {
                    if (n == 0) Arrays.fill(line, (byte) 255);
                    else {
                        pages.row(fy ? h - 1 - y : y, px);
                        for (int x = 0, t = 0; x < w; x++) {
                            int c = px[fx ? w - 1 - x : x], r = c >> 16 & 255, g = c >> 8 & 255, b = c & 255;
                            if (gray) line[t++] = (byte) ((r * 299 + g * 587 + b * 114 + 500) / 1000);
                            else { line[t++] = (byte) r; line[t++] = (byte) g; line[t++] = (byte) b; }
                        }
                    }
                    if (have && rep < 255 && Arrays.equals(line, prev)) { rep++; continue; }
                    if (have) { s.write(rep); pack(s, prev, bpp); }
                    byte[] t = prev; prev = line; line = t; rep = 0; have = true;
                }
                if (have) { s.write(rep); pack(s, prev, bpp); }
            } finally { if (n > 0) pages.close(); }
        }
    }

    private static boolean eq(byte[] a, int p, int q, int bpp) { for (int i = 0; i < bpp; i++) if (a[p + i] != a[q + i]) return false; return true; }

    private static void pack(OutputStream s, byte[] a, int bpp) throws IOException {
        int n = a.length / bpp, i = 0;
        while (i < n) {
            int r = 1;
            while (i + r < n && r < 128 && eq(a, i * bpp, (i + r) * bpp, bpp)) r++;
            if (r > 1) { s.write(r - 1); s.write(a, i * bpp, bpp); i += r; continue; }
            while (i + r < n && r < 128 && !(i + r + 1 < n && eq(a, (i + r) * bpp, (i + r + 1) * bpp, bpp))) r++;
            if (r == 1) { s.write(0); s.write(a, i * bpp, bpp); } else { s.write(257 - r); s.write(a, i * bpp, r * bpp); }
            i += r;
        }
    }

    private static void be(OutputStream s, int v) throws IOException { s.write(v >> 24); s.write(v >> 16); s.write(v >> 8); s.write(v); }

    private static byte[] pwgHeader(Job j, boolean gray, int rx, int ry, int w, int h, int total, boolean fx, boolean fy) {
        byte[] b = new byte[1796];
        text(b, 0, "PwgRaster");
        int bpp = gray ? 1 : 3;
        set(b, 272, j.duplex ? 1 : 0); set(b, 276, rx); set(b, 280, ry); set(b, 340, 1);
        set(b, 352, (int) Math.round(j.wMm / 25.4 * 72)); set(b, 356, (int) Math.round(j.hMm / 25.4 * 72));
        set(b, 372, w); set(b, 376, h); set(b, 384, 8); set(b, 388, bpp * 8); set(b, 392, w * bpp); set(b, 400, gray ? 18 : 19); set(b, 420, bpp);
        set(b, 452, total); set(b, 456, fx ? -1 : 1); set(b, 460, fy ? -1 : 1); set(b, 480, 0xFFFFFF); set(b, 484, 4);
        int[] z = {(int) Math.round(j.wMm * 100), (int) Math.round(j.hMm * 100)};
        text(b, 1732, z[0] == 21000 && z[1] == 29700 ? "iso_a4_210x297mm" : String.format(java.util.Locale.ROOT, "custom_surge_%.2fx%.2fmm", j.wMm, j.hMm));
        return b;
    }
    private static void set(byte[] b, int p, int v) { b[p] = (byte) (v >> 24); b[p + 1] = (byte) (v >> 16); b[p + 2] = (byte) (v >> 8); b[p + 3] = (byte) v; }
    private static void text(byte[] b, int p, String s) { byte[] t = s.getBytes(StandardCharsets.US_ASCII); System.arraycopy(t, 0, b, p, Math.min(63, t.length)); }
}
