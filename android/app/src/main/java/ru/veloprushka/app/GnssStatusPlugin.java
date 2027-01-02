package ru.veloprushka.app;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.GnssStatus;
import android.location.LocationManager;
import android.os.Handler;
import android.os.Looper;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "GnssStatus")
public class GnssStatusPlugin extends Plugin {
    private static final long EMIT_THROTTLE_MS = 1000L;

    private LocationManager locationManager;
    private GnssStatus.Callback gnssCallback;
    private boolean isListening = false;
    private long lastEmitMs = 0L;
    private JSObject lastSnapshot = null;

    @PluginMethod
    public void start(PluginCall call) {
        Context context = getContext();
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)
                != PackageManager.PERMISSION_GRANTED) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("reason", "permission_denied");
            call.resolve(ret);
            return;
        }

        if (isListening) {
            JSObject ret = new JSObject();
            ret.put("started", true);
            if (lastSnapshot != null) {
                ret.put("status", lastSnapshot);
            }
            call.resolve(ret);
            return;
        }

        try {
            locationManager = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
            if (locationManager == null) {
                JSObject ret = new JSObject();
                ret.put("started", false);
                ret.put("reason", "unavailable");
                call.resolve(ret);
                return;
            }

            gnssCallback = new GnssStatus.Callback() {
                @Override
                public void onSatelliteStatusChanged(@NonNull GnssStatus status) {
                    long now = System.currentTimeMillis();
                    JSObject payload = buildPayload(status);
                    lastSnapshot = payload;
                    if (now - lastEmitMs >= EMIT_THROTTLE_MS) {
                        lastEmitMs = now;
                        notifyListeners("gnssStatus", payload);
                    }
                }

                @Override
                public void onStopped() {
                    JSObject payload = new JSObject();
                    payload.put("total", 0);
                    payload.put("used", 0);
                    payload.put("avgCn0", 0);
                    lastSnapshot = payload;
                    notifyListeners("gnssStatus", payload);
                }
            };

            Handler mainHandler = new Handler(Looper.getMainLooper());
            mainHandler.post(() -> {
                try {
                    boolean ok = locationManager.registerGnssStatusCallback(gnssCallback, mainHandler);
                    isListening = ok;
                    JSObject ret = new JSObject();
                    ret.put("started", ok);
                    call.resolve(ret);
                } catch (RuntimeException e) {
                    isListening = false;
                    JSObject ret = new JSObject();
                    ret.put("started", false);
                    ret.put("reason", e.getMessage());
                    call.resolve(ret);
                }
            });
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("reason", e.getMessage());
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        unregisterCallback();
        call.resolve();
    }

    @PluginMethod
    public void getLatest(PluginCall call) {
        JSObject ret = new JSObject();
        if (lastSnapshot != null) {
            ret.put("status", lastSnapshot);
        } else {
            ret.put("status", null);
        }
        call.resolve(ret);
    }

    private void unregisterCallback() {
        if (locationManager != null && gnssCallback != null) {
            try {
                locationManager.unregisterGnssStatusCallback(gnssCallback);
            } catch (Exception ignored) {
            }
        }
        gnssCallback = null;
        isListening = false;
    }

    private JSObject buildPayload(GnssStatus status) {
        int count = status.getSatelliteCount();
        int totalUsed = 0;
        float cn0Sum = 0f;
        int cn0Count = 0;

        int gpsUsed = 0, gpsTotal = 0;
        int glonassUsed = 0, glonassTotal = 0;
        int galileoUsed = 0, galileoTotal = 0;
        int beidouUsed = 0, beidouTotal = 0;
        int otherUsed = 0, otherTotal = 0;

        for (int i = 0; i < count; i++) {
            boolean used = status.usedInFix(i);
            if (used) {
                totalUsed++;
                float cn0 = status.getCn0DbHz(i);
                if (cn0 > 0f && Float.isFinite(cn0)) {
                    cn0Sum += cn0;
                    cn0Count++;
                }
            }

            switch (status.getConstellationType(i)) {
                case GnssStatus.CONSTELLATION_GPS:
                    gpsTotal++;
                    if (used) gpsUsed++;
                    break;
                case GnssStatus.CONSTELLATION_GLONASS:
                    glonassTotal++;
                    if (used) glonassUsed++;
                    break;
                case GnssStatus.CONSTELLATION_GALILEO:
                    galileoTotal++;
                    if (used) galileoUsed++;
                    break;
                case GnssStatus.CONSTELLATION_BEIDOU:
                    beidouTotal++;
                    if (used) beidouUsed++;
                    break;
                default:
                    otherTotal++;
                    if (used) otherUsed++;
                    break;
            }
        }

        JSObject gps = new JSObject();
        gps.put("used", gpsUsed);
        gps.put("total", gpsTotal);

        JSObject glonass = new JSObject();
        glonass.put("used", glonassUsed);
        glonass.put("total", glonassTotal);

        JSObject galileo = new JSObject();
        galileo.put("used", galileoUsed);
        galileo.put("total", galileoTotal);

        JSObject beidou = new JSObject();
        beidou.put("used", beidouUsed);
        beidou.put("total", beidouTotal);

        JSObject other = new JSObject();
        other.put("used", otherUsed);
        other.put("total", otherTotal);

        JSObject payload = new JSObject();
        payload.put("total", count);
        payload.put("used", totalUsed);
        payload.put("avgCn0", cn0Count > 0 ? Math.round((cn0Sum / cn0Count) * 10f) / 10f : 0);
        payload.put("gps", gps);
        payload.put("glonass", glonass);
        payload.put("galileo", galileo);
        payload.put("beidou", beidou);
        payload.put("other", other);
        payload.put("updatedAt", System.currentTimeMillis());
        return payload;
    }

    @Override
    protected void handleOnDestroy() {
        unregisterCallback();
        super.handleOnDestroy();
    }
}
