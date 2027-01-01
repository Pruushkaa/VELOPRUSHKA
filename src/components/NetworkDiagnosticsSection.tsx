import { useState } from 'react';
import { Activity, CheckCircle2, Globe, Loader2, RotateCcw, Wifi, WifiOff } from 'lucide-react';
import {
  buildProbeTileUrl,
  clearCustomApiUrl,
  ENV_API_URL,
  getApiBaseUrl,
  getCustomApiUrl,
  setCustomApiUrl,
  TILES_PRIMARY_URL,
  WEATHER_API_URL,
} from '../config/endpoints';
import { probeEndpoint, type EndpointProbeResult } from '../lib/http';
import { resetTileMirrors } from '../services/mapTiles';
import { realtimeClient } from '../services/realtime';

interface CheckRow {
  key: 'api' | 'maps' | 'weather';
  label: string;
  result: EndpointProbeResult | null;
}

interface NetworkDiagnosticsSectionProps {
  onServerUrlChanged?: (newUrl: string) => void;
}

export function NetworkDiagnosticsSection({ onServerUrlChanged }: NetworkDiagnosticsSectionProps) {
  const [customUrl, setCustomUrl] = useState<string>(() => getCustomApiUrl() ?? getApiBaseUrl());
  const [hasOverride, setHasOverride] = useState<boolean>(() => Boolean(getCustomApiUrl()));
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [rows, setRows] = useState<CheckRow[]>([
    { key: 'api', label: 'API соцсети', result: null },
    { key: 'maps', label: 'Карты (тайлы)', result: null },
    { key: 'weather', label: 'Погода', result: null },
  ]);

  const handleRunCheck = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const apiBase = getApiBaseUrl();
      const tileUrl = buildProbeTileUrl(TILES_PRIMARY_URL);
      const weatherProbeUrl = `${WEATHER_API_URL}?latitude=55.75&longitude=37.61&current=temperature_2m`;

      const [apiRes, mapsRes, weatherRes] = await Promise.all([
        probeEndpoint(`${apiBase}/api/health`, { timeoutMs: 6000 }),
        probeEndpoint(tileUrl, { timeoutMs: 6000, mode: 'no-cors' }),
        probeEndpoint(weatherProbeUrl, { timeoutMs: 6000 }),
      ]);

      setRows([
        { key: 'api', label: 'API соцсети', result: apiRes },
        { key: 'maps', label: 'Карты (тайлы)', result: mapsRes },
        { key: 'weather', label: 'Погода', result: weatherRes },
      ]);
    } finally {
      setChecking(false);
    }
  };

  const handleSaveProxy = () => {
    const saved = setCustomApiUrl(customUrl);
    setCustomUrl(saved);
    setHasOverride(saved !== ENV_API_URL);
    resetTileMirrors();
    realtimeClient.forceReconnect();
    onServerUrlChanged?.(saved);
    setSavedNotice(`Адрес сохранён: ${saved}`);
    window.setTimeout(() => setSavedNotice(null), 3000);
  };

  const handleResetProxy = () => {
    const envUrl = clearCustomApiUrl();
    setCustomUrl(envUrl);
    setHasOverride(false);
    resetTileMirrors();
    realtimeClient.forceReconnect();
    onServerUrlChanged?.(envUrl);
    setSavedNotice('Восстановлен адрес по умолчанию');
    window.setTimeout(() => setSavedNotice(null), 3000);
  };

  return (
    <div className="vh-surface-alt rounded-2xl p-4 space-y-3">
      <div
        className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.1em]"
        style={{ color: 'var(--vh-text-muted)' }}
      >
        <Activity className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
        Сеть и диагностика
      </div>

      {/* Status rows */}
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
        onClick={handleRunCheck}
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

      {/* Custom proxy / server URL */}
      <div className="pt-2 border-t space-y-2" style={{ borderColor: 'var(--vh-border)' }}>
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="vh-custom-api-url"
            className="flex items-center gap-1.5 text-[11px] font-semibold"
            style={{ color: 'var(--vh-text-muted)' }}
          >
            <Globe className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
            Свой адрес сервера / прокси
          </label>
          {hasOverride && (
            <span
              className="text-[10px] font-bold px-1.5 py-0.5 rounded-full"
              style={{
                backgroundColor: 'var(--vh-accent-soft)',
                color: 'var(--vh-accent)',
              }}
            >
              Переопределён
            </span>
          )}
        </div>
        <input
          id="vh-custom-api-url"
          type="url"
          inputMode="url"
          value={customUrl}
          onChange={(e) => setCustomUrl(e.target.value)}
          placeholder={ENV_API_URL}
          className="w-full h-10 px-3 rounded-xl border text-xs outline-none transition"
          style={{
            backgroundColor: 'var(--vh-surface)',
            borderColor: 'var(--vh-border)',
            color: 'var(--vh-text)',
          }}
        />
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
            title="Сбросить на адрес по умолчанию"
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
