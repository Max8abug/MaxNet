package net.moonbat.maxnet;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.Arrays;
import java.util.List;

/** Pictures on their way to the page. The camera app may write to the one that it was asked for, and nobody else sees any. */
public class Photos extends ContentProvider {
    private static final List<String> WEB = Arrays.asList("image/jpeg", "image/png", "image/gif", "image/webp");
    private static final int LARGEST = 3000; // pixels

    private static String authority(Context context) { return context.getPackageName() + ".photos"; }
    static boolean isOurs(Context context, Uri uri) { return authority(context).equals(uri.getAuthority()); }
    private static File folder(Context context) {
        File folder = new File(context.getCacheDir(), "photos");
        folder.mkdirs();
        return folder;
    }
    private static File file(Context context, Uri uri) { return new File(folder(context), new File(String.valueOf(uri.getLastPathSegment())).getName()); }

    /** The address of a new, empty picture. Clears out those of yesterday. */
    static Uri empty(Context context) {
        File[] old = folder(context).listFiles();
        if (old != null) for (File one : old) if (System.currentTimeMillis() - one.lastModified() > 24 * 60 * 60_000L) one.delete();
        return new Uri.Builder().scheme("content").authority(authority(context)).appendPath("photo-" + System.currentTimeMillis() + ".jpg").build();
    }
    static boolean isEmpty(Context context, Uri uri) { return file(context, uri).length() == 0; }

    /** The same picture in a form that web pages can show. Phones also keep them as HEIC, which pages can't. */
    static Uri readable(Context context, Uri uri) {
        String type = context.getContentResolver().getType(uri);
        if (Build.VERSION.SDK_INT < 28 || type == null || !type.startsWith("image/") || WEB.contains(type)) return uri;
        Uri made = empty(context);
        try (FileOutputStream out = new FileOutputStream(file(context, made))) {
            Bitmap picture = ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.getContentResolver(), uri), (decoder, info, source) -> {
                decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                int width = info.getSize().getWidth(), height = info.getSize().getHeight(), longest = Math.max(width, height);
                if (longest > LARGEST) decoder.setTargetSize(Math.max(1, width * LARGEST / longest), Math.max(1, height * LARGEST / longest));
            });
            picture.compress(Bitmap.CompressFormat.JPEG, 90, out);
            return made;
        } catch (IOException | RuntimeException error) { return uri; } // the page then says what it accepts
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return "image/jpeg"; }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        return ParcelFileDescriptor.open(file(getContext(), uri), ParcelFileDescriptor.parseMode(mode));
    }
    @Override public Cursor query(Uri uri, String[] wanted, String where, String[] values, String order) {
        String[] columns = wanted != null ? wanted : new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
        File file = file(getContext(), uri);
        MatrixCursor found = new MatrixCursor(columns, 1);
        MatrixCursor.RowBuilder row = found.newRow();
        for (String column : columns) row.add(OpenableColumns.DISPLAY_NAME.equals(column) ? file.getName() : OpenableColumns.SIZE.equals(column) ? (Object) file.length() : null);
        return found;
    }
    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String where, String[] values) { return 0; }
    @Override public int update(Uri uri, ContentValues changes, String where, String[] values) { return 0; }
}
