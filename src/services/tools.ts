export type WheelDiameter = '26' | '27.5' | '700c' | '29';
export type TubeSetup = 'tubes' | 'tubeless';
export type SurfaceType = 'smooth' | 'rough' | 'gravel' | 'wet';
export type DrivetrainMode = '1x' | '2x' | '3x';

export const RIM_BSD_MM: Record<WheelDiameter, number> = {
  '26': 559,
  '27.5': 584,
  '700c': 622,
  '29': 622,
};

export const WHEEL_LABELS: Record<WheelDiameter, string> = {
  '26': '26"',
  '27.5': '27.5"',
  '700c': '28"/700c',
  '29': '29"',
};

export function barToPsi(bar: number): number {
  return Math.round(bar * 14.5038);
}

/**
 * Computes wheel circumference in millimeters (ETRTO ISO 5775 approximation: pi * (BSD + 2 * tireWidth)).
 * Matches Sigma / Garmin tables closely (e.g. 700x28c -> 2133 mm).
 */
export function calcWheelCircumferenceMm(diameter: WheelDiameter, tireWidthMm: number): number {
  const bsd = RIM_BSD_MM[diameter];
  return Math.round(Math.PI * (bsd + 2 * tireWidthMm));
}

/**
 * Realistic Silca/SRAM-inspired tire pressure calculator.
 * Splits total system weight into ~43% front / ~57% rear, scales inversely with tire volume,
 * and adjusts for tubeless vs tubes and surface grip/compliance.
 */
export function calcTirePressure(params: {
  riderKg: number;
  bikeKg: number;
  tireWidthMm: number;
  diameter: WheelDiameter;
  setup: TubeSetup;
  surface: SurfaceType;
}): {
  frontBar: number;
  rearBar: number;
  frontPsi: number;
  rearPsi: number;
  frontLoadKg: number;
  rearLoadKg: number;
} {
  const totalKg = Math.max(30, params.riderKg + params.bikeKg);
  const frontLoad = totalKg * 0.43;
  const rearLoad = totalKg * 0.57;

  // Empirical baseline pressure (bar) at 28 mm, 45 kg per wheel on smooth tarmac
  const w = Math.max(23, Math.min(65, params.tireWidthMm));
  const diamFactor =
    params.diameter === '26' ? 1.04 : params.diameter === '27.5' ? 1.01 : params.diameter === '29' ? 0.96 : 1.0;

  const baseForLoad = (loadKg: number) => {
    const raw = (loadKg / 45) * 4.8 * Math.pow(28 / w, 1.48) * diamFactor;
    return raw;
  };

  const setupFactor = params.setup === 'tubeless' ? 0.91 : 1.0;
  const surfaceFactor =
    params.surface === 'smooth'
      ? 1.04
      : params.surface === 'rough'
      ? 0.93
      : params.surface === 'gravel'
      ? 0.84
      : 0.87; // wet

  // Enforce a safe lower bound for inner-tube setups to prevent pinch flats
  const minBar = params.setup === 'tubes' ? 1.8 : 1.2;
  const clampBar = (val: number) => Math.max(minBar, Math.min(8.3, Math.round(val * 10) / 10));
  const frontBar = clampBar(baseForLoad(frontLoad) * setupFactor * surfaceFactor);
  const rearBar = clampBar(baseForLoad(rearLoad) * setupFactor * surfaceFactor);

  return {
    frontBar,
    rearBar,
    frontPsi: barToPsi(frontBar),
    rearPsi: barToPsi(rearBar),
    frontLoadKg: Math.round(frontLoad),
    rearLoadKg: Math.round(rearLoad),
  };
}

export const CASSETTE_PRESETS: { id: string; label: string; teeth: number[] }[] = [
  { id: '11-28', label: '11-28', teeth: [11, 12, 13, 14, 15, 17, 19, 21, 23, 25, 28] },
  { id: '11-32', label: '11-32 (8 ск.)', teeth: [11, 13, 15, 18, 21, 24, 28, 32] },
  { id: '11-34', label: '11-34', teeth: [11, 13, 15, 17, 19, 21, 23, 25, 27, 30, 34] },
  { id: '11-42', label: '11-42', teeth: [11, 13, 15, 18, 21, 24, 28, 32, 37, 42] },
  { id: '10-51', label: '10-51', teeth: [10, 12, 14, 16, 18, 21, 24, 28, 33, 39, 45, 51] },
];

export const CHAINRING_PRESETS: Record<DrivetrainMode, { label: string; teeth: number[] }[]> = {
  '1x': [
    { label: '32T', teeth: [32] },
    { label: '34T', teeth: [34] },
    { label: '38T', teeth: [38] },
    { label: '40T', teeth: [40] },
  ],
  '2x': [
    { label: '36/26', teeth: [26, 36] },
    { label: '46/30', teeth: [30, 46] },
    { label: '50/34', teeth: [34, 50] },
    { label: '52/36', teeth: [36, 52] },
  ],
  '3x': [
    { label: '42/34/24', teeth: [24, 34, 42] },
    { label: '44/32/22', teeth: [22, 32, 44] },
    { label: '48/36/26', teeth: [26, 36, 48] },
  ],
};

export function parseTeethList(input: string): number[] {
  const nums = input
    .split(/[\s,;/.-]+/)
    .map((x) => parseInt(x.trim(), 10))
    .filter((n) => Number.isFinite(n) && n >= 8 && n <= 62);
  return Array.from(new Set(nums)).sort((a, b) => a - b);
}

/**
 * Checks whether a chainring/cog pair is considered cross-chaining on 2x / 3x drivetrains.
 */
export function isCrossChain(
  frontIndex: number,
  frontCount: number,
  rearIndex: number,
  rearCount: number
): boolean {
  if (frontCount <= 1 || rearCount < 4) return false;
  // Smallest front ring with smallest 2 rear cogs
  if (frontIndex === 0 && rearIndex <= 1) return true;
  // Largest front ring with largest 2 rear cogs
  if (frontIndex === frontCount - 1 && rearIndex >= rearCount - 2) return true;
  return false;
}

/**
 * Standard Park Tool chain length formula (in half-links / total links, rounded up to even):
 * L_inches = 2 * C + (F / 4) + (R / 4) + 1
 * links = L_inches * 2  (since 1 link pitch = 0.5 inch = 12.7 mm)
 */
export function calcChainLinks(chainstayMm: number, bigFront: number, bigRear: number): number {
  const cInches = Math.max(300, chainstayMm) / 25.4;
  const rawInches = 2 * cInches + bigFront / 4 + bigRear / 4 + 1;
  const rawLinks = Math.ceil(rawInches * 2);
  return rawLinks % 2 === 0 ? rawLinks : rawLinks + 1;
}

/** Recommended tubeless sealant volume (ml) for first fill & top-up */
export function calcSealantMl(
  diameter: WheelDiameter,
  tireWidthMm: number
): { firstFillMl: number; topUpMl: number } {
  const dFactor = diameter === '26' ? 0.9 : diameter === '27.5' ? 0.98 : diameter === '29' ? 1.12 : 1.05;
  let base = 40;
  if (tireWidthMm <= 28) base = 35;
  else if (tireWidthMm <= 38) base = 50;
  else if (tireWidthMm <= 48) base = 65;
  else if (tireWidthMm <= 57) base = 85;
  else base = 105;

  const firstFillMl = Math.round((base * dFactor) / 5) * 5;
  const topUpMl = Math.round((firstFillMl * 0.5) / 5) * 5;
  return { firstFillMl, topUpMl };
}

export interface TorqueSpec {
  part: string;
  torqueNm: string;
  note: string;
  category: string;
}

export const TORQUE_SPECS: TorqueSpec[] = [
  { part: 'Болты выноса (шток вилки)', torqueNm: '5–6 Н·м', note: 'Затягивать поочерёдно крест-накрест', category: 'Кокпит' },
  { part: 'Крышка выноса (руль)', torqueNm: '4–6 Н·м', note: 'Равномерный зазор сверху и снизу', category: 'Кокпит' },
  { part: 'Хомут тормозной ручки / манетки', torqueNm: '4–5 Н·м', note: 'Карбоновый руль — не выше 4 Н·м', category: 'Кокпит' },
  { part: 'Подседельный зажим', torqueNm: '5–7 Н·м', note: 'Карбон: с фрикционной пастой', category: 'Седло' },
  { part: 'Болты рамок седла', torqueNm: '6–10 Н·м', note: 'Зависит от конструкции штыря', category: 'Седло' },
  { part: 'Болты тормозного ротора (6 болтов)', torqueNm: '4–6 Н·м', note: 'На фиксатор резьбы (синий)', category: 'Тормоза' },
  { part: 'Гайка ротора Centerlock', torqueNm: '40 Н·м', note: 'Ключ для кассеты/каретки', category: 'Тормоза' },
  { part: 'Болты калипера (к раме/вилке)', torqueNm: '6–8 Н·м', note: 'Зажать ручку при центровке', category: 'Тормоза' },
  { part: 'Левый шатун (Shimano Hollowtech II)', torqueNm: '12–14 Н·м', note: 'Два болта поочерёдно', category: 'Трансмиссия' },
  { part: 'Болт шатуна под квадрат', torqueNm: '35–50 Н·м', note: 'Не смазывать квадрат вала', category: 'Трансмиссия' },
  { part: 'Гайка кассеты (lockring)', torqueNm: '40 Н·м', note: 'Съёмник кассеты + динамометр', category: 'Трансмиссия' },
  { part: 'Задний переключатель (петух)', torqueNm: '8–10 Н·м', note: 'Прямо в резьбу петуха', category: 'Трансмиссия' },
  { part: 'Педали', torqueNm: '35–40 Н·м', note: 'Левая педаль — левая резьба', category: 'Трансмиссия' },
  { part: 'Болты флягодержателя', torqueNm: '2–3 Н·м', note: 'Лёгкая затяжка, не сорвать бонку', category: 'Рама' },
  { part: 'Сквозная ось колеса (Thru-Axle)', torqueNm: '10–12 Н·м', note: 'См. маркировку на самой оси', category: 'Колёса' },
];

export function loadSavedToolState<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

export function saveToolState<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}
