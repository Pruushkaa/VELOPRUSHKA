package ru.veloprushka.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {
    private static final String APK_DIR = "updates";
    private static final String APK_FILE_NAME = "veloprushka-update.apk";
    private static final int MAX_REDIRECTS = 6;
    private static final int CONNECT_TIMEOUT_MS = 15000;
    private static final int READ_TIMEOUT_MS = 30000;

    private final AtomicBoolean cancelled = new AtomicBoolean(false);
    private volatile Thread downloadThread;

    private File getApkFile() {
        File dir = new File(getContext().getCacheDir(), APK_DIR);
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return new File(dir, APK_FILE_NAME);
    }

    @PluginMethod
    public void canRequestPackageInstalls(PluginCall call) {
        boolean allowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                || getContext().getPackageManager().canRequestPackageInstalls();
        JSObject ret = new JSObject();
        ret.put("allowed", allowed);
        call.resolve(ret);
    }

    @PluginMethod
    public void openUnknownSourcesSettings(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Не удалось открыть настройки разрешений: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        cancelled.set(true);
        Thread t = downloadThread;
        if (t != null) {
            t.interrupt();
        }
        call.resolve();
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String urlStr = call.getString("url");
        if (urlStr == null || urlStr.trim().isEmpty()) {
            call.reject("Не указан URL для скачивания APK.");
            return;
        }
        final String targetUrl = urlStr.trim();
        final long expectedSize = call.getLong("expectedSize", -1L);

        if (downloadThread != null && downloadThread.isAlive()) {
            call.reject("Скачивание уже выполняется.");
            return;
        }

        cancelled.set(false);
        downloadThread = new Thread(() -> {
            HttpURLConnection connection = null;
            InputStream input = null;
            FileOutputStream output = null;
            File apkFile = getApkFile();
            File tempFile = new File(apkFile.getParentFile(), APK_FILE_NAME + ".part");

            try {
                String currentUrl = targetUrl;
                int redirectCount = 0;
                int responseCode;

                while (true) {
                    URL url = new URL(currentUrl);
                    connection = (HttpURLConnection) url.openConnection();
                    connection.setInstanceFollowRedirects(false);
                    connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
                    connection.setReadTimeout(READ_TIMEOUT_MS);
                    connection.setRequestProperty("Accept", "application/octet-stream");
                    connection.setRequestProperty("User-Agent", "VELOPRUSHKA-Android-Updater");
                    connection.connect();

                    responseCode = connection.getResponseCode();
                    if (responseCode == HttpURLConnection.HTTP_MOVED_TEMP
                            || responseCode == HttpURLConnection.HTTP_MOVED_PERM
                            || responseCode == HttpURLConnection.HTTP_SEE_OTHER
                            || responseCode == 307
                            || responseCode == 308) {
                        String location = connection.getHeaderField("Location");
                        connection.disconnect();
                        if (location == null || location.isEmpty() || redirectCount >= MAX_REDIRECTS) {
                            throw new IOException("Слишком много перенаправлений при скачивании APK.");
                        }
                        URL nextUrl = new URL(url, location);
                        currentUrl = nextUrl.toString();
                        redirectCount++;
                        continue;
                    }
                    break;
                }

                if (responseCode < 200 || responseCode >= 300) {
                    throw new IOException("Сервер вернул код HTTP " + responseCode);
                }

                long contentLength = connection.getContentLengthLong();
                long totalBytes = contentLength > 0 ? contentLength : Math.max(expectedSize, -1L);

                if (tempFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tempFile.delete();
                }

                input = new BufferedInputStream(connection.getInputStream());
                output = new FileOutputStream(tempFile);

                byte[] buffer = new byte[16 * 1024];
                long downloadedBytes = 0L;
                int lastPercent = -1;
                long lastEmitMs = 0L;
                int bytesRead;

                while ((bytesRead = input.read(buffer)) != -1) {
                    if (cancelled.get() || Thread.currentThread().isInterrupted()) {
                        throw new InterruptedException("Скачивание отменено пользователем.");
                    }
                    output.write(buffer, 0, bytesRead);
                    downloadedBytes += bytesRead;

                    long now = System.currentTimeMillis();
                    int percent = totalBytes > 0
                            ? (int) Math.min(100L, (downloadedBytes * 100L) / totalBytes)
                            : 0;

                    if (percent != lastPercent || now - lastEmitMs >= 150L) {
                        lastPercent = percent;
                        lastEmitMs = now;
                        JSObject progress = new JSObject();
                        progress.put("downloadedBytes", downloadedBytes);
                        progress.put("totalBytes", totalBytes > 0 ? totalBytes : downloadedBytes);
                        progress.put("percent", percent);
                        notifyListeners("downloadProgress", progress);
                    }
                }

                output.flush();
                output.close();
                output = null;

                if (downloadedBytes <= 0) {
                    throw new IOException("Скачанный файл пуст.");
                }

                if (apkFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    apkFile.delete();
                }
                if (!tempFile.renameTo(apkFile)) {
                    throw new IOException("Не удалось сохранить APK-файл.");
                }

                JSObject finalProgress = new JSObject();
                finalProgress.put("downloadedBytes", downloadedBytes);
                finalProgress.put("totalBytes", downloadedBytes);
                finalProgress.put("percent", 100);
                notifyListeners("downloadProgress", finalProgress);

                String status = launchInstaller(apkFile);
                JSObject result = new JSObject();
                result.put("status", status);
                result.put("filePath", apkFile.getAbsolutePath());
                result.put("sizeBytes", downloadedBytes);
                call.resolve(result);
            } catch (InterruptedException e) {
                //noinspection ResultOfMethodCallIgnored
                tempFile.delete();
                JSObject result = new JSObject();
                result.put("status", "cancelled");
                call.resolve(result);
            } catch (Exception e) {
                //noinspection ResultOfMethodCallIgnored
                tempFile.delete();
                call.reject("Ошибка скачивания обновления: " + e.getMessage(), e);
            } finally {
                try {
                    if (output != null) output.close();
                } catch (IOException ignored) {
                }
                try {
                    if (input != null) input.close();
                } catch (IOException ignored) {
                }
                if (connection != null) {
                    connection.disconnect();
                }
                downloadThread = null;
            }
        });
        downloadThread.start();
    }

    @PluginMethod
    public void installDownloadedApk(PluginCall call) {
        File apkFile = getApkFile();
        if (!apkFile.exists() || apkFile.length() == 0) {
            call.reject("Файл обновления не найден. Скачайте его снова.");
            return;
        }
        try {
            String status = launchInstaller(apkFile);
            JSObject result = new JSObject();
            result.put("status", status);
            result.put("filePath", apkFile.getAbsolutePath());
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Не удалось запустить установщик: " + e.getMessage(), e);
        }
    }

    private String launchInstaller(File apkFile) {
        Context context = getContext();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !context.getPackageManager().canRequestPackageInstalls()) {
            Intent settingsIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
            settingsIntent.setData(Uri.parse("package:" + context.getPackageName()));
            settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(settingsIntent);
            return "permission_required";
        }

        Uri apkUri = FileProvider.getUriForFile(
                context,
                context.getPackageName() + ".fileprovider",
                apkFile
        );

        Intent installIntent = new Intent(Intent.ACTION_VIEW);
        installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
        installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(installIntent);
        return "installing";
    }
}
