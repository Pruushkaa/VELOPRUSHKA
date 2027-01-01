import { motion } from 'framer-motion';
import {
  Check,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Crosshair,
  Droplets,
  Flame,
  MapPin,
  RefreshCw,
  RotateCcw,
  Snowflake,
  Sun,
  Wind,
} from 'lucide-react';
import { springBouncy, springSnappy, tapScale } from '../lib/motion';
import { AnimatedNumber } from './ui/AnimatedNumber';
import type { GearRecommendation } from '../services/gear';
import { formatHour, getWeatherInfo, getWindDirectionLabel } from '../services/weather';
import type { ThemeConfig } from '../themes';
import type {
  ChecklistItem,
  CityLocation,
  HourlyForecast,
  RideWindow,
  ThermalPreference,
  WeatherData,
} from '../types';

export interface RideViewProps {
  cfg: ThemeConfig;
  weather: WeatherData | null;
  bestWindow: RideWindow | null;
  gear: GearRecommendation | null;
  checklist: ChecklistItem[];
  hourlyStrip: HourlyForecast[];
  activeLocation: CityLocation;
  thermalPref: ThermalPreference;
  loading: boolean;
  geoLoading: boolean;
  nowHour: number;
  onOpenCityModal: () => void;
  onGeo: () => void;
  onRefresh: () => void;
  onThermalChange: (val: number) => void;
  onToggleChecklist: (item: ChecklistItem) => void;
  onResetChecklist: () => void;
}

const THERMAL_TO_NUM: Record<ThermalPreference, number> = {
  cold: 0,
  normal: 1,
  hot: 2,
};

function WIcon({
  kind,
  className,
  style,
}: {
  kind: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  switch (kind) {
    case 'clear':
      return <Sun className={className} style={style} />;
    case 'partly':
      return <CloudSun className={className} style={style} />;
    case 'cloudy':
      return <Cloud className={className} style={style} />;
    case 'fog':
      return <CloudFog className={className} style={style} />;
    case 'drizzle':
      return <CloudDrizzle className={className} style={style} />;
    case 'rain':
      return <CloudRain className={className} style={style} />;
    case 'snow':
      return <CloudSnow className={className} style={style} />;
    case 'storm':
      return <CloudLightning className={className} style={style} />;
    default:
      return <CloudSun className={className} style={style} />;
  }
}

/* =====================================================================
 * 01. POSTER — Swiss Editorial Magazine / Asymmetric Grid & Sharp Lines
 * ===================================================================== */
export function PosterRideView(p: RideViewProps) {
  const { weather, bestWindow, gear, checklist, hourlyStrip, cfg } = p;
  const info = weather ? getWeatherInfo(weather.current.weatherCode) : null;
  const checkedCount = checklist.filter((c) => c.checked).length;

  return (
    <div className="space-y-0 border border-[#E5E1D8] bg-[#FFFFFF] rounded-2xl overflow-hidden shadow-sm">
      {/* Massive Editorial Top Poster Block */}
      <div className="relative h-72 overflow-hidden border-b border-[#1B1917]">
        <img src={cfg.heroImage} alt="Poster" className="absolute inset-0 w-full h-full object-cover" />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(20,18,16,0.34) 0%, rgba(20,18,16,0.12) 45%, rgba(20,18,16,0.84) 100%)',
          }}
        />
        <div className="relative h-full flex flex-col justify-between p-4 text-white">
          <div className="flex items-center justify-between border-b border-white/25 pb-2.5">
            <button
              onClick={p.onOpenCityModal}
              className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.1em] hover:opacity-80"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span className="truncate max-w-[170px]">{p.activeLocation.name}</span>
            </button>
            <div className="flex items-center gap-2">
              <button onClick={p.onGeo} disabled={p.geoLoading} className="p-1.5 border border-white/30 hover:bg-white/15">
                <Crosshair className={`w-3.5 h-3.5 ${p.geoLoading ? 'animate-spin' : ''}`} />
              </button>
              <button onClick={p.onRefresh} disabled={p.loading} className="p-1.5 border border-white/30 hover:bg-white/15">
                <RefreshCw className={`w-3.5 h-3.5 ${p.loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {weather && info ? (
            <div className="flex items-end justify-between gap-2">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.22em] text-white/80 mb-1">
                  {info.label} · {new Date().toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' })}
                </p>
                <div className="text-[84px] font-black leading-[0.82] tracking-[-0.06em] tabular-nums">
                  <AnimatedNumber value={Math.round(weather.current.temp)} decimals={0} suffix="°" />
                </div>
              </div>
              <div className="text-right pb-1 space-y-1">
                <WIcon kind={info.kind} className="w-9 h-9 ml-auto" />
                <p className="text-[11px] font-bold uppercase tracking-wider text-white/90 tabular-nums">
                  ОЩУЩ. {Math.round(weather.current.feelsLike)}°
                </p>
              </div>
            </div>
          ) : (
            <p className="text-xs font-bold uppercase tracking-widest">Загрузка Open-Meteo...</p>
          )}
        </div>
      </div>

      {/* Asymmetric 2-Column Poster Split: Wind | Best Window */}
      {weather && (
        <div className="grid grid-cols-12 border-b border-[#1B1917]">
          <div className="col-span-5 p-4 border-r border-[#1B1917] flex flex-col justify-between bg-[#F6F5F1]">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#6C675E]">
              Ветер
            </p>
            <div className="my-2">
              <span className="text-4xl font-black tracking-tighter tabular-nums text-[#1B1917] leading-none">
                {weather.current.windSpeed.toFixed(1)}
              </span>
              <span className="text-[11px] font-bold text-[#6C675E] ml-1">м/с</span>
            </div>
            <div className="flex items-center justify-between text-[11px] font-black text-[#B85432] uppercase tabular-nums">
              <span>{getWindDirectionLabel(weather.current.windDirection)}</span>
              <span>{Math.round(weather.current.windDirection)}°</span>
            </div>
          </div>

          <div className="col-span-7 p-4 flex flex-col justify-between bg-[#FFFFFF]">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#6C675E]">
                Лучшее окно
              </p>
              {bestWindow && (
                <span className="text-[10px] font-black uppercase px-1.5 py-0.5 bg-[#2C5A4C] text-white tabular-nums">
                  {bestWindow.score}/100
                </span>
              )}
            </div>
            {bestWindow && (
              <>
                <p className="text-[28px] font-black tracking-[-0.04em] tabular-nums text-[#1B1917] leading-tight my-1">
                  {formatHour(bestWindow.startHour)}–{formatHour(bestWindow.endHour)}
                </p>
                <p className="text-[11px] font-bold text-[#6C675E] uppercase tabular-nums">
                  {Math.round(bestWindow.avgTemp)}° · {bestWindow.avgWind.toFixed(1)} м/с ·{' '}
                  <span className="text-[#2C5A4C]">{bestWindow.maxPrecipProb}%</span>
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {/* Minimalist Horizontal Ledger Forecast */}
      {weather && hourlyStrip.length > 0 && (
        <div className="border-b border-[#1B1917] px-4 py-3 bg-[#FFFFFF]">
          <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#6C675E] mb-2">
            По часам
          </p>
          <div className="flex gap-4 overflow-x-auto no-scrollbar pb-1">
            {hourlyStrip.map((h) => {
              const hi = getWeatherInfo(h.weatherCode);
              const isNow = h.hour === p.nowHour;
              return (
                <div
                  key={h.time}
                  className={`shrink-0 text-center pb-1 border-b-2 ${
                    isNow ? 'border-[#B85432]' : 'border-transparent'
                  }`}
                >
                  <p className={`text-[10px] font-bold tabular-nums ${isNow ? 'text-[#B85432]' : 'text-[#6C675E]'}`}>
                    {formatHour(h.hour)}
                  </p>
                  <WIcon kind={hi.kind} className="w-4 h-4 mx-auto my-1.5 text-[#1B1917]" />
                  <p className="text-sm font-black tabular-nums text-[#1B1917]">{Math.round(h.temp)}°</p>
                  <p className="text-[9px] font-bold tabular-nums text-[#6C675E]">{h.precipProb}%</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Poster Editorial Gear Table (zero inner cards, crisp rules) */}
      {gear && (
        <div className="border-b border-[#1B1917] bg-[#F6F5F1] p-4 space-y-3">
          <div className="flex items-baseline justify-between">
            <h3 className="text-xl font-black uppercase tracking-tight text-[#1B1917]">
              Экипировка
            </h3>
            <span className="text-xs font-black text-[#B85432] tabular-nums">
              КАК {gear.effectiveTemp}°C
            </span>
          </div>

          <div className="grid grid-cols-3 border border-[#1B1917] bg-[#FFFFFF]">
            {(
              [
                { id: 'cold', label: 'МЕРЗЛЯК', val: 0 },
                { id: 'normal', label: 'НОРМА', val: 1 },
                { id: 'hot', label: 'ЖАРКО', val: 2 },
              ] as const
            ).map((opt, idx) => (
              <button
                key={opt.id}
                onClick={() => p.onThermalChange(opt.val)}
                className={`py-2 text-[10px] font-black tracking-wider transition ${
                  idx < 2 ? 'border-r border-[#1B1917]' : ''
                } ${
                  p.thermalPref === opt.id
                    ? 'bg-[#B85432] text-white'
                    : 'text-[#1B1917] hover:bg-[#F6F5F1]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="divide-y divide-[#D6D0C4]">
            {gear.items.map((g, i) => (
              <div key={g.category} className="py-2.5 flex items-baseline gap-3">
                <span className="text-[10px] font-black text-[#B85432] tabular-nums w-6">
                  0{i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-[#6C675E] mr-2">
                    {g.category}
                  </span>
                  <p className="text-sm font-extrabold text-[#1B1917] leading-snug">{g.item}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Checklist Ledger */}
      <div className="p-4 bg-[#FFFFFF]">
        <div className="flex items-center justify-between mb-2">
          <motion.h3
            animate={
              checkedCount === checklist.length && checklist.length > 0
                ? { scale: [1, 1.06, 1] }
                : { scale: 1 }
            }
            transition={springBouncy}
            className="text-sm font-black uppercase tracking-[0.12em] text-[#1B1917] flex items-center gap-2"
          >
            Чек-лист <span className="text-[#B85432] tabular-nums">{checkedCount}/{checklist.length}</span>
            {checkedCount === checklist.length && checklist.length > 0 && (
              <motion.span
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={springBouncy}
                className="text-[10px] font-black px-1.5 py-0.5 bg-[#2C5A4C] text-white"
              >
                ГОТОВ!
              </motion.span>
            )}
          </motion.h3>
          <button
            onClick={p.onResetChecklist}
            disabled={checkedCount === 0}
            className="text-[10px] font-black uppercase tracking-wider text-[#6C675E] disabled:opacity-30 flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" /> Сброс
          </button>
        </div>
        <div className="h-1.5 w-full bg-[#EFECE6] overflow-hidden mb-3">
          <motion.div
            className="h-full w-full origin-left bg-[#2C5A4C]"
            initial={false}
            animate={{ scaleX: checklist.length > 0 ? checkedCount / checklist.length : 0 }}
            transition={springBouncy}
          />
        </div>
        <div className="divide-y divide-[#E5E1D8]">
          {checklist.map((item) => (
            <motion.button
              key={item.id}
              whileTap={tapScale}
              onClick={() => p.onToggleChecklist(item)}
              className="w-full py-2.5 flex items-center gap-3 text-left"
            >
              <motion.span
                animate={{ scale: item.checked ? [1, 1.18, 1] : 1 }}
                transition={springBouncy}
                className={`w-5 h-5 border-2 flex items-center justify-center shrink-0 transition-colors ${
                  item.checked
                    ? 'bg-[#2C5A4C] border-[#2C5A4C] text-white'
                    : 'border-[#1B1917]'
                }`}
              >
                {item.checked && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
              </motion.span>
              <span
                className={`text-sm font-bold ${
                  item.checked ? 'line-through text-[#979084]' : 'text-[#1B1917]'
                }`}
              >
                {item.label}
              </span>
            </motion.button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* =====================================================================
 * 02. COCKPIT — Hardware Instrument Cluster / Black & Racing Red
 * ===================================================================== */
export function CockpitRideView(p: RideViewProps) {
  const { weather, bestWindow, gear, checklist, hourlyStrip } = p;
  const info = weather ? getWeatherInfo(weather.current.weatherCode) : null;
  const checkedCount = checklist.filter((c) => c.checked).length;

  // Map temp (-15..+35) to 0..100% scale bar
  const tempPct = weather
    ? Math.max(4, Math.min(96, ((weather.current.temp + 15) / 50) * 100))
    : 50;

  return (
    <div className="space-y-2.5">
      {/* Top Status Strip */}
      <div className="flex items-center justify-between gap-2 bg-[#141418] border-[1.5px] border-[#2C2C34] rounded-md px-3 py-2">
        <button
          onClick={p.onOpenCityModal}
          className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-[#F4F4F5] min-w-0"
        >
          <span className="w-2 h-2 bg-[#E63946] shrink-0" />
          <span className="truncate">{p.activeLocation.name}</span>
        </button>
        <div className="flex items-center gap-1.5">
          <button
            onClick={p.onGeo}
            className="px-2 py-1 rounded bg-[#0B0B0D] border border-[#2C2C34] text-[#E63946] text-[10px] font-black"
          >
            GPS
          </button>
          <button
            onClick={p.onRefresh}
            className="p-1.5 rounded bg-[#0B0B0D] border border-[#2C2C34] text-[#A1A1AA]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${p.loading ? 'animate-spin text-[#E63946]' : ''}`} />
          </button>
        </div>
      </div>

      {/* Main Instrument Panel */}
      {weather && info ? (
        <div className="bg-[#141418] border-[1.5px] border-[#2C2C34] rounded-md p-4 space-y-3">
          <div className="flex items-center justify-between text-[10px] font-black tracking-[0.16em] text-[#71717A] uppercase">
            <span>[SYS // METEO]</span>
            <span className="text-[#E63946]">{info.label}</span>
          </div>

          <div className="flex items-end justify-between">
            <div className="flex items-baseline gap-2">
              <span className="text-[76px] font-black tracking-[-0.06em] leading-none tabular-nums text-[#F4F4F5]">
                <AnimatedNumber value={Math.round(weather.current.temp)} decimals={0} suffix="°" />
              </span>
              <div className="pb-2">
                <p className="text-[10px] font-bold uppercase text-[#71717A]">Ощущается</p>
                <p className="text-xl font-black text-[#E63946] tabular-nums leading-none">
                  {Math.round(weather.current.feelsLike)}°C
                </p>
              </div>
            </div>
            <div className="w-12 h-12 rounded bg-[#0B0B0D] border border-[#2C2C34] flex items-center justify-center mb-1">
              <WIcon kind={info.kind} className="w-7 h-7 text-[#E63946]" />
            </div>
          </div>

          {/* Hardware Analog Temperature Scale */}
          <div className="pt-1">
            <div className="flex justify-between text-[9px] font-black text-[#71717A] tabular-nums mb-1">
              <span>-15°</span>
              <span>0°</span>
              <span>+15°</span>
              <span>+35°</span>
            </div>
            <div className="h-3 bg-[#0B0B0D] border border-[#2C2C34] rounded-sm relative overflow-hidden">
              <div className="absolute inset-0 flex justify-between px-2 items-center opacity-25">
                {Array.from({ length: 18 }).map((_, i) => (
                  <span key={i} className="w-px h-2 bg-[#E63946]" />
                ))}
              </div>
              <motion.div
                animate={{ left: `${tempPct}%` }}
                className="absolute top-0 bottom-0 w-1.5 -ml-0.5 bg-[#E63946]"
              />
            </div>
          </div>

          {/* 3-Column KPI Instrument Row */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            <div className="bg-[#0B0B0D] border border-[#2C2C34] rounded p-2.5">
              <p className="text-[9px] font-black uppercase text-[#71717A] tracking-wider">Ветер</p>
              <p className="text-xl font-black tabular-nums text-[#F4F4F5] mt-0.5">
                {weather.current.windSpeed.toFixed(1)}
              </p>
              <p className="text-[10px] font-bold text-[#E63946] tabular-nums">
                {getWindDirectionLabel(weather.current.windDirection)} · м/с
              </p>
            </div>
            <div className="bg-[#0B0B0D] border border-[#2C2C34] rounded p-2.5">
              <p className="text-[9px] font-black uppercase text-[#71717A] tracking-wider">Шанс</p>
              <p className="text-xl font-black tabular-nums text-[#F4F4F5] mt-0.5">
                {weather.current.precipProb}%
              </p>
              <p className="text-[10px] font-bold text-[#4E9A6F] tabular-nums">
                {weather.current.precip.toFixed(1)} мм
              </p>
            </div>
            <div className="bg-[#0B0B0D] border border-[#2C2C34] rounded p-2.5">
              <p className="text-[9px] font-black uppercase text-[#71717A] tracking-wider">Окно</p>
              <p className="text-base font-black tabular-nums text-[#F4F4F5] mt-1 leading-tight">
                {bestWindow ? `${bestWindow.startHour}—${bestWindow.endHour}ч` : '—'}
              </p>
              <p className="text-[10px] font-bold text-[#4E9A6F] tabular-nums">
                {bestWindow ? `${bestWindow.score}/100` : ''}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {/* Tactical Hourly Step Chart */}
      {weather && hourlyStrip.length > 0 && (
        <div className="bg-[#141418] border-[1.5px] border-[#2C2C34] rounded-md p-3.5">
          <div className="flex justify-between text-[10px] font-black uppercase tracking-[0.14em] text-[#71717A] mb-2">
            <span>[TIMELINE]</span>
            <span>ТЕМПЕРАТУРА / ВЕТЕР</span>
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {hourlyStrip.slice(0, 6).map((h) => {
              const isNow = h.hour === p.nowHour;
              return (
                <div
                  key={h.time}
                  className={`rounded p-2 text-center border ${
                    isNow
                      ? 'bg-[#E63946] border-[#E63946] text-white'
                      : 'bg-[#0B0B0D] border-[#2C2C34] text-[#F4F4F5]'
                  }`}
                >
                  <p className={`text-[9px] font-black tabular-nums ${isNow ? 'text-white/80' : 'text-[#71717A]'}`}>
                    {h.hour}:00
                  </p>
                  <p className="text-base font-black tabular-nums my-1">{Math.round(h.temp)}°</p>
                  <p className={`text-[9px] font-bold tabular-nums ${isNow ? 'text-white' : 'text-[#E63946]'}`}>
                    {h.windSpeed.toFixed(0)}м/с
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2x2 Hardware Gear Matrix */}
      {gear && (
        <div className="bg-[#141418] border-[1.5px] border-[#2C2C34] rounded-md p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-[0.14em] text-[#71717A]">
              [LOADOUT // {gear.effectiveTemp}°C]
            </span>
            <div className="flex gap-1">
              {([0, 1, 2] as const).map((v) => {
                const labels = ['ХОЛ', 'НОРМ', 'ЖАР'];
                const active = THERMAL_TO_NUM[p.thermalPref] === v;
                return (
                  <button
                    key={v}
                    onClick={() => p.onThermalChange(v)}
                    className={`px-2 py-1 rounded text-[9px] font-black border ${
                      active
                        ? 'bg-[#E63946] border-[#E63946] text-white'
                        : 'bg-[#0B0B0D] border-[#2C2C34] text-[#71717A]'
                    }`}
                  >
                    {labels[v]}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {gear.items.map((g, i) => (
              <div key={g.category} className="bg-[#0B0B0D] border border-[#2C2C34] rounded p-3">
                <p className="text-[9px] font-black uppercase tracking-wider text-[#E63946] mb-1">
                  0{i + 1} · {g.category}
                </p>
                <p className="text-xs font-extrabold text-[#F4F4F5] leading-snug">{g.item}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Hardware Toggle Switches Checklist */}
      <div className="bg-[#141418] border-[1.5px] border-[#2C2C34] rounded-md p-3.5">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-[10px] font-black uppercase tracking-[0.14em] text-[#71717A]">
            [PREFLIGHT · {checkedCount}/{checklist.length}]
          </span>
          <button
            onClick={p.onResetChecklist}
            disabled={checkedCount === 0}
            className="text-[10px] font-black text-[#E63946] disabled:opacity-30 uppercase"
          >
            Сбросить
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {checklist.map((item) => (
            <button
              key={item.id}
              onClick={() => p.onToggleChecklist(item)}
              className={`p-2.5 rounded border text-left transition ${
                item.checked
                  ? 'bg-[#4E9A6F]/20 border-[#4E9A6F] text-[#F4F4F5]'
                  : 'bg-[#0B0B0D] border-[#2C2C34] text-[#A1A1AA]'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[9px] font-black uppercase">
                  {item.checked ? 'OK' : 'WAIT'}
                </span>
                <span
                  className={`w-2 h-2 rounded-full ${
                    item.checked ? 'bg-[#4E9A6F]' : 'bg-[#2C2C34]'
                  }`}
                />
              </div>
              <p className="text-xs font-extrabold leading-tight">{item.label}</p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* =====================================================================
 * 03. BENTO — Soft Floating Islands / Circular Dial & Bar Charts (Nordic)
 * ===================================================================== */
export function BentoRideView(p: RideViewProps) {
  const { weather, bestWindow, gear, checklist, hourlyStrip } = p;
  const info = weather ? getWeatherInfo(weather.current.weatherCode) : null;
  const checkedCount = checklist.filter((c) => c.checked).length;

  const bars = hourlyStrip.slice(0, 7);
  const maxTemp = Math.max(10, ...bars.map((b) => Math.abs(b.temp) + 4));

  return (
    <div className="space-y-3.5">
      {/* Floating Location Pills */}
      <div className="flex items-center justify-between gap-2">
        <button
          onClick={p.onOpenCityModal}
          className="px-4 py-2.5 rounded-full bg-white shadow-sm border border-[#D5DCE2] flex items-center gap-2 text-xs font-extrabold text-[#1E2730]"
        >
          <MapPin className="w-3.5 h-3.5 text-[#3B627A]" />
          <span className="truncate max-w-[170px]">{p.activeLocation.name}</span>
        </button>
        <div className="flex gap-2">
          <button
            onClick={p.onGeo}
            className="w-10 h-10 rounded-full bg-white shadow-sm border border-[#D5DCE2] flex items-center justify-center text-[#3B627A]"
          >
            <Crosshair className={`w-4 h-4 ${p.geoLoading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={p.onRefresh}
            className="w-10 h-10 rounded-full bg-white shadow-sm border border-[#D5DCE2] flex items-center justify-center text-[#5F6D7A]"
          >
            <RefreshCw className={`w-4 h-4 ${p.loading ? 'animate-spin text-[#3B627A]' : ''}`} />
          </button>
        </div>
      </div>

      {/* Centered Circular Hero Weather Dial */}
      {weather && info && (
        <div className="bg-white rounded-[36px] border border-[#D5DCE2] p-6 shadow-sm flex flex-col items-center text-center relative overflow-hidden">
          <div className="w-40 h-40 rounded-full bg-[#ECEFF1] border-8 border-white shadow-inner flex flex-col items-center justify-center">
            <WIcon kind={info.kind} className="w-7 h-7 text-[#3B627A] mb-1" />
            <span className="text-5xl font-black tracking-tighter tabular-nums text-[#1E2730] leading-none">
              <AnimatedNumber value={Math.round(weather.current.temp)} decimals={0} suffix="°" />
            </span>
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#5F6D7A] mt-1.5">
              {info.label}
            </span>
          </div>

          <div className="flex flex-wrap justify-center gap-2 mt-4">
            <span className="px-3 py-1.5 rounded-full bg-[#ECEFF1] text-xs font-extrabold text-[#1E2730] tabular-nums flex items-center gap-1">
              <Wind className="w-3.5 h-3.5 text-[#3B627A]" />
              {weather.current.windSpeed.toFixed(1)} м/с
            </span>
            <span className="px-3 py-1.5 rounded-full bg-[#ECEFF1] text-xs font-extrabold text-[#1E2730] tabular-nums flex items-center gap-1">
              <Droplets className="w-3.5 h-3.5 text-[#467465]" />
              {weather.current.precipProb}%
            </span>
            <span className="px-3 py-1.5 rounded-full bg-[#3B627A] text-xs font-extrabold text-white tabular-nums">
              Ощущ. {Math.round(weather.current.feelsLike)}°
            </span>
          </div>
        </div>
      )}

      {/* Bento 2-Column Row: Best Window Pill + Mini Vertical Bar Chart */}
      {weather && (
        <div className="grid grid-cols-12 gap-3">
          <div className="col-span-5 rounded-[28px] bg-[#3B627A] text-white p-4 shadow-sm flex flex-col justify-between">
            <p className="text-[10px] font-bold uppercase tracking-wider text-white/75">
              Окно дня
            </p>
            {bestWindow ? (
              <>
                <div className="my-2">
                  <p className="text-2xl font-black tabular-nums leading-none">
                    {formatHour(bestWindow.startHour)}
                  </p>
                  <p className="text-sm font-bold text-white/70 tabular-nums mt-0.5">
                    до {formatHour(bestWindow.endHour)}
                  </p>
                </div>
                <span className="inline-block w-fit text-[10px] font-extrabold px-2.5 py-1 rounded-full bg-white/20 tabular-nums">
                  {bestWindow.score}/100
                </span>
              </>
            ) : null}
          </div>

          <div className="col-span-7 rounded-[28px] bg-white border border-[#D5DCE2] p-4 shadow-sm flex flex-col justify-between">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#5F6D7A] mb-2">
              Прогноз по часам
            </p>
            <div className="flex items-end justify-between gap-1.5 h-20">
              {bars.map((b) => {
                const heightPct = Math.max(18, Math.min(100, ((b.temp + 10) / (maxTemp + 10)) * 100));
                const isNow = b.hour === p.nowHour;
                return (
                  <div key={b.time} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                    <span className="text-[9px] font-extrabold tabular-nums text-[#1E2730]">
                      {Math.round(b.temp)}°
                    </span>
                    <div
                      className="w-full rounded-full transition-all"
                      style={{
                        height: `${heightPct}%`,
                        backgroundColor: isNow ? '#3B627A' : '#D5DCE2',
                      }}
                    />
                    <span className="text-[9px] font-bold tabular-nums text-[#8896A3]">
                      {b.hour}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Horizontal Swipeable Gear Carousel */}
      {gear && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-base font-black text-[#1E2730]">Что надеть</h3>
            <div className="flex items-center gap-1 bg-white border border-[#D5DCE2] rounded-full p-0.5">
              <button
                onClick={() => p.onThermalChange(0)}
                className={`p-1.5 rounded-full ${p.thermalPref === 'cold' ? 'bg-[#3B627A] text-white' : 'text-[#8896A3]'}`}
              >
                <Snowflake className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => p.onThermalChange(1)}
                className={`px-2 py-1 rounded-full text-[10px] font-extrabold ${p.thermalPref === 'normal' ? 'bg-[#467465] text-white' : 'text-[#8896A3]'}`}
              >
                Норм
              </button>
              <button
                onClick={() => p.onThermalChange(2)}
                className={`p-1.5 rounded-full ${p.thermalPref === 'hot' ? 'bg-[#B97A3E] text-white' : 'text-[#8896A3]'}`}
              >
                <Flame className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
            {gear.items.map((g) => (
              <div
                key={g.category}
                className="shrink-0 w-44 rounded-[26px] bg-white border border-[#D5DCE2] p-4 shadow-sm flex flex-col justify-between min-h-[112px]"
              >
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#3B627A]">
                  {g.category}
                </span>
                <p className="text-xs font-extrabold text-[#1E2730] leading-snug mt-2">
                  {g.item}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Pill-Chip Checklist */}
      <div className="rounded-[28px] bg-white border border-[#D5DCE2] p-4 shadow-sm">
        <div className="flex items-center justify-between mb-2">
          <motion.h3
            animate={
              checkedCount === checklist.length && checklist.length > 0
                ? { scale: [1, 1.06, 1] }
                : { scale: 1 }
            }
            transition={springBouncy}
            className="text-sm font-black text-[#1E2730] flex items-center gap-2"
          >
            Готовность <span className="text-[#467465] tabular-nums">{checkedCount}/{checklist.length}</span>
            {checkedCount === checklist.length && checklist.length > 0 && (
              <motion.span
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={springBouncy}
                className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[#467465] text-white"
              >
                ГОТОВ!
              </motion.span>
            )}
          </motion.h3>
          <button
            onClick={p.onResetChecklist}
            disabled={checkedCount === 0}
            className="text-[11px] font-bold text-[#5F6D7A] disabled:opacity-35"
          >
            Сбросить
          </button>
        </div>
        <div className="h-1.5 w-full rounded-full bg-[#ECEFF1] overflow-hidden mb-3">
          <motion.div
            className="h-full w-full rounded-full origin-left bg-[#467465]"
            initial={false}
            animate={{ scaleX: checklist.length > 0 ? checkedCount / checklist.length : 0 }}
            transition={springSnappy}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {checklist.map((item) => (
            <motion.button
              key={item.id}
              whileTap={tapScale}
              onClick={() => p.onToggleChecklist(item)}
              transition={springBouncy}
              className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 border transition-colors ${
                item.checked
                  ? 'bg-[#467465] border-[#467465] text-white'
                  : 'bg-[#ECEFF1] border-[#D5DCE2] text-[#1E2730]'
              }`}
            >
              {item.checked && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
              {item.label}
            </motion.button>
          ))}
        </div>
      </div>
    </div>
  );
}
