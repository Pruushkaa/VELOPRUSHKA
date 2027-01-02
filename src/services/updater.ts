import { App } from '@capacitor/app';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { apiClient, getNetworkConfig, normalizeNetworkError } from '../network';

export const GITHUB_REPO = 'Pruushkaa/VELOPRUSHKA';
const FALLBACK_APP_VERSION = '1.7.4';
const SKIP_STORAGE_KEY = 'veloprushka_update_skipped_v1';
const REQUEST_TIMEOUT_MS = 10_000;

export interface AppUpdateInfo {
  version: string;
  tagName: string;
  title: string;
  body: string;
  apkUrl: string;
  apkName: string;
  apkSizeBytes: number;
  publishedAt?: string;
  htmlUrl?: string;
}

export type UpdateCheckResult =
  | {
      status: 'update_available';
      currentVersion: string;
      update: AppUpdateInfo;
    }
  | {
      status: 'up_to_date';
      currentVersion: string;
      latestVersion: string;
    }
  | {
      status: 'no_apk';
      currentVersion: string;
      latestVersion: string;
    }
  | {
      status: 'error';
      currentVersion: string;
      message: string;
    };

export interface DownloadProgress {
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
}

export interface InstallResult {
  status: 'installing' | 'permission_required' | 'cancelled' | 'browser_download';
  filePath?: string;
  sizeBytes?: number;
}

interface ApkUpdaterPlugin {
  canRequestPackageInstalls(): Promise<{ allowed: boolean }>;
  openUnknownSourcesSettings(): Promise<void>;
  cancelDownload(): Promise<void>;
  downloadAndInstall(options: {
    url: string;
    expectedSize?: number;
  }): Promise<{
    status: 'installing' | 'permission_required' | 'cancelled';
    filePath?: string;
    sizeBytes?: number;
  }>;
  installDownloadedApk(): Promise<{
    status: 'installing' | 'permission_required';
    filePath?: string;
  }>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (progress: DownloadProgress) => void
  ): Promise<PluginListenerHandle>;
}

const ApkUpdater = registerPlugin<ApkUpdaterPlugin>('ApkUpdater');

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
  content_type?: string;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '');
}

export function compareSemver(aRaw: string, bRaw: string): number {
  const aClean = normalizeVersion(aRaw).split('+')[0];
  const bClean = normalizeVersion(bRaw).split('+')[0];

  const [aCore, aPre] = aClean.split('-', 2);
  const [bCore, bPre] = bClean.split('-', 2);

  const aParts = aCore.split('.').map((p) => {
    const n = Number.parseInt(p, 10);
    return Number.isFinite(n) ? n : 0;
  });
  const bParts = bCore.split('.').map((p) => {
    const n = Number.parseInt(p, 10);
    return Number.isFinite(n) ? n : 0;
  });

  const maxLen = Math.max(aParts.length, bParts.length, 3);
  for (let i = 0; i < maxLen; i++) {
    const av = aParts[i] ?? 0;
    const bv = bParts[i] ?? 0;
    if (av !== bv) return av > bv ? 1 : -1;
  }

  if (!aPre && bPre) return 1;
  if (aPre && !bPre) return -1;
  if (!aPre && !bPre) return 0;

  const aPreParts = aPre.split('.');
  const bPreParts = bPre.split('.');
  const maxPre = Math.max(aPreParts.length, bPreParts.length);
  for (let i = 0; i < maxPre; i++) {
    const ap = aPreParts[i];
    const bp = bPreParts[i];
    if (ap === undefined) return -1;
    if (bp === undefined) return 1;
    const aNum = /^\d+$/.test(ap);
    const bNum = /^\d+$/.test(bp);
    if (aNum && bNum) {
      const diff = Number.parseInt(ap, 10) - Number.parseInt(bp, 10);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    } else if (ap !== bp) {
      return ap > bp ? 1 : -1;
    }
  }
  return 0;
}

export async function getCurrentAppVersion(): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    try {
      const info = await App.getInfo();
      if (info.version) return normalizeVersion(info.version);
    } catch {
      // Fallback below
    }
  }
  return FALLBACK_APP_VERSION;
}

function getLocalDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isVersionSkippedToday(version: string): boolean {
  try {
    const raw = localStorage.getItem(SKIP_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { version?: string; date?: string };
    return (
      normalizeVersion(parsed.version ?? '') === normalizeVersion(version) &&
      parsed.date === getLocalDateKey()
    );
  } catch {
    return false;
  }
}

export function skipVersionForToday(version: string): void {
  try {
    localStorage.setItem(
      SKIP_STORAGE_KEY,
      JSON.stringify({
        version: normalizeVersion(version),
        date: getLocalDateKey(),
      })
    );
  } catch {
    // Ignore storage errors
  }
}

export function clearSkippedVersion(): void {
  try {
    localStorage.removeItem(SKIP_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function formatBytesMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 МБ';
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

export function isNativeAndroidUpdaterSupported(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  const currentVersion = await getCurrentAppVersion();
  const { UPDATES_URL } = getNetworkConfig();

  try {
    const response = await apiClient.raw(UPDATES_URL, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
      timeoutMs: REQUEST_TIMEOUT_MS,
      retries: 2,
      trackNetworkState: false,
    });

    if (response.status === 404) {
      return {
        status: 'error',
        currentVersion,
        message: 'Релизы обновлений пока не найдены.',
      };
    }

    if (response.status === 403 || response.status === 429) {
      return {
        status: 'error',
        currentVersion,
        message: 'Превышен лимит запросов сервера обновлений. Попробуйте позже.',
      };
    }

    if (!response.ok) {
      return {
        status: 'error',
        currentVersion,
        message: `Ошибка проверки обновлений (${response.status}).`,
      };
    }

    const rawPayload = (await response.json()) as GitHubReleaseResponse | GitHubReleaseResponse[];
    let release: GitHubReleaseResponse | null = null;

    if (Array.isArray(rawPayload)) {
      const candidates = rawPayload.filter(
        (r) =>
          !r.draft &&
          typeof r.tag_name === 'string' &&
          /^\D*\d+\.\d+/.test(r.tag_name.trim())
      );
      candidates.sort((a, b) =>
        compareSemver(normalizeVersion(b.tag_name ?? ''), normalizeVersion(a.tag_name ?? ''))
      );
      release = candidates[0] ?? null;
    } else if (rawPayload && typeof rawPayload === 'object') {
      release = rawPayload;
    }

    if (!release) {
      return {
        status: 'error',
        currentVersion,
        message: 'Релизы обновлений пока не найдены.',
      };
    }

    const tagName = release.tag_name?.trim() ?? '';
    const latestVersion = normalizeVersion(tagName);

    if (!latestVersion) {
      return {
        status: 'error',
        currentVersion,
        message: 'В релизе отсутствует номер версии.',
      };
    }

    if (compareSemver(latestVersion, currentVersion) <= 0) {
      return {
        status: 'up_to_date',
        currentVersion,
        latestVersion,
      };
    }

    const apkAsset = (release.assets ?? []).find(
      (asset) =>
        typeof asset.name === 'string' &&
        asset.name.toLowerCase().endsWith('.apk') &&
        typeof asset.browser_download_url === 'string' &&
        asset.browser_download_url.startsWith('https://')
    );

    if (!apkAsset || !apkAsset.browser_download_url || !apkAsset.name) {
      return {
        status: 'no_apk',
        currentVersion,
        latestVersion,
      };
    }

    return {
      status: 'update_available',
      currentVersion,
      update: {
        version: latestVersion,
        tagName,
        title: release.name?.trim() || `VELOPRUSHKA v${latestVersion}`,
        body: release.body?.trim() || '',
        apkUrl: apkAsset.browser_download_url,
        apkName: apkAsset.name,
        apkSizeBytes: typeof apkAsset.size === 'number' ? apkAsset.size : 0,
        publishedAt: release.published_at,
        htmlUrl: release.html_url,
      },
    };
  } catch (err) {
    const netErr = normalizeNetworkError(err);
    return {
      status: 'error',
      currentVersion,
      message: netErr.message,
    };
  }
}

export async function downloadAndInstallApk(
  update: AppUpdateInfo,
  onProgress: (progress: DownloadProgress) => void
): Promise<InstallResult> {
  if (!isNativeAndroidUpdaterSupported()) {
    const a = document.createElement('a');
    a.href = update.apkUrl;
    a.download = update.apkName;
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return { status: 'browser_download' };
  }

  let handle: PluginListenerHandle | null = null;
  try {
    handle = await ApkUpdater.addListener('downloadProgress', (progress) => {
      onProgress(progress);
    });
    const result = await ApkUpdater.downloadAndInstall({
      url: update.apkUrl,
      expectedSize: update.apkSizeBytes > 0 ? update.apkSizeBytes : undefined,
    });
    return result;
  } finally {
    if (handle) {
      try {
        await handle.remove();
      } catch {
        // Ignore listener removal errors
      }
    }
  }
}

export async function cancelApkDownload(): Promise<void> {
  if (!isNativeAndroidUpdaterSupported()) return;
  try {
    await ApkUpdater.cancelDownload();
  } catch {
    // Ignore cancel errors
  }
}

export async function installDownloadedApk(): Promise<InstallResult> {
  if (!isNativeAndroidUpdaterSupported()) {
    return { status: 'browser_download' };
  }
  return ApkUpdater.installDownloadedApk();
}

export async function openUnknownSourcesSettings(): Promise<void> {
  if (!isNativeAndroidUpdaterSupported()) return;
  await ApkUpdater.openUnknownSourcesSettings();
}
