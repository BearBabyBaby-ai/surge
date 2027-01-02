package io.github.bearbabybaby_ai.surge;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet6Address;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** PDF 工具的底層：存檔到指定資料夾、尋找網路印表機、列印。列印用的暫存頁面印完就刪。 */
final class PdfHost {
    private final MainActivity act;
    private final Map<String, Object[]> open = new HashMap<>();
    private final Map<String, Ipp.Printer> known = new HashMap<>();

    PdfHost(MainActivity a) { act = a; wipe(new File(a.getCacheDir(), "print")); }

    private static void wipe(File d) { File[] l = d.listFiles(); if (l != null) for (File f : l) { if (f.isDirectory()) wipe(f); f.delete(); } }

    // ---------- 存檔（同名自動加 (1)，不覆蓋原檔） ----------
    synchronized Object save(JSONObject a) throws Exception {
        String h = a.optString("h");
        if (a.optBoolean("first")) {
            File d = new File(a.getString("dir"));
            String sub = clean(a.optString("sub"));
            if (!sub.isEmpty()) { d = new File(d, sub); if (a.optBoolean("fresh")) d = unique(d); }
            if (!d.isDirectory() && !d.mkdirs()) throw new Exception("沒辦法在這個資料夾存檔：" + d.getAbsolutePath());
            File f = unique(new File(d, clean(a.getString("name"))));
            h = "p" + System.nanoTime();
            open.put(h, new Object[]{f, new FileOutputStream(f)});
        }
        Object[] o = open.get(h);
        if (o == null) throw new Exception("存檔中斷，請再試一次");
        try { ((FileOutputStream) o[1]).write(Base64.decode(a.getString("b64"), Base64.DEFAULT)); }
        catch (Exception e) { open.remove(h); try { ((FileOutputStream) o[1]).close(); } catch (Exception ignored) { } ((File) o[0]).delete(); throw new Exception("存檔失敗，可能是空間不足"); }
        if (!a.optBoolean("last")) return h;
        open.remove(h); ((FileOutputStream) o[1]).close();
        File f = (File) o[0];
        android.media.MediaScannerConnection.scanFile(act, new String[]{f.getAbsolutePath()}, null, null);
        return f.getAbsolutePath();
    }

    private static String clean(String n) { n = n.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_"); return n.equals("..") || n.equals(".") ? "_" : n; }

    private static File unique(File f) {
        String n = f.getName(); int dot = f.isDirectory() ? -1 : n.lastIndexOf('.');
        String b = dot > 0 ? n.substring(0, dot) : n, e = dot > 0 ? n.substring(dot) : "";
        File r = f;
        for (int i = 1; r.exists(); i++) r = new File(f.getParentFile(), b + " (" + i + ")" + e);
        return r;
    }

    /** WebView 讀不了的圖片（HEIC 等）先用系統轉成 JPEG */
    static byte[] jpeg(String path) throws Exception {
        Bitmap b;
        if (Build.VERSION.SDK_INT >= 28) b = ImageDecoder.decodeBitmap(ImageDecoder.createSource(new File(path)), (d, info, src) -> {
            d.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            int m = Math.max(info.getSize().getWidth(), info.getSize().getHeight());
            if (m > 4000) d.setTargetSize(Math.max(1, (int) (info.getSize().getWidth() * 4000L / m)), Math.max(1, (int) (info.getSize().getHeight() * 4000L / m)));
        });
        else b = BitmapFactory.decodeFile(path);
        if (b == null) return null;
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.JPEG, 92, o); b.recycle();
        return o.toByteArray();
    }

    // ---------- 尋找印表機 ----------
    JSONArray find() throws Exception {
        Map<String, String> uris = new LinkedHashMap<>();
        NsdManager nsd = (NsdManager) act.getSystemService(Context.NSD_SERVICE);
        WifiManager wm = (WifiManager) act.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        WifiManager.MulticastLock lock = wm.createMulticastLock("surge-print"); lock.setReferenceCounted(false);
        List<NsdServiceInfo> found = new ArrayList<>();
        NsdManager.DiscoveryListener dl = new NsdManager.DiscoveryListener() {
            @Override public void onStartDiscoveryFailed(String t, int e) { }
            @Override public void onStopDiscoveryFailed(String t, int e) { }
            @Override public void onDiscoveryStarted(String t) { }
            @Override public void onDiscoveryStopped(String t) { }
            @Override public void onServiceFound(NsdServiceInfo i) { synchronized (found) { found.add(i); } }
            @Override public void onServiceLost(NsdServiceInfo i) { }
        };
        try {
            lock.acquire();
            nsd.discoverServices("_ipp._tcp", NsdManager.PROTOCOL_DNS_SD, dl);
            long end = System.currentTimeMillis() + 6000, quiet = 0;
            int done = 0;
            while (System.currentTimeMillis() < end) {
                NsdServiceInfo n = null;
                synchronized (found) { if (done < found.size()) n = found.get(done); }
                if (n == null) { if (done > 0 && quiet > 0 && System.currentTimeMillis() - quiet > 2000) break; Thread.sleep(100); continue; }
                done++; String u = resolve(nsd, n); quiet = System.currentTimeMillis();
                if (u != null) uris.put(u, n.getServiceName());
            }
        } finally {
            try { nsd.stopServiceDiscovery(dl); } catch (Exception ignored) { }
            try { lock.release(); } catch (Exception ignored) { }
        }
        // 各印表機同時查詢，避免一台沒回應拖慢全部
        List<JSONObject> out = new ArrayList<>(); List<Thread> ts = new ArrayList<>();
        for (Map.Entry<String, String> e : uris.entrySet()) {
            Thread t = new Thread(() -> {
                JSONObject o;
                try { o = info(Ipp.query(e.getKey()), e.getValue()); }
                catch (Exception x) { o = new JSONObject(); try { o.put("uri", e.getKey()).put("name", e.getValue()).put("offline", true).put("note", "連不上，請確認印表機已開機"); } catch (Exception ignored) { } }
                synchronized (out) { out.add(o); }
            });
            t.start(); ts.add(t);
        }
        for (Thread t : ts) t.join(12000);
        JSONArray r = new JSONArray();
        synchronized (out) { for (JSONObject o : out) r.put(o); }
        return r;
    }

    private static String resolve(NsdManager nsd, NsdServiceInfo i) throws InterruptedException {
        for (int k = 0; k < 3; k++) {
            CountDownLatch l = new CountDownLatch(1); String[] r = {null}; boolean[] busy = {false};
            nsd.resolveService(i, new NsdManager.ResolveListener() {
                @Override public void onResolveFailed(NsdServiceInfo s, int e) { busy[0] = e == NsdManager.FAILURE_ALREADY_ACTIVE; l.countDown(); }
                @Override public void onServiceResolved(NsdServiceInfo s) {
                    byte[] rp = s.getAttributes().get("rp");
                    String h = s.getHost().getHostAddress();
                    if (s.getHost() instanceof Inet6Address) h = "[" + h.replace("%", "%25") + "]";
                    r[0] = "ipp://" + h + ":" + s.getPort() + "/" + (rp == null || rp.length == 0 ? "ipp/print" : new String(rp, StandardCharsets.UTF_8).replaceFirst("^/", ""));
                    l.countDown();
                }
            });
            l.await(3, TimeUnit.SECONDS);
            if (r[0] != null || !busy[0]) return r[0];
            Thread.sleep(300);
        }
        return null;
    }

    /** 自己輸入印表機的網路位址（IP） */
    JSONObject add(String host) throws Exception {
        host = host.trim().replaceFirst("^(ipps?|https?)://", "").replaceFirst("/.*$", "");
        if (!host.matches("[A-Za-z0-9.\\-]+(:\\d+)?")) throw new Exception("位址不對，例如 192.168.1.50");
        Exception last = null;
        for (String p : new String[]{"/ipp/print", "/ipp", "/"}) {
            try { return info(Ipp.query("ipp://" + host + p), null); }
            catch (java.net.ConnectException | java.net.SocketTimeoutException | java.net.UnknownHostException e) { throw new Exception("連不上 " + host + "，請確認印表機已開機、和手機在同一個網路"); }
            catch (Exception e) { last = e; }
        }
        throw last;
    }

    private JSONObject info(Ipp.Printer p, String nm) throws Exception {
        synchronized (known) { known.put(p.uri, p); }
        JSONObject o = new JSONObject();
        JSONArray papers = new JSONArray();
        // 可以印任意尺寸的印表機不限制紙張
        boolean any = false;
        for (int[] r : p.ranges) if (r[1] >= 21000 && r[3] >= 29700) any = true;
        if (!any) for (int[] z : p.papers) papers.put(new JSONArray().put(z[0] / 100.0).put(z[1] / 100.0));
        o.put("uri", p.uri).put("name", nm != null && !nm.isEmpty() ? nm : p.name).put("model", p.model).put("color", p.color).put("duplex", p.duplex).put("papers", papers).put("warn", p.reasons)
                .put("note", "網路印表機" + (p.reasons.isEmpty() ? (p.state == 4 ? "｜列印中" : "｜可以列印") : "｜" + p.reasons));
        return o;
    }

    // ---------- 列印 ----------
    private File dir(String job) throws Exception { if (!job.matches("j\\d+")) throw new Exception("列印工作不存在"); return new File(act.getCacheDir(), "print/" + job); }
    String begin() { String j = "j" + System.nanoTime(); new File(act.getCacheDir(), "print/" + j).mkdirs(); return j; }
    void page(String job, int n, String b64, boolean first) throws Exception { try (FileOutputStream f = new FileOutputStream(new File(dir(job), n + ".jpg"), !first)) { f.write(Base64.decode(b64, Base64.DEFAULT)); } }
    void end(String job) throws Exception { File d = dir(job); wipe(d); d.delete(); }

    String go(JSONObject a) throws Exception {
        File d = dir(a.getString("job")); JSONArray ord = a.getJSONArray("order"); int[] order = new int[ord.length()];
        for (int i = 0; i < order.length; i++) order[i] = ord.getInt(i);
        if (a.optBoolean("system")) { system(d, order, a); return "請在 Android 列印畫面選印表機後按列印"; }
        Ipp.Printer p; synchronized (known) { p = known.get(a.getString("uri")); }
        if (p == null) throw new Exception("印表機不見了，請重新尋找");
        Ipp.Job j = new Ipp.Job(); j.order = order; j.color = a.optBoolean("color"); j.duplex = a.optBoolean("duplex"); j.wMm = a.getDouble("w"); j.hMm = a.getDouble("h"); j.title = a.optString("title", "Surge");
        try {
            Ipp.print(p, j, new Ipp.Pages() {
                Bitmap b;
                @Override public void open(int n, int w, int h) throws Exception {
                    Bitmap s = BitmapFactory.decodeFile(new File(d, n + ".jpg").getAbsolutePath());
                    if (s == null) throw new Exception("這支手機的記憶體不夠，請少印幾頁");
                    b = s.getWidth() == w && s.getHeight() == h ? s : Bitmap.createScaledBitmap(s, w, h, true);
                    if (b != s) s.recycle();
                }
                @Override public void row(int y, int[] px) { b.getPixels(px, 0, b.getWidth(), 0, y, b.getWidth(), 1); }
                @Override public void close() { if (b != null) b.recycle(); b = null; }
                @Override public byte[] jpeg(int n) throws Exception { return Files.readAllBytes(new File(d, n + ".jpg").toPath()); }
            });
        } catch (java.net.ConnectException | java.net.SocketTimeoutException | java.net.NoRouteToHostException e) { throw new Exception("連不上印表機，請確認已開機、和手機在同一個網路"); }
        return "";
    }

    /** 交給 Android 系統列印畫面：紙張、彩色黑白、單雙面先帶好，按列印即可 */
    private void system(File d, int[] order, JSONObject a) throws Exception {
        double w = a.getDouble("w"), h = a.getDouble("h"); String title = a.optString("title", "Surge");
        File pdf = new File(d.getParentFile(), "s" + System.nanoTime() + ".pdf");
        writePdf(pdf, d, order, w, h);
        PrintAttributes.Builder b = new PrintAttributes.Builder().setMediaSize(media(w, h)).setColorMode(a.optBoolean("color") ? PrintAttributes.COLOR_MODE_COLOR : PrintAttributes.COLOR_MODE_MONOCHROME)
                .setDuplexMode(a.optBoolean("two") ? PrintAttributes.DUPLEX_MODE_LONG_EDGE : PrintAttributes.DUPLEX_MODE_NONE).setMinMargins(PrintAttributes.Margins.NO_MARGINS).setResolution(new PrintAttributes.Resolution("r300", "300 dpi", 300, 300));
        CountDownLatch l = new CountDownLatch(1); Exception[] err = {null};
        act.runOnUiThread(() -> {
            try {
                ((PrintManager) act.getSystemService(Context.PRINT_SERVICE)).print(title, new PrintDocumentAdapter() {
                    @Override public void onLayout(PrintAttributes o, PrintAttributes n, CancellationSignal c, LayoutResultCallback cb, Bundle x) {
                        if (c.isCanceled()) { cb.onLayoutCancelled(); return; }
                        cb.onLayoutFinished(new PrintDocumentInfo.Builder(title.replaceFirst("\\.[^.]+$", "") + ".pdf").setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).setPageCount(order.length).build(), !n.equals(o));
                    }
                    @Override public void onWrite(PageRange[] r, ParcelFileDescriptor t, CancellationSignal c, WriteResultCallback cb) {
                        new Thread(() -> {
                            try (InputStream in = new FileInputStream(pdf); OutputStream out = new FileOutputStream(t.getFileDescriptor())) {
                                byte[] k = new byte[65536]; int n;
                                while ((n = in.read(k)) > 0) { if (c.isCanceled()) { act.runOnUiThread(cb::onWriteCancelled); return; } out.write(k, 0, n); }
                                out.flush(); act.runOnUiThread(() -> cb.onWriteFinished(new PageRange[]{PageRange.ALL_PAGES}));
                            } catch (Exception e) { act.runOnUiThread(() -> cb.onWriteFailed(e.getMessage())); }
                        }).start();
                    }
                    @Override public void onFinish() { pdf.delete(); }
                }, b.build());
            } catch (Exception e) { err[0] = e; }
            l.countDown();
        });
        l.await(10, TimeUnit.SECONDS);
        if (err[0] != null) { pdf.delete(); throw err[0]; }
    }

    private static PrintAttributes.MediaSize media(double w, double h) {
        PrintAttributes.MediaSize[] l = {PrintAttributes.MediaSize.ISO_A4, PrintAttributes.MediaSize.ISO_A3, PrintAttributes.MediaSize.ISO_A5, PrintAttributes.MediaSize.JIS_B4, PrintAttributes.MediaSize.JIS_B5, PrintAttributes.MediaSize.NA_LETTER, PrintAttributes.MediaSize.NA_LEGAL, PrintAttributes.MediaSize.NA_INDEX_4X6};
        int mw = (int) Math.round(w / 25.4 * 1000), mh = (int) Math.round(h / 25.4 * 1000);
        for (PrintAttributes.MediaSize m : l) if (Math.abs(m.getWidthMils() - mw) < 60 && Math.abs(m.getHeightMils() - mh) < 60) return m;
        return new PrintAttributes.MediaSize("surge_" + mw + "x" + mh, Math.round(w) + "×" + Math.round(h) + " mm", mw, mh);
    }

    /** 每頁一張圖的 PDF；重複的頁共用同一張圖，份數多也不會變大 */
    private static void writePdf(File out, File d, int[] order, double wMm, double hMm) throws Exception {
        double w = wMm / 25.4 * 72, h = hMm / 25.4 * 72; List<Long> off = new ArrayList<>(); long[] pos = {0};
        Map<Integer, Integer> img = new LinkedHashMap<>(); for (int n : order) if (n > 0 && !img.containsKey(n)) img.put(n, 3 + img.size());
        int pages = 3 + img.size();
        try (OutputStream s = new BufferedOutputStream(new FileOutputStream(out))) {
            put(s, pos, "%PDF-1.4\n");
            off.add(pos[0]); put(s, pos, "1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n");
            StringBuilder k = new StringBuilder(); for (int i = 0; i < order.length; i++) k.append(pages + i * 2).append(" 0 R ");
            off.add(pos[0]); put(s, pos, "2 0 obj\n<</Type/Pages/Count " + order.length + "/Kids[" + k + "]>>\nendobj\n");
            for (Map.Entry<Integer, Integer> e : img.entrySet()) {
                byte[] b = Files.readAllBytes(new File(d, e.getKey() + ".jpg").toPath());
                BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true; BitmapFactory.decodeByteArray(b, 0, b.length, o);
                off.add(pos[0]); put(s, pos, e.getValue() + " 0 obj\n<</Type/XObject/Subtype/Image/Width " + o.outWidth + "/Height " + o.outHeight + "/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length " + b.length + ">>\nstream\n");
                s.write(b); pos[0] += b.length; put(s, pos, "\nendstream\nendobj\n");
            }
            for (int i = 0; i < order.length; i++) {
                int id = pages + i * 2; String c = order[i] > 0 ? String.format(Locale.ROOT, "%.3f 0 0 %.3f 0 0 cm /I Do", w, h) : "";
                off.add(pos[0]); put(s, pos, id + " 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 " + String.format(Locale.ROOT, "%.3f %.3f", w, h) + "]/Contents " + (id + 1) + " 0 R/Resources<<" + (order[i] > 0 ? "/XObject<</I " + img.get(order[i]) + " 0 R>>" : "") + ">>>>\nendobj\n");
                off.add(pos[0]); put(s, pos, (id + 1) + " 0 obj\n<</Length " + c.length() + ">>\nstream\n" + c + "\nendstream\nendobj\n");
            }
            long x = pos[0]; put(s, pos, "xref\n0 " + (off.size() + 1) + "\n0000000000 65535 f \n");
            for (long v : off) put(s, pos, String.format(Locale.ROOT, "%010d 00000 n \n", v));
            put(s, pos, "trailer\n<</Size " + (off.size() + 1) + "/Root 1 0 R>>\nstartxref\n" + x + "\n%%EOF\n");
        }
    }
    private static void put(OutputStream s, long[] p, String t) throws Exception { byte[] b = t.getBytes(StandardCharsets.ISO_8859_1); s.write(b); p[0] += b.length; }
}
