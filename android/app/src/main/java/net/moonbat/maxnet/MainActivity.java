package net.moonbat.maxnet;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;
import java.util.Arrays;
import org.json.JSONException;
import org.json.JSONObject;

/** Shows Social from the site, and gives it what a web page cannot do by itself on a phone. */
public class MainActivity extends Activity {
    static final String PREFS = "maxnet";
    static final String LEAVE_CALL = "leaveCall";
    /** Whether someone is looking at the app, so nothing needs announcing. */
    static volatile boolean visible;

    private static final int MICROPHONE = 1, NOTIFICATIONS = 2, FILES = 3, PHOTO = 4;
    private static final int OLDEST_WEBVIEW = 111; // what the pages' styling needs
    private boolean asking; // about an update
    private static final long UNSEEN = 16_000; // the page looks for messages every 15 seconds, so the last ones may not have been on it
    private long left; // when someone turned away. Android can take seconds longer to stop the app.

    private final Handler main = new Handler(Looper.getMainLooper());
    private FrameLayout root;
    private WebView web;
    private LinearLayout offline;
    private TextView offlineText;
    private View fullscreen;
    private WebChromeClient.CustomViewCallback fullscreenDone;
    private ValueCallback<Uri[]> files;
    private Uri photo; // where the camera app puts what it takes
    private PermissionRequest microphone;
    /** The private line to the page. Only the page itself gets it, never a video or advert inside it. */
    private WebMessagePort line;
    private boolean lineReady, failed, inCall;
    /** Whether someone is signed in on the page, so it can open their conversations. */
    private boolean signedInPage;
    private JSONObject opening;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        AlertsJob.createChannels(this);
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.screen));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets edge = fullscreen != null ? Insets.NONE : insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(edge.left, edge.top, edge.right, edge.bottom);
            }
            return insets;
        });
        makeOffline();
        setContentView(root);
        makeWeb();
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
        remember(getIntent());
        start();
    }

    private void start() {
        failed = false;
        PackageInfo engine = WebView.getCurrentWebViewPackage();
        String version = engine == null || engine.versionName == null ? "" : engine.versionName.split("\\.")[0];
        if (version.matches("\\d+") && Integer.parseInt(version) < OLDEST_WEBVIEW) { showOffline(R.string.old_webview); return; }
        web.loadUrl(Site.HOME);
    }

    // ------------------------------------------------------------ the page

    private void makeWeb() {
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.screen));
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false); // other people's voices must play by themselves
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " MaxNetApp/" + BuildConfig.VERSION_NAME);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Chrome());
        web.setDownloadListener((url, agent, disposition, type, length) -> openOutside(Uri.parse(url)));
        root.addView(web, 0, new FrameLayout.LayoutParams(-1, -1));
    }

    private class Pages extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (!request.isForMainFrame()) return false;
            Uri uri = request.getUrl();
            if (Site.isInside(uri)) return false;
            if (Site.isOurs(uri) && "/".equals(uri.getPath())) view.loadUrl(Site.HOME); // the monitor room stays on the website
            else openOutside(uri);
            return true;
        }
        @Override public void onPageStarted(WebView view, String url, Bitmap icon) {
            closeLine();
            setInCall(false);
        }
        @Override public void onPageFinished(WebView view, String url) {
            if (failed) return;
            offline.setVisibility(View.GONE);
            web.setVisibility(View.VISIBLE);
            if (url.startsWith(Site.HOME)) openLine(5);
        }
        @Override public void doUpdateVisitedHistory(WebView view, String url, boolean reload) {
            // The account page's Quit moves to the monitor room without loading anything.
            Uri uri = Uri.parse(url);
            if (Site.isOurs(uri) && !Site.isInside(uri)) main.post(() -> view.loadUrl(Site.HOME));
        }
        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) showOffline(R.string.offline_body);
        }
        @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame() && response.getStatusCode() >= 500) showOffline(R.string.offline_body);
        }
        @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, android.net.http.SslError error) {
            handler.cancel();
            if (error.getUrl() != null && error.getUrl().equals(view.getUrl())) showOffline(R.string.offline_body);
        }
        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // The phone ran out of memory. Start the page again rather than crash.
            closeLine();
            setInCall(false);
            if (fullscreen != null) leaveFullscreen();
            root.removeView(view);
            view.destroy();
            makeWeb();
            start();
            return true;
        }
    }

    private class Chrome extends WebChromeClient {
        @Override public void onPermissionRequest(PermissionRequest request) {
            boolean voice = Site.isOurs(request.getOrigin()) && Arrays.equals(request.getResources(), new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
            if (!voice) { request.deny(); return; }
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) { request.grant(request.getResources()); return; }
            if (microphone != null) microphone.deny();
            microphone = request;
            requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, MICROPHONE);
        }
        @Override public void onPermissionRequestCanceled(PermissionRequest request) { if (microphone == request) microphone = null; }
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> done, FileChooserParams wanted) {
            if (files != null) files.onReceiveValue(null);
            files = done;
            String[] types = Arrays.stream(wanted.getAcceptTypes()).filter(type -> type.contains("/")).toArray(String[]::new);
            boolean several = wanted.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
            if (Arrays.stream(types).noneMatch(type -> type.startsWith("image/"))) return browse(types, several);
            new AlertDialog.Builder(MainActivity.this)
                .setItems(R.array.picture_from, (dialog, which) -> {
                    if (which == 0) takePhoto(); else if (which == 1) choosePhotos(types, several); else browse(types, several);
                })
                .setOnCancelListener(dialog -> chose(null)).show();
            return true;
        }
        @Override public void onShowCustomView(View view, CustomViewCallback done) {
            if (fullscreen != null) { done.onCustomViewHidden(); return; }
            fullscreen = view;
            fullscreenDone = done;
            root.addView(view, new FrameLayout.LayoutParams(-1, -1));
            view.setBackgroundColor(0xFF000000);
            setBars(false);
        }
        @Override public void onHideCustomView() { if (fullscreen != null) leaveFullscreen(); }
    }

    // ------------------------------------------------------------ pictures and files for the page

    private boolean pick(Intent intent, int code) {
        try { startActivityForResult(intent, code); return true; }
        catch (ActivityNotFoundException error) { say(R.string.no_app); chose(null); return true; }
    }
    private boolean browse(String[] types, boolean several) {
        Intent intent = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(types.length == 1 ? types[0] : "*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, several);
        if (types.length > 1) intent.putExtra(Intent.EXTRA_MIME_TYPES, types);
        return pick(intent, FILES);
    }
    /** The phone's camera app takes it, so MaxNet itself needs no permission for the camera. */
    private void takePhoto() {
        photo = Photos.empty(this);
        Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, photo)
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        intent.setClipData(ClipData.newRawUri("", photo));
        pick(intent, PHOTO);
    }
    private void choosePhotos(String[] types, boolean several) {
        boolean videos = Arrays.stream(types).anyMatch(type -> type.startsWith("video/"));
        Intent intent;
        if (Build.VERSION.SDK_INT >= 33) {
            intent = new Intent(MediaStore.ACTION_PICK_IMAGES); // shows videos too unless told otherwise
            if (!videos) intent.setType("image/*");
            if (several) intent.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, Math.min(10, MediaStore.getPickImagesMaxLimit()));
        } else {
            intent = new Intent(Intent.ACTION_PICK).setDataAndType(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, videos ? "*/*" : "image/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, several);
            if (videos) intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "image/*", "video/*" });
        }
        pick(intent, FILES);
    }
    private void chose(Uri[] chosen) {
        if (files == null) return;
        ValueCallback<Uri[]> done = files;
        files = null;
        done.onReceiveValue(chosen);
    }

    private void leaveFullscreen() {
        root.removeView(fullscreen);
        fullscreen = null;
        fullscreenDone.onCustomViewHidden();
        setBars(true);
    }

    @SuppressWarnings("deprecation")
    private void setBars(boolean shown) {
        if (Build.VERSION.SDK_INT >= 30) {
            if (shown) getWindow().getInsetsController().show(WindowInsets.Type.systemBars());
            else getWindow().getInsetsController().hide(WindowInsets.Type.systemBars());
        } else if (shown) getWindow().clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        root.requestApplyInsets();
    }

    private void openOutside(Uri uri) {
        String scheme = uri.getScheme();
        if (!"https".equals(scheme) && !"http".equals(scheme) && !"mailto".equals(scheme)) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
        catch (ActivityNotFoundException error) { say(R.string.no_app); }
    }

    // ------------------------------------------------------------ talking with the page (see lib/android.ts)

    private void openLine(int tries) {
        if (lineReady || tries == 0) return;
        closeLine();
        WebMessagePort[] ends = web.createWebMessageChannel();
        line = ends[0];
        line.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort port, WebMessage message) {
                try { if (port == line) hear(new JSONObject(message.getData())); } catch (JSONException error) { /* not ours */ }
            }
        }, main);
        web.postWebMessage(new WebMessage("maxnet-app", new WebMessagePort[] { ends[1] }), Uri.parse(Site.ORIGIN));
        WebMessagePort opened = line;
        main.postDelayed(() -> { if (line == opened) openLine(tries - 1); }, 2000);
    }

    private void closeLine() {
        if (line != null) line.close();
        line = null;
        lineReady = false;
        signedInPage = false;
    }

    private boolean tell(JSONObject message) {
        if (!lineReady) return false;
        line.postMessage(new WebMessage(message.toString()));
        note("to the page: " + message);
        return true;
    }

    private static JSONObject message(String type) {
        try { return new JSONObject().put("type", type); } catch (JSONException error) { throw new IllegalStateException(error); }
    }

    private void hear(JSONObject message) {
        note("from the page: " + message);
        switch (message.optString("type")) {
            case "ready":
                lineReady = true;
                tell(message("canUpdate")); // versions before 0.1.4 had no way to look by hand
                break;
            case "checkUpdate":
                checkForUpdate(true, true);
                break;
            case "user":
                boolean signedIn = !message.isNull("name");
                CookieManager.getInstance().flush();
                AlertsJob.follow(this, signedIn);
                if (!signedIn) break;
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED && !prefs().getBoolean("asked", false)) {
                    prefs().edit().putBoolean("asked", true).apply();
                    requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, NOTIFICATIONS);
                } else askToStayAwake();
                // Only now does the page know whose conversations it may open.
                signedInPage = true;
                showOpening(5);
                break;
            case "opened":
                opening = null;
                break;
            case "voice":
                setInCall(message.optBoolean("on"));
                break;
            case "leaveApp":
                moveTaskToBack(true);
                break;
            default:
        }
    }

    /** Keeps the call going, with a notification, while the app is not on screen. */
    private void setInCall(boolean now) {
        if (now == inCall) return;
        inCall = now;
        web.setRendererPriorityPolicy(now ? WebView.RENDERER_PRIORITY_IMPORTANT : WebView.RENDERER_PRIORITY_BOUND, !now);
        Intent call = new Intent(this, CallService.class);
        if (!now) stopService(call);
        else if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED && visible) startForegroundService(call);
    }

    // ------------------------------------------------------------ the phone

    private void back() {
        if (fullscreen != null) leaveFullscreen();
        else if (offline.getVisibility() == View.VISIBLE) moveTaskToBack(true);
        else if (tell(message("back"))) { /* the page answers with leaveApp when there is nothing to close */ }
        else if (web.canGoBack()) web.goBack();
        else moveTaskToBack(true);
    }

    /** Before Android 13. Later ones use the callback registered in onCreate. */
    @SuppressLint("GestureBackNavigation") @SuppressWarnings("deprecation") @Override public void onBackPressed() { back(); }

    @Override protected void onStart() {
        super.onStart();
        visible = true;
        web.onResume();
        web.resumeTimers();
        AlertsJob.clear(this);
        RingService.stop(this); // the page rings now
        checkForUpdate(false);
    }

    @Override protected void onPause() {
        left = System.currentTimeMillis();
        super.onPause();
    }

    @Override protected void onStop() {
        visible = false;
        prefs().edit().putLong("lastSeen", left - UNSEEN).apply();
        CookieManager.getInstance().flush();
        // Off screen it neither plays nor asks the site anything, except during a call.
        if (!inCall) { web.onPause(); web.pauseTimers(); }
        super.onStop();
    }

    @Override protected void onDestroy() {
        stopService(new Intent(this, CallService.class));
        closeLine();
        root.removeView(web);
        web.resumeTimers();
        web.destroy();
        super.onDestroy();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        note("opened by " + intent + " about " + intent.getStringExtra("source"));
        if (intent.getBooleanExtra(LEAVE_CALL, false)) { tell(message("leaveVoice")); return; }
        remember(intent);
        showOpening(5);
    }

    /** Opens the conversation of a tapped notification. Kept until the page says it did. */
    private void showOpening(int tries) {
        if (opening == null || tries == 0 || !signedInPage) return;
        tell(opening);
        JSONObject sent = opening;
        main.postDelayed(() -> { if (opening == sent) showOpening(tries - 1); }, 1500);
    }

    /** What a tapped notification was about. */
    private void remember(Intent intent) {
        String source = intent.getStringExtra("source");
        if (source == null) return;
        if (source.equals(Updates.SOURCE)) { intent.removeExtra("source"); checkForUpdate(true); return; }
        try {
            opening = message("open").put("source", source).put("target", intent.getStringExtra("target"))
                .put("channel", intent.getStringExtra("channel")).put("id", intent.getStringExtra("id"));
        } catch (JSONException error) { opening = null; }
        intent.removeExtra("source");
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        if (code == NOTIFICATIONS) { askToStayAwake(); return; }
        if (code != MICROPHONE || microphone == null) return;
        PermissionRequest request = microphone;
        microphone = null;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) request.grant(request.getResources());
        else { request.deny(); say(R.string.mic_denied); }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if ((code != FILES && code != PHOTO) || files == null) return;
        Uri[] chosen = null;
        if (code == PHOTO) {
            if (result == RESULT_OK && photo != null && !Photos.isEmpty(this, photo)) chosen = new Uri[] { photo };
            photo = null;
        } else if (result == RESULT_OK && data != null) {
            ClipData several = data.getClipData();
            if (several != null) {
                chosen = new Uri[several.getItemCount()];
                for (int i = 0; i < chosen.length; i++) chosen[i] = several.getItemAt(i).getUri();
            } else if (data.getData() != null) chosen = new Uri[] { data.getData() };
            // Never hand over the app's own private files, whatever the picker returned.
            if (chosen != null && !Arrays.stream(chosen).allMatch(uri -> "content".equals(uri.getScheme()) && !Photos.isOurs(this, uri))) chosen = null;
        }
        if (chosen == null) { chose(null); return; }
        Uri[] found = chosen;
        ValueCallback<Uri[]> asked = files;
        new Thread(() -> {
            for (int i = 0; i < found.length; i++) found[i] = Photos.readable(getApplicationContext(), found[i]);
            main.post(() -> { if (files == asked) chose(found); });
        }).start();
    }

    // ------------------------------------------------------------ no connection, and updates

    private void makeOffline() {
        int gap = Math.round(24 * getResources().getDisplayMetrics().density);
        offline = new LinearLayout(this);
        offline.setOrientation(LinearLayout.VERTICAL);
        offline.setGravity(Gravity.CENTER);
        offline.setPadding(gap, gap, gap, gap);
        offline.setVisibility(View.GONE);
        TextView title = new TextView(this);
        title.setText(R.string.offline_title);
        title.setTextSize(30);
        offlineText = new TextView(this);
        offlineText.setTextSize(16);
        offlineText.setPadding(0, gap / 2, 0, gap);
        for (TextView text : new TextView[] { title, offlineText }) {
            text.setTypeface(android.graphics.Typeface.MONOSPACE);
            text.setTextColor(getColor(R.color.phosphor));
            text.setGravity(Gravity.CENTER);
            offline.addView(text);
        }
        Button retry = new Button(this);
        retry.setText(R.string.retry);
        retry.setOnClickListener(view -> start());
        offline.addView(retry, new LinearLayout.LayoutParams(-2, -2));
        root.addView(offline, new FrameLayout.LayoutParams(-1, -1));
    }

    private void showOffline(int text) {
        failed = true;
        offlineText.setText(text);
        web.setVisibility(View.INVISIBLE);
        offline.setVisibility(View.VISIBLE);
    }

    /** The app is not in a store, so it looks for new versions itself, at most once a day. */
    /** Android looks for messages ever more rarely in apps that are seldom opened, down to once a day, unless they are exempt. */
    @SuppressLint("BatteryLife") private void askToStayAwake() {
        if (prefs().getBoolean("askedAwake", false) || !getSystemService(NotificationManager.class).areNotificationsEnabled()) return;
        if (getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName())) return;
        prefs().edit().putBoolean("askedAwake", true).apply();
        new AlertDialog.Builder(this).setTitle(R.string.awake_title).setMessage(R.string.awake_body)
            .setPositiveButton(R.string.awake_yes, (dialog, which) -> {
                try { startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))); }
                catch (ActivityNotFoundException error) { note("no battery setting: " + error); }
            })
            .setNegativeButton(R.string.awake_no, null).show();
    }

    private void checkForUpdate(boolean now) { checkForUpdate(now, false); }
    /** What came of a look someone asked for on the page: "none", "found" or "failed". */
    private void foundUpdate(boolean asked, String result) {
        if (!asked) return;
        main.post(() -> {
            try { tell(message("update").put("result", result)); } catch (JSONException error) { throw new IllegalStateException(error); }
        });
    }
    private void checkForUpdate(boolean now, boolean byHand) {
        if (asking || (!now && !Updates.mayAsk(this))) return;
        new Thread(() -> {
            try {
                JSONObject found = Updates.newer(getApplicationContext(), now, "updateChecked");
                foundUpdate(byHand, found == null ? "none" : "found");
                if (found == null) return;
                String version = found.getString("version");
                main.post(() -> {
                    if (asking || isFinishing() || isDestroyed()) return;
                    asking = true;
                    new AlertDialog.Builder(this).setTitle(R.string.update_title).setMessage(getString(R.string.update_body, version))
                        .setPositiveButton(R.string.update_get, (dialog, which) -> update())
                        .setNegativeButton(R.string.later, (dialog, which) -> Updates.later(this))
                        .setOnCancelListener(dialog -> Updates.later(this))
                        .setOnDismissListener(dialog -> asking = false).show();
                });
            } catch (Exception error) { note("no update: " + error); foundUpdate(byHand, "failed"); } // tries again next time
        }).start();
    }
    private void update() {
        say(R.string.update_loading);
        new Thread(() -> {
            try { Updates.install(getApplicationContext()); }
            catch (Exception error) { note("update failed: " + error); main.post(() -> say(R.string.update_failed)); }
        }).start();
    }

    private SharedPreferences prefs() { return getSharedPreferences(PREFS, MODE_PRIVATE); }
    static void note(String text) { if (BuildConfig.DEBUG) android.util.Log.i("maxnet", text); }
    private void say(int text) { Toast.makeText(this, text, Toast.LENGTH_LONG).show(); }
}
