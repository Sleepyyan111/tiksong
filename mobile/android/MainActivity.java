package app.tiksong.player;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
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
    private Button libraryButton;
    private ValueCallback<Uri[]> picker;
    private String devicePage;
    private String onlineTheme;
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
        libraryButton = new Button(this, null, android.R.attr.borderlessButtonStyle);
        libraryButton.setAllCaps(false);
        libraryButton.setText("‹   Device downloads");
        libraryButton.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        libraryButton.setTextColor(Color.WHITE);
        libraryButton.setOnClickListener(v -> showDownloads());
        root.addView(libraryButton, -1, Math.round(48 * getResources().getDisplayMetrics().density));
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(25, 26, 29));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView w, String url) {
                if (cloud && url.startsWith(HOME)) w.evaluateJavascript(onlineTheme, null);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri url = request.getUrl();
                String version = UpdateActivity.releaseVersion(url);
                if (!cloud && request.hasGesture() && version != null) {
                    startActivity(new Intent(MainActivity.this, UpdateActivity.class).putExtra("version", version));
                    return true;
                }
                if ("https".equals(url.getScheme()) && "tiksong.lovable.app".equals(url.getHost())) {
                    if (!cloud) { cloud = true; libraryButton.setVisibility(View.VISIBLE); }
                    return false;
                }
                if ("https".equals(url.getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, url)); }
                    catch (ActivityNotFoundException e) { notice("No browser is available."); }
                }
                return true;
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
                Intent intent = cloud ? params.createIntent() : new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("audio/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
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
        showDownloads();
    }

    private String readAsset(String name) {
        try (InputStream input = getAssets().open(name); ByteArrayOutputStream data = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[16384];
            for (int count; (count = input.read(buffer)) != -1;) data.write(buffer, 0, count);
            return new String(data.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException e) { throw new IllegalStateException("Bundled player is missing", e); }
    }

    private void notice(String message) { Toast.makeText(this, message, Toast.LENGTH_LONG).show(); }
    private void showDownloads() {
        cloud = false;
        libraryButton.setVisibility(View.GONE);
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
        if (cloud) { showDownloads(); return; }
        web.evaluateJavascript("dispatchEvent(new Event('tiksong-back',{cancelable:true}))", result -> {
            if (!"false".equals(result)) moveTaskToBack(true);
        });
    }
    @Override protected void onDestroy() {
        if (picker != null) picker.onReceiveValue(null);
        web.destroy();
        super.onDestroy();
    }
}
