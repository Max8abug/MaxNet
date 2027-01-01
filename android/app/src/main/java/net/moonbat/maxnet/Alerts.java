package net.moonbat.maxnet;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.SystemClock;
import android.service.notification.StatusBarNotification;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** Asks the site what is new while the app is closed, and tells it with notifications. */
final class Alerts {
    private static volatile long began; // the newest look
    private static long ahead; // how far this phone's clock runs ahead of the site's

    /** Only one at a time, so nothing is announced twice. A push during one that has begun looks again after it. */
    static void look(Context context, String cookie) throws Exception {
        long asked = SystemClock.elapsedRealtime();
        synchronized (Alerts.class) {
            if (began > asked) return; // several came at once, and another has looked since
            began = SystemClock.elapsedRealtime();
            JSONObject reply = ask(Site.ALERTS, cookie, null);
            if (reply.isNull("user") || MainActivity.visible) return;
            JSONObject call = reply.optJSONObject("call");
            if (call != null) RingService.ring(context, call.getString("id"), call.getString("from"));
            announce(context, reply);
        }
    }

    /** One question to the site, with what it needs to know. */
    static JSONObject ask(String address, String cookie, JSONObject said) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(20_000);
            connection.setReadTimeout(30_000);
            if (cookie != null) connection.setRequestProperty("Cookie", cookie);
            connection.setRequestProperty("User-Agent", "MaxNetApp/" + BuildConfig.VERSION_NAME);
            connection.setRequestProperty("X-MaxNet-Background", "1"); // nobody is online because of it
            if (said != null) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                try (OutputStream out = connection.getOutputStream()) { out.write(said.toString().getBytes(StandardCharsets.UTF_8)); }
            }
            ByteArrayOutputStream body = new ByteArrayOutputStream();
            try (InputStream in = connection.getInputStream()) {
                byte[] part = new byte[8192];
                for (int count; (count = in.read(part)) > 0 && body.size() < 1_000_000; ) body.write(part, 0, count);
            }
            if (connection.getDate() > 0) ahead = System.currentTimeMillis() - connection.getDate();
            return new JSONObject(body.toString("UTF-8"));
        } finally { connection.disconnect(); }
    }

    private static void announce(Context context, JSONObject reply) throws Exception {
        SharedPreferences prefs = context.getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE);
        Set<String> before = prefs.getStringSet("announced", Collections.emptySet()), now = new HashSet<>();
        long lastSeen = prefs.getLong("lastSeen", System.currentTimeMillis());
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        JSONArray alerts = reply.getJSONArray("alerts");
        Set<String> showing = new HashSet<>();
        for (StatusBarNotification one : manager.getActiveNotifications()) if (one.getTag() != null && one.getTag().startsWith(AlertsJob.TAG + ":")) showing.add(one.getTag());
        for (int i = alerts.length() - 1; i >= 0; i--) { // the newest last, so it ends up on top
            JSONObject alert = alerts.getJSONObject(i);
            String id = alert.getString("id"), kind = alert.getString("kind"), source = alert.getString("source"), target = alert.optString("target");
            now.add(id);
            boolean old = Instant.parse(alert.getString("createdAt")).toEpochMilli() + ahead <= lastSeen;
            MainActivity.note((before.contains(id) ? "told before: " : old ? "seen in the app: " : "tells: ") + id + ", clock ahead " + ahead);
            if (before.contains(id) || old) continue;
            String channel = alert.isNull("channel") ? null : alert.getString("channel");
            // One notification per conversation, which a newer message replaces.
            String tag = AlertsJob.TAG + ":" + kind + ":" + source + ":" + target + ":" + channel;
            Intent open = new Intent(context, MainActivity.class).setAction(tag).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                .putExtra("source", kind.equals("news") || kind.equals("invite") ? kind : source).putExtra("target", target).putExtra("channel", channel).putExtra("id", id);
            showing.add(tag); // Android takes a moment to list it itself
            manager.notify(tag, 0, new Notification.Builder(context, kind)
                .setSmallIcon(R.drawable.ic_note).setColor(context.getColor(R.color.brand)).setAutoCancel(true).setGroup(AlertsJob.TAG)
                .setContentTitle(alert.getString("title")).setContentText(alert.optString("body"))
                .setStyle(new Notification.BigTextStyle().bigText(alert.optString("body")))
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build());
        }
        prefs.edit().putStringSet("announced", now).apply();
        // Several are folded into one, and a tap on that cannot say which was meant. It opens the Pinboard, which lists them.
        if (showing.size() > 1) manager.notify(AlertsJob.TAG, 0, new Notification.Builder(context, "news")
            .setSmallIcon(R.drawable.ic_note).setColor(context.getColor(R.color.brand)).setAutoCancel(true)
            .setGroup(AlertsJob.TAG).setGroupSummary(true).setGroupAlertBehavior(Notification.GROUP_ALERT_CHILDREN)
            .setContentIntent(PendingIntent.getActivity(context, 0, new Intent(context, MainActivity.class).setAction(AlertsJob.TAG).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("source", "pinboard"), PendingIntent.FLAG_IMMUTABLE)).build());
    }

    private Alerts() {}
}
