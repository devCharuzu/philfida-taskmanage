package ph.gov.philfida.taskflow;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import com.getcapacitor.JSObject;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.UUID;

/** Android owns the transfer. Only the download ID survives in app preferences. */
final class UpdateDownload {
    private final DownloadManager manager;
    private final SharedPreferences jobs;
    private final String key;
    private final Uri source;
    private final long size;
    private final String sha256;

    UpdateDownload(Context context, String host, int code, long size, String sha256) {
        if (code < 1 || size < 1 || sha256 == null || !sha256.matches("[0-9a-f]{64}")) {
            throw new IllegalArgumentException("Invalid release");
        }
        this.size = size;
        this.sha256 = sha256;
        key = "build-" + code;
        source = new Uri.Builder().scheme("https").authority(host).path("/android/download")
            .appendQueryParameter("version", String.valueOf(code)).build();
        manager = context.getSystemService(DownloadManager.class);
        jobs = context.getSharedPreferences("taskflow-updates", Context.MODE_PRIVATE);
    }

    // Called on the plugin worker. Reopening Settings or double tapping must
    // reattach to the original job, including after the process was restarted.
    JSObject check(boolean start) throws Exception {
        synchronized (UpdateDownload.class) { return checkLocked(start); }
    }

    Intent installer() throws Exception {
        synchronized (UpdateDownload.class) {
            if (!"complete".equals(checkLocked(false).getString("state"))) throw new IOException("Unverified APK");
            Uri uri = manager.getUriForDownloadedFile(jobs.getLong(key,-1));
            if (uri == null || !"content".equals(uri.getScheme())) throw new IOException("Missing APK");
            return new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        }
    }

    private JSObject checkLocked(boolean start) throws Exception {
        long id = jobs.getLong(key, -1);
        if (id != -1) {
            JSObject state = inspect(id);
            if (!start || !"failed".equals(state.getString("state"))) return state;
        }
        if (!start) return result("idle", 0);
        String filename = "TaskFlow-" + key + "-" + UUID.randomUUID().toString().substring(0, 8) + ".apk";
        DownloadManager.Request request = new DownloadManager.Request(source)
            .setTitle(filename)
            .setMimeType("application/vnd.android.package-archive")
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        // On older Android versions use the system-managed Downloads collection
        // instead of asking for broad storage access.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename);
        }
        long next = manager.enqueue(request);
        if (!jobs.edit().putLong(key, next).commit()) {
            manager.remove(next);
            throw new IOException("Could not track download");
        }
        return result("running", 0);
    }

    private JSObject inspect(long id) throws Exception {
        try (Cursor row = manager.query(new DownloadManager.Query().setFilterById(id))) {
            if (row == null) throw new IOException("Cannot check Downloads");
            if (!row.moveToFirst()) return result("failed", 0);
            int status = row.getInt(row.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            long saved = row.getLong(row.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            if (status == DownloadManager.STATUS_FAILED) return result("failed", 0);
            if (status != DownloadManager.STATUS_SUCCESSFUL) {
                return result(status == DownloadManager.STATUS_PAUSED ? "waiting" : "running", saved);
            }
        }
        try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(manager.openDownloadedFile(id))) {
            if (matches(in, size, sha256)) return result("complete", size);
        } catch (java.io.FileNotFoundException missing) {
            return result("failed", 0);
        }
        // A successful HTTP response alone does not guarantee a complete APK.
        manager.remove(id);
        return result("failed", 0);
    }

    static boolean matches(InputStream in, long expected, String hash) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[65536];
        long count = 0;
        for (int n; (n = in.read(buffer)) != -1;) {
            count += n;
            if (count > expected) return false;
            digest.update(buffer, 0, n);
        }
        if (count != expected) return false;
        StringBuilder hex = new StringBuilder();
        for (byte b : digest.digest()) hex.append(String.format("%02x", b & 255));
        return hash.contentEquals(hex);
    }

    private static JSObject result(String state, long bytes) {
        JSObject value = new JSObject();
        value.put("state", state);
        value.put("bytes", bytes);
        return value;
    }
}
