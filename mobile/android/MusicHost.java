package app.tiksong.player;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.MutableContextWrapper;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.util.Base64;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.*;
import org.json.JSONObject;
import org.json.JSONException;

/** Keeps the existing player and its buffered tracks across activity recreation. All calls use the main thread. */
final class MusicHost {
    static MusicHost current;
    final Context app;
    final MutableContextWrapper context;
    final WebView web;
    MusicService service;
    boolean attached, requested, cloud;
    String mode = "ended", title = "", artist = "";
    long position, duration;
    Bitmap cover;
    private WebMessagePort port;

    static MusicHost attach(Activity activity) {
        if (current == null) current = new MusicHost(activity);
        if (current.web.getParent() instanceof ViewGroup) ((ViewGroup)current.web.getParent()).removeView(current.web);
        current.context.setBaseContext(activity);
        current.attached = true;
        return current;
    }
    private MusicHost(Activity activity) {
        app = activity.getApplicationContext();
        context = new MutableContextWrapper(activity);
        web = new WebView(context);
    }
    void connect() {
        if (port != null) port.close();
        WebMessagePort[] pair = web.createWebMessageChannel();
        port = pair[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort sender, WebMessage message) {
                if (port != sender) return;
                String data = message.getData();
                if (data == null || data.length() > 170000) return;
                try { update(new JSONObject(data)); } catch (JSONException ignored) {}
            }
        });
        web.postWebMessage(new WebMessage("tiksong-media-session", new WebMessagePort[]{pair[1]}), Uri.parse("https://tiksong.lovable.app"));
    }
    void leavingDocument() {
        if (port != null) { port.close(); port = null; }
        mode = "ended"; cover = null; title = ""; artist = "";
        if (service != null) service.refresh(true);
    }
    private void update(JSONObject data) throws JSONException {
        String next = data.getString("mode");
        if (!next.matches("starting|playing|paused|suspended|interrupted|ended")) return;
        String t = data.optString("title"), a = data.optString("artist");
        boolean changed = !next.equals(mode) || !t.equals(title) || !a.equals(artist) || data.has("cover");
        mode = next; title = t; artist = a;
        duration = Math.max(0, (long)(data.optDouble("duration", 0) * 1000));
        position = Math.max(0, (long)(data.optDouble("time", 0) * 1000));
        if (data.has("cover")) cover = thumbnail(data.optString("cover"));
        if (service != null) service.refresh(changed);
        else if (("playing".equals(mode) || "starting".equals(mode)) && !requested) {
            requested = true;
            try { app.startForegroundService(new Intent(app, MusicService.class)); }
            catch (RuntimeException e) { requested = false; Log.w("TikSong", "Could not start playback service", e); }
        }
    }
    private static Bitmap thumbnail(String url) {
        if (!url.startsWith("data:image/png;base64,") || url.length() > 160000) return null;
        try {
            byte[] data = Base64.decode(url.substring(url.indexOf(',') + 1), Base64.DEFAULT);
            BitmapFactory.Options size = new BitmapFactory.Options();
            size.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(data, 0, data.length, size);
            if (size.outWidth <= 0 || size.outWidth > 256 || size.outHeight <= 0 || size.outHeight > 256) return null;
            return BitmapFactory.decodeByteArray(data, 0, data.length);
        } catch (IllegalArgumentException e) { return null; }
    }
    void command(String action) {
        if (port != null) port.postMessage(new WebMessage(action));
    }
    void detach(Activity owner) {
        if (context.getBaseContext() != owner) return;
        attached = false;
        if (web.getParent() instanceof ViewGroup) ((ViewGroup)web.getParent()).removeView(web);
        web.setWebChromeClient(null);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest request) { return request.isForMainFrame(); }
        });
        context.setBaseContext(app);
        disposeIfIdle();
    }
    void disposeIfIdle() {
        if (attached || requested || service != null || current != this) return;
        if (port != null) { port.close(); port = null; }
        current = null;
        web.destroy();
    }
}
