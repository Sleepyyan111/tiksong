package app.tiksong.player;

import android.net.Uri;
import android.os.SystemClock;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.json.JSONObject;

/** One browser login attempt. Only the device loopback interface is bound. */
final class BrowserLogin implements Closeable {
    interface Result { void finish(BrowserLogin attempt, String session); }
    private final String attempt = UUID.randomUUID().toString();
    private final ServerSocket listener;
    private final String host;
    private final byte[] landing;
    private final Result result;
    private volatile boolean closed;

    BrowserLogin(String html, Result result) throws IOException {
        this.result = result;
        landing = html.getBytes(StandardCharsets.UTF_8);
        listener = new ServerSocket(0, 4, InetAddress.getByName("127.0.0.1"));
        listener.setSoTimeout(1000);
        host = "127.0.0.1:" + listener.getLocalPort();
    }
    Uri start() {
        new Thread(this::receive, "TikSong sign-in").start();
        return Uri.parse("https://tiksong.lovable.app/~oauth/initiate").buildUpon()
            .appendQueryParameter("provider", "google").appendQueryParameter("state", attempt)
            .appendQueryParameter("redirect_uri", "http://" + host + "/iframe-oauth/callback?attempt=" + attempt).build();
    }
    @Override public void close() {
        closed = true;
        try { listener.close(); } catch (IOException ignored) {}
    }
    private void receive() {
        long end = SystemClock.elapsedRealtime() + 300_000;
        String session = null;
        try {
            while (!closed && session == null && SystemClock.elapsedRealtime() < end) {
                try (Socket client = listener.accept()) {
                    client.setSoTimeout(2500);
                    session = handle(client);
                } catch (IOException | org.json.JSONException ignored) { /* allow retry until expiry */ }
            }
            if (!closed) result.finish(this, session);
        } finally { close(); }
    }
    private String handle(Socket client) throws IOException, org.json.JSONException {
        BufferedInputStream in = new BufferedInputStream(client.getInputStream());
        ByteArrayOutputStream header = new ByteArrayOutputStream();
        int tail = 0;
        while (tail != 0x0d0a0d0a && header.size() < 16384) {
            int b = in.read();
            if (b == -1) return null;
            header.write(b);
            tail = (tail << 8) | b;
        }
        if (tail != 0x0d0a0d0a) return null;
        String[] lines = header.toString("US-ASCII").split("\r\n");
        String[] request = lines[0].split(" ");
        if (request.length != 3 || !request[1].startsWith("/")) return null;
        java.util.Map<String,String> headers = new java.util.HashMap<>();
        for (int i = 1; i < lines.length; i++) {
            int sep = lines[i].indexOf(':');
            if (sep > 0) headers.put(lines[i].substring(0, sep).toLowerCase(java.util.Locale.ROOT), lines[i].substring(sep+1).trim());
        }
        Uri url = Uri.parse("http://" + host + request[1]);
        if (!host.equals(headers.get("host")) || !attempt.equals(url.getQueryParameter("attempt"))) {
            reply(client, "404 Not Found", new byte[0]); return null;
        }
        if ("GET".equals(request[0]) && "/iframe-oauth/callback".equals(url.getPath())) {
            reply(client, "200 OK", landing); return null;
        }
        if (!"POST".equals(request[0]) || !"/complete".equals(url.getPath()) || !("http://" + host).equals(headers.get("origin"))
                || !"application/json".equals(headers.get("content-type"))) {
            reply(client, "403 Forbidden", new byte[0]); return null;
        }
        int size;
        try { size = Integer.parseInt(headers.get("content-length")); } catch (NumberFormatException e) { return null; }
        if (size <= 0 || size > 32768) return null;
        byte[] body = new byte[size];
        new DataInputStream(in).readFully(body);
        JSONObject data = new JSONObject(new String(body, StandardCharsets.UTF_8));
        if (!(data.opt("access_token") instanceof String) || data.getString("access_token").isEmpty()
                || !(data.opt("refresh_token") instanceof String) || data.getString("refresh_token").isEmpty()) return null;
        reply(client, "200 OK", new byte[0]);
        return new JSONObject().put("access_token",data.getString("access_token")).put("refresh_token",data.getString("refresh_token")).toString();
    }
    private static void reply(Socket client, String status, byte[] body) throws IOException {
        OutputStream out = client.getOutputStream();
        String head = "HTTP/1.1 " + status + "\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\n"
            + "Referrer-Policy: no-referrer\r\nX-Frame-Options: DENY\r\nContent-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'\r\n"
            + "Connection: close\r\nContent-Length: " + body.length + "\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.US_ASCII)); out.write(body); out.flush();
    }
}
