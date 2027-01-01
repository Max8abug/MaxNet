package net.moonbat.maxnet;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Intent;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Fills the screen of a locked or sleeping phone while someone calls. */
public class CallActivity extends Activity {
    private static volatile CallActivity open;
    private TextView name;
    private String call;

    static void close() { CallActivity now = open; if (now != null) now.runOnUiThread(now::finish); }

    @SuppressWarnings("deprecation") @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        open = this;
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        int gap = Math.round(24 * getResources().getDisplayMetrics().density);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setGravity(Gravity.CENTER);
        page.setPadding(gap, gap * 2, gap, gap * 2);
        page.setBackgroundColor(getColor(R.color.screen));
        name = words(34);
        page.addView(name);
        TextView what = words(16);
        what.setText(R.string.ring_body);
        what.setPadding(0, gap / 2, 0, gap * 3);
        page.addView(what);
        page.addView(button(R.string.ring_yes, R.color.phosphor, this::answer), new LinearLayout.LayoutParams(-1, gap * 3));
        LinearLayout.LayoutParams below = new LinearLayout.LayoutParams(-1, gap * 3);
        below.topMargin = gap;
        page.addView(button(R.string.ring_no, R.color.brand, this::decline), below);
        setContentView(page);
        about(getIntent());
    }
    @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); about(intent); }

    private void about(Intent intent) {
        call = intent.getStringExtra(RingService.ID);
        name.setText(intent.getStringExtra(RingService.FROM));
        if (call == null) finish();
    }

    private TextView words(int size) {
        TextView text = new TextView(this);
        text.setTypeface(Typeface.MONOSPACE);
        text.setTextColor(getColor(R.color.phosphor));
        text.setTextSize(size);
        text.setGravity(Gravity.CENTER);
        return text;
    }
    private Button button(int text, int color, Runnable then) {
        Button button = new Button(this);
        button.setText(text);
        button.setTextSize(18);
        button.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        button.setTextColor(getColor(R.color.screen));
        button.setBackgroundColor(getColor(color));
        button.setOnClickListener(view -> then.run());
        return button;
    }

    /** Messages must not show on a locked phone, so it has to be unlocked first. */
    private void answer() {
        KeyguardManager lock = getSystemService(KeyguardManager.class);
        if (!lock.isKeyguardLocked()) { enter(); return; }
        lock.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
            @Override public void onDismissSucceeded() { enter(); }
        });
    }
    private void enter() { startActivity(RingService.answer(this, call)); finish(); }
    private void decline() { startForegroundService(RingService.decline(this, call)); finish(); }

    @Override protected void onDestroy() { if (open == this) open = null; super.onDestroy(); }
}
