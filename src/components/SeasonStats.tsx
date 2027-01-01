import { useMemo, useState } from 'react';
import { Award, CalendarDays, Target, TrendingUp } from 'lucide-react';
import type { Bike, Ride } from '../types';

interface SeasonStatsProps {
  rides: Ride[];
  bike?: Bike;
}

const GOAL_KEY = 'veloprushka_monthly_goal_km';

export function SeasonStats({ rides }: SeasonStatsProps) {
  const [chartMode, setChartMode] = useState<'weeks' | 'months'>('weeks');
  const [monthlyGoalKm, setMonthlyGoalKm] = useState<number>(() => {
    const saved = Number(localStorage.getItem(GOAL_KEY));
    return Number.isFinite(saved) && saved >= 10 ? saved : 300;
  });

  const handleGoalChange = (val: number) => {
    const next = Math.max(10, Math.min(5000, val));
    setMonthlyGoalKm(next);
    try {
      localStorage.setItem(GOAL_KEY, String(next));
    } catch {
      // ignore
    }
  };

  const stats = useMemo(() => {
    const now = new Date();
    const startOfWeek = new Date(now);
    const day = (now.getDay() + 6) % 7; // Mon=0
    startOfWeek.setHours(0, 0, 0, 0);
    startOfWeek.setDate(now.getDate() - day);

    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfYear = new Date(now.getFullYear(), 0, 1);

    let weekKm = 0;
    let monthKm = 0;
    let yearKm = 0;
    let speedSum = 0;
    let speedCount = 0;
    let longestRideKm = 0;
    let bestMaxSpeedKmh = 0;
    let bestElevationGainM = 0;

    // 8 weekly buckets
    const weeks = Array.from({ length: 8 }, (_, idx) => {
      const ws = new Date(startOfWeek);
      ws.setDate(startOfWeek.getDate() - (7 - idx) * 7);
      const we = new Date(ws);
      we.setDate(ws.getDate() + 7);
      return {
        label: `${ws.getDate()}.${String(ws.getMonth() + 1).padStart(2, '0')}`,
        start: ws.getTime(),
        end: we.getTime(),
        km: 0,
      };
    });

    // 6 monthly buckets
    const MONTH_NAMES = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];
    const months = Array.from({ length: 6 }, (_, idx) => {
      const ms = new Date(now.getFullYear(), now.getMonth() - (5 - idx), 1);
      const me = new Date(ms.getFullYear(), ms.getMonth() + 1, 1);
      return {
        label: MONTH_NAMES[ms.getMonth()],
        start: ms.getTime(),
        end: me.getTime(),
        km: 0,
      };
    });

    // 70-day heatmap (10 weeks)
    const dayMap = new Map<string, number>();

    for (const r of rides) {
      const d = new Date(r.date);
      const ts = d.getTime();
      if (ts >= startOfWeek.getTime()) weekKm += r.distanceKm;
      if (ts >= startOfMonth.getTime()) monthKm += r.distanceKm;
      if (ts >= startOfYear.getTime()) yearKm += r.distanceKm;
      if (r.distanceKm > longestRideKm) longestRideKm = r.distanceKm;
      if (r.maxSpeedKmh && r.maxSpeedKmh > bestMaxSpeedKmh) bestMaxSpeedKmh = r.maxSpeedKmh;
      else if (r.avgSpeedKmh && r.avgSpeedKmh > bestMaxSpeedKmh) bestMaxSpeedKmh = r.avgSpeedKmh;
      if (r.elevationGainM && r.elevationGainM > bestElevationGainM) {
        bestElevationGainM = r.elevationGainM;
      }
      if (r.avgSpeedKmh) {
        speedSum += r.avgSpeedKmh;
        speedCount++;
      }

      for (const w of weeks) {
        if (ts >= w.start && ts < w.end) {
          w.km += r.distanceKm;
          break;
        }
      }

      for (const m of months) {
        if (ts >= m.start && ts < m.end) {
          m.km += r.distanceKm;
          break;
        }
      }

      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      dayMap.set(key, (dayMap.get(key) ?? 0) + r.distanceKm);
    }

    const heatmap: { key: string; km: number }[] = [];
    for (let i = 69; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      heatmap.push({ key, km: dayMap.get(key) ?? 0 });
    }

    return {
      weekKm,
      monthKm,
      yearKm,
      avgSpeed: speedCount ? speedSum / speedCount : 0,
      longestRideKm,
      bestMaxSpeedKmh,
      bestElevationGainM,
      weeks,
      maxWeekKm: Math.max(10, ...weeks.map((w) => w.km)),
      months,
      maxMonthKm: Math.max(20, ...months.map((m) => m.km)),
      heatmap,
    };
  }, [rides]);

  const goalPct = Math.min(100, Math.round((stats.monthKm / Math.max(1, monthlyGoalKm)) * 100));

  return (
    <div className="space-y-3.5">
      {/* KPI Cards */}
      <div className="grid grid-cols-3 gap-2">
        <div className="vh-card p-3 text-center">
          <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--vh-text-muted)' }}>
            Неделя
          </p>
          <p className="font-display text-xl font-black tabular-nums mt-0.5" style={{ color: 'var(--vh-text)' }}>
            {stats.weekKm.toFixed(0)} <span className="text-[10px] font-sans">км</span>
          </p>
        </div>
        <div className="vh-card p-3 text-center">
          <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--vh-text-muted)' }}>
            Месяц
          </p>
          <p className="font-display text-xl font-black tabular-nums mt-0.5" style={{ color: 'var(--vh-accent)' }}>
            {stats.monthKm.toFixed(0)} <span className="text-[10px] font-sans">км</span>
          </p>
        </div>
        <div className="vh-card p-3 text-center">
          <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--vh-text-muted)' }}>
            Год
          </p>
          <p className="font-display text-xl font-black tabular-nums mt-0.5" style={{ color: 'var(--vh-ok)' }}>
            {stats.yearKm.toFixed(0)} <span className="text-[10px] font-sans">км</span>
          </p>
        </div>
      </div>

      {/* Monthly Goal */}
      <div className="vh-card p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold flex items-center gap-1.5" style={{ color: 'var(--vh-text)' }}>
            <Target className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
            Цель на месяц
          </h3>
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              inputMode="numeric"
              min={10}
              max={5000}
              value={monthlyGoalKm}
              onChange={(e) => handleGoalChange(parseInt(e.target.value, 10) || 300)}
              className="w-18 h-8 px-2 rounded-lg vh-surface-alt outline-none text-xs font-black text-right tabular-nums"
              style={{ color: 'var(--vh-text)' }}
            />
            <span className="text-[11px] font-bold" style={{ color: 'var(--vh-text-muted)' }}>
              км
            </span>
          </div>
        </div>

        <div className="h-3 rounded-full vh-surface-alt overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${goalPct}%`,
              backgroundColor: goalPct >= 100 ? 'var(--vh-ok)' : 'var(--vh-accent)',
            }}
          />
        </div>
        <div className="flex justify-between text-[11px] tabular-nums" style={{ color: 'var(--vh-text-muted)' }}>
          <span>
            Выполнено: <strong style={{ color: 'var(--vh-text)' }}>{stats.monthKm.toFixed(1)} км</strong> ({goalPct}%)
          </span>
          <span>Ср. скор.: {stats.avgSpeed > 0 ? `${stats.avgSpeed.toFixed(1)} км/ч` : '—'}</span>
        </div>
      </div>

      {/* Personal Records */}
      <div className="vh-card p-4 space-y-2.5">
        <h3 className="text-sm font-extrabold flex items-center gap-1.5" style={{ color: 'var(--vh-text)' }}>
          <Award className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
          Личные рекорды
        </h3>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="vh-surface-alt rounded-2xl p-2.5">
            <p className="text-[9px] font-bold uppercase" style={{ color: 'var(--vh-text-muted)' }}>
              Самая длинная
            </p>
            <p className="font-display text-lg font-black tabular-nums mt-0.5" style={{ color: 'var(--vh-text)' }}>
              {stats.longestRideKm > 0 ? stats.longestRideKm.toFixed(1) : '—'}
              {stats.longestRideKm > 0 && <span className="text-[10px] font-sans ml-0.5">км</span>}
            </p>
          </div>
          <div className="vh-surface-alt rounded-2xl p-2.5">
            <p className="text-[9px] font-bold uppercase" style={{ color: 'var(--vh-text-muted)' }}>
              Макс. скорость
            </p>
            <p className="font-display text-lg font-black tabular-nums mt-0.5" style={{ color: 'var(--vh-accent)' }}>
              {stats.bestMaxSpeedKmh > 0 ? stats.bestMaxSpeedKmh.toFixed(1) : '—'}
              {stats.bestMaxSpeedKmh > 0 && <span className="text-[9px] font-sans ml-0.5">км/ч</span>}
            </p>
          </div>
          <div className="vh-surface-alt rounded-2xl p-2.5">
            <p className="text-[9px] font-bold uppercase" style={{ color: 'var(--vh-text-muted)' }}>
              Лучший набор
            </p>
            <p className="font-display text-lg font-black tabular-nums mt-0.5" style={{ color: 'var(--vh-ok)' }}>
              {stats.bestElevationGainM > 0 ? `+${Math.round(stats.bestElevationGainM)}` : '—'}
              {stats.bestElevationGainM > 0 && <span className="text-[10px] font-sans ml-0.5">м</span>}
            </p>
          </div>
        </div>
      </div>

      {/* Weekly / Monthly Mileage Bar Chart */}
      <div className="vh-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold flex items-center gap-1.5" style={{ color: 'var(--vh-text)' }}>
            <TrendingUp className="w-4 h-4" style={{ color: 'var(--vh-ok)' }} />
            Пробег по {chartMode === 'weeks' ? 'неделям' : 'месяцам'}
          </h3>
          <div className="flex gap-1 vh-surface-alt p-0.5 rounded-lg">
            {(
              [
                { id: 'weeks', label: 'Нед' },
                { id: 'months', label: 'Мес' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setChartMode(opt.id)}
                className="px-2 py-0.5 rounded-md text-[10px] font-bold transition"
                style={{
                  backgroundColor: chartMode === opt.id ? 'var(--vh-surface)' : 'transparent',
                  color: chartMode === opt.id ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-end justify-between gap-1.5 h-24">
          {(chartMode === 'weeks' ? stats.weeks : stats.months).map((bucket) => {
            const maxVal = chartMode === 'weeks' ? stats.maxWeekKm : stats.maxMonthKm;
            const hPct = bucket.km > 0 ? Math.max(12, (bucket.km / maxVal) * 100) : 6;
            return (
              <div key={bucket.label} className="flex-1 flex flex-col items-center justify-end h-full gap-1">
                <span className="text-[9px] font-bold tabular-nums" style={{ color: 'var(--vh-text-muted)' }}>
                  {bucket.km > 0 ? Math.round(bucket.km) : ''}
                </span>
                <div
                  className="w-full rounded-md transition-all"
                  style={{
                    height: `${hPct}%`,
                    backgroundColor: bucket.km > 0 ? 'var(--vh-accent)' : 'var(--vh-surface-alt)',
                    border: bucket.km > 0 ? 'none' : '1px solid var(--vh-border)',
                  }}
                />
                <span className="text-[8px] font-semibold tabular-nums" style={{ color: 'var(--vh-text-soft)' }}>
                  {bucket.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* 10-Week Activity Heatmap */}
      <div className="vh-card p-4 space-y-3">
        <h3 className="text-sm font-extrabold flex items-center gap-1.5" style={{ color: 'var(--vh-text)' }}>
          <CalendarDays className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
          Календарь активности (10 недель)
        </h3>
        <div className="grid grid-cols-10 gap-1.5">
          {stats.heatmap.map((cell) => {
            const level =
              cell.km === 0 ? 0 : cell.km < 15 ? 1 : cell.km < 40 ? 2 : 3;
            const bg =
              level === 0
                ? 'var(--vh-surface-alt)'
                : level === 1
                ? 'rgba(78, 154, 111, 0.35)'
                : level === 2
                ? 'rgba(78, 154, 111, 0.65)'
                : 'var(--vh-ok)';
            return (
              <div
                key={cell.key}
                title={`${cell.key}: ${cell.km.toFixed(1)} км`}
                className="aspect-square rounded-sm border"
                style={{
                  backgroundColor: bg,
                  borderColor: level === 0 ? 'var(--vh-border)' : 'transparent',
                }}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
