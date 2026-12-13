package ph.gov.philfida.taskflow;

import android.app.job.JobParameters;
import android.app.job.JobService;

public final class WidgetRefreshJob extends JobService {
    @Override public boolean onStartJob(JobParameters params) {
        TaskWidget.refresh(getApplicationContext(), () -> jobFinished(params, false), false);
        return true;
    }
    @Override public boolean onStopJob(JobParameters params) { return false; }
}
