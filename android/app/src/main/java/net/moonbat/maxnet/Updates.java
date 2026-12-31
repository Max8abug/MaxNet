package net.moonbat.maxnet;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.widget.Toast;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/**
 * Newer versions of this app, which the site signs and offers. Android only accepts them with the
 * same signature. It asks before the first one; from Android 12 it may put in later ones by itself
 * once someone has chosen to update.
 */
public class Updates extends BroadcastReceiver {
    static final String SOURCE = "update";
    private static final String OFFER = BuildConfig.SITE + "/api/android", TAG = "update";
    private static final long HOUR = 60 * 60_000L;

    private static SharedPreferences prefs(Context context) { return context.getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE); }
    private static HttpURLConnection connect(String address) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setConnectTimeout(15_000);
        connection.setReadTimeout(30_000);
        connection.setRequestProperty("User-Agent", "MaxNetApp/" + BuildConfig.VERSION_NAME);
        return connection;
    }

    /** The newer version if there is one. Asks the site once an hour at most, unless asked for now. */
    static JSONObject newer(Context context, boolean now, String checked) throws Exception {
        // A test version can't be replaced by the real one, only by what its own test offers.
        if (BuildConfig.DEBUG && !BuildConfig.SITE.startsWith("http://localhost")) return null;
        long since = System.currentTimeMillis() - prefs(context).getLong(checked, 0);
        if (!now && since >= 0 && since < (BuildConfig.DEBUG ? 5_000 : HOUR)) return null;
        HttpURLConnection connection = connect(OFFER);
        String text;
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(connection.getInputStream()))) { text = reader.readLine(); }
        finally { connection.disconnect(); }
        prefs(context).edit().putLong(checked, System.currentTimeMillis()).apply();
        JSONObject newest = new JSONObject(text).optJSONObject("app");
        return newest != null && newest.getInt("code") > BuildConfig.VERSION_CODE ? newest : null;
    }

    /** Someone said "Later": the app doesn't ask again about any version for a day. */
    static void later(Context context) { prefs(context).edit().putLong("updateLater", System.currentTimeMillis() + 24 * HOUR).apply(); }
    static boolean mayAsk(Context context) { return System.currentTimeMillis() >= prefs(context).getLong("updateLater", 0); }

    /** While the app is closed: one notification for each new version. */
    static void announce(Context context) throws Exception {
        JSONObject found = newer(context, false, "updateCheckedAway");
        if (found == null || prefs(context).getInt("updateAnnounced", 0) >= found.getInt("code")) return;
        prefs(context).edit().putInt("updateAnnounced", found.getInt("code")).apply();
        show(context, context.getString(R.string.update_title), context.getString(R.string.update_note, found.getString("version")), SOURCE);
    }
    private static void show(Context context, String title, String body, String source) {
        Intent open = new Intent(context, MainActivity.class).setAction(TAG).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("source", source);
        context.getSystemService(NotificationManager.class).notify(TAG, 0, new Notification.Builder(context, "update")
            .setSmallIcon(R.drawable.ic_note).setColor(context.getColor(R.color.brand)).setAutoCancel(true).setContentTitle(title).setContentText(body)
            .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build());
    }

    static void install(Context context) throws IOException {
        context.getSystemService(NotificationManager.class).cancel(TAG, 0);
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams wanted = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        wanted.setAppPackageName(context.getPackageName()); // refuses anything else
        if (Build.VERSION.SDK_INT >= 31) wanted.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = installer.createSession(wanted);
        try (PackageInstaller.Session session = installer.openSession(id)) {
            HttpURLConnection connection = connect(OFFER + "/MaxNet.apk");
            try (InputStream in = connection.getInputStream(); OutputStream out = session.openWrite("MaxNet.apk", 0, -1)) {
                byte[] part = new byte[65536];
                for (int count; (count = in.read(part)) > 0; ) out.write(part, 0, count);
                session.fsync(out);
            } catch (IOException error) { session.abandon(); throw error; }
            finally { connection.disconnect(); }
            prefs(context).edit().putBoolean("updating", true).apply();
            // Android fills in how it went, so this one has to be changeable.
            int changeable = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
            session.commit(PendingIntent.getBroadcast(context, id, new Intent(context, Updates.class).setAction(TAG), PendingIntent.FLAG_UPDATE_CURRENT | changeable).getIntentSender());
        }
    }

    @SuppressWarnings("deprecation")
    @Override public void onReceive(Context context, Intent intent) {
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) {
            // Updating closes the app, and Android doesn't let it open itself again.
            boolean asked = prefs(context).getBoolean("updating", false);
            prefs(context).edit().remove("updating").remove("updateLater").apply();
            AlertsJob.createChannels(context);
            if (asked) show(context, context.getString(R.string.updated_title, BuildConfig.VERSION_NAME), context.getString(R.string.updated_body), null);
            return;
        }
        int result = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (result == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } else if (result != PackageInstaller.STATUS_SUCCESS) {
            prefs(context).edit().remove("updating").apply();
            if (result != PackageInstaller.STATUS_FAILURE_ABORTED) Toast.makeText(context, R.string.update_failed, Toast.LENGTH_LONG).show();
        }
    }
}
