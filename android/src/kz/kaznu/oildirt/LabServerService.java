package kz.kaznu.oildirt;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.res.AssetManager;
import android.os.IBinder;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Статический HTTP-сервер на 127.0.0.1:PORT, отдаёт файлы из assets/www.
 * http://127.0.0.1 — «безопасный контекст» для Chromium, поэтому WebXR работает без сертификатов.
 * Foreground-сервис, чтобы система не выгрузила его, пока пользователь в VR.
 */
public class LabServerService extends Service {
    static final int PORT = 8848;
    static volatile boolean ready = false;
    static volatile String error = "";

    private static final Map<String, String> MIME = new HashMap<>();
    static {
        MIME.put("html", "text/html; charset=utf-8");
        MIME.put("js", "text/javascript; charset=utf-8");
        MIME.put("mjs", "text/javascript; charset=utf-8");
        MIME.put("css", "text/css; charset=utf-8");
        MIME.put("json", "application/json");
        MIME.put("wasm", "application/wasm");
        MIME.put("png", "image/png");
        MIME.put("jpg", "image/jpeg");
        MIME.put("jpeg", "image/jpeg");
        MIME.put("svg", "image/svg+xml");
        MIME.put("ico", "image/x-icon");
        MIME.put("woff", "font/woff");
        MIME.put("woff2", "font/woff2");
        MIME.put("glb", "model/gltf-binary");
        MIME.put("mp3", "audio/mpeg");
        MIME.put("wav", "audio/wav");
    }

    private ServerSocket server;
    private final ExecutorService pool = Executors.newFixedThreadPool(6);

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("lab", "VR-лаборатория", NotificationManager.IMPORTANCE_MIN));
        Notification n = new Notification.Builder(this, "lab")
                .setContentTitle("VR-лаборатория")
                .setContentText("Локальный сервер работает")
                .setSmallIcon(android.R.drawable.ic_media_play)
                .build();
        startForeground(1, n);
        if (server == null) startServer();
        return START_STICKY;
    }

    private void startServer() {
        try {
            server = new ServerSocket(PORT, 50, InetAddress.getByName("127.0.0.1"));
            server.setReuseAddress(true);
        } catch (Exception e) {
            error = e.toString();
            return;
        }
        ready = true;
        Thread t = new Thread(() -> {
            while (!server.isClosed()) {
                try {
                    Socket s = server.accept();
                    pool.execute(() -> handle(s));
                } catch (Exception ignored) { }
            }
        }, "lab-http");
        t.setDaemon(true);
        t.start();
    }

    private void handle(Socket s) {
        try (Socket sock = s) {
            sock.setSoTimeout(15000);
            BufferedReader in = new BufferedReader(new InputStreamReader(sock.getInputStream(), StandardCharsets.ISO_8859_1));
            String line = in.readLine();
            if (line == null) return;
            String[] parts = line.split(" ");
            String h;
            while ((h = in.readLine()) != null && !h.isEmpty()) { /* заголовки не нужны */ }
            OutputStream out = sock.getOutputStream();
            if (parts.length < 2 || !(parts[0].equals("GET") || parts[0].equals("HEAD"))) {
                send(out, "405 Method Not Allowed", "text/plain", "405".getBytes(), true);
                return;
            }
            String path = parts[1];
            int q = path.indexOf('?');
            if (q >= 0) path = path.substring(0, q);
            int hash = path.indexOf('#');
            if (hash >= 0) path = path.substring(0, hash);
            path = URLDecoder.decode(path, "UTF-8");
            if (path.endsWith("/")) path += "index.html";
            if (path.contains("..")) {
                send(out, "403 Forbidden", "text/plain", "403".getBytes(), true);
                return;
            }
            byte[] body;
            try {
                body = readAsset(getAssets(), "www" + path);
            } catch (FileNotFoundException e) {
                send(out, "404 Not Found", "text/plain", ("404 " + path).getBytes(StandardCharsets.UTF_8), true);
                return;
            }
            String ext = path.substring(path.lastIndexOf('.') + 1).toLowerCase();
            String type = MIME.containsKey(ext) ? MIME.get(ext) : "application/octet-stream";
            send(out, "200 OK", type, body, !parts[0].equals("HEAD"));
        } catch (Exception ignored) { }
    }

    private static byte[] readAsset(AssetManager am, String name) throws Exception {
        try (InputStream is = am.open(name)) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            int r;
            while ((r = is.read(buf)) > 0) bo.write(buf, 0, r);
            return bo.toByteArray();
        }
    }

    private static void send(OutputStream out, String status, String type, byte[] body, boolean withBody) throws Exception {
        String head = "HTTP/1.1 " + status + "\r\n"
                + "Content-Type: " + type + "\r\n"
                + "Content-Length: " + body.length + "\r\n"
                + "Cache-Control: no-cache\r\n"
                + "Cross-Origin-Opener-Policy: same-origin\r\n"
                + "Connection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.ISO_8859_1));
        if (withBody) out.write(body);
        out.flush();
    }

    @Override
    public void onDestroy() {
        ready = false;
        try { if (server != null) server.close(); } catch (Exception ignored) { }
        pool.shutdownNow();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
