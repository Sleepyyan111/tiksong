package app.tiksong.player;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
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

public final class MainActivity extends Activity {
    private static final String HOME = "https://tiksong.lovable.app/";
    private static final int PICK_AUDIO = 10;
    private WebView web;
    private BrowserLogin login;
    private ValueCallback<Uri[]> picker;
    private String devicePage;
    private String onlineTheme;
    private String earlyStyles;
    private boolean cloud;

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
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(25, 26, 29));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageCommitVisible(WebView w, String url) {
                if (cloud && url.startsWith(HOME)) w.evaluateJavascript(earlyStyles, null);
            }
            @Override public void onPageFinished(WebView w, String url) {
                if (cloud && url.startsWith(HOME)) w.evaluateJavascript(
                    earlyStyles + "\n" + onlineTheme, null);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri url = request.getUrl();
                String version = UpdateActivity.releaseVersion(url);
                if (request.hasGesture() && version != null) {
                    startActivity(new Intent(MainActivity.this, UpdateActivity.class).putExtra("version", version));
                    return true;
                }
                if ("app.tiksong.player://downloads".equals(url.toString()) && cloud) {
                    showDownloads(); return true;
                }
                if ("https".equals(url.getScheme()) && "tiksong.lovable.app".equals(url.getHost()) && url.getPort() == -1) {
                    if (!cloud && HOME.equals(url.toString())) { openLibrary(""); return true; }
                    if (cloud && "/~oauth/initiate".equals(url.getPath()) && "google".equals(url.getQueryParameter("provider"))) {
                        signIn(); return true;
                    }
                    cloud = true;
                    return false;
                }
                if ("https".equals(url.getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, url)); }
                    catch (ActivityNotFoundException e) { notice("No browser is available."); }
                }
                return true;
            }
            @Override public void onReceivedHttpError(WebView w, WebResourceRequest request, WebResourceResponse response) {
                if (cloud && request.isForMainFrame() && response.getStatusCode() >= 500) showDownloads();
            }
            @Override public void onReceivedError(WebView w, WebResourceRequest request, WebResourceError error) {
                if (cloud && request.isForMainFrame()) {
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
        ConnectivityManager network = (ConnectivityManager)getSystemService(CONNECTIVITY_SERVICE);
        if (network.getActiveNetwork() == null) showDownloads();
        else openLibrary("");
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
        cloud = true;
        web.loadDataWithBaseURL(HOME, readAsset("login.html").replace("TIKSONG_SESSION_DATA", session),
                "text/html", "UTF-8", HOME + "auth");
    }
    private void showDownloads() {
        cloud = false;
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
        if (cloud) {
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
        web.destroy();
        super.onDestroy();
    }
}
