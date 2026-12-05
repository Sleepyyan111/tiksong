package app.tiksong.player;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.util.Arrays;
import java.util.List;
import javax.net.ssl.HttpsURLConnection;

public final class UpdateActivity extends Activity {
    private static final String RELEASES = "https://github.com/Sleepyyan111/tiksong/releases/download/v";
    private static final int SETTINGS = 1, INSTALL = 2;
    private String version;
    private TextView status;
    private ProgressBar progress;
    private Button action;
    private volatile boolean closed;

    static boolean isVersion(String version) {
        return version != null && version.matches("(0|[1-9][0-9]{0,7})(\\.(0|[1-9][0-9]{0,7})){2}");
    }
    static String releaseVersion(Uri url) {
        List<String> path = url.getPathSegments();
        if (path.size() != 6 || !path.get(4).startsWith("v")) return null;
        String version = path.get(4).substring(1);
        return isVersion(version) && (RELEASES + version + "/TikSong.apk").equals(url.toString()) ? version : null;
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        version = getIntent().getStringExtra("version");
        if (!isVersion(version)) { finish(); return; }
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        int inset = (int)(24 * getResources().getDisplayMetrics().density);
        layout.setPadding(inset, inset, inset, inset);
        setContentView(layout);
        TextView title = new TextView(this);
        title.setText("TikSong " + version);
        title.setTextSize(24);
        layout.addView(title);
        status = new TextView(this);
        status.setGravity(Gravity.CENTER);
        status.setPadding(0, inset, 0, inset);
        layout.addView(status);
        progress = new ProgressBar(this);
        layout.addView(progress);
        action = new Button(this);
        action.setAllCaps(false);
        layout.addView(action);
        Button cancel = new Button(this, null, android.R.attr.borderlessButtonStyle);
        cancel.setText("Back to library");
        cancel.setAllCaps(false);
        cancel.setOnClickListener(v -> finish());
        layout.addView(cancel);
        prepare();
    }
    private void offer(String message, String label, Runnable next) {
        progress.setVisibility(View.GONE);
        status.setText(message);
        action.setVisibility(View.VISIBLE);
        action.setText(label);
        action.setOnClickListener(v -> next.run());
    }
    private void prepare() {
        action.setVisibility(View.GONE);
        progress.setVisibility(View.VISIBLE);
        status.setText("Preparing update from GitHub…");
        new Thread(() -> {
            File temp = null;
            try {
                File apk = UpdateFile.file(this, version);
                if (!verified(apk)) {
                    temp = File.createTempFile("update-", ".apk", getCacheDir());
                    download(temp);
                    if (!verified(temp)) throw new IOException("Package identity, signature or version mismatch");
                    if (closed) return;
                    if (!temp.renameTo(apk)) throw new IOException("Unable to save package");
                }
                runOnUiThread(() -> { if (!closed) ready(); });
            } catch (Exception e) {
                runOnUiThread(() -> { if (!closed) offer("Couldn’t download or verify this update.", "Try again", this::prepare); });
            } finally { if (temp != null) temp.delete(); }
        }, "TikSong update").start();
    }
    private boolean verified(File apk) throws PackageManager.NameNotFoundException {
        if (!apk.isFile()) return false;
        PackageManager pm = getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo next = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        PackageInfo current = pm.getPackageInfo(getPackageName(), flags);
        if (next == null || !getPackageName().equals(next.packageName) || !version.equals(next.versionName)) return false;
        Signature[] expected, received;
        if (Build.VERSION.SDK_INT >= 28) {
            if (next.getLongVersionCode() <= current.getLongVersionCode() || next.signingInfo == null) return false;
            expected = current.signingInfo.getApkContentsSigners();
            received = next.signingInfo.getApkContentsSigners();
        } else {
            if (next.versionCode <= current.versionCode) return false;
            expected = current.signatures;
            received = next.signatures;
        }
        return expected != null && expected.length > 0 && Arrays.equals(expected, received);
    }
    private void download(File file) throws IOException {
        URL url = new URL(RELEASES + version + "/TikSong.apk");
        for (int redirect = 0; redirect < 5; redirect++) {
            String host = url.getHost();
            if (!"https".equals(url.getProtocol()) || !("github.com".equals(host) || "release-assets.githubusercontent.com".equals(host)
                    || "objects.githubusercontent.com".equals(host))) throw new IOException("Unexpected asset host");
            HttpsURLConnection http = (HttpsURLConnection)url.openConnection();
            try {
                http.setInstanceFollowRedirects(false);
                http.setConnectTimeout(12000);
                http.setReadTimeout(20000);
                int code = http.getResponseCode();
                if (code >= 300 && code < 400 && http.getHeaderField("Location") != null) {
                    url = new URL(url, http.getHeaderField("Location")); continue;
                }
                if (code != 200) throw new IOException("Download unavailable");
                try (InputStream in = http.getInputStream(); FileOutputStream out = new FileOutputStream(file)) {
                    byte[] buffer = new byte[32768];
                    long total = 0;
                    for (int count; (count = in.read(buffer)) != -1;) {
                        total += count;
                        if (closed || total > 64L * 1024 * 1024) throw new IOException("Stopped download");
                        out.write(buffer, 0, count);
                    }
                }
                return;
            } finally { http.disconnect(); }
        }
        throw new IOException("Too many redirects");
    }
    private void ready() {
        offer("The update is signed by the same key as your installed app.", "Continue to install", () -> {
            try {
                if (!getPackageManager().canRequestPackageInstalls()) {
                    startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + getPackageName())), SETTINGS);
                } else install();
            } catch (ActivityNotFoundException e) { status.setText("The system installer is unavailable."); }
        });
    }
    private void install() {
        Intent intent = new Intent(Intent.ACTION_INSTALL_PACKAGE, UpdateFile.uri(version))
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).putExtra(Intent.EXTRA_RETURN_RESULT, true);
        try { startActivityForResult(intent, INSTALL); }
        catch (ActivityNotFoundException e) { status.setText("The system installer is unavailable."); }
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == SETTINGS && getPackageManager().canRequestPackageInstalls()) install();
        else if (request == INSTALL && result == RESULT_OK) finish();
    }
    @Override protected void onDestroy() { closed = true; super.onDestroy(); }
}
