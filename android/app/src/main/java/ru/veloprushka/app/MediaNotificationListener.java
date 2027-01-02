package ru.veloprushka.app;

import android.app.Notification;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import androidx.annotation.Nullable;

/**
 * Required system binding target so MediaSessionManager.getActiveSessions()
 * can read active Spotify / Yandex Music / system media sessions.
 * Also provides a large-icon fallback for album art when MediaMetadata omits the Bitmap.
 */
public class MediaNotificationListener extends NotificationListenerService {
    private static volatile MediaNotificationListener instance;

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        instance = this;
    }

    @Override
    public void onListenerDisconnected() {
        instance = null;
        super.onListenerDisconnected();
    }

    @Override
    public void onDestroy() {
        if (instance == this) {
            instance = null;
        }
        super.onDestroy();
    }

    @Nullable
    public static Bitmap getLargeIconForPackage(Context context, String packageName) {
        MediaNotificationListener svc = instance;
        if (svc == null || packageName == null || packageName.isEmpty()) return null;
        try {
            StatusBarNotification[] active = svc.getActiveNotifications();
            if (active == null) return null;
            for (StatusBarNotification sbn : active) {
                if (!packageName.equals(sbn.getPackageName())) continue;
                Notification notif = sbn.getNotification();
                if (notif == null) continue;
                boolean isMedia = Notification.CATEGORY_TRANSPORT.equals(notif.category)
                        || (notif.extras != null && notif.extras.containsKey(Notification.EXTRA_MEDIA_SESSION));
                if (!isMedia) continue;

                Icon largeIcon = notif.getLargeIcon();
                if (largeIcon != null) {
                    Bitmap bmp = iconToBitmap(context, largeIcon);
                    if (bmp != null) return bmp;
                }
                if (notif.extras != null) {
                    Object extra = notif.extras.get(Notification.EXTRA_LARGE_ICON);
                    if (extra instanceof Bitmap) {
                        return (Bitmap) extra;
                    }
                    if (extra instanceof Icon) {
                        Bitmap bmp = iconToBitmap(context, (Icon) extra);
                        if (bmp != null) return bmp;
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    @Nullable
    private static Bitmap iconToBitmap(Context context, Icon icon) {
        try {
            Drawable drawable = icon.loadDrawable(context);
            if (drawable == null) return null;
            if (drawable instanceof BitmapDrawable) {
                Bitmap b = ((BitmapDrawable) drawable).getBitmap();
                if (b != null && !b.isRecycled()) return b;
            }
            int w = Math.max(1, drawable.getIntrinsicWidth());
            int h = Math.max(1, drawable.getIntrinsicHeight());
            Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(out);
            drawable.setBounds(0, 0, canvas.getWidth(), canvas.getHeight());
            drawable.draw(canvas);
            return out;
        } catch (Exception e) {
            return null;
        }
    }
}
