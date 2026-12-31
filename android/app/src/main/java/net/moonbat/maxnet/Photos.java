package net.moonbat.maxnet;

import android.annotation.TargetApi;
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
import android.webkit.MimeTypeMap;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

/** Pictures on their way to the page. The camera app may write to the one that it was asked for, and nobody else sees any. */
public class Photos extends ContentProvider {
    private static final List<String> WEB = Arrays.asList("image/jpeg", "image/png", "image/gif", "image/webp");
    private static final int LARGEST = 3000; // pixels
    private static final long MOST = 100_000_000; // bytes
    private static final AtomicInteger COUNT = new AtomicInteger();

    private static String authority(Context context) { return context.getPackageName() + ".photos"; }
    static boolean isOurs(Context context, Uri uri) { return authority(context).equals(uri.getAuthority()); }
    private static File folder(Context context) {
        File folder = new File(context.getCacheDir(), "photos");
        folder.mkdirs();
        return folder;
    }
    private static File file(Context context, Uri uri) { return new File(folder(context), new File(String.valueOf(uri.getLastPathSegment())).getName()); }

    /** The address of a new, empty picture. Clears out those of yesterday. */
    static Uri empty(Context context) { return fresh(context, "jpg"); }
    private static Uri fresh(Context context, String ending) {
        File[] old = folder(context).listFiles();
        if (old != null) for (File one : old) if (System.currentTimeMillis() - one.lastModified() > 24 * 60 * 60_000L) one.delete();
        return new Uri.Builder().scheme("content").authority(authority(context)).appendPath("photo-" + System.currentTimeMillis() + "-" + COUNT.incrementAndGet() + "." + ending).build();
    }
    static boolean isEmpty(Context context, Uri uri) { return file(context, uri).length() == 0; }

    /**
     * A copy for the page, in a form that it can show. The web engine refuses a file whose record changes after it was
     * chosen, which the phone's gallery does as it likes. Phones also keep photos as HEIC, which pages can't show.
     */
    static Uri readable(Context context, Uri uri) {
        String type = isOurs(context, uri) ? "image/jpeg" : context.getContentResolver().getType(uri);
        boolean picture = type != null && type.startsWith("image/");
        if (!picture && (type == null || !type.startsWith("video/"))) return uri;
        boolean convert = picture && !WEB.contains(type) && Build.VERSION.SDK_INT >= 28;
        String ending = convert ? "jpg" : MimeTypeMap.getSingleton().getExtensionFromMimeType(type);
        if (ending == null) return uri;
        Uri made = fresh(context, ending);
        try (FileOutputStream out = new FileOutputStream(file(context, made))) {
            if (convert) convert(context, uri, out);
            else try (InputStream in = context.getContentResolver().openInputStream(uri)) {
                byte[] part = new byte[65536];
                long total = 0;
                for (int count; (count = in.read(part)) > 0; out.write(part, 0, count)) if ((total += count) > MOST) throw new IOException("too large to copy");
            }
            return made;
        } catch (IOException | RuntimeException error) { // the page then says what it accepts
            file(context, made).delete();
            return uri;
        }
    }
    @TargetApi(28) private static void convert(Context context, Uri uri, OutputStream out) throws IOException {
        Bitmap picture = ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.getContentResolver(), uri), (decoder, info, source) -> {
            decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            int width = info.getSize().getWidth(), height = info.getSize().getHeight(), longest = Math.max(width, height);
            if (longest > LARGEST) decoder.setTargetSize(Math.max(1, width * LARGEST / longest), Math.max(1, height * LARGEST / longest));
        });
        picture.compress(Bitmap.CompressFormat.JPEG, 90, out);
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) {
        String name = String.valueOf(uri.getLastPathSegment());
        return MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(name.lastIndexOf('.') + 1));
    }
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
