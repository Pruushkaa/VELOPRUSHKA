package ru.veloprushka.app;

import android.service.notification.NotificationListenerService;

/**
 * Required system binding target so MediaSessionManager.getActiveSessions()
 * can read active Spotify / Yandex Music / system media sessions.
 */
public class MediaNotificationListener extends NotificationListenerService {
    // No notification content is read or stored.
}
