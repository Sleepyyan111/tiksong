package app.tiksong.player;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

/** Grant the system installer read access to a single verified APK in private cache. */
public final class UpdateFile extends ContentProvider {
    static final String AUTHORITY = "app.tiksong.player.updates";
    static final String MIME = "application/vnd.android.package-archive";
    static File file(Context context, String version) {
        if (!UpdateActivity.isVersion(version)) throw new IllegalArgumentException("Invalid update version");
        return new File(context.getCacheDir(), "TikSong-" + version + ".apk");
    }
    static Uri uri(String version) { return Uri.parse("content://" + AUTHORITY + "/" + version); }
    private File resolve(Uri uri) {
        String version = uri.getLastPathSegment();
        if (!isValid(uri, version)) throw new IllegalArgumentException("Unknown update");
        return file(getContext(), version);
    }
    private boolean isValid(Uri request, String version) {
        return UpdateActivity.isVersion(version) && uri(version).equals(request);
    }
    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { resolve(uri); return MIME; }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException("Read only");
        return ParcelFileDescriptor.open(resolve(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri uri, String[] projection, String sel, String[] args, String order) {
        File apk = resolve(uri);
        String[] columns = projection != null ? projection : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor cursor = new MatrixCursor(columns);
        MatrixCursor.RowBuilder row = cursor.newRow();
        for (String column : columns) {
            if (OpenableColumns.DISPLAY_NAME.equals(column)) row.add(apk.getName());
            else if (OpenableColumns.SIZE.equals(column)) row.add(apk.length());
            else row.add(null);
        }
        return cursor;
    }
    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues values, String s, String[] a) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String s, String[] a) { throw new UnsupportedOperationException(); }
}
