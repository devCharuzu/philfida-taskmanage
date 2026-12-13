package ph.gov.philfida.taskflow;

import static org.junit.Assert.*;
import static org.junit.Assume.assumeTrue;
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
        assertEquals(id, app.getSharedPreferences("taskflow-updates", Context.MODE_PRIVATE).getLong("build-" + code, -1));
    }
}
