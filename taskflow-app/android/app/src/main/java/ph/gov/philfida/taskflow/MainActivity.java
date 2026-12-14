package ph.gov.philfida.taskflow;

import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private final java.util.concurrent.atomic.AtomicInteger updateTap = new java.util.concurrent.atomic.AtomicInteger();

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        int code = UpdateCheckJob.consume(this, intent);
        if (code != 0) {
            updateTap.set(code);
            if (bridge != null) bridge.triggerWindowJSEvent("taskflow-update");
        }
    }

    int takeUpdateTap() { return updateTap.getAndSet(0); }

    @Override public void onCreate(Bundle state) {
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        long deadline = SystemClock.uptimeMillis() + 1800;
        registerPlugin(TaskFlowDevice.class);
        super.onCreate(state);
        try { UpdateCheckJob.schedule(this); }
        catch (RuntimeException ignored) { /* Foreground checks remain available. */ }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        // Keep the full vector still while the bundled page loads. Fade the
        // surface as a unit so the icon never scales through Android's mask.
        splash.setKeepOnScreenCondition(() -> SystemClock.uptimeMillis() < deadline
            && bridge != null && bridge.getWebView().getProgress() < 100);
        splash.setOnExitAnimationListener(screen -> screen.getView().animate()
            .alpha(0f).setDuration(280).setInterpolator(new DecelerateInterpolator())
            .withEndAction(screen::remove).start());
    }
}
