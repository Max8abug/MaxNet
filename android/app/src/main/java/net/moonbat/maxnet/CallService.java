package net.moonbat.maxnet;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/** Tells Android, and the person, that a voice call is running, so it is not cut off in the background. */
public class CallService extends Service {
    private PowerManager.WakeLock awake;

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        Intent leave = new Intent(open).putExtra(MainActivity.LEAVE_CALL, true);
        Notification notification = new Notification.Builder(this, AlertsJob.CALL)
            .setSmallIcon(R.drawable.ic_note).setColor(getColor(R.color.brand)).setOngoing(true)
            .setContentTitle(getString(R.string.call_title)).setContentText(getString(R.string.call_body))
            .setContentIntent(PendingIntent.getActivity(this, 1, open, PendingIntent.FLAG_IMMUTABLE))
            .addAction(new Notification.Action.Builder(null, getString(R.string.call_leave), PendingIntent.getActivity(this, 2, leave, PendingIntent.FLAG_IMMUTABLE)).build())
            .build();
        if (Build.VERSION.SDK_INT >= 30) startForeground(1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
        else startForeground(1, notification);
        if (awake == null) {
            awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "maxnet:call");
            awake.acquire(12 * 60 * 60_000L);
        }
        return START_NOT_STICKY;
    }

    @Override public void onTaskRemoved(Intent root) { stopSelf(); }
    @Override public void onDestroy() { if (awake != null && awake.isHeld()) awake.release(); }
    @Override public IBinder onBind(Intent intent) { return null; }
}
