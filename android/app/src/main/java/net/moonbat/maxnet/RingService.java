package net.moonbat.maxnet;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Person;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import org.json.JSONObject;

/** Rings while someone calls and the app is closed, until it is answered, declined or over. */
public class RingService extends Service {
    static final String ID = "call", FROM = "from";
    private static final String CHANNEL = "ring", DECLINE = "decline";
    private static final int NOTE = 2;
    private static final long LONGEST = 50_000; // the site gives up after 45 seconds
    private static volatile RingService ringing;
    private static String last; // a call that was declined here doesn't ring again

    private final Handler main = new Handler(Looper.getMainLooper());
    private PowerManager.WakeLock awake;
    private volatile String call;

    static void createChannel(Context context) {
        NotificationChannel channel = new NotificationChannel(CHANNEL, context.getString(R.string.channel_ring), NotificationManager.IMPORTANCE_HIGH);
        channel.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[] { 0, 400, 200, 400, 2000 });
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }

    static void ring(Context context, String id, String from) {
        RingService now = ringing;
        if (id.equals(last) || (now != null && id.equals(now.call)) || !context.getSystemService(NotificationManager.class).areNotificationsEnabled()) return;
        last = id;
        AlertsJob.createChannels(context); // an update may have added this one
        Intent service = new Intent(context, RingService.class).putExtra(ID, id).putExtra(FROM, from);
        try { context.startForegroundService(service); }
        catch (IllegalStateException error) { // Android allows it only for pushes that came at once
            MainActivity.note("rings without a service: " + error);
            context.getSystemService(NotificationManager.class).notify(NOTE, note(context, id, from));
        }
    }

    /** The app itself is open now, and its page rings. */
    static void stop(Context context) {
        context.getSystemService(NotificationManager.class).cancel(NOTE);
        RingService now = ringing;
        if (now != null) now.main.post(now::stopSelf);
        CallActivity.close();
    }

    static Intent answer(Context context, String id) {
        return new Intent(context, MainActivity.class).setAction("answer:" + id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("source", ID).putExtra("id", id);
    }
    static Intent decline(Context context, String id) { return new Intent(context, RingService.class).setAction(DECLINE).putExtra(ID, id); }

    private static Notification note(Context context, String id, String from) {
        int once = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent show = PendingIntent.getActivity(context, 3, new Intent(context, CallActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra(ID, id).putExtra(FROM, from), once);
        PendingIntent yes = PendingIntent.getActivity(context, 4, answer(context, id), once), no = PendingIntent.getForegroundService(context, 5, decline(context, id), once);
        Notification.Builder note = new Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_note).setColor(context.getColor(R.color.brand)).setOngoing(true).setCategory(Notification.CATEGORY_CALL)
            .setContentTitle(from).setContentText(context.getString(R.string.ring_body)).setVisibility(Notification.VISIBILITY_PUBLIC)
            .setContentIntent(show).setFullScreenIntent(show, true).setTimeoutAfter(LONGEST);
        if (Build.VERSION.SDK_INT >= 31) note.setStyle(Notification.CallStyle.forIncomingCall(new Person.Builder().setName(from).setImportant(true).build(), no, yes));
        else note.addAction(new Notification.Action.Builder(null, context.getString(R.string.ring_no), no).build())
            .addAction(new Notification.Action.Builder(null, context.getString(R.string.ring_yes), yes).build());
        Notification made = note.build();
        made.flags |= Notification.FLAG_INSISTENT; // rings on, not once
        return made;
    }

    @Override public int onStartCommand(Intent intent, int flags, int start) {
        String id = intent == null ? null : intent.getStringExtra(ID);
        boolean declined = intent != null && DECLINE.equals(intent.getAction());
        if (id == null) { stopSelf(); return START_NOT_STICKY; }
        if (declined && call == null) show(quiet()); // started only to say no, which Android wants shown as well
        if (declined) { decline(id, start); return START_NOT_STICKY; }
        ringing = this;
        call = id;
        show(note(this, id, intent.getStringExtra(FROM)));
        if (awake == null) {
            awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "maxnet:ring");
            awake.acquire(LONGEST + 10_000);
        }
        main.postDelayed(() -> stopSelf(start), LONGEST);
        new Thread(() -> watch(id, start)).start();
        return START_NOT_STICKY;
    }

    private Notification quiet() {
        return new Notification.Builder(this, AlertsJob.CALL).setSmallIcon(R.drawable.ic_note).setColor(getColor(R.color.brand)).setContentTitle(getString(R.string.ring_declining)).build();
    }
    private void show(Notification note) {
        if (Build.VERSION.SDK_INT >= 34) startForeground(NOTE, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE);
        else startForeground(NOTE, note);
    }

    /** Stops when the caller gives up, or it was answered somewhere else. */
    private void watch(String id, int start) {
        while (ringing == this && id.equals(call)) {
            try {
                Thread.sleep(2_000);
                JSONObject now = Alerts.ask(Site.CALL, PushService.cookie(), null).optJSONObject("incoming");
                if (now == null || !id.equals(now.getString("id"))) { MainActivity.note("no longer rings"); main.post(() -> stopSelf(start)); return; }
            } catch (InterruptedException error) { return; }
            catch (Exception error) { MainActivity.note("still rings: " + error); }
        }
    }

    private void decline(String id, int start) {
        call = null;
        CallActivity.close();
        stopForeground(STOP_FOREGROUND_REMOVE);
        getSystemService(NotificationManager.class).cancel(NOTE);
        new Thread(() -> {
            try { Alerts.ask(Site.CALL, PushService.cookie(), new JSONObject().put("action", "decline").put("id", id)); }
            catch (Exception error) { MainActivity.note("not declined: " + error); } // it then rings out as missed
            main.post(() -> stopSelf(start)); // unless another call came meanwhile
        }).start();
    }

    @Override public void onTimeout(int start) { stopSelf(); }
    @Override public void onDestroy() {
        if (ringing == this) ringing = null;
        call = null;
        main.removeCallbacksAndMessages(null);
        if (awake != null && awake.isHeld()) awake.release();
        CallActivity.close();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
