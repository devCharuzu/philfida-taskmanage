package ph.gov.philfida.taskflow;

import static org.junit.Assert.*;
import static org.junit.Assume.assumeTrue;
import android.content.Context;
import androidx.test.platform.app.InstrumentationRegistry;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public final class WidgetTest {
    private static final String PROJECT = "https://example.supabase.co";
    private static final String OWNER = WidgetFeed.owner("alex");
    private static final String TOKEN = "00000000-0000-0000-0000-000000000000" +
        "00000000-0000-0000-0000-000000000000";

    private static final class Example implements WidgetFeed.Source {
        String account = "alex", method = "manual", jwt = "";
        boolean active = true;
        final JSONArray tasks = new JSONArray();
        @Override public String get(String key) throws Exception {
            if (TaskWidget.ACCESS.equals(key)) return new JSONObject().put("token", TOKEN).toString();
            assertEquals("sb-example-auth-token", key);
            return jwt.isEmpty() ? null : new JSONObject().put("access_token", jwt).toString();
        }
        @Override public String request(String path, String token, String auth, String body) throws Exception {
            assertEquals(TOKEN, token);
            assertEquals(jwt, auth);
            if (path.equals("rpc/taskflow_session")) {
                assertEquals("profile", new JSONObject(body).getString("p_action"));
                assertEquals(TOKEN, new JSONObject(body).getString("p_token"));
                return new JSONObject().put("ID", account).put("AccountStatus", active ? "Active" : "Disabled")
                    .put("authMethod", method).toString();
            }
            assertNull(body);
            assertTrue(path.contains("EmployeeID=eq.alex&Archived=eq.FALSE&Status=in.(Assigned,Received)"));
            assertTrue(path.contains("order=Deadline.asc.nullslast"));
            return tasks.toString();
        }
        void add(String id, String title, String status, boolean archived, String date) throws Exception {
            tasks.put(new JSONObject().put("EmployeeID", id).put("Title", title).put("Status", status)
                .put("Archived", archived ? "TRUE" : "FALSE").put("Deadline", date));
        }
        WidgetFeed load() throws Exception { return WidgetFeed.load(this, OWNER, PROJECT); }
        void blocked() throws Exception {
            try { load(); fail("Should require a fresh login"); } catch (WidgetFeed.SignedOut expected) {}
        }
    }

    @Test public void restrictByAccountAndGoogleSession() throws Exception {
        Example data = new Example();
        data.account = "colleague";
        data.blocked();
        data.account = "alex";
        data.active = false;
        data.blocked();
        data.active = true;
        data.method = "google";
        data.blocked();
        data.jwt = "example";
        assertEquals(0, data.load().count);
    }

    @Test public void openAssignmentsOnly() throws Exception {
        Example data = new Example();
        data.add("colleague","Different owner","Assigned",false,null);
        data.add("alex","Closed","Completed",false,null);
        data.add("alex","Archived","Received",true,null);
        assertEquals(0, data.load().count);
        data.add("alex","Review\nreport","Received",false,"2026-12-15T01:00:00.00+00:00");
        for (int i=0; i<6; i++) data.add("alex","Next task","Assigned",false,null);
        WidgetFeed feed = data.load();
        assertEquals(7,feed.count);
        assertEquals(5,feed.cards.size());
        assertEquals("Review report",feed.cards.get(0).title);
        assertTrue(feed.cards.get(0).info(0).contains("Due Dec 15, 9:00 AM"));
        assertTrue(feed.cards.get(0).info(Long.MAX_VALUE).contains("Overdue"));
        assertTrue(feed.cards.get(1).info(0).contains("No deadline"));
    }

    // Opt-in visual fixture for an isolated emulator with the staging widget pinned.
    @Test public void launcherPreview() throws Exception {
        String preview = InstrumentationRegistry.getArguments().getString("widgetPreview");
        assumeTrue(preview != null);
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertTrue(context.getPackageName().endsWith(".staging"));
        assertTrue(TaskWidget.installed(context));
        Example data = new Example();
        if (preview.equals("clear")) { TaskWidget.clearSession(context); return; }
        if (!preview.equals("empty")) data.add("alex", "Review the field report","Received",false,"2026-12-15T01:00:00+00:00");
        if (preview.equals("rotate")) {
            data.add("alex","Plan farm visits","Assigned",false,"2026-12-16T06:30:00Z");
            data.add("alex","Update the nursery log","Assigned",false,null);
        }
        TaskWidget.display(context, data.load(), "All caught up", "No open tasks", "", false);
    }
}
