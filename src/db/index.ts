import Dexie, { type Table } from 'dexie';
import { IS_PUBLIC_EDITION } from '../config/edition';
import type {
  AppSettings,
  BackupData,
  Bike,
  BikeSpec,
  ChecklistItem,
  ComponentItem,
  DiagnosticRecord,
  Ride,
  ServiceLog,
  WeatherCondition,
} from '../types';

export const CONDITION_MULTIPLIERS: Record<WeatherCondition, number> = {
  dry: 1,
  wet: 1.5,
  mud: 2,
};

export const CONDITION_LABELS: Record<WeatherCondition, { label: string; short: string; multText: string }> = {
  dry: { label: 'Сухо', short: 'Сухо', multText: '×1' },
  wet: { label: 'Влажно', short: 'Влажно', multText: '×1.5' },
  mud: { label: 'Дождь / Грязь', short: 'Грязь', multText: '×2' },
};

export const CUBE_2018_SPECS: BikeSpec[] = [
  { label: 'Бренд / год', value: 'Cube, 2018 (серо-синий)' },
  { label: 'Рама', value: 'Aluminium Lite (AMF)' },
  { label: 'Колёса', value: '27.5"' },
  { label: 'Вилка', value: 'SR Suntour XCM Coil Disc, 100 мм' },
  { label: 'Переключатель', value: 'Shimano RD-M360-SGS, 8 ск.' },
  { label: 'Тормоза', value: 'Shimano BR-M315, гидравлика' },
  { label: 'Покрышки', value: 'Schwalbe Smart Sam Active 2.1"' },
  { label: 'Велокомпьютер', value: 'Sigma BC 8.0 WL ATS' },
];

export const CUBE_2018_PHOTO = '/images/cube-2018.jpg';

class VeloHubDB extends Dexie {
  bikes!: Table<Bike, number>;
  components!: Table<ComponentItem, number>;
  serviceLogs!: Table<ServiceLog, number>;
  rides!: Table<Ride, number>;
  checklist!: Table<ChecklistItem, number>;
  settings!: Table<AppSettings, string>;
  diagnostics!: Table<DiagnosticRecord, number>;

  constructor() {
    super('VeloHubDB');
    this.version(1).stores({
      bikes: '++id, name, createdAt',
      components: '++id, bikeId, name, isChainLube',
      serviceLogs: '++id, bikeId, componentId, date',
      rides: '++id, bikeId, date, condition',
      checklist: '++id, sortOrder',
      settings: 'id',
    });
    this.version(2).stores({
      bikes: '++id, name, createdAt',
      components: '++id, bikeId, name, isChainLube',
      serviceLogs: '++id, bikeId, componentId, date',
      rides: '++id, bikeId, date, condition',
      checklist: '++id, sortOrder',
      settings: 'id',
      diagnostics: '++id, bikeId, partType, createdAt',
    });
  }
}

export const db = new VeloHubDB();

export const DEFAULT_COMPONENTS: Omit<ComponentItem, 'id' | 'bikeId'>[] = [
  {
    name: 'Смазка цепи',
    category: 'drivetrain',
    usedKm: 0,
    maxKm: 200,
    isChainLube: true,
  },
  {
    name: 'Замена цепи',
    category: 'drivetrain',
    usedKm: 0,
    maxKm: 2000,
    isChainLube: false,
  },
  {
    name: 'Тормозные колодки (BR-M315)',
    category: 'brakes',
    usedKm: 0,
    maxKm: 1500,
    isChainLube: false,
  },
  {
    name: 'Покрышки (Smart Sam 2.1")',
    category: 'wheels',
    usedKm: 0,
    maxKm: 4000,
    isChainLube: false,
  },
  {
    name: 'Кассета (8 ск.)',
    category: 'drivetrain',
    usedKm: 0,
    maxKm: 6000,
    isChainLube: false,
  },
];

export const DEFAULT_CHECKLIST: Omit<ChecklistItem, 'id'>[] = IS_PUBLIC_EDITION
  ? [
      { label: 'Давление в шинах', detail: 'Проверить перед выездом', checked: false, sortOrder: 1 },
      { label: 'Фонари и габарит', detail: 'Передний свет и задний красный', checked: false, sortOrder: 2 },
      { label: 'Вода / изотоник', detail: 'Минимум 1 фляга на час', checked: false, sortOrder: 3 },
      { label: 'Мультитул и запаска', detail: 'Камера, монтажки, насос', checked: false, sortOrder: 4 },
    ]
  : [
      { label: 'Давление в шинах', detail: 'Schwalbe Smart Sam 2.1" (2.0–3.5 бар)', checked: false, sortOrder: 1 },
      { label: 'Фонари и габарит', detail: 'Передний свет и задний красный', checked: false, sortOrder: 2 },
      { label: 'Вода / изотоник', detail: 'Минимум 1 фляга на час', checked: false, sortOrder: 3 },
      { label: 'Мультитул и запаска', detail: 'Камера 27.5", монтажки, насос', checked: false, sortOrder: 4 },
      { label: 'Заглушка руля (справа)', detail: 'Проверить торцевую заглушку грипса', checked: false, sortOrder: 5 },
    ];

export function getInitialCubeDiagnostics(bikeId: number): Omit<DiagnosticRecord, 'id'>[] {
  const now = new Date().toISOString();
  return [
    {
      bikeId,
      partType: 'chain',
      partLabel: 'Цепь',
      status: 'warn',
      summary: 'Сухая и пыльная, без рыжей ржавчины',
      recommendation: 'Промыть от пыли, просушить и смазать. Растяжение проверить калибром.',
      findings: ['Тусклая, нет масляной плёнки', 'Натяжение RD-M360 в норме'],
      photoDataUrl: CUBE_2018_PHOTO,
      createdAt: now,
    },
    {
      bikeId,
      partType: 'tires',
      partLabel: 'Покрышки (Smart Sam 2.1")',
      status: 'ok',
      summary: 'Профиль ровный, порезов и грыж нет',
      recommendation: 'Осмотреть боковины на трещины (если резине с 2018 года) и остаток центра.',
      findings: ['Боковые грунтозацепы просматриваются', 'Без видимых повреждений корда'],
      photoDataUrl: CUBE_2018_PHOTO,
      createdAt: now,
    },
    {
      bikeId,
      partType: 'brakes',
      partLabel: 'Тормоза и роторы (BR-M315)',
      status: 'ok',
      summary: 'Ротор визуально ровный, потёков нет',
      recommendation: 'Проверить ход ручек и толщину диска (минимум Shimano — 1.5 мм).',
      findings: ['Без видимых потёков масла на вилке', 'Без сильной ржавчины на диске'],
      photoDataUrl: CUBE_2018_PHOTO,
      createdAt: now,
    },
    {
      bikeId,
      partType: 'cassette',
      partLabel: 'Кассета (8 ск.)',
      status: 'unknown',
      summary: 'Нужно крупное фото чистых звёзд',
      recommendation: 'Снять кассету крупным планом сбоку под светом, чтобы проверить форму зубьев.',
      findings: ['Видна пыль и остатки старой смазки'],
      photoDataUrl: CUBE_2018_PHOTO,
      createdAt: now,
    },
    {
      bikeId,
      partType: 'pads',
      partLabel: 'Тормозные колодки',
      status: 'unknown',
      summary: 'Не видны — съёмка с правой стороны',
      recommendation: 'Сфотографировать калипер слева сверху с фонариком (замена при < 0.5–1 мм).',
      findings: ['На всех фото велосипед снят справа'],
      createdAt: now,
    },
  ];
}

let initPromise: Promise<void> | null = null;

export function seedDatabaseIfNeeded(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const bikeCount = await db.bikes.count();
    let bikeId: number | null = null;

    if (IS_PUBLIC_EDITION) {
      // Public edition: do NOT seed personal Cube 2018 — user adds their own bike in onboarding!
      if (bikeCount > 0) {
        const firstBike = await db.bikes.toCollection().first();
        bikeId = firstBike?.id ?? null;
      }
    } else {
      // Personal edition: pre-load Cube 2018 · 27.5" with specs, photo, and initial inspection
      if (bikeCount === 0) {
        const now = new Date().toISOString();
        bikeId = await db.bikes.add({
          name: 'Cube 2018 · 27.5"',
          type: 'mtb',
          totalKm: 0,
          photoDataUrl: CUBE_2018_PHOTO,
          specs: CUBE_2018_SPECS,
          createdAt: now,
        });

        await db.components.bulkAdd(
          DEFAULT_COMPONENTS.map((item) => ({
            ...item,
            bikeId: bikeId!,
            lastServicedAt: now,
            lastServicedOdometer: 0,
          }))
        );
      } else {
        const firstBike = await db.bikes.toCollection().first();
        bikeId = firstBike!.id!;
        if (firstBike && !firstBike.specs?.length) {
          await db.bikes.update(bikeId, {
            name: firstBike.name === 'Мой велосипед' ? 'Cube 2018 · 27.5"' : firstBike.name,
            type: 'mtb',
            photoDataUrl: firstBike.photoDataUrl || CUBE_2018_PHOTO,
            specs: CUBE_2018_SPECS,
          });
        }
      }

      const diagCount = await db.diagnostics.count();
      if (diagCount === 0 && bikeId !== null) {
        await db.diagnostics.bulkAdd(getInitialCubeDiagnostics(bikeId));
      }
    }

    const checklistCount = await db.checklist.count();
    if (checklistCount === 0) {
      await db.checklist.bulkAdd(DEFAULT_CHECKLIST);
    }

    const existingSettings = await db.settings.get('default');
    if (!existingSettings) {
      await db.settings.put({
        id: 'default',
        thermalPref: 'normal',
        location: null,
        activeBikeId: bikeId,
        cachedWeather: null,
      });
    } else if (!existingSettings.activeBikeId && bikeId !== null) {
      await db.settings.update('default', { activeBikeId: bikeId });
    }
  })();

  return initPromise;
}

export async function addRideTransaction(params: {
  bikeId: number;
  distanceKm: number;
  avgSpeedKmh?: number;
  condition: WeatherCondition;
}) {
  const multiplier = CONDITION_MULTIPLIERS[params.condition];
  const distance = Number(params.distanceKm.toFixed(2));
  const now = new Date().toISOString();

  await db.transaction('rw', [db.bikes, db.components, db.rides], async () => {
    const bike = await db.bikes.get(params.bikeId);
    if (!bike) throw new Error('Велосипед не найден');

    await db.rides.add({
      bikeId: params.bikeId,
      date: now,
      distanceKm: distance,
      avgSpeedKmh: params.avgSpeedKmh ? Number(params.avgSpeedKmh.toFixed(1)) : undefined,
      condition: params.condition,
      weatherMultiplier: multiplier,
    });

    await db.bikes.update(params.bikeId, {
      totalKm: Number((bike.totalKm + distance).toFixed(2)),
    });

    const comps = await db.components.where('bikeId').equals(params.bikeId).toArray();
    for (const comp of comps) {
      const wearToAdd = comp.isChainLube ? distance * multiplier : distance;
      await db.components.update(comp.id!, {
        usedKm: Number((comp.usedKm + wearToAdd).toFixed(2)),
      });
    }
  });
}

export async function deleteRideTransaction(rideId: number) {
  await db.transaction('rw', [db.bikes, db.components, db.rides], async () => {
    const ride = await db.rides.get(rideId);
    if (!ride) return;

    const bike = await db.bikes.get(ride.bikeId);
    if (bike) {
      await db.bikes.update(bike.id!, {
        totalKm: Math.max(0, Number((bike.totalKm - ride.distanceKm).toFixed(2))),
      });
    }

    const comps = await db.components.where('bikeId').equals(ride.bikeId).toArray();
    for (const comp of comps) {
      const wearToSub = comp.isChainLube
        ? ride.distanceKm * ride.weatherMultiplier
        : ride.distanceKm;
      await db.components.update(comp.id!, {
        usedKm: Math.max(0, Number((comp.usedKm - wearToSub).toFixed(2))),
      });
    }

    await db.rides.delete(rideId);
  });
}

export async function serviceComponent(componentId: number, note?: string) {
  const now = new Date().toISOString();
  await db.transaction('rw', [db.bikes, db.components, db.serviceLogs], async () => {
    const comp = await db.components.get(componentId);
    if (!comp) return;
    const bike = await db.bikes.get(comp.bikeId);
    const odometer = bike?.totalKm ?? 0;

    await db.components.update(componentId, {
      usedKm: 0,
      lastServicedAt: now,
      lastServicedOdometer: odometer,
    });

    await db.serviceLogs.add({
      bikeId: comp.bikeId,
      componentId: comp.id,
      componentName: comp.name,
      odometerKm: odometer,
      date: now,
      note: note?.trim() || (comp.isChainLube ? 'Чистка и смазка цепи' : 'Обслуживание / замена'),
    });
  });
}

export async function resetChecklist() {
  const items = await db.checklist.toArray();
  await db.checklist.bulkPut(items.map((item) => ({ ...item, checked: false })));
}

export async function exportBackup(): Promise<BackupData> {
  const [bikes, components, serviceLogs, rides, checklist, settings, diagnostics] =
    await Promise.all([
      db.bikes.toArray(),
      db.components.toArray(),
      db.serviceLogs.toArray(),
      db.rides.toArray(),
      db.checklist.toArray(),
      db.settings.toArray(),
      db.diagnostics.toArray(),
    ]);

  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    bikes,
    components,
    serviceLogs,
    rides,
    checklist,
    settings,
    diagnostics,
  };
}

export async function importBackup(data: BackupData): Promise<void> {
  if (!data || typeof data !== 'object' || !Array.isArray(data.bikes)) {
    throw new Error('Неверный формат файла бэкапа VELOPRUSHKA.');
  }

  await db.transaction(
    'rw',
    [db.bikes, db.components, db.serviceLogs, db.rides, db.checklist, db.settings, db.diagnostics],
    async () => {
      await Promise.all([
        db.bikes.clear(),
        db.components.clear(),
        db.serviceLogs.clear(),
        db.rides.clear(),
        db.checklist.clear(),
        db.settings.clear(),
        db.diagnostics.clear(),
      ]);

      if (data.bikes.length) await db.bikes.bulkPut(data.bikes);
      if (Array.isArray(data.components) && data.components.length) {
        await db.components.bulkPut(data.components);
      }
      if (Array.isArray(data.serviceLogs) && data.serviceLogs.length) {
        await db.serviceLogs.bulkPut(data.serviceLogs);
      }
      if (Array.isArray(data.rides) && data.rides.length) {
        await db.rides.bulkPut(data.rides);
      }
      if (Array.isArray(data.diagnostics) && data.diagnostics.length) {
        await db.diagnostics.bulkPut(data.diagnostics);
      }
      if (Array.isArray(data.checklist) && data.checklist.length) {
        await db.checklist.bulkPut(data.checklist);
      } else {
        await db.checklist.bulkAdd(DEFAULT_CHECKLIST);
      }
      if (Array.isArray(data.settings) && data.settings.length) {
        await db.settings.bulkPut(data.settings);
      } else {
        const firstBike = data.bikes[0];
        await db.settings.put({
          id: 'default',
          thermalPref: 'normal',
          location: null,
          activeBikeId: firstBike?.id ?? null,
        });
      }
    }
  );
}
