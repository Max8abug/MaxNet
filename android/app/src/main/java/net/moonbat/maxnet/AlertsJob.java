package net.moonbat.maxnet;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.service.notification.StatusBarNotification;
import android.webkit.CookieManager;

/**
 * Asks the site for new messages about every 15 minutes, the most often Android allows. That is for phones
 * and times that Google's push service (PushService) doesn't reach.
 */
public class AlertsJob extends JobService {
    static final String TAG = "alert", CALL = "call";
    private static final int JOB = 1;
    private Thread work;

    static void createChannels(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        Object[][] channels = {
            { "dm", R.string.channel_dm, NotificationManager.IMPORTANCE_HIGH }, { "mention", R.string.channel_mention, NotificationManager.IMPORTANCE_DEFAULT },
            { "invite", R.string.channel_invite, NotificationManager.IMPORTANCE_DEFAULT }, { "news", R.string.channel_news, NotificationManager.IMPORTANCE_LOW },
            { "update", R.string.channel_update, NotificationManager.IMPORTANCE_LOW },
            { CALL, R.string.channel_call, NotificationManager.IMPORTANCE_LOW },
        };
        for (Object[] channel : channels) manager.createNotificationChannel(new NotificationChannel((String) channel[0], context.getString((int) channel[1]), (int) channel[2]));
        RingService.createChannel(context);
    }

    /** Starts when someone signs in and stops when they sign out. */
    static void follow(Context context, boolean signedIn) {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        PushService.follow(context, signedIn);
        if (!signedIn) { scheduler.cancel(JOB); clear(context); return; }
        if (scheduler.getPendingJob(JOB) != null) return;
        scheduler.schedule(new JobInfo.Builder(JOB, new ComponentName(context, AlertsJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(15 * 60_000L).setPersisted(true).build());
    }

    static void clear(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (StatusBarNotification shown : manager.getActiveNotifications()) if (shown.getTag() != null && shown.getTag().startsWith(TAG)) manager.cancel(shown.getTag(), shown.getId());
    }

    @Override public boolean onStartJob(JobParameters job) {
        String cookie = CookieManager.getInstance().getCookie(Site.ALERTS);
        MainActivity.note("looks for messages" + (MainActivity.visible ? ", but is open" : cookie == null ? ", but is signed out" : ""));
        if (MainActivity.visible || cookie == null) return false;
        PushService.retry(this);
        work = new Thread(() -> {
            try { Alerts.look(this, cookie); } catch (Exception error) { MainActivity.note("no messages: " + error); } // the next run catches up
            try { if (!MainActivity.visible) Updates.announce(this); } catch (Exception error) { MainActivity.note("no update: " + error); }
            jobFinished(job, false);
        });
        work.start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters job) { if (work != null) work.interrupt(); return false; }
}
