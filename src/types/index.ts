export type TabId = 'ride' | 'garage' | 'map' | 'tools';

export type WeatherCondition = 'dry' | 'wet' | 'mud';

export type ThermalPreference = 'cold' | 'normal' | 'hot';

export type DesignTheme = 'alpine' | 'heritage' | 'nordic';

export interface BikeSpec {
  label: string;
  value: string;
}

export interface BikePassport {
  serialNumber?: string;
  chainSpec?: string;
  padsSpec?: string;
  tubeSpec?: string;
  shopContact?: string;
}

export interface Bike {
  id?: number;
  name: string;
  type: 'road' | 'gravel' | 'mtb' | 'city';
  totalKm: number;
  photoDataUrl?: string;
  specs?: BikeSpec[];
  passport?: BikePassport;
  createdAt: string;
}

export type DiagnosticPartType = 'chain' | 'cassette' | 'tires' | 'pads' | 'brakes';

export type DiagnosticStatus = 'ok' | 'warn' | 'critical' | 'unknown';

export interface DiagnosticRecord {
  id?: number;
  bikeId: number;
  partType: DiagnosticPartType;
  partLabel: string;
  status: DiagnosticStatus;
  summary: string;
  recommendation: string;
  photoDataUrl?: string;
  findings: string[];
  colorHint?: string;
  createdAt: string;
}

export interface ComponentItem {
  id?: number;
  bikeId: number;
  name: string;
  category: 'drivetrain' | 'brakes' | 'wheels' | 'other';
  usedKm: number;
  maxKm: number;
  isChainLube: boolean;
  lastServicedAt?: string;
  lastServicedOdometer?: number;
}

export interface ServiceLog {
  id?: number;
  bikeId: number;
  componentId?: number;
  componentName: string;
  odometerKm: number;
  date: string;
  note?: string;
}

export interface Ride {
  id?: number;
  bikeId: number;
  date: string;
  distanceKm: number;
  avgSpeedKmh?: number;
  condition: WeatherCondition;
  weatherMultiplier: number;
}

export interface ChecklistItem {
  id?: number;
  label: string;
  detail?: string;
  checked: boolean;
  sortOrder: number;
}

export interface CityLocation {
  name: string;
  region?: string;
  country?: string;
  latitude: number;
  longitude: number;
}

export interface AppSettings {
  id: 'default';
  thermalPref: ThermalPreference;
  theme?: DesignTheme;
  location: CityLocation | null;
  activeBikeId: number | null;
  cachedWeather?: WeatherData | null;
  cachedWeatherAt?: string;
}

export interface HourlyForecast {
  time: string; // ISO string
  hour: number;
  temp: number;
  feelsLike: number;
  windSpeed: number; // m/s
  windDirection: number; // degrees
  precipProb: number; // %
  precip: number; // mm
  weatherCode: number;
}

export interface WeatherData {
  current: {
    temp: number;
    feelsLike: number;
    windSpeed: number; // m/s
    windDirection: number; // degrees
    precip: number; // mm
    precipProb: number; // %
    weatherCode: number;
    time: string;
  };
  hourly: HourlyForecast[];
  sunrise?: string;
  sunset?: string;
  updatedAt: string;
}

export interface RideWindow {
  startHour: number;
  endHour: number; // exclusive label e.g. 14:00 - 17:00
  hours: HourlyForecast[];
  avgTemp: number;
  avgWind: number;
  maxPrecipProb: number;
  score: number;
  isDry: boolean;
}

export interface BackupData {
  version: number;
  exportedAt: string;
  bikes: Bike[];
  components: ComponentItem[];
  serviceLogs: ServiceLog[];
  rides: Ride[];
  checklist: ChecklistItem[];
  settings: AppSettings[];
  diagnostics?: DiagnosticRecord[];
}
