package net.moonbat.maxnet;

import android.net.Uri;

/** The only site this app shows, and which of its pages belong inside the app. */
final class Site {
    static final String ORIGIN = BuildConfig.SITE;
    static final String HOME = ORIGIN + "/companion/";
    static final String ALERTS = ORIGIN + "/companion/api/desktop/alerts";
    static final String CALL = ORIGIN + "/companion/api/desktop/call";
    static final String PHONE = ORIGIN + "/companion/api/desktop/phone";

    static boolean isOurs(Uri uri) {
        Uri site = Uri.parse(ORIGIN);
        return uri != null && site.getScheme().equals(uri.getScheme()) && site.getHost().equals(uri.getHost()) && site.getPort() == uri.getPort();
    }

    /** Social, and the account page it links to for registering and changing the picture. */
    static boolean isInside(Uri uri) {
        String path = uri == null ? null : uri.getPath();
        return isOurs(uri) && path != null && (path.startsWith("/companion/") || path.equals("/account"));
    }

    private Site() {}
}
