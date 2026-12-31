import type { ThermalPreference } from '../types';

export interface GearItem {
  category: 'Верх' | 'Низ' | 'Перчатки' | 'Защита / Обувь';
  item: string;
  note?: string;
}

export interface GearRecommendation {
  effectiveTemp: number;
  summary: string;
  items: GearItem[];
}

export function getGearRecommendation(params: {
  temp: number;
  feelsLike: number;
  windSpeed: number;
  precip: number;
  precipProb: number;
  thermalPref: ThermalPreference;
}): GearRecommendation {
  const { feelsLike, windSpeed, precip, precipProb, thermalPref } = params;

  const prefOffset = thermalPref === 'cold' ? -3.5 : thermalPref === 'hot' ? 3.5 : 0;
  const effectiveTemp = feelsLike + prefOffset;
  const isWindy = windSpeed >= 5.5;
  const isWet = precip > 0.1 || precipProb >= 45;

  const items: GearItem[] = [];
  let summary = '';

  if (effectiveTemp >= 22) {
    summary = 'Жаркая погода — максимум вентиляции и защита от солнца.';
    items.push(
      { category: 'Верх', item: 'Лёгкий сетчатый джерси', note: 'Короткий рукав, светлый цвет' },
      { category: 'Низ', item: 'Велошорты / бибы', note: 'Тонкий дышащий материал' },
      { category: 'Перчатки', item: 'Без пальцев (или без них)', note: 'Для лучшего хвата и пота' },
      {
        category: 'Защита / Обувь',
        item: isWet ? 'Лёгкая мембранная ветровка в карман' : 'Очки + крем SPF + носки средней длины',
        note: isWet ? 'На случай дождя' : 'Хорошо вентилируемые туфли',
      }
    );
  } else if (effectiveTemp >= 16) {
    summary = 'Идеальная велопогода — можно ехать налегке.';
    items.push(
      {
        category: 'Верх',
        item: isWindy ? 'Джерси + компактный жилет-ветровка' : 'Джерси с коротким рукавом',
        note: isWindy ? 'Закрыть грудь от встречного ветра' : 'По желанию тонкий базовый слой',
      },
      { category: 'Низ', item: 'Велошорты / бибы', note: 'Комфортно на всём маршруте' },
      { category: 'Перчатки', item: 'Короткие перчатки', note: 'Защита ладоней и вибраций' },
      {
        category: 'Защита / Обувь',
        item: isWet ? 'Тонкий дождевик + защита очков' : 'Очки + лёгкий бафф (опционально)',
        note: isWet ? 'Возможны осадки' : 'Летние велотуфли',
      }
    );
  } else if (effectiveTemp >= 11) {
    summary = 'Свежо — лучше закрыть руки и грудь от ветра.';
    items.push(
      {
        category: 'Верх',
        item: 'Джерси + рукава или тонкий лонгслив',
        note: isWindy ? 'Обязательно жилет-ветровка' : 'Жилет пригодится на спусках',
      },
      { category: 'Низ', item: 'Велошорты + наколенники (или 3/4)', note: 'Бережём колени от ветра' },
      { category: 'Перчатки', item: 'Тонкие длинные перчатки', note: 'Непродуваемые на тыльной стороне' },
      {
        category: 'Защита / Обувь',
        item: isWet ? 'Дождевик + лёгкие бахилы (toe covers)' : 'Бафф на шею / подшлемник',
        note: isWet ? 'Спасут от сырых ног' : 'Носки повыше',
      }
    );
  } else if (effectiveTemp >= 5) {
    summary = 'Прохладно — многослойность и защита от ветра обязательны.';
    items.push(
      {
        category: 'Верх',
        item: 'Термобельё + утеплённое джерси + ветровка',
        note: 'Дышащие слои, молния для сброса тепла',
      },
      { category: 'Низ', item: 'Длинные утеплённые тайтсы', note: 'С виндстоппером на коленях' },
      { category: 'Перчатки', item: 'Утеплённые перчатки с ветрозащитой', note: 'Пальцы стынут первыми' },
      {
        category: 'Защита / Обувь',
        item: isWet ? 'Непромокаемые бахилы + мембранная куртка' : 'Бахилы на носки (toe covers) + бафф',
        note: 'Закрыть уши повязкой или подшлемником',
      }
    );
  } else if (effectiveTemp >= 0) {
    summary = 'Холодно — фокус на тепле кистей, стоп и головы.';
    items.push(
      {
        category: 'Верх',
        item: 'Тёплое термобельё + флис / софтшелл куртка',
        note: 'Влагоотводящий первый слой обязателен',
      },
      { category: 'Низ', item: 'Зимние утеплённые тайтсы', note: 'Желательно с защитой от ветра' },
      { category: 'Перчатки', item: 'Тёплые зимние перчатки', note: 'Плотное прилегание к манжетам' },
      {
        category: 'Защита / Обувь',
        item: 'Полные неопреновые бахилы + подшлемник',
        note: isWet ? 'Водоотталкивающий слой сверху' : 'Тёплые шерстяные носки (merino)',
      }
    );
  } else {
    summary = 'Минусовая температура — зимняя экипировка и аккуратность на льду.';
    items.push(
      {
        category: 'Верх',
        item: 'Плотный термослой + тёплая куртка Windstopper',
        note: 'Избегай хлопка, только синтетика/мерино',
      },
      { category: 'Низ', item: 'Зимние ветрозащитные штаны / тайтсы', note: 'Двойная защита коленей и бёдер' },
      { category: 'Перчатки', item: 'Зимние лобстеры или плотные рукавицы', note: 'Критически важно для торможения' },
      {
        category: 'Защита / Обувь',
        item: 'Зимние ботинки / толстые бахилы + балаклава',
        note: 'Маска на лицо и жёлтые/прозрачные линзы',
      }
    );
  }

  return {
    effectiveTemp: Math.round(effectiveTemp),
    summary,
    items,
  };
}
