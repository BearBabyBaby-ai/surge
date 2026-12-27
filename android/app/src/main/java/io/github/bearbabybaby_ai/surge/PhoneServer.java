package io.github.bearbabybaby_ai.surge;

import android.content.Context;
import android.net.Uri;
import android.os.Build;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/** 手機端給電腦讀取的小型連線服務（同網路或 USB 轉接）。每個要求都要帶手機畫面上的配對碼。 */
final class PhoneServer {
    static final int PORT = 8686;
    final Context ctx;
    volatile boolean run;
    ServerSocket ss;
    DatagramSocket ds;

    PhoneServer(Context c) { ctx = c; }

    void start() {
        run = true;
        new Thread(this::loop, "surge-http").start();
        new Thread(this::discovery, "surge-udp").start();
    }

    void stop() {
        run = false;
        try { if (ss != null) ss.close(); } catch (Exception ignored) {}
        try { if (ds != null) ds.close(); } catch (Exception ignored) {}
    }

    void discovery() {
        try {
            ds = new DatagramSocket(null);
            ds.setReuseAddress(true);
            ds.bind(new InetSocketAddress(Net.DISCOVERY_PORT));
            byte[] buf = new byte[512];
            while (run) {
                DatagramPacket p = new DatagramPacket(buf, buf.length);
                ds.receive(p);
                String q = new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8);
                if (!q.startsWith("SURGE-DISCOVER")) continue;
                JSONObject o = new JSONObject();
                o.put("device", "phone");
                o.put("name", Build.MANUFACTURER + " " + Build.MODEL);
                o.put("port", PORT);
                byte[] r = o.toString().getBytes(StandardCharsets.UTF_8);
                ds.send(new DatagramPacket(r, r.length, p.getAddress(), p.getPort()));
            }
        } catch (Exception ignored) {}
    }

    void loop() {
        try {
            ss = new ServerSocket();
            ss.setReuseAddress(true);
            ss.bind(new InetSocketAddress(PORT));
            while (run) {
                Socket s = ss.accept();
                new Thread(() -> handle(s), "surge-req").start();
            }
        } catch (Exception ignored) {}
    }

    static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int c;
        while ((c = in.read()) != -1) {
            if (c == '\n') break;
            if (c != '\r') b.write(c);
            if (b.size() > 16384) throw new IOException("line too long");
        }
        if (c == -1 && b.size() == 0) return null;
        return b.toString("UTF-8");
    }

    void handle(Socket s) {
        try (Socket sock = s) {
            sock.setSoTimeout(120000);
            InputStream in = new BufferedInputStream(sock.getInputStream());
            OutputStream out = sock.getOutputStream();
            String line = readLine(in);
            if (line == null) return;
            String[] parts = line.split(" ");
            if (parts.length < 2) return;
            String method = parts[0];
            Uri u = Uri.parse("http://x" + parts[1]);
            Map<String, String> h = new HashMap<>();
            String l;
            while ((l = readLine(in)) != null && !l.isEmpty()) {
                int i = l.indexOf(':');
                if (i > 0) h.put(l.substring(0, i).trim().toLowerCase(), l.substring(i + 1).trim());
            }
            if (method.equals("OPTIONS")) { send(out, 204, "text/plain", new byte[0]); return; }
            String code = h.get("x-surge-code");
            if (code == null) code = u.getQueryParameter("code");
            String want = ServerService.code;
            if (want == null || !want.equals(code)) { send(out, 401, "text/plain", "配對碼不對".getBytes(StandardCharsets.UTF_8)); return; }
            long len = h.containsKey("content-length") ? Long.parseLong(h.get("content-length")) : 0;
            route(method, u, in, len, out);
        } catch (Exception ignored) {}
    }

    void route(String method, Uri u, InputStream in, long len, OutputStream out) throws Exception {
        String p = u.getPath();
        try {
            switch (p) {
                case "/api/info": {
                    JSONObject o = FileOps.space();
                    o.put("device", "phone");
                    o.put("name", Build.MANUFACTURER + " " + Build.MODEL);
                    o.put("root", FileOps.ROOT);
                    json(out, o.toString());
                    return;
                }
                case "/api/list":
                    json(out, FileOps.list(u.getQueryParameter("path"), false).toString());
                    return;
                case "/api/search":
                    json(out, FileOps.search(u.getQueryParameter("path"), u.getQueryParameter("q")).toString());
                    return;
                case "/api/file": {
                    File f = new File(u.getQueryParameter("path"));
                    if (!f.isFile()) { send(out, 404, "text/plain", "找不到檔案".getBytes(StandardCharsets.UTF_8)); return; }
                    String name = Uri.encode(f.getName());
                    String head = "HTTP/1.1 200 OK\r\nContent-Type: " + LocalContent.mime(f.getName()) + "\r\nContent-Length: " + f.length()
                            + "\r\nContent-Disposition: attachment; filename*=UTF-8''" + name
                            + "\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n";
                    out.write(head.getBytes(StandardCharsets.UTF_8));
                    try (InputStream fi = new FileInputStream(f)) { FileOps.pipe(fi, out); }
                    out.flush();
                    return;
                }
                case "/api/thumb": {
                    byte[] b = LocalContent.thumb(u.getQueryParameter("path"), 320);
                    if (b == null) send(out, 404, "text/plain", new byte[0]);
                    else send(out, 200, "image/jpeg", b);
                    return;
                }
                case "/api/upload": {
                    File dir = new File(u.getQueryParameter("dir"));
                    String name = u.getQueryParameter("name");
                    if (!dir.isDirectory() || !FileOps.validName(name)) { send(out, 400, "text/plain", "位置不正確".getBytes(StandardCharsets.UTF_8)); return; }
                    File f = FileOps.unique(dir, name);
                    try (OutputStream fo = new FileOutputStream(f)) {
                        byte[] buf = new byte[256 * 1024];
                        long left = len;
                        while (left > 0) {
                            int r = in.read(buf, 0, (int) Math.min(buf.length, left));
                            if (r < 0) break;
                            fo.write(buf, 0, r);
                            left -= r;
                        }
                    }
                    FileOps.scan(ctx, f.getAbsolutePath());
                    json(out, JSONObject.quote(f.getAbsolutePath()));
                    return;
                }
                case "/api/op": {
                    byte[] b = new byte[(int) Math.min(len, 4 * 1024 * 1024)];
                    int off = 0;
                    while (off < b.length) { int r = in.read(b, off, b.length - off); if (r < 0) break; off += r; }
                    JSONObject a = new JSONObject(new String(b, 0, off, StandardCharsets.UTF_8));
                    String op = a.getString("op");
                    Object r;
                    switch (op) {
                        case "mkdir": r = FileOps.mkdir(ctx, a.getString("dir"), a.getString("name")); break;
                        case "rename": r = FileOps.rename(ctx, a.getString("path"), a.getString("name")); break;
                        case "delete": r = FileOps.delete(ctx, a.getJSONArray("paths")); break;
                        case "copy": FileOps.copy(ctx, a.getJSONArray("paths"), a.getString("dest"), false); r = true; break;
                        case "move": FileOps.copy(ctx, a.getJSONArray("paths"), a.getString("dest"), true); r = true; break;
                        default: throw new Exception("未知的動作");
                    }
                    json(out, r instanceof String ? JSONObject.quote((String) r) : String.valueOf(r));
                    return;
                }
            }
            send(out, 404, "text/plain", "not found".getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            send(out, 500, "text/plain; charset=utf-8", String.valueOf(e.getMessage()).getBytes(StandardCharsets.UTF_8));
        }
    }

    static void json(OutputStream out, String s) throws IOException {
        send(out, 200, "application/json; charset=utf-8", s.getBytes(StandardCharsets.UTF_8));
    }

    static void send(OutputStream out, int st, String type, byte[] body) throws IOException {
        String msg = st == 200 ? "OK" : st == 204 ? "No Content" : st == 401 ? "Unauthorized" : st == 404 ? "Not Found" : "Error";
        String head = "HTTP/1.1 " + st + " " + msg + "\r\nContent-Type: " + type + "\r\nContent-Length: " + body.length
                + "\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: X-Surge-Code, Content-Type\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nConnection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.UTF_8));
        out.write(body);
        out.flush();
    }
}
