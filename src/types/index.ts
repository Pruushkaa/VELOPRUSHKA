export type TabId = 'ride' | 'garage' | 'map' | 'tools' | 'social';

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

export interface RideTrackPoint {
  lat: number;
  lon: number;
  ele?: number;
  speedKmh?: number;
  time?: number;
  distKm?: number;
}

export interface RideSplit {
  km: number;
  durationSec: number;
  avgSpeedKmh: number;
  eleDeltaM: number;
  distanceKm?: number;
}

export interface Ride {
  id?: number;
  clientId?: string;
  bikeId: number;
  date: string;
  distanceKm: number;
  durationSec?: number;
  avgSpeedKmh?: number;
  maxSpeedKmh?: number;
  elevationGainM?: number;
  elevationLossM?: number;
  track?: RideTrackPoint[];
  splits?: RideSplit[];
  condition: WeatherCondition;
  weatherMultiplier: number;
}

export interface SavedRoute {
  id: string;
  name: string;
  source: 'planned' | 'gpx';
  distanceKm: number;
  points: { lat: number; lon: number; ele?: number }[];
  createdAt: string;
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
  splitNotifyKm?: 0 | 1 | 5;
  privacyTrimMeters?: 0 | 300 | 500;
  autoPauseEnabled?: boolean;
  keepAwakeEnabled?: boolean;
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

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  nickname?: string | null;
  bio?: string;
  bikeModel?: string | null;
  avatarUrl?: string | null;
  inviteCode?: string | null;
  createdAt: string;
  lastSyncedAt: string | null;
  dataSizeBytes: number;
  hasCloudData?: boolean;
}

export type FriendRelationship = 'self' | 'none' | 'friends' | 'outgoing' | 'incoming';

export interface SocialAuthor {
  id: string;
  displayName: string;
  nickname?: string | null;
  avatarUrl?: string | null;
  bikeModel?: string | null;
  isOnline?: boolean;
  lastSeenAt?: string | null;
}

export interface SocialProfile {
  id: string;
  displayName: string;
  nickname?: string | null;
  bio: string;
  bikeModel?: string | null;
  avatarUrl?: string | null;
  inviteCode?: string | null;
  totalKm: number;
  ridesCount: number;
  friendsCount: number;
  postsCount: number;
  lastSyncedAt: string | null;
  isOnline?: boolean;
  lastSeenAt?: string | null;
  isLive?: boolean;
  relationship: FriendRelationship;
  requestId: string | null;
  requestedAt?: string;
}

export interface LiveTrailPoint {
  lat: number;
  lon: number;
  t: string;
}

export interface LiveFriend {
  userId: string;
  displayName: string;
  nickname?: string | null;
  avatarUrl?: string | null;
  bikeModel?: string | null;
  lat: number;
  lon: number;
  speedKmh: number;
  updatedAt: string;
  trail: LiveTrailPoint[];
}

export interface ChatMessage {
  id: string;
  clientId?: string;
  conversationId: string;
  senderId: string;
  text: string;
  photoUrl: string | null;
  createdAt: string;
  readBy: string[];
  deliveryStatus?: 'pending' | 'syncing' | 'failed' | 'sent';
}

export interface ChatConversation {
  id: string;
  partner: SocialAuthor;
  lastMessage: ChatMessage | null;
  unreadCount: number;
  updatedAt: string;
}

export interface PostRideCard {
  distanceKm: number;
  avgSpeedKmh?: number;
  durationSec?: number;
  elevationGainM?: number;
  date?: string;
  bikeName?: string;
  condition?: WeatherCondition;
  track?: { lat: number; lon: number }[];
  privacyTrimMeters?: number;
}

export interface PostComment {
  id: string;
  authorId: string;
  author: SocialAuthor;
  text: string;
  createdAt: string;
  canDelete: boolean;
}

export interface SocialPost {
  id: string;
  clientId?: string;
  authorId: string;
  author: SocialAuthor;
  text: string;
  photos: string[];
  rideCard: PostRideCard | null;
  likesCount: number;
  likedByMe: boolean;
  commentsCount: number;
  comments: PostComment[];
  canEdit: boolean;
  createdAt: string;
  updatedAt: string;
  deliveryStatus?: 'pending' | 'syncing' | 'failed' | 'sent';
}

export interface FriendSummary {
  id: string;
  displayName: string;
  totalKm: number;
  ridesCount: number;
  bikeName: string | null;
  lastSyncedAt: string | null;
  isMe: boolean;
}

export interface AuthSession {
  serverUrl: string;
  accessToken: string;
  refreshToken: string;
  remember: boolean;
  user: AuthUser;
}
