# Сборка Android APK (VELOPRUSHKA) и подключение Health Connect

Проект уже настроен для упаковки в нативное Android-приложение через **Capacitor** ([capacitor.config.ts](./capacitor.config.ts)).

## 1. Требования на компьютере
- **Node.js 20+**
- **Android Studio** (с установленным Android SDK 34/35 и JDK 17)

## 2. Создание Android-проекта (один раз)
```bash
npm install @capacitor/android
npm run build
npx cap add android
```

## 3. Синхронизация после любых правок в коде
```bash
npm run android:sync
npx cap open android
```
В **Android Studio** дождитесь синхронизации Gradle и нажмите **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

## 4. Разрешения для GPS и датчиков
В `android/app/src/main/AndroidManifest.xml` добавьте (если не добавились автоматически):
```xml
<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.WAKE_LOCK" />
```

## 5. Подключение Google Health Connect (для синхронизации с Samsung Health)
1. В `AndroidManifest.xml` добавьте разрешения Health Connect:
   ```xml
   <uses-permission android:name="android.permission.health.READ_EXERCISE" />
   <uses-permission android:name="android.permission.health.WRITE_EXERCISE" />
   <uses-permission android:name="android.permission.health.READ_HEART_RATE" />
   <uses-permission android:name="android.permission.health.READ_DISTANCE" />
   ```
2. Установите community-плагин (например, `@nice-systems/capacitor-health-connect` или собственный тонкий Kotlin-мост поверх `androidx.health.connect:connect-client`).
3. В приложении **Samsung Health** включите синхронизацию:
   `Настройки → Health Connect → Разрешить чтение и запись тренировок`.

> После этого **VELOPRUSHKA** сможет напрямую читать велотренировки из Samsung Health и записывать туда новые заезды.
