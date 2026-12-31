package net.moonbat.maxnet;

import android.app.Notification;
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
import android.service.notification.StatusBarNotification;
import android.webkit.CookieManager;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.time.Instant;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Asks the site for new messages about every 15 minutes, the most often Android
 * allows without a push service such as Google's. Nothing passes through anyone else.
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
    }

    /** Starts when someone signs in and stops when they sign out. */
    static void follow(Context context, boolean signedIn) {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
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
        work = new Thread(() -> {
            try { announce(fetch(cookie)); } catch (Exception error) { MainActivity.note("no messages: " + error); } // the next run catches up
            try { if (!MainActivity.visible) Updates.announce(this); } catch (Exception error) { MainActivity.note("no update: " + error); }
            jobFinished(job, false);
        });
        work.start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters job) { if (work != null) work.interrupt(); return false; }

    private long ahead; // how far this phone's clock runs ahead of the site's

    private JSONObject fetch(String cookie) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(Site.ALERTS).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(20_000);
            connection.setReadTimeout(30_000);
            connection.setRequestProperty("Cookie", cookie);
            connection.setRequestProperty("User-Agent", "MaxNetApp/" + BuildConfig.VERSION_NAME);
            ByteArrayOutputStream body = new ByteArrayOutputStream();
            try (InputStream in = connection.getInputStream()) {
                byte[] part = new byte[8192];
                for (int count; (count = in.read(part)) > 0 && body.size() < 1_000_000; ) body.write(part, 0, count);
            }
            if (connection.getDate() > 0) ahead = System.currentTimeMillis() - connection.getDate();
            return new JSONObject(body.toString("UTF-8"));
        } finally { connection.disconnect(); }
    }

    private void announce(JSONObject reply) throws Exception {
        if (reply.isNull("user") || MainActivity.visible) return;
        SharedPreferences prefs = getSharedPreferences(MainActivity.PREFS, MODE_PRIVATE);
        Set<String> before = prefs.getStringSet("announced", Collections.emptySet()), now = new HashSet<>();
        long lastSeen = prefs.getLong("lastSeen", System.currentTimeMillis());
        NotificationManager manager = getSystemService(NotificationManager.class);
        JSONArray alerts = reply.getJSONArray("alerts");
        Set<String> showing = new HashSet<>();
        for (StatusBarNotification one : manager.getActiveNotifications()) if (one.getTag() != null && one.getTag().startsWith(TAG + ":")) showing.add(one.getTag());
        for (int i = alerts.length() - 1; i >= 0; i--) { // the newest last, so it ends up on top
            JSONObject alert = alerts.getJSONObject(i);
            String id = alert.getString("id"), kind = alert.getString("kind"), source = alert.getString("source"), target = alert.optString("target");
            now.add(id);
            boolean old = Instant.parse(alert.getString("createdAt")).toEpochMilli() + ahead <= lastSeen;
            MainActivity.note((before.contains(id) ? "told before: " : old ? "seen in the app: " : "tells: ") + id + ", clock ahead " + ahead);
            if (before.contains(id) || old) continue;
            String channel = alert.isNull("channel") ? null : alert.getString("channel");
            // One notification per conversation, which a newer message replaces.
            String tag = TAG + ":" + kind + ":" + source + ":" + target + ":" + channel;
            Intent open = new Intent(this, MainActivity.class).setAction(tag).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                .putExtra("source", kind.equals("news") || kind.equals("invite") ? kind : source).putExtra("target", target).putExtra("channel", channel).putExtra("id", id);
            showing.add(tag); // Android takes a moment to list it itself
            manager.notify(tag, 0, new Notification.Builder(this, kind)
                .setSmallIcon(R.drawable.ic_note).setColor(getColor(R.color.brand)).setAutoCancel(true).setGroup(TAG)
                .setContentTitle(alert.getString("title")).setContentText(alert.optString("body"))
                .setStyle(new Notification.BigTextStyle().bigText(alert.optString("body")))
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build());
        }
        prefs.edit().putStringSet("announced", now).apply();
        // Several are folded into one, and a tap on that cannot say which was meant. It opens the Pinboard, which lists them.
        if (showing.size() > 1) manager.notify(TAG, 0, new Notification.Builder(this, "news")
            .setSmallIcon(R.drawable.ic_note).setColor(getColor(R.color.brand)).setAutoCancel(true)
            .setGroup(TAG).setGroupSummary(true).setGroupAlertBehavior(Notification.GROUP_ALERT_CHILDREN)
            .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).setAction(TAG).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("source", "pinboard"), PendingIntent.FLAG_IMMUTABLE)).build());
    }
}
