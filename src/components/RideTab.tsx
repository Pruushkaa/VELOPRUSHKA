import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Crosshair, MapPin, Play, Search, X } from 'lucide-react';
import { db, resetChecklist } from '../db';
import { hapticLight, hapticMedium, hapticSuccess, tapScale } from '../lib/motion';
import { getGearRecommendation } from '../services/gear';
import { getCurrentLocationSafe } from '../services/location';
import { fetchWeather, findBestRideWindow, searchCities } from '../services/weather';
import { THEMES } from '../themes';
import type {
  AppSettings,
  ChecklistItem,
  CityLocation,
  ComponentItem,
  DesignTheme,
  Ride,
  ThermalPreference,
  WeatherData,
} from '../types';
import { BentoRideView, CockpitRideView, PosterRideView } from './RideVariants';
import { SmartRideAlerts } from './SmartRideAlerts';
import { BottomSheet } from './ui/BottomSheet';

interface RideTabProps {
  settings?: AppSettings;
  checklist: ChecklistItem[];
  theme: DesignTheme;
  chainLube?: ComponentItem;
  lastRide?: Ride;
  isRecordingRide?: boolean;
  onStartLiveRide: () => void;
}

const DEFAULT_CITY: CityLocation = {
  name: 'Москва',
  country: 'Россия',
  latitude: 55.7558,
  longitude: 37.6173,
};

const NUM_TO_THERMAL: ThermalPreference[] = ['cold', 'normal', 'hot'];

export function RideTab({
  settings,
  checklist,
  theme,
  chainLube,
  lastRide,
  isRecordingRide = false,
  onStartLiveRide,
}: RideTabProps) {
  const cfg = THEMES[theme];
  const [weather, setWeather] = useState<WeatherData | null>(settings?.cachedWeather ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [cityModalOpen, setCityModalOpen] = useState(false);
  const [cityQuery, setCityQuery] = useState('');
  const [cityResults, setCityResults] = useState<CityLocation[]>([]);
  const [searchingCity, setSearchingCity] = useState(false);
  const [geoLoading, setGeoLoading] = useState(false);

  const activeLocation = settings?.location ?? DEFAULT_CITY;
  const thermalPref: ThermalPreference = settings?.thermalPref ?? 'normal';

  const loadWeatherFor = async (loc: CityLocation, forceRefresh = false) => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchWeather(
        loc.latitude,
        loc.longitude,
        forceRefresh,
        (fresh) => {
          setWeather(fresh);
          void db.settings.update('default', {
            location: loc,
            cachedWeather: fresh,
            cachedWeatherAt: fresh.updatedAt,
          });
        }
      );
      setWeather(data);
      await db.settings.update('default', {
        location: loc,
        cachedWeather: data,
        cachedWeatherAt: data.updatedAt,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Нет связи с сервером погоды.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!settings) return;
    const cached = settings.cachedWeather;
    const isFresh =
      cached &&
      settings.cachedWeatherAt &&
      Date.now() - new Date(settings.cachedWeatherAt).getTime() < 20 * 60 * 1000;

    if (cached && !weather) {
      setWeather(cached);
    }
    if (!isFresh && !isRecordingRide) {
      loadWeatherFor(settings.location ?? DEFAULT_CITY);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.id, isRecordingRide]);

  useEffect(() => {
    if (!cityModalOpen) return;
    const trimmed = cityQuery.trim();
    if (trimmed.length < 2) {
      setCityResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearchingCity(true);
      try {
        const res = await searchCities(trimmed);
        setCityResults(res);
      } catch {
        setCityResults([]);
      } finally {
        setSearchingCity(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [cityQuery, cityModalOpen]);

  const handleUseGeolocation = async () => {
    setGeoLoading(true);
    setError('');
    try {
      const coords = await getCurrentLocationSafe(false);
      const loc: CityLocation = {
        name: 'Моё местоположение',
        latitude: Number(coords.latitude.toFixed(4)),
        longitude: Number(coords.longitude.toFixed(4)),
      };
      setCityModalOpen(false);
      await loadWeatherFor(loc);
    } catch {
      setError('Не удалось получить геолокацию. Проверьте разрешение в настройках или выберите город вручную.');
    } finally {
      setGeoLoading(false);
    }
  };

  const handleSelectCity = async (city: CityLocation) => {
    setCityModalOpen(false);
    setCityQuery('');
    setCityResults([]);
    await loadWeatherFor(city);
  };

  const handleThermalChange = async (val: number) => {
    hapticLight();
    const next = NUM_TO_THERMAL[val] ?? 'normal';
    await db.settings.update('default', { thermalPref: next });
  };

  const toggleChecklist = async (item: ChecklistItem) => {
    if (!item.id) return;
    const nextChecked = !item.checked;
    const nextCount = checklist.filter((c) => (c.id === item.id ? nextChecked : c.checked)).length;
    if (nextChecked && nextCount === checklist.length && checklist.length > 0) {
      hapticSuccess();
    } else {
      hapticLight();
    }
    await db.checklist.update(item.id, { checked: nextChecked });
  };

  const bestWindow = useMemo(
    () => (weather ? findBestRideWindow(weather.hourly) : null),
    [weather]
  );

  const gear = useMemo(() => {
    if (!weather) return null;
    return getGearRecommendation({
      temp: weather.current.temp,
      feelsLike: weather.current.feelsLike,
      windSpeed: weather.current.windSpeed,
      precip: weather.current.precip,
      precipProb: weather.current.precipProb,
      thermalPref,
    });
  }, [weather, thermalPref]);

  const nowHour = new Date().getHours();
  const visibleHourly = weather?.hourly.filter((h) => h.hour >= nowHour) ?? [];
  const hourlyStrip = visibleHourly.length >= 3 ? visibleHourly : weather?.hourly ?? [];

  const viewProps = {
    cfg,
    weather,
    bestWindow,
    gear,
    checklist,
    hourlyStrip,
    activeLocation,
    thermalPref,
    loading,
    geoLoading,
    nowHour,
    onOpenCityModal: () => setCityModalOpen(true),
    onGeo: handleUseGeolocation,
    onRefresh: () => loadWeatherFor(activeLocation, true),
    onThermalChange: handleThermalChange,
    onToggleChecklist: toggleChecklist,
    onResetChecklist: () => resetChecklist(),
  };

  return (
    <div className="space-y-3">
      {error && (
        <div
          className="rounded-2xl px-3.5 py-2.5 text-xs font-medium"
          style={{
            backgroundColor: 'var(--vh-danger-soft)',
            border: '1px solid var(--vh-danger)',
            color: 'var(--vh-danger)',
          }}
        >
          {error}
        </div>
      )}

      {/* Obvious primary Start Ride button right on home screen */}
      <motion.button
        whileTap={tapScale}
        onClick={() => {
          hapticMedium();
          onStartLiveRide();
        }}
        className="w-full h-14 rounded-2xl font-extrabold text-sm flex items-center justify-center gap-2.5 transition"
        style={{
          backgroundColor: 'var(--vh-accent)',
          color: 'var(--vh-accent-fg)',
          boxShadow: 'var(--vh-shadow-fab)',
        }}
      >
        <Play className="w-5 h-5 fill-current" />
        Начать поездку
      </motion.button>

      <SmartRideAlerts weather={weather} chainLube={chainLube} lastRide={lastRide} />

      {theme === 'alpine' && <PosterRideView {...viewProps} />}
      {theme === 'heritage' && <CockpitRideView {...viewProps} />}
      {theme === 'nordic' && <BentoRideView {...viewProps} />}

      {/* Shared City Selector Bottom Sheet */}
      <BottomSheet
        open={cityModalOpen}
        onClose={() => setCityModalOpen(false)}
        className="max-h-[80vh] flex flex-col"
      >
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-xl font-extrabold" style={{ color: 'var(--vh-text)' }}>
                  Выбор локации
                </h2>
                <button
                  onClick={() => setCityModalOpen(false)}
                  className="w-8 h-8 rounded-full vh-surface-alt flex items-center justify-center"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <button
                onClick={handleUseGeolocation}
                disabled={geoLoading}
                className="w-full h-11 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 mb-3 transition"
                style={{
                  backgroundColor: 'var(--vh-accent-soft)',
                  border: '1px solid var(--vh-accent-border)',
                  color: 'var(--vh-accent)',
                }}
              >
                <Crosshair className={`w-4 h-4 ${geoLoading ? 'animate-spin' : ''}`} />
                Использовать мою геолокацию
              </button>

              <div className="relative mb-3">
                <Search
                  className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
                  style={{ color: 'var(--vh-text-soft)' }}
                />
                <input
                  type="text"
                  autoFocus
                  value={cityQuery}
                  onChange={(e) => setCityQuery(e.target.value)}
                  placeholder="Введите город (например, Казань)"
                  className="w-full h-11 pl-10 pr-4 rounded-2xl vh-surface-alt outline-none text-sm font-medium"
                  style={{ color: 'var(--vh-text)' }}
                />
              </div>

              <div className="overflow-y-auto space-y-1.5 flex-1 min-h-[120px]">
                {searchingCity && (
                  <p className="text-xs text-center py-4" style={{ color: 'var(--vh-text-muted)' }}>
                    Поиск...
                  </p>
                )}
                {!searchingCity && cityQuery.trim().length >= 2 && cityResults.length === 0 && (
                  <p className="text-xs text-center py-4" style={{ color: 'var(--vh-text-muted)' }}>
                    Ничего не найдено
                  </p>
                )}
                {cityResults.map((city, idx) => (
                  <button
                    key={`${city.name}-${city.latitude}-${idx}`}
                    onClick={() => handleSelectCity(city)}
                    className="w-full flex items-center justify-between p-3 rounded-2xl vh-surface-alt text-left transition"
                  >
                    <div>
                      <p className="text-sm font-bold" style={{ color: 'var(--vh-text)' }}>
                        {city.name}
                      </p>
                      <p className="text-[11px]" style={{ color: 'var(--vh-text-muted)' }}>
                        {[city.region, city.country].filter(Boolean).join(', ')}
                      </p>
                    </div>
                    <MapPin className="w-4 h-4 shrink-0" style={{ color: 'var(--vh-accent)' }} />
                  </button>
                ))}
              </div>
      </BottomSheet>
    </div>
  );
}
