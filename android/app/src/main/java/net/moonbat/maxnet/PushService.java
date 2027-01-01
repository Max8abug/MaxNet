package net.moonbat.maxnet;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/**
 * The site wakes this phone through Google's push service when there is something new. The push itself
 * says nothing more, so Google can't know what it is about. The app then asks the site.
 */
public class PushService extends FirebaseMessagingService {
    private static SharedPreferences prefs(Context context) { return context.getSharedPreferences(MainActivity.PREFS, MODE_PRIVATE); }

    /** Google knows this phone only while someone is signed in. Without Google on it, the job looks by itself. */
    static void follow(Context from, boolean signedIn) {
        Context context = from.getApplicationContext();
        prefs(context).edit().putBoolean("signedIn", signedIn).apply();
        try {
            FirebaseMessaging google = FirebaseMessaging.getInstance();
            if (signedIn) {
                google.getToken().addOnCompleteListener(task -> {
                    if (task.isSuccessful()) tell(context, task.getResult(), true); else MainActivity.note("no push: " + task.getException());
                });
            } else {
                String token = prefs(context).getString("pushToken", null);
                if (token == null) return;
                prefs(context).edit().remove("pushToken").apply();
                tell(context, token, false);
                google.deleteToken();
            }
        } catch (RuntimeException error) { MainActivity.note("no push: " + error); }
    }

    /** Google or the site can turn this phone away at first. Without this, calls wouldn't ring until someone opened the app again. */
    static void retry(Context context) {
        if (prefs(context).getBoolean("signedIn", false) && !prefs(context).contains("pushToken")) follow(context, true);
    }

    private static void tell(Context context, String token, boolean on) {
        new Thread(() -> {
            try {
                if (on && !prefs(context).getBoolean("signedIn", false)) return;
                Alerts.ask(Site.PHONE, on ? cookie() : null, new JSONObject().put("token", token).put("on", on));
                if (on) prefs(context).edit().putString("pushToken", token).apply();
                MainActivity.note("push is " + (on ? "on" : "off"));
            } catch (Exception error) { MainActivity.note("push not told: " + error); } // the job tries again
        }).start();
    }

    /** The cookies belong to the browser engine, which starts on the main thread. */
    static String cookie() throws Exception {
        FutureTask<String> read = new FutureTask<>(() -> CookieManager.getInstance().getCookie(Site.ALERTS));
        new Handler(Looper.getMainLooper()).post(read);
        return read.get(15, TimeUnit.SECONDS);
    }

    @Override public void onNewToken(String token) { if (prefs(this).getBoolean("signedIn", false)) tell(getApplicationContext(), token, true); }

    @Override public void onMessageReceived(RemoteMessage message) {
        MainActivity.note("woken" + (MainActivity.visible ? ", but is open" : ""));
        if (MainActivity.visible) return; // the page looks by itself
        try {
            String cookie = cookie();
            if (cookie != null) Alerts.look(this, cookie);
        } catch (Exception error) { MainActivity.note("no messages: " + error); } // the job catches up
    }
}
