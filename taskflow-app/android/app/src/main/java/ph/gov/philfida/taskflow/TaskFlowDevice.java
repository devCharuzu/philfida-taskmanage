package ph.gov.philfida.taskflow;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "TaskFlowDevice")
public class TaskFlowDevice extends Plugin {
    private static final String ALIAS = "taskflow-v1";

    private SharedPreferences storage() {
        return getContext().getSharedPreferences(ALIAS, Context.MODE_PRIVATE);
    }

    private static synchronized SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build());
        return generator.generateKey();
    }

    // Launcher failures must never prevent wiping or replacing credentials.
    private void resetWidget() {
        try { TaskWidget.clearSession(getContext()); }
        catch (RuntimeException ignored) { /* Some devices have no widget host. */ }
    }

    @PluginMethod public void set(PluginCall call) {
        try {
            String name = call.getString("key");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key());
            cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
            byte[] data = cipher.doFinal(call.getString("value").getBytes(StandardCharsets.UTF_8));
            String record = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + "." +
                Base64.encodeToString(data, Base64.NO_WRAP);
            if (TaskWidget.ACCESS.equals(name)) resetWidget();
            if (storage().edit().putString(name, record).commit()) call.resolve();
            else call.reject("Cannot save protected session");
        } catch (Exception e) { call.reject("Cannot protect session"); }
    }

    static String readProtected(Context context, String name) throws Exception {
        String record = context.getSharedPreferences(ALIAS, Context.MODE_PRIVATE).getString(name, null);
        if (record == null) return null;
        String[] parts = record.split("[.]");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
        cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }

    @PluginMethod public void get(PluginCall call) {
        String name = call.getString("key");
        JSObject result = new JSObject();
        try {
            result.put("value", readProtected(getContext(), name));
        } catch (Exception e) {
            storage().edit().remove(name).apply();
            if (TaskWidget.ACCESS.equals(name)) resetWidget();
        }
        call.resolve(result);
    }

    @PluginMethod public void remove(PluginCall call) {
        if (TaskWidget.ACCESS.equals(call.getString("key"))) resetWidget();
        if (storage().edit().remove(call.getString("key")).commit()) call.resolve();
        else call.reject("Cannot remove protected session");
    }

    @PluginMethod public void widget(PluginCall call) {
        String id = call.getString("staff");
        if (id == null || id.isEmpty()) { call.reject("Sign in again"); return; }
        Context context = getContext().getApplicationContext();
        JSObject result = new JSObject();
        boolean enabled;
        try {
            enabled = TaskWidget.configure(context, id, call.getBoolean("enabled"),
                call.getData().optLong("lastActive", 0L), call.getBoolean("sync", false));
            result.put("enabled", enabled);
            result.put("installed", TaskWidget.installed(context));
        } catch (RuntimeException e) {
            call.reject("Widget unavailable");
            return;
        }
        if (enabled && call.getBoolean("pin", false)) {
            getActivity().runOnUiThread(() -> {
                result.put("requested", TaskWidget.pin(getActivity()));
                call.resolve(result);
            });
        } else call.resolve(result);
    }

    @PluginMethod public void clearStaffNotices(PluginCall call) {
        try {
            UpdateCheckJob.clearStaffNotices(getContext());
            call.resolve();
        } catch (RuntimeException e) { call.reject("Cannot clear staff alerts"); }
    }

    @PluginMethod public void takeUpdateTap(PluginCall call) {
        JSObject result = new JSObject();
        result.put("code", ((MainActivity)getActivity()).takeUpdateTap());
        call.resolve(result);
    }

    @PluginMethod public void updateNotice(PluginCall call) {
        try {
            JSObject result = new JSObject();
            result.put("enabled", UpdateCheckJob.announce(getContext(), call.getInt("version_code",0)));
            call.resolve(result);
        } catch (Exception e) { call.reject("Could not show update notification"); }
    }

    @PluginMethod public void installUpdate(PluginCall call) {
        try {
            Context context = getContext();
            UpdateDownload update = new UpdateDownload(context,context.getString(R.string.update_host),
                call.getInt("version_code",0),call.getData().optLong("bytes",0),call.getString("sha256"));
            Intent install = update.installer();
            if (Build.VERSION.SDK_INT >= 26 && !context.getPackageManager().canRequestPackageInstalls()) {
                getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + context.getPackageName())));
                JSObject result = new JSObject();
                result.put("permission",true);
                call.resolve(result);
                return;
            }
            getActivity().startActivity(install);
            call.resolve();
        } catch (Exception e) { call.reject("Could not open the verified installer"); }
    }

    @PluginMethod public void updateDownload(PluginCall call) {
        try {
            Context context = getContext();
            UpdateDownload update = new UpdateDownload(context, context.getString(R.string.update_host),
                call.getInt("version_code", 0), call.getData().optLong("bytes", 0), call.getString("sha256"));
            boolean start = call.getBoolean("start", false);
            JSObject result = update.check(start);
            if (start) UpdateCheckJob.downloading(context);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Cannot access Android downloads");
        }
    }

    @PluginMethod public void openDownloads(PluginCall call) {
        try {
            getActivity().startActivity(new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS));
            call.resolve();
        } catch (RuntimeException e) {
            call.reject("Open Downloads in the Files app");
        }
    }

    @PluginMethod public void notificationSettings(PluginCall call) {
        Intent intent = Build.VERSION.SDK_INT >= 26
            ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName())
            : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:" + getContext().getPackageName()));
        getActivity().startActivity(intent);
        call.resolve();
    }
}
