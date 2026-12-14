package ph.gov.philfida.taskflow;

import static org.junit.Assert.*;
import static org.junit.Assume.assumeTrue;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.Context;
import android.os.Bundle;
import android.os.SystemClock;
import androidx.test.platform.app.InstrumentationRegistry;
import com.getcapacitor.JSObject;
import java.io.ByteArrayInputStream;
import org.junit.Test;

public final class UpdateDownloadTest {
    @Test public void requiresExactSizeAndDigest() throws Exception {
        String sha = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        assertTrue(UpdateDownload.matches(new ByteArrayInputStream("abc".getBytes()), 3, sha));
        for (String invalid : new String[]{"ab", "abd", "abcd", "<html>"}) {
            assertFalse(UpdateDownload.matches(new ByteArrayInputStream(invalid.getBytes()), 3, sha));
        }
    }

    @Test public void oneNotificationAndOneUpdateActionPerRelease() throws Exception {
        Context app = InstrumentationRegistry.getInstrumentation().getTargetContext();
        NotificationManager manager = app.getSystemService(NotificationManager.class);
        assumeTrue(manager.areNotificationsEnabled());
        int build = app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionCode;
        android.content.SharedPreferences prefs = app.getSharedPreferences("taskflow-updates", Context.MODE_PRIVATE);
        try {
            assertFalse(UpdateCheckJob.announce(app, build));
            assertTrue(UpdateCheckJob.announce(app, build+1));
            String nonce = prefs.getString("action", null);
            assertNotNull(nonce);
            assertTrue(UpdateCheckJob.announce(app, build+1));
            assertEquals(nonce, prefs.getString("action", null));
            manager.notify(18292, new androidx.core.app.NotificationCompat.Builder(app,"app-updates")
                .setSmallIcon(R.drawable.ic_notification).setContentTitle("Test alert").build());
            SystemClock.sleep(500);
            UpdateCheckJob.clearStaffNotices(app);
            SystemClock.sleep(300);
            assertFalse(java.util.Arrays.stream(manager.getActiveNotifications()).anyMatch(item -> item.getId() == 18292));
            assertTrue(java.util.Arrays.stream(manager.getActiveNotifications()).anyMatch(item ->
                item.getId() == 18291 && item.getNotification().actions.length == 1));
            Intent action = new Intent("ph.gov.philfida.taskflow.REVIEW_UPDATE");
            assertEquals(-1, UpdateCheckJob.consume(app, action));
            action.putExtra("updateAction", nonce);
            assertEquals(build+1, UpdateCheckJob.consume(app, action));
            assertEquals(-1, UpdateCheckJob.consume(app, action));
            assertTrue(UpdateCheckJob.announce(app, build+2));
            assertEquals(-1, UpdateCheckJob.consume(app, action));
        } finally { UpdateCheckJob.announce(app, build); }
    }

    // Opt-in, public release only. Run on an isolated test device. No staff login.
    @Test public void downloadAndReconnect() throws Exception {
        Bundle args = InstrumentationRegistry.getArguments();
        assumeTrue(args.containsKey("updateCode"));
        int code = Integer.parseInt(args.getString("updateCode"));
        long bytes = Long.parseLong(args.getString("updateBytes"));
        String hash = args.getString("updateHash");
        Context app = InstrumentationRegistry.getInstrumentation().getTargetContext();
        String host = "caraga-tms.vercel.app";
        UpdateDownload first = new UpdateDownload(app, host, code, bytes, hash);
        first.check(true);
        long id = app.getSharedPreferences("taskflow-updates", Context.MODE_PRIVATE).getLong("build-" + code, -1);
        assertTrue(id > 0);
        UpdateDownload reopened = new UpdateDownload(app, host, code, bytes, hash);
        JSObject current = reopened.check(true);
        long until = SystemClock.elapsedRealtime() + 90000;
        while (SystemClock.elapsedRealtime() < until &&
                ("running".equals(current.getString("state")) || "waiting".equals(current.getString("state")))) {
            SystemClock.sleep(500);
            current = reopened.check(false);
        }
        assertEquals(current.toString(), "complete", current.getString("state"));
        assertEquals(bytes, current.getLong("bytes"));
        Intent install = reopened.installer();
        assertEquals("content", install.getData().getScheme());
        assertEquals("application/vnd.android.package-archive", install.getType());
        assertTrue((install.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0);
        assertEquals(id, app.getSharedPreferences("taskflow-updates", Context.MODE_PRIVATE).getLong("build-" + code, -1));
    }
}
