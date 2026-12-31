import { useState } from 'react';
import { Droplets, Moon, Navigation } from 'lucide-react';
import { getMinutesUntilSunset, getWindRelation } from '../services/weather';
import type { ComponentItem, Ride, WeatherData } from '../types';

interface SmartRideAlertsProps {
  weather: WeatherData | null;
  chainLube?: ComponentItem;
  lastRide?: Ride;
}

const HEADINGS = [
  { deg: 0, label: 'С' },
  { deg: 90, label: 'В' },
  { deg: 180, label: 'Ю' },
  { deg: 270, label: 'З' },
];

export function SmartRideAlerts({ weather, chainLube, lastRide }: SmartRideAlertsProps) {
  const [headingDeg, setHeadingDeg] = useState<number>(0);

  const lubePct = chainLube && chainLube.maxKm > 0 ? chainLube.usedKm / chainLube.maxKm : 0;
  const needsLube = lubePct >= 0.85 || (lastRide && lastRide.condition !== 'dry');

  const minsToSunset = getMinutesUntilSunset(weather?.sunset);
  const sunsetTimeStr = weather?.sunset ? weather.sunset.slice(11, 16) : null;
  const showSunsetWarn = minsToSunset !== null && minsToSunset > -30 && minsToSunset <= 120;

  const outRel = weather ? getWindRelation(weather.current.windDirection, headingDeg) : null;
  const backRel = weather
    ? getWindRelation(weather.current.windDirection, (headingDeg + 180) % 360)
    : null;

  return (
    <div className="space-y-2">
      {/* Chain Lube Smart Reminder */}
      {needsLube && (
        <div
          className="rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5 text-xs border"
          style={{
            backgroundColor: 'var(--vh-warn-soft)',
            borderColor: 'var(--vh-warn)',
            color: 'var(--vh-warn)',
          }}
        >
          <Droplets className="w-4 h-4 shrink-0" />
          <p className="font-semibold leading-snug">
            {lubePct >= 0.85
              ? `Пора смазать цепь: износ ${Math.round(lubePct * 100)}%.`
              : 'Прошлая поездка была по сырости — проверьте смазку цепи.'}
          </p>
        </div>
      )}

      {/* Sunset / Darkness Alert */}
      {showSunsetWarn && sunsetTimeStr && (
        <div
          className="rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5 text-xs border"
          style={{
            backgroundColor: 'var(--vh-accent-soft)',
            borderColor: 'var(--vh-accent-border)',
            color: 'var(--vh-text)',
          }}
        >
          <Moon className="w-4 h-4 shrink-0" style={{ color: 'var(--vh-accent)' }} />
          <p className="font-semibold leading-snug">
            {minsToSunset! > 0
              ? `Закат в ${sunsetTimeStr} (через ${minsToSunset} мин) — возьмите фонари!`
              : `Уже темно (закат был в ${sunsetTimeStr}) — включите свет и габарит.`}
          </p>
        </div>
      )}

      {/* Outbound / Return Wind Planner */}
      {weather && outRel && backRel && (
        <div className="vh-card px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Navigation className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--vh-accent)' }} />
            <div className="text-[11px] leading-tight">
              <p className="font-bold" style={{ color: 'var(--vh-text)' }}>
                Туда: <span style={{ color: outRel.type === 'head' ? 'var(--vh-danger)' : outRel.type === 'tail' ? 'var(--vh-ok)' : 'var(--vh-warn)' }}>{outRel.label}</span>
                {' · '}
                Обратно: <span style={{ color: backRel.type === 'head' ? 'var(--vh-danger)' : backRel.type === 'tail' ? 'var(--vh-ok)' : 'var(--vh-warn)' }}>{backRel.label}</span>
              </p>
              <p className="text-[10px]" style={{ color: 'var(--vh-text-soft)' }}>
                Ветер {weather.current.windSpeed.toFixed(1)} м/с · направление старта:
              </p>
            </div>
          </div>

          <div className="flex gap-1 shrink-0">
            {HEADINGS.map((h) => (
              <button
                key={h.deg}
                onClick={() => setHeadingDeg(h.deg)}
                className="w-7 h-7 rounded-lg text-[10px] font-black border transition"
                style={{
                  backgroundColor: headingDeg === h.deg ? 'var(--vh-accent)' : 'var(--vh-surface-alt)',
                  borderColor: headingDeg === h.deg ? 'var(--vh-accent)' : 'var(--vh-border)',
                  color: headingDeg === h.deg ? 'var(--vh-accent-fg)' : 'var(--vh-text-muted)',
                }}
              >
                {h.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
