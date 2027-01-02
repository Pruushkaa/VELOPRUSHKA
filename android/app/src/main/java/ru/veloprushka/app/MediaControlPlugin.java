package ru.veloprushka.app;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Base64;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.List;
import java.util.Set;

@CapacitorPlugin(name = "MediaControl")
public class MediaControlPlugin extends Plugin {
    private static final int ART_MAX_PX = 256;
    private static final int ART_JPEG_QUALITY = 80;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private MediaSessionManager sessionManager;
    private MediaController activeController;
    private ComponentName listenerComponent;
    private boolean isListening = false;

    private String cachedArtKey = "";
    private String cachedArtDataUrl = null;

    private final MediaSessionManager.OnActiveSessionsChangedListener sessionsChangedListener =
            controllers -> mainHandler.post(() -> attachBestController(controllers));

    private final MediaController.Callback controllerCallback = new MediaController.Callback() {
        @Override
        public void onPlaybackStateChanged(@Nullable PlaybackState state) {
            emitCurrentState();
        }

        @Override
        public void onMetadataChanged(@Nullable MediaMetadata metadata) {
            emitCurrentState();
        }

        @Override
        public void onSessionDestroyed() {
            refreshSessions();
        }
    };

    private boolean hasNotificationAccess() {
        Set<String> enabled = NotificationManagerCompat.getEnabledListenerPackages(getContext());
        return enabled.contains(getContext().getPackageName());
    }

    private ComponentName getListenerComponent() {
        if (listenerComponent == null) {
            listenerComponent = new ComponentName(getContext(), MediaNotificationListener.class);
        }
        return listenerComponent;
    }

    @PluginMethod
    public void checkPermission(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", hasNotificationAccess());
        call.resolve(ret);
    }

    @PluginMethod
    public void openPermissionSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Не удалось открыть настройки доступа к уведомлениям: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (!hasNotificationAccess()) {
            JSObject ret = new JSObject();
            ret.put("granted", false);
            ret.put("media", null);
            call.resolve(ret);
            return;
        }

        mainHandler.post(() -> {
            try {
                if (sessionManager == null) {
                    sessionManager = (MediaSessionManager) getContext()
                            .getSystemService(Context.MEDIA_SESSION_SERVICE);
                }
                if (sessionManager != null && !isListening) {
                    sessionManager.addOnActiveSessionsChangedListener(
                            sessionsChangedListener,
                            getListenerComponent(),
                            mainHandler
                    );
                    isListening = true;
                }
                refreshSessions();
                JSObject ret = new JSObject();
                ret.put("granted", true);
                ret.put("media", buildStatePayload(activeController));
                call.resolve(ret);
            } catch (SecurityException e) {
                isListening = false;
                JSObject ret = new JSObject();
                ret.put("granted", false);
                ret.put("media", null);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Ошибка подключения к медиасессии: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        cleanup();
        call.resolve();
    }

    @PluginMethod
    public void togglePlayPause(PluginCall call) {
        if (!ensureController()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
            return;
        }
        try {
            PlaybackState state = activeController.getPlaybackState();
            int s = state != null ? state.getState() : PlaybackState.STATE_NONE;
            boolean playing = s == PlaybackState.STATE_PLAYING || s == PlaybackState.STATE_BUFFERING;
            if (playing) {
                activeController.getTransportControls().pause();
            } else {
                activeController.getTransportControls().play();
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("isPlaying", !playing);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void next(PluginCall call) {
        if (!ensureController()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
            return;
        }
        try {
            activeController.getTransportControls().skipToNext();
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void previous(PluginCall call) {
        if (!ensureController()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
            return;
        }
        try {
            activeController.getTransportControls().skipToPrevious();
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void openPlayer(PluginCall call) {
        if (activeController == null) {
            call.resolve();
            return;
        }
        try {
            String pkg = activeController.getPackageName();
            Intent launch = getContext().getPackageManager().getLaunchIntentForPackage(pkg);
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(launch);
            }
        } catch (Exception ignored) {
        }
        call.resolve();
    }

    private boolean ensureController() {
        if (!hasNotificationAccess()) return false;
        if (activeController == null) {
            refreshSessions();
        }
        return activeController != null;
    }

    private void refreshSessions() {
        if (!hasNotificationAccess()) {
            detachController();
            return;
        }
        try {
            if (sessionManager == null) {
                sessionManager = (MediaSessionManager) getContext()
                        .getSystemService(Context.MEDIA_SESSION_SERVICE);
            }
            if (sessionManager == null) return;
            List<MediaController> controllers = sessionManager.getActiveSessions(getListenerComponent());
            attachBestController(controllers);
        } catch (SecurityException ignored) {
            detachController();
        }
    }

    private void attachBestController(@Nullable List<MediaController> controllers) {
        MediaController best = null;
        if (controllers != null && !controllers.isEmpty()) {
            for (MediaController c : controllers) {
                PlaybackState st = c.getPlaybackState();
                if (st != null && (st.getState() == PlaybackState.STATE_PLAYING
                        || st.getState() == PlaybackState.STATE_BUFFERING)) {
                    best = c;
                    break;
                }
            }
            if (best == null) {
                best = controllers.get(0);
            }
        }

        if (activeController != null && best != null
                && activeController.getSessionToken().equals(best.getSessionToken())) {
            emitCurrentState();
            return;
        }

        detachController();
        if (best != null) {
            activeController = best;
            activeController.registerCallback(controllerCallback, mainHandler);
        }
        emitCurrentState();
    }

    private void detachController() {
        if (activeController != null) {
            try {
                activeController.unregisterCallback(controllerCallback);
            } catch (Exception ignored) {
            }
            activeController = null;
        }
    }

    private void emitCurrentState() {
        JSObject payload = new JSObject();
        payload.put("granted", hasNotificationAccess());
        payload.put("media", buildStatePayload(activeController));
        notifyListeners("mediaUpdate", payload);
    }

    @Nullable
    private JSObject buildStatePayload(@Nullable MediaController controller) {
        if (controller == null) return null;
        MediaMetadata meta = controller.getMetadata();
        PlaybackState state = controller.getPlaybackState();

        String title = meta != null ? safeString(meta.getString(MediaMetadata.METADATA_KEY_TITLE)) : "";
        String artist = meta != null ? safeString(meta.getString(MediaMetadata.METADATA_KEY_ARTIST)) : "";
        String album = meta != null ? safeString(meta.getString(MediaMetadata.METADATA_KEY_ALBUM)) : "";
        String pkg = safeString(controller.getPackageName());

        if (title.isEmpty() && artist.isEmpty() && meta == null) {
            return null;
        }

        int playbackState = state != null ? state.getState() : PlaybackState.STATE_NONE;
        boolean isPlaying = playbackState == PlaybackState.STATE_PLAYING
                || playbackState == PlaybackState.STATE_BUFFERING;

        String artKey = pkg + "|" + title + "|" + artist + "|" + album;
        if (!artKey.equals(cachedArtKey) || cachedArtDataUrl == null) {
            String extracted = extractArtDataUrl(meta, pkg);
            cachedArtKey = artKey;
            cachedArtDataUrl = extracted;
        }

        JSObject obj = new JSObject();
        obj.put("title", title);
        obj.put("artist", artist);
        obj.put("album", album);
        obj.put("packageName", pkg);
        obj.put("isPlaying", isPlaying);
        if (cachedArtDataUrl != null) {
            obj.put("albumArt", cachedArtDataUrl);
        } else {
            obj.put("albumArt", null);
        }
        return obj;
    }

    @Nullable
    private String extractArtDataUrl(@Nullable MediaMetadata meta, String packageName) {
        // 1. Try direct Bitmap keys from MediaMetadata
        Bitmap bmp = null;
        if (meta != null) {
            bmp = meta.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART);
            if (bmp == null) {
                bmp = meta.getBitmap(MediaMetadata.METADATA_KEY_ART);
            }
            if (bmp == null) {
                bmp = meta.getBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON);
            }
        }
        if (bmp != null && !bmp.isRecycled()) {
            String encoded = bitmapToDataUrl(bmp);
            if (encoded != null) return encoded;
        }

        // 2. Try URI keys from MediaMetadata (content://, file://, or https://)
        if (meta != null) {
            String[] uriKeys = new String[] {
                    MediaMetadata.METADATA_KEY_ALBUM_ART_URI,
                    MediaMetadata.METADATA_KEY_ART_URI,
                    MediaMetadata.METADATA_KEY_DISPLAY_ICON_URI
            };
            for (String key : uriKeys) {
                String uriStr = meta.getString(key);
                if (uriStr == null || uriStr.trim().isEmpty()) continue;
                uriStr = uriStr.trim();
                if (uriStr.startsWith("https://") || uriStr.startsWith("http://")) {
                    return uriStr;
                }
                Bitmap uriBmp = loadBitmapFromUri(Uri.parse(uriStr));
                if (uriBmp != null) {
                    String encoded = bitmapToDataUrl(uriBmp);
                    uriBmp.recycle();
                    if (encoded != null) return encoded;
                }
            }
        }

        // 3. Fallback: read active media notification largeIcon (Samsung One UI / Spotify)
        Bitmap notifBmp = MediaNotificationListener.getLargeIconForPackage(getContext(), packageName);
        if (notifBmp != null && !notifBmp.isRecycled()) {
            return bitmapToDataUrl(notifBmp);
        }

        return null;
    }

    @Nullable
    private Bitmap loadBitmapFromUri(Uri uri) {
        InputStream is = null;
        try {
            is = getContext().getContentResolver().openInputStream(uri);
            if (is == null) return null;
            return BitmapFactory.decodeStream(is);
        } catch (Exception e) {
            return null;
        } finally {
            if (is != null) {
                try {
                    is.close();
                } catch (Exception ignored) {
                }
            }
        }
    }

    @Nullable
    private String bitmapToDataUrl(Bitmap bmp) {
        try {
            int w = bmp.getWidth();
            int h = bmp.getHeight();
            if (w <= 0 || h <= 0) return null;
            Bitmap scaled = bmp;
            if (w > ART_MAX_PX || h > ART_MAX_PX) {
                float scale = Math.min((float) ART_MAX_PX / w, (float) ART_MAX_PX / h);
                int nw = Math.max(1, Math.round(w * scale));
                int nh = Math.max(1, Math.round(h * scale));
                scaled = Bitmap.createScaledBitmap(bmp, nw, nh, true);
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            scaled.compress(Bitmap.CompressFormat.JPEG, ART_JPEG_QUALITY, baos);
            if (scaled != bmp) {
                scaled.recycle();
            }
            String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
            return "data:image/jpeg;base64," + b64;
        } catch (Exception e) {
            return null;
        }
    }

    private String safeString(@Nullable String s) {
        return s != null ? s : "";
    }

    private void cleanup() {
        detachController();
        if (sessionManager != null && isListening) {
            try {
                sessionManager.removeOnActiveSessionsChangedListener(sessionsChangedListener);
            } catch (Exception ignored) {
            }
        }
        isListening = false;
    }

    @Override
    protected void handleOnDestroy() {
        cleanup();
        super.handleOnDestroy();
    }
}
