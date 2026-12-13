package ph.gov.philfida.taskflow;

import android.content.Context;
import android.net.Uri;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

/** Fetch just the signed-in person's open tasks. Never renew an idle login. */
final class WidgetFeed {
    static final int LIMIT = 5;
    static final class SignedOut extends Exception {}
    interface Source {
        String get(String key) throws Exception;
        String request(String path, String token, String jwt, String body) throws Exception;
    }

    static final class Backend implements Source {
        final Context context;
        final String project;
        Backend(Context context) {
            this.context = context;
            project = context.getString(R.string.widget_project);
        }
        public String get(String key) throws Exception {
            return TaskFlowDevice.readProtected(context, key);
        }
        public String request(String path, String token, String jwt, String body) throws Exception {
            HttpsURLConnection connection = (HttpsURLConnection) new URL(project + "/rest/v1/" + path).openConnection();
            try {
                connection.setInstanceFollowRedirects(false);
                connection.setUseCaches(false);
                connection.setConnectTimeout(1800);
                connection.setReadTimeout(2000);
                connection.setRequestProperty("apikey", context.getString(R.string.widget_publishable));
                connection.setRequestProperty("Accept", "application/json");
                if (!jwt.isEmpty()) connection.setRequestProperty("Authorization","Bearer " + jwt);
                if (body != null) {
                    connection.setRequestMethod("POST");
                    connection.setRequestProperty("Content-Type","application/json");
                    connection.setDoOutput(true);
                    try (java.io.OutputStream out = connection.getOutputStream()) {
                        out.write(body.getBytes(StandardCharsets.UTF_8));
                    }
                } else connection.setRequestProperty("x-taskflow-session", token);
                int status = connection.getResponseCode();
                if (status == 401 || status == 403 || (body != null && status == 400)) throw new SignedOut();
                if (status != 200 && status != 206) throw new IOException("Widget unavailable");
                try (InputStream input = connection.getInputStream()) {
                    ByteArrayOutputStream data = new ByteArrayOutputStream();
                    byte[] buffer = new byte[4096];
                    for (int n; (n=input.read(buffer)) != -1;) {
                        if (data.size() + n > 1024*1024) throw new IOException("Oversized response");
                        data.write(buffer,0,n);
                    }
                    return data.toString("UTF-8");
                }
            } finally { connection.disconnect(); }
        }
    }

    static String owner(String id) {
        try {
            return Base64.encodeToString(MessageDigest.getInstance("SHA-256")
                .digest(id.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
        } catch (Exception ex) { throw new IllegalStateException(ex); }
    }

    static final class Card {
        final String title, status, deadline;
        Card(String title, String status, String deadline) {
            this.title = title;
            this.status = status;
            this.deadline = deadline;
        }
        String info(long now) {
            String label = status.equals("Assigned") ? "New" : "In progress";
            if (deadline.isEmpty()) return label + "  ·  No deadline";
            try {
                String iso = deadline.replaceFirst("[.][0-9]+", "");
                Date due = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.US).parse(iso);
                SimpleDateFormat format = new SimpleDateFormat("MMM d, h:mm a",Locale.US);
                format.setTimeZone(TimeZone.getTimeZone("Asia/Manila"));
                return (due.getTime() < now ? "Overdue  ·  " : label + "  ·  Due ") + format.format(due);
            } catch (Exception invalid) { return label; }
        }
    }

    int count;
    final ArrayList<Card> cards = new ArrayList<>();

    static WidgetFeed load(Source source, String owner, String project) throws Exception {
        String grant = source.get(TaskWidget.ACCESS);
        if (grant == null) throw new SignedOut();
        String token = new JSONObject(grant).optString("token","");
        if (!token.matches("[a-fA-F0-9-]{72}")) throw new SignedOut();
        String ref = Uri.parse(project).getHost().split("[.]")[0];
        String auth = source.get("sb-" + ref + "-auth-token");
        String jwt = auth == null ? "" : new JSONObject(auth).optString("access_token","");
        String body = new JSONObject().put("p_action","profile").put("p_token",token).toString();
        JSONObject staff = new JSONObject(source.request("rpc/taskflow_session", token, jwt, body));
        String id = staff.getString("ID");
        if (!"Active".equals(staff.optString("AccountStatus")) || !owner.equals(owner(id))) throw new SignedOut();
        if ("google".equals(staff.optString("authMethod")) && jwt.isEmpty()) throw new SignedOut();
        // Even supervisors see only their own tasks. Check every row locally as well.
        String path = "Tasks?select=EmployeeID,Title,Status,Archived,Deadline&EmployeeID=eq." + Uri.encode(id)
            + "&Archived=eq.FALSE&Status=in.(Assigned,Received)&order=Deadline.asc.nullslast,CreatedAt.desc";
        JSONArray rows = new JSONArray(source.request(path,token,jwt,null));
        WidgetFeed feed = new WidgetFeed();
        for (int i=0;i<rows.length();i++) {
            JSONObject row = rows.getJSONObject(i);
            String status = row.optString("Status");
            if (!id.equals(row.optString("EmployeeID")) || !"FALSE".equals(row.optString("Archived")) ||
                !("Assigned".equals(status) || "Received".equals(status))) continue;
            feed.count++;
            if (feed.cards.size() == LIMIT) continue;
            String title = row.optString("Title","").replaceAll("[\\r\\n]+"," ").trim();
            if (title.isEmpty()) title = "Untitled task";
            if (title.length()>180) title = title.substring(0,180);
            feed.cards.add(new Card(title,status,row.isNull("Deadline") ? "" : row.getString("Deadline")));
        }
        return feed;
    }
}
