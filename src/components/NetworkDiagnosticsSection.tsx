import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  Globe,
  Loader2,
  RotateCcw,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  apiClient,
  buildProbeTileUrl,
  getEnvDefaults,
  getNetworkConfig,
  getTileMirrorStateSnapshot,
  parseUrlArray,
  realtimeClient,
  reportTransportSuccess,
  resetNetworkOverrides,
  resetTileMirrors,
  syncQueue,
  updateNetworkOverrides,
  useNetworkConfig,
  useNetworkUiState,
  type EndpointProbeResult,
  type RealtimeConnectionState,
} from '../network';

interface CheckRow {
  key: 'api' | 'maps' | 'weather';
  label: string;
  result: EndpointProbeResult | null;
}

interface NetworkDiagnosticsSectionProps {
  isSignedIn?: boolean;
  onServerUrlChanged?: (newUrl: string) => void;
}

const WS_STATE_LABELS: Record<RealtimeConnectionState, string> = {
  connected: 'WS: подключён',
  connecting: 'WS: подключение...',
  reconnecting: 'WS: реконнект...',
  disconnected: 'WS: выкл',
};

export function NetworkDiagnosticsSection({
  isSignedIn = false,
  onServerUrlChanged,
}: NetworkDiagnosticsSectionProps) {
  const cfg = useNetworkConfig();
  const { transport, wsState, queue } = useNetworkUiState();
  const envDefaults = getEnvDefaults();

  const [apiUrlInput, setApiUrlInput] = useState<string>(() => cfg.API_URL);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [publicUrlInput, setPublicUrlInput] = useState<string>(() => cfg.overrides.publicUrl ?? '');
  const [wsUrlInput, setWsUrlInput] = useState<string>(() => cfg.overrides.wsUrl ?? '');
  const [weatherUrlInput, setWeatherUrlInput] = useState<string>(
    () => cfg.overrides.weatherUrl ?? ''
  );
  const [updatesUrlInput, setUpdatesUrlInput] = useState<string>(
    () => cfg.overrides.updatesUrl ?? ''
  );
  const [tilesUrlsInput, setTilesUrlsInput] = useState<string>(() =>
    cfg.overrides.tilesUrls ? cfg.overrides.tilesUrls.join(', ') : ''
  );

  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const tileSnap = getTileMirrorStateSnapshot();
  const [rows, setRows] = useState<CheckRow[]>([
    { key: 'api', label: 'API соцсети', result: null },
    {
      key: 'maps',
      label: `Карты (зеркало ${tileSnap.lightIndex + 1}/${tileSnap.lightTotalMirrors})`,
      result: null,
    },
    { key: 'weather', label: 'Погода', result: null },
  ]);

  const showTempNotice = (setter: (v: string | null) => void, msg: string) => {
    setter(msg);
    window.setTimeout(() => setter(null), 3500);
  };

  const handleRunCheck = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const current = getNetworkConfig();
      const mirrorSnap = getTileMirrorStateSnapshot();
      const tileProbeUrl = buildProbeTileUrl(mirrorSnap.lightActiveUrl);
      const weatherSep = current.WEATHER_URL.includes('?') ? '&' : '?';
      const weatherProbeUrl = `${current.WEATHER_URL}${weatherSep}latitude=55.75&longitude=37.61&current=temperature_2m`;

      const [apiRes, mapsRes, weatherRes] = await Promise.all([
        apiClient.probe(`${current.API_URL}/api/health`, { timeoutMs: 6_000 }),
        apiClient.probe(tileProbeUrl, { timeoutMs: 6_000, mode: 'no-cors' }),
        apiClient.probe(weatherProbeUrl, { timeoutMs: 6_000 }),
      ]);

      if (apiRes.ok) {
        reportTransportSuccess();
      }

      setRows([
        { key: 'api', label: 'API соцсети', result: apiRes },
        {
          key: 'maps',
          label: `Карты (зеркало ${mirrorSnap.lightIndex + 1}/${mirrorSnap.lightTotalMirrors})`,
          result: mapsRes,
        },
        { key: 'weather', label: 'Погода', result: weatherRes },
      ]);
    } finally {
      setChecking(false);
    }
  };

  const handleSyncNow = async () => {
    if (queue.isFlushing) return;
    const { API_URL } = getNetworkConfig();
    const health = await apiClient.probe(`${API_URL}/api/health`, { timeoutMs: 5_000 });
    if (health.ok) {
      reportTransportSuccess();
    }
    realtimeClient.forceReconnect();
    await syncQueue.flush({ manual: true });
    const after = syncQueue.getStatus();
    if (after.totalCount === 0) {
      showTempNotice(setSyncNotice, 'Все локальные данные синхронизированы!');
    } else if (!isSignedIn) {
      showTempNotice(setSyncNotice, 'Войдите в аккаунт для отправки данных на сервер.');
    } else if (after.lastError) {
      showTempNotice(setSyncNotice, after.lastError);
    }
  };

  const handleClearQueue = async () => {
    await syncQueue.clearQueue();
    showTempNotice(setSyncNotice, 'Очередь синхронизации очищена.');
  };

  const handleSaveProxy = () => {
    const cleanApi = apiUrlInput.trim();
    const nextCfg = updateNetworkOverrides({
      apiUrl: cleanApi && cleanApi !== envDefaults.API_URL ? cleanApi : undefined,
      publicUrl: publicUrlInput.trim() || undefined,
      wsUrl: wsUrlInput.trim() || undefined,
      weatherUrl: weatherUrlInput.trim() || undefined,
      updatesUrl: updatesUrlInput.trim() || undefined,
      tilesUrls: tilesUrlsInput.trim()
        ? parseUrlArray(tilesUrlsInput, envDefaults.TILES_URLS)
        : undefined,
    });

    setApiUrlInput(nextCfg.API_URL);
    resetTileMirrors();
    realtimeClient.forceReconnect(false, true);
    void syncQueue.flush();
    onServerUrlChanged?.(nextCfg.API_URL);
    showTempNotice(setSavedNotice, `Конфигурация сохранена (${nextCfg.API_URL})`);
  };

  const handleResetProxy = () => {
    const resetCfg = resetNetworkOverrides();
    setApiUrlInput(resetCfg.API_URL);
    setPublicUrlInput('');
    setWsUrlInput('');
    setWeatherUrlInput('');
    setUpdatesUrlInput('');
    setTilesUrlsInput('');
    resetTileMirrors();
    realtimeClient.forceReconnect(false, true);
    onServerUrlChanged?.(resetCfg.API_URL);
    showTempNotice(setSavedNotice, 'Восстановлены адреса по умолчанию');
  };

  const errDetail = queue.lastErrorDetail;
  const wsBadgeText = !transport.connected
    ? 'Офлайн'
    : !isSignedIn
    ? `Онлайн (${transport.connectionType})`
    : realtimeClient.isFallbackHttpMode()
    ? 'HTTP-режим'
    : WS_STATE_LABELS[wsState];

  return (
    <div className="vh-surface-alt rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div
          className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.1em]"
          style={{ color: 'var(--vh-text-muted)' }}
        >
          <Activity className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
          Сеть и диагностика
        </div>

        <span
          className="text-[10px] font-bold px-2 py-0.5 rounded-full tabular-nums"
          style={{
            backgroundColor: !transport.connected
              ? 'var(--vh-danger-soft)'
              : wsState === 'connected' || realtimeClient.isFallbackHttpMode()
              ? 'var(--vh-ok-soft)'
              : 'var(--vh-surface)',
            color: !transport.connected
              ? 'var(--vh-danger)'
              : wsState === 'connected' || realtimeClient.isFallbackHttpMode()
              ? 'var(--vh-ok)'
              : 'var(--vh-text-muted)',
          }}
        >
          {wsBadgeText}
        </span>
      </div>

      {/* Ping & reachability check rows */}
      <div className="space-y-1.5">
        {rows.map((row) => {
          const res = row.result;
          return (
            <div
              key={row.key}
              className="flex items-center justify-between px-3 py-2 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--vh-surface)',
                borderColor: 'var(--vh-border)',
              }}
            >
              <div className="flex items-center gap-2 min-w-0">
                {res === null ? (
                  <Wifi className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--vh-text-soft)' }} />
                ) : res.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--vh-ok)' }} />
                ) : (
                  <WifiOff className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--vh-danger)' }} />
                )}
                <span className="font-medium truncate" style={{ color: 'var(--vh-text)' }}>
                  {row.label}
                </span>
              </div>
              <span
                className="text-[11px] font-semibold tabular-nums shrink-0 ml-2"
                style={{
                  color:
                    res === null
                      ? 'var(--vh-text-soft)'
                      : res.ok
                      ? 'var(--vh-ok)'
                      : 'var(--vh-danger)',
                }}
              >
                {res === null
                  ? '—'
                  : res.ok && res.latencyMs !== null
                  ? `${res.latencyMs} мс`
                  : res.error ?? 'Нет связи'}
              </span>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => void handleRunCheck()}
        disabled={checking}
        className="w-full h-10 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60 border"
        style={{
          backgroundColor: 'var(--vh-surface)',
          borderColor: 'var(--vh-border)',
          color: 'var(--vh-text)',
        }}
      >
        {checking ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: 'var(--vh-accent)' }} />
        ) : (
          <Activity className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
        )}
        {checking ? 'Проверяем связь...' : 'Проверить связь'}
      </button>

      {/* Offline Sync Queue Counter + Sync Now + Clear Queue + Last Error Details */}
      <div className="pt-2.5 border-t space-y-2" style={{ borderColor: 'var(--vh-border)' }}>
        <div
          className="flex items-center justify-between px-3 py-2 rounded-xl border text-xs"
          style={{
            backgroundColor: 'var(--vh-surface)',
            borderColor: queue.failedCount > 0 ? 'var(--vh-danger)' : 'var(--vh-border)',
          }}
        >
          <span className="flex items-center gap-2 font-medium" style={{ color: 'var(--vh-text)' }}>
            <CloudUpload className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--vh-accent)' }} />
            Очередь синхронизации
            {queue.failedCount > 0 && (
              <span className="text-[10px] font-bold" style={{ color: 'var(--vh-danger)' }}>
                (ошибок: {queue.failedCount})
              </span>
            )}
          </span>
          <span
            className="text-xs font-bold tabular-nums px-2 py-0.5 rounded-full"
            style={{
              backgroundColor:
                queue.totalCount > 0 ? 'var(--vh-accent-soft)' : 'var(--vh-surface-alt)',
              color: queue.totalCount > 0 ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
            }}
          >
            {queue.totalCount}
          </span>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void handleSyncNow()}
            disabled={queue.isFlushing}
            className="flex-1 h-10 px-3 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition disabled:opacity-60 border"
            style={{
              backgroundColor:
                queue.totalCount > 0 ? 'var(--vh-accent)' : 'var(--vh-surface)',
              borderColor:
                queue.totalCount > 0 ? 'var(--vh-accent)' : 'var(--vh-border)',
              color:
                queue.totalCount > 0 ? 'var(--vh-accent-fg)' : 'var(--vh-text)',
            }}
          >
            {queue.isFlushing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <CloudUpload className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="truncate">
              {queue.isFlushing ? 'Синхронизируем...' : 'Синхронизировать сейчас'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleClearQueue()}
            disabled={queue.isFlushing || (queue.totalCount === 0 && !errDetail)}
            title="Очистить локальную очередь синхронизации"
            className="h-10 px-3 rounded-xl border font-semibold text-xs flex items-center justify-center gap-1 active:scale-[0.98] transition disabled:opacity-40 shrink-0"
            style={{
              backgroundColor: 'var(--vh-surface)',
              borderColor: 'var(--vh-border)',
              color: 'var(--vh-danger)',
            }}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Очистить очередь</span>
          </button>
        </div>

        {errDetail && (
          <div
            className="rounded-xl p-2.5 border text-[11px] space-y-1 break-all"
            style={{
              backgroundColor: 'var(--vh-danger-soft)',
              borderColor: 'var(--vh-danger)',
              color: 'var(--vh-danger)',
            }}
          >
            <div className="flex items-center justify-between gap-2 font-bold">
              <span className="flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                Последняя ошибка ({errDetail.action})
              </span>
              <span className="tabular-nums text-[10px] opacity-80">
                {new Date(errDetail.at).toLocaleTimeString('ru-RU')}
              </span>
            </div>
            <p className="font-mono text-[10px] leading-snug">
              <strong>URL:</strong> {errDetail.method} {errDetail.url}
            </p>
            <p className="font-mono text-[10px] leading-snug">
              <strong>HTTP-статус:</strong>{' '}
              {errDetail.status !== null
                ? `${errDetail.status} (${errDetail.code})`
                : `нет ответа (${errDetail.code})`}
            </p>
            <p className="text-[11px] leading-snug">
              <strong>Исключение:</strong> {errDetail.message}
              {errDetail.rawDetail && errDetail.rawDetail !== errDetail.message
                ? ` [${errDetail.rawDetail}]`
                : ''}
            </p>
          </div>
        )}

        {syncNotice && (
          <p className="text-[11px] font-medium" style={{ color: 'var(--vh-text-muted)' }}>
            {syncNotice}
          </p>
        )}
      </div>

      {/* Custom proxy / server URL */}
      <div className="pt-2.5 border-t space-y-2" style={{ borderColor: 'var(--vh-border)' }}>
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="vh-custom-api-url"
            className="flex items-center gap-1.5 text-[11px] font-semibold"
            style={{ color: 'var(--vh-text-muted)' }}
          >
            <Globe className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
            Адрес сервера / прокси
          </label>
          {cfg.hasCustomOverrides && (
            <span
              className="text-[10px] font-bold px-1.5 py-0.5 rounded-full"
              style={{
                backgroundColor: 'var(--vh-accent-soft)',
                color: 'var(--vh-accent)',
              }}
            >
              Свой прокси
            </span>
          )}
        </div>

        <input
          id="vh-custom-api-url"
          type="url"
          inputMode="url"
          value={apiUrlInput}
          onChange={(e) => setApiUrlInput(e.target.value)}
          placeholder={envDefaults.API_URL}
          className="w-full h-10 px-3 rounded-xl border text-xs outline-none transition"
          style={{
            backgroundColor: 'var(--vh-surface)',
            borderColor: 'var(--vh-border)',
            color: 'var(--vh-text)',
          }}
        />

        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="flex items-center gap-1 text-[11px] font-semibold py-0.5"
          style={{ color: 'var(--vh-text-muted)' }}
        >
          {showAdvanced ? (
            <ChevronUp className="w-3.5 h-3.5" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" />
          )}
          Зеркала карт, погоды и обновлений
        </button>

        {showAdvanced && (
          <div className="space-y-2 pt-1">
            <div>
              <label
                className="block text-[10px] font-semibold mb-1"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                Публичный домен инвайтов (PUBLIC_URL)
              </label>
              <input
                type="url"
                inputMode="url"
                value={publicUrlInput}
                onChange={(e) => setPublicUrlInput(e.target.value)}
                placeholder={envDefaults.PUBLIC_URL}
                className="w-full h-9 px-3 rounded-xl border text-xs outline-none"
                style={{
                  backgroundColor: 'var(--vh-surface)',
                  borderColor: 'var(--vh-border)',
                  color: 'var(--vh-text)',
                }}
              />
            </div>

            <div>
              <label
                className="block text-[10px] font-semibold mb-1"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                WebSocket / Realtime (WS_URL)
              </label>
              <input
                type="url"
                inputMode="url"
                value={wsUrlInput}
                onChange={(e) => setWsUrlInput(e.target.value)}
                placeholder={envDefaults.WS_URL}
                className="w-full h-9 px-3 rounded-xl border text-xs outline-none"
                style={{
                  backgroundColor: 'var(--vh-surface)',
                  borderColor: 'var(--vh-border)',
                  color: 'var(--vh-text)',
                }}
              />
            </div>

            <div>
              <label
                className="block text-[10px] font-semibold mb-1"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                Прокси погоды (WEATHER_URL)
              </label>
              <input
                type="url"
                inputMode="url"
                value={weatherUrlInput}
                onChange={(e) => setWeatherUrlInput(e.target.value)}
                placeholder={envDefaults.WEATHER_URL}
                className="w-full h-9 px-3 rounded-xl border text-xs outline-none"
                style={{
                  backgroundColor: 'var(--vh-surface)',
                  borderColor: 'var(--vh-border)',
                  color: 'var(--vh-text)',
                }}
              />
            </div>

            <div>
              <label
                className="block text-[10px] font-semibold mb-1"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                Прокси обновлений APK (UPDATES_URL)
              </label>
              <input
                type="url"
                inputMode="url"
                value={updatesUrlInput}
                onChange={(e) => setUpdatesUrlInput(e.target.value)}
                placeholder={envDefaults.UPDATES_URL}
                className="w-full h-9 px-3 rounded-xl border text-xs outline-none"
                style={{
                  backgroundColor: 'var(--vh-surface)',
                  borderColor: 'var(--vh-border)',
                  color: 'var(--vh-text)',
                }}
              />
            </div>

            <div>
              <label
                className="block text-[10px] font-semibold mb-1"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                Зеркала тайлов карт через запятую (TILES_URLS)
              </label>
              <input
                type="text"
                value={tilesUrlsInput}
                onChange={(e) => setTilesUrlsInput(e.target.value)}
                placeholder={envDefaults.TILES_URLS[0]}
                className="w-full h-9 px-3 rounded-xl border text-xs outline-none"
                style={{
                  backgroundColor: 'var(--vh-surface)',
                  borderColor: 'var(--vh-border)',
                  color: 'var(--vh-text)',
                }}
              />
            </div>
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleSaveProxy}
            className="flex-1 h-9 rounded-xl font-semibold text-xs active:scale-[0.98] transition"
            style={{
              backgroundColor: 'var(--vh-accent)',
              color: 'var(--vh-accent-fg)',
            }}
          >
            Сохранить адрес
          </button>
          <button
            type="button"
            onClick={handleResetProxy}
            title="Сбросить на адреса по умолчанию"
            className="h-9 px-3 rounded-xl border text-xs font-semibold flex items-center gap-1 active:scale-[0.98] transition"
            style={{
              backgroundColor: 'var(--vh-surface)',
              borderColor: 'var(--vh-border)',
              color: 'var(--vh-text-muted)',
            }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Сброс
          </button>
        </div>

        {savedNotice && (
          <p className="text-[11px] font-medium" style={{ color: 'var(--vh-ok)' }}>
            {savedNotice}
          </p>
        )}
      </div>
    </div>
  );
}
