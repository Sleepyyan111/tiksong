package app.tiksong.player;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.ClipData;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.net.ConnectivityManager;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;

public final class MainActivity extends Activity {
    private static final String HOME = "https://tiksong.lovable.app/";
    private static final int PICK_AUDIO = 10;
    private WebView web;
    private BrowserLogin login;
    private ValueCallback<Uri[]> picker;
    private String devicePage;
    private String onlineTheme;
    private String earlyStyles;
    private MusicHost music;
    private static final Pattern TIKTOK = Pattern.compile(
        "https?://(?:(?:www\\.|m\\.)?tiktok\\.com/@[\\w.-]+/(?:video|photo)/[0-9]+|(?:vm|vt)\\.tiktok\\.com/[\\w-]+/?|(?:www\\.)?tiktok\\.com/t/[\\w-]+/?|m\\.tiktok\\.com/v/[0-9]+)", Pattern.CASE_INSENSITIVE);

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(25, 26, 29));
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        boolean continuing = MusicHost.current != null;
        music = MusicHost.attach(this);
        web = music.web;
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        web.setBackgroundColor(Color.rgb(25, 26, 29));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView w, String url, android.graphics.Bitmap icon) { music.leavingDocument(); }
            @Override public void onPageCommitVisible(WebView w, String url) {
                if (music.cloud && url.startsWith(HOME)) w.evaluateJavascript(earlyStyles, null);
            }
            @Override public void onPageFinished(WebView w, String url) {
                if (music.cloud && url.startsWith(HOME)) w.evaluateJavascript(
                    earlyStyles + "\n" + onlineTheme, ignored -> { if (!isDestroyed()) { music.connect(); deliverShares(); } });
                else if (!music.cloud) { music.connect(); deliverShares(); }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri url = request.getUrl();
                if ("app.tiksong.player".equals(url.getScheme()) && "share-finished".equals(url.getHost())) {
                    String link = url.getQueryParameter("url");
                    if (link != null && w.getUrl() != null && w.getUrl().startsWith(HOME))
                        getSharedPreferences("shared-links", MODE_PRIVATE).edit().remove(link).apply();
                    return true;
                }
                String version = UpdateActivity.releaseVersion(url);
                if (request.hasGesture() && version != null) {
                    startActivity(new Intent(MainActivity.this, UpdateActivity.class).putExtra("version", version));
                    return true;
                }
                if ("app.tiksong.player://downloads".equals(url.toString()) && music.cloud) {
                    showDownloads(); return true;
                }
                if ("https".equals(url.getScheme()) && "tiksong.lovable.app".equals(url.getHost()) && url.getPort() == -1) {
                    if (!music.cloud && HOME.equals(url.toString())) { openLibrary(""); return true; }
                    if (music.cloud && "/~oauth/initiate".equals(url.getPath()) && "google".equals(url.getQueryParameter("provider"))) {
                        signIn(); return true;
                    }
                    music.cloud = true;
                    return false;
                }
                if ("https".equals(url.getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, url)); }
                    catch (ActivityNotFoundException e) { notice("No browser is available."); }
                }
                return true;
            }
            @Override public void onReceivedHttpError(WebView w, WebResourceRequest request, WebResourceResponse response) {
                if (music.cloud && request.isForMainFrame() && response.getStatusCode() >= 500) showDownloads();
            }
            @Override public void onReceivedError(WebView w, WebResourceRequest request, WebResourceError error) {
                if (music.cloud && request.isForMainFrame()) {
                    showDownloads();
                    notice("Online library unavailable. Your downloads are ready.");
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = callback;
                Intent intent = params.createIntent();
                try { startActivityForResult(intent, PICK_AUDIO); }
                catch (ActivityNotFoundException e) { callback.onReceiveValue(null); picker = null; notice("No audio file picker is available."); }
                return true;
            }
        });
        root.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
        devicePage = readAsset("device.html");
        onlineTheme = readAsset("online-theme.js");
        earlyStyles = readAsset("early-styles.js");
        if (state == null && (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) receiveShare(getIntent());
        if (continuing) { deliverShares(); return; }
        ConnectivityManager network = (ConnectivityManager)getSystemService(CONNECTIVITY_SERVICE);
        if (network.getActiveNetwork() == null) showDownloads();
        else openLibrary("");
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (receiveShare(intent)) deliverShares();
    }

    private boolean receiveShare(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction()) || !"text/plain".equals(intent.getType())) return false;
        // Consume the launch intent once, even if Android restores the activity later.
        setIntent(new Intent(this, MainActivity.class));
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        ClipData clips = intent.getClipData();
        ArrayList<CharSequence> candidates = new ArrayList<>();
        if (text != null) candidates.add(text);
        if (clips != null) for (int i = 0; i < Math.min(clips.getItemCount(), 8); i++) {
            ClipData.Item item = clips.getItemAt(i);
            if (item.getText() != null) candidates.add(item.getText());
            if (item.getUri() != null) candidates.add(item.getUri().toString());
        }
        for (CharSequence candidate : candidates) {
            Matcher match = TIKTOK.matcher(candidate.subSequence(0, Math.min(16384, candidate.length())));
            if (!match.find()) continue;
            SharedPreferences inbox = getSharedPreferences("shared-links", MODE_PRIVATE);
            Uri uri = Uri.parse(match.group());
            String url = "https://" + uri.getHost().toLowerCase(java.util.Locale.ROOT) + uri.getEncodedPath().replaceFirst("/$", "");
            if (!inbox.contains(url)) inbox.edit().putString(url, System.currentTimeMillis() + "-" + UUID.randomUUID()).apply();
            return true;
        }
        notice("Share a TikTok video or photo link to import its sound.");
        return false;
    }

    private void deliverShares() {
        SharedPreferences inbox = getSharedPreferences("shared-links", MODE_PRIVATE);
        ArrayList<String> links = new ArrayList<>(inbox.getAll().keySet());
        if (links.isEmpty() || isDestroyed()) return;
        Collections.sort(links, (a, b) -> inbox.getString(a, "").compareTo(inbox.getString(b, "")));
        String script = "location.origin === 'https://tiksong.lovable.app' && " +
            "(window.tikSongFinishShare = url => location.assign('app.tiksong.player://share-finished?url='+encodeURIComponent(url)), " +
            "window.tikSongReceiveShares?.(" + new JSONArray(links) + "))";
        web.evaluateJavascript(script, null);
    }

    private void signIn() {
        if (login != null) login.close();
        try {
            login = new BrowserLogin(readAsset("auth-return.html"), (attempt, session) -> runOnUiThread(() -> {
                if (login != attempt || isDestroyed()) return;
                login = null;
                if (session == null) { notice("Sign-in expired. Try again."); return; }
                String data = android.util.Base64.encodeToString(session.getBytes(StandardCharsets.UTF_8), android.util.Base64.NO_WRAP);
                openLibrary(data);
            }));
            Intent browser = new Intent(Intent.ACTION_VIEW, login.start());
            Bundle tab = new Bundle();
            tab.putBinder("android.support.customtabs.extra.SESSION", null);
            browser.putExtras(tab);
            startActivity(browser);
        } catch (IOException | ActivityNotFoundException e) {
            if (login != null) login.close();
            login = null;
            notice("Couldn't open Google sign-in. Please try again.");
        }
    }

    private String readAsset(String name) {
        try (InputStream input = getAssets().open(name); ByteArrayOutputStream data = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[16384];
            for (int count; (count = input.read(buffer)) != -1;) data.write(buffer, 0, count);
            return new String(data.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException e) { throw new IllegalStateException("Bundled player is missing", e); }
    }

    private void notice(String message) { Toast.makeText(this, message, Toast.LENGTH_LONG).show(); }
    private void openLibrary(String session) {
        music.cloud = true;
        web.loadDataWithBaseURL(HOME, readAsset("login.html").replace("TIKSONG_SESSION_DATA", session),
                "text/html", "UTF-8", HOME + "auth");
    }
    private void showDownloads() {
        music.cloud = false;
        web.stopLoading();
        // The bundled player and the first-party library share the same persistent download store.
        web.loadDataWithBaseURL(HOME, devicePage, "text/html", "UTF-8", HOME + "device");
    }
    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != PICK_AUDIO || picker == null) return;
        Uri[] files = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                files = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < files.length; i++) files[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) files = new Uri[]{data.getData()};
        }
        picker.onReceiveValue(files);
        picker = null;
    }
    @Override public void onBackPressed() { handleBack(); }
    private void handleBack() {
        if (music.cloud) {
            if (web.canGoBack()) web.goBack(); else moveTaskToBack(true);
            return;
        }
        web.evaluateJavascript("dispatchEvent(new Event('tiksong-back',{cancelable:true}))", result -> {
            if (!"false".equals(result)) moveTaskToBack(true);
        });
    }
    @Override protected void onDestroy() {
        if (login != null) login.close();
        if (picker != null) picker.onReceiveValue(null);
        music.detach(this);
        super.onDestroy();
    }
}
