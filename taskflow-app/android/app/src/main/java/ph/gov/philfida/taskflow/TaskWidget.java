package ph.gov.philfida.taskflow;

import android.app.Activity;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class TaskWidget extends AppWidgetProvider {
    static final String ACCESS = "taskflow_access_v1";
    private static final String REFRESH = "taskflow.widget.REFRESH";
    private static final String EXPIRE = "taskflow.widget.EXPIRE";
    private static final int JOB = 18290;
    // Allow for the app's 15-second foreground touch throttle.
    private static final long LIFETIME = (30 * 60 - 15) * 1000L;
    private static final ExecutorService worker = Executors.newSingleThreadExecutor();
    private static int generation;
    private static int fetching = -1;
    private static long retryAfter;
    private static boolean changedWhileFetching;

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("taskflow-widget", Context.MODE_PRIVATE);
    }
    private static ComponentName component(Context context) {
        return new ComponentName(context, TaskWidget.class);
    }
    static boolean installed(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        return manager != null && manager.getAppWidgetIds(component(context)).length > 0;
    }
    static boolean pin(Activity activity) {
        if (Build.VERSION.SDK_INT < 26 || activity == null) return false;
        AppWidgetManager manager = AppWidgetManager.getInstance(activity);
        try {
            return manager.isRequestPinAppWidgetSupported() && manager.requestPinAppWidget(component(activity), null, null);
        } catch (IllegalStateException | SecurityException unsupported) { return false; }
    }
    private static PendingIntent broadcast(Context context, String action) {
        return PendingIntent.getBroadcast(context, 0, new Intent(context, TaskWidget.class).setAction(action),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    // Only the consenting account hash and a local cutoff survive process death.
    static synchronized boolean configure(Context context, String id, Boolean enable, long lastActive, boolean sync) {
        SharedPreferences settings = prefs(context);
        String owner = WidgetFeed.owner(id);
        boolean allowed = owner.equals(settings.getString("allowed", null));
        if (enable != null && enable != allowed) {
            settings.edit().putString("allowed", enable ? owner : null).apply();
            clearSession(context);
            allowed = enable;
        }
        if (!allowed) return false;
        long now = System.currentTimeMillis();
        long deadline = lastActive > 0 && lastActive <= now ? lastActive + LIFETIME : 0;
        long previous = settings.getLong("expires", 0);
        if (deadline <= now) {
            if (previous != 0) clearSession(context);
            return true;
        }
        if (previous != deadline) settings.edit().putLong("expires", deadline).apply();
        if (installed(context)) {
            if (previous != deadline) schedule(context, deadline);
            if (sync && fetching == generation) changedWhileFetching = true;
            else if (sync || previous <= now || enable != null || (retryAfter != 0 && now >= retryAfter)) {
                refresh(context, () -> {}, false);
            }
        }
        return true;
    }

    private static void schedule(Context context, long deadline) {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (scheduler.getPendingJob(JOB) == null) {
            scheduler.schedule(new JobInfo.Builder(JOB, new ComponentName(context, WidgetRefreshJob.class))
                .setPeriodic(15 * 60 * 1000L).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build());
        }
        context.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.RTC,
            deadline, broadcast(context, EXPIRE));
    }
    private static void stop(Context context) {
        generation++;
        retryAfter = 0;
        changedWhileFetching = false;
        context.getSystemService(JobScheduler.class).cancel(JOB);
        context.getSystemService(AlarmManager.class).cancel(broadcast(context, EXPIRE));
    }
    static synchronized void clearSession(Context context) {
        prefs(context).edit().remove("expires").apply();
        stop(context);
        if (installed(context)) {
            boolean enabled = prefs(context).contains("allowed");
            display(context, null, enabled ? "Sign in to see your tasks" : "Show your tasks here",
                enabled ? "Open TaskFlow to reconnect" : "My profile → Settings → Show my tasks", "Tap to open TaskFlow", false);
        }
    }

    @Override public void onDisabled(Context context) {
        synchronized (TaskWidget.class) { stop(context); }
    }
    @Override public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        Context app = context.getApplicationContext();
        if (EXPIRE.equals(action)) {
            synchronized (TaskWidget.class) {
                if (prefs(app).getLong("expires", 0) <= System.currentTimeMillis()) clearSession(app);
            }
        } else if (REFRESH.equals(action) || AppWidgetManager.ACTION_APPWIDGET_UPDATE.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action) || Intent.ACTION_BOOT_COMPLETED.equals(action)) {
            PendingResult result = goAsync();
            refresh(app, result::finish, REFRESH.equals(action));
        } else super.onReceive(context, intent);
    }

    static synchronized void refresh(Context context, Runnable done, boolean manual) {
        SharedPreferences settings = prefs(context);
        String owner = settings.getString("allowed", null);
        long expires = settings.getLong("expires", 0);
        if (!installed(context)) { done.run(); return; }
        if (owner == null || expires <= System.currentTimeMillis()) {
            clearSession(context);
            done.run();
            return;
        }
        if (fetching == generation) { done.run(); return; }
        schedule(context, expires);
        final int request = generation;
        fetching = request;
        retryAfter = 0;
        if (manual) display(context, null, "Refreshing your tasks…", "Checking deadlines", "TaskFlow", true);
        worker.execute(() -> {
            try {
                WidgetFeed feed = WidgetFeed.load(new WidgetFeed.Backend(context), owner, context.getString(R.string.widget_project));
                synchronized (TaskWidget.class) {
                    if (request != generation) return;
                    if (prefs(context).getLong("expires", 0) <= System.currentTimeMillis()) clearSession(context);
                    else display(context, feed, "All caught up", "No open tasks", "", false);
                }
            } catch (WidgetFeed.SignedOut revoked) {
                synchronized (TaskWidget.class) { if (request == generation) clearSession(context); }
            } catch (Exception offline) {
                synchronized (TaskWidget.class) {
                    if (request == generation) {
                        retryAfter = System.currentTimeMillis() + 30000L;
                        display(context, null, "Couldn’t sync tasks",
                            "Check your connection", "Tap refresh to try again", false);
                    }
                }
            } finally {
                synchronized (TaskWidget.class) {
                    if (fetching == request) fetching = -1;
                    if (request == generation && changedWhileFetching) {
                        changedWhileFetching = false;
                        refresh(context, () -> {}, false);
                    }
                }
                done.run();
            }
        });
    }

    static synchronized void display(Context context, WidgetFeed feed, String title, String detail, String footer, boolean busy) {
        String app = context.getPackageName();
        RemoteViews views = new RemoteViews(app, R.layout.taskflow_widget);
        Intent open = new Intent(context, MainActivity.class).setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        views.setOnClickPendingIntent(R.id.widget_open, PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE));
        views.setOnClickPendingIntent(R.id.widget_refresh, broadcast(context, REFRESH));
        views.setViewVisibility(R.id.widget_refresh_icon, busy ? View.GONE : View.VISIBLE);
        views.setViewVisibility(R.id.widget_spinner, busy ? View.VISIBLE : View.GONE);
        views.removeAllViews(R.id.widget_slides);
        boolean multiple = feed != null && feed.cards.size() > 1;
        views.setViewVisibility(R.id.widget_slides, multiple ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_static, multiple ? View.GONE : View.VISIBLE);
        if (feed != null) {
            long now = System.currentTimeMillis();
            views.setTextViewText(R.id.widget_count, feed.count + " open");
            footer = "Updated " + new SimpleDateFormat("h:mm a",Locale.US).format(new Date(now));
            if (multiple) {
                int number = 0;
                for (WidgetFeed.Card card : feed.cards) {
                    RemoteViews row = new RemoteViews(app, R.layout.widget_task);
                    row.setTextViewText(R.id.widget_title, card.title);
                    row.setTextViewText(R.id.widget_meta, card.info(now));
                    row.setTextViewText(R.id.widget_footer, footer + "   ·   " + (++number) + " of " + feed.count);
                    views.addView(R.id.widget_slides, row);
                }
                views.setDisplayedChild(R.id.widget_slides, 0);
            } else if (!feed.cards.isEmpty()) {
                title = feed.cards.get(0).title;
                detail = feed.cards.get(0).info(now);
            }
        } else views.setTextViewText(R.id.widget_count, context.getString(R.string.widget_tasks));
        views.setTextViewText(R.id.widget_title, multiple ? "" : title);
        views.setTextViewText(R.id.widget_meta, multiple ? "" : detail);
        views.setTextViewText(R.id.widget_footer, footer);
        AppWidgetManager.getInstance(context).updateAppWidget(component(context), views);
    }
}
