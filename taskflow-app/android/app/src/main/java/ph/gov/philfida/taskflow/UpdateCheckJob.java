package ph.gov.philfida.taskflow;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.net.URL;
import java.util.UUID;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

// Public version checks never need a staff account, FCM token or document data.
public final class UpdateCheckJob extends JobService {
    private static final int JOB = 18291;
    private static final String ACTION = "ph.gov.philfida.taskflow.REVIEW_UPDATE";
    private static final String CHANNEL = "app-updates";
    private volatile Thread worker;

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("taskflow-updates", Context.MODE_PRIVATE);
    }

    static void schedule(Context context) {
        if (!"ph.gov.philfida.taskflow".equals(context.getPackageName())) return;
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (scheduler.getPendingJob(JOB) == null) {
            scheduler.schedule(new JobInfo.Builder(JOB, new ComponentName(context, UpdateCheckJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true)
                .setPeriodic(60 * 60 * 1000L).build());
        }
    }

    @Override public boolean onStartJob(JobParameters params) {
        worker = new Thread(() -> {
            try {
                JSONObject data = latest(this);
                if (worker == Thread.currentThread()) {
                    announce(this, data == null ? 0 : data.getInt("version_code"));
                }
            } catch (Exception ignored) {
                // The next resume or scheduled check retries without interrupting work.
            } finally {
                if (worker == Thread.currentThread()) jobFinished(params, false);
            }
        }, "TaskFlow-update-check");
        worker.start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        Thread previous = worker;
        worker = null;
        if (previous != null) previous.interrupt();
        return false;
    }

    static JSONObject latest(Context context) throws Exception {
        URL endpoint = new URL("https", context.getString(R.string.update_host), "/api/android-release");
        HttpsURLConnection conn = (HttpsURLConnection) endpoint.openConnection();
        try {
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(15000);
            conn.setUseCaches(false);
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            try (java.io.OutputStream out = conn.getOutputStream()) {
                out.write(new byte[]{'{','}'});
            }
            if (conn.getResponseCode() != 200) throw new java.io.IOException("Release unavailable");
            ByteArrayOutputStream data = new ByteArrayOutputStream();
            try (InputStream in = conn.getInputStream()) {
                byte[] buffer = new byte[2048];
                for (int count; (count = in.read(buffer)) != -1;) {
                    if (data.size() + count > 16384) throw new java.io.IOException("Invalid metadata");
                    data.write(buffer,0,count);
                }
            }
            return new JSONObject(data.toString("UTF-8")).optJSONObject("release");
        } finally { conn.disconnect(); }
    }

    // Signing out must clear staff alerts without discarding a pending app update.
    static void clearStaffNotices(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (android.service.notification.StatusBarNotification item : manager.getActiveNotifications()) {
            if (item.getId() != JOB || item.getTag() != null) manager.cancel(item.getTag(), item.getId());
        }
    }

    static synchronized boolean announce(Context context, int code) throws Exception {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        SharedPreferences storage = prefs(context);
        int installed = context.getPackageManager().getPackageInfo(context.getPackageName(),0).versionCode;
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(new NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_HIGH));
        }
        if (code <= installed) {
            manager.cancel(JOB);
            storage.edit().remove("notified").remove("action").apply();
            return false;
        }
        if (!manager.areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT >= 26 &&
            manager.getNotificationChannel(CHANNEL).getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
        if (storage.getInt("notified",0) == code) return true;
        String nonce = UUID.randomUUID().toString();
        Intent review = new Intent(context,MainActivity.class).setAction(ACTION)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Intent start = new Intent(review).putExtra("updateAction",nonce);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        manager.notify(JOB,new NotificationCompat.Builder(context,CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("TaskFlow update available")
            .setContentText("Tap to review, or choose Update to download now.")
            .setAutoCancel(true).setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(PendingIntent.getActivity(context,JOB,review,flags))
            .addAction(R.drawable.ic_notification,"Update",PendingIntent.getActivity(context,JOB+1,start,flags))
            .build());
        storage.edit().putInt("notified",code).putString("action",nonce).apply();
        return true;
    }

    // An external intent can request a review, but only the OS notification
    // action for this exact release may start a download without another tap.
    static synchronized int consume(Context context, Intent intent) {
        if (intent == null || !ACTION.equals(intent.getAction())) return 0;
        SharedPreferences storage = prefs(context);
        String expected = storage.getString("action",null);
        context.getSystemService(NotificationManager.class).cancel(JOB);
        if (expected == null || !expected.equals(intent.getStringExtra("updateAction"))) return -1;
        storage.edit().remove("action").apply();
        return storage.getInt("notified",-1);
    }

    static void downloading(Context context) {
        context.getSystemService(NotificationManager.class).cancel(JOB);
        prefs(context).edit().remove("action").apply();
    }
}
