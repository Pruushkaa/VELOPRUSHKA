import type { DesignTheme } from '../types';

export interface ThemeConfig {
  id: DesignTheme;
  index: string;
  name: string;
  subtitle: string;
  metaColor: string;
  heroImage: string;
  bikeImage: string;
  bikeImageFilter: string;
  accentHex: string;
  okHex: string;
  warnHex: string;
  dangerHex: string;
  ringStroke: string;
  compassBg: string;
  compassTickMuted: string;
  isDark: boolean;
  swatches: [string, string, string];
}

export const THEMES: Record<DesignTheme, ThemeConfig> = {
  alpine: {
    id: 'alpine',
    index: '01',
    name: 'Poster',
    subtitle: 'Швейцарский постер · сетка',
    metaColor: '#F6F5F1',
    heroImage: '/images/alpine-hero.svg',
    bikeImage: '/images/nordic-bike.jpg',
    bikeImageFilter: 'sepia(0.14) saturate(0.92) brightness(1.06) contrast(0.96)',
    accentHex: '#B85432',
    okHex: '#2C5A4C',
    warnHex: '#B87624',
    dangerHex: '#A63A3A',
    ringStroke: '#E5E1D8',
    compassBg: '#F6F5F1',
    compassTickMuted: '#979084',
    isDark: false,
    swatches: ['#F6F5F1', '#B85432', '#2C5A4C'],
  },
  heritage: {
    id: 'heritage',
    index: '02',
    name: 'Cockpit',
    subtitle: 'Приборная панель · чёрно-красная',
    metaColor: '#0B0B0D',
    heroImage: '/images/heritage-hero.svg',
    bikeImage: '/images/nordic-bike.jpg',
    bikeImageFilter: 'grayscale(0.65) contrast(1.15) brightness(0.78)',
    accentHex: '#E63946',
    okHex: '#4E9A6F',
    warnHex: '#D98A36',
    dangerHex: '#E63946',
    ringStroke: '#2C2C34',
    compassBg: '#0B0B0D',
    compassTickMuted: '#71717A',
    isDark: true,
    swatches: ['#0B0B0D', '#E63946', '#F4F4F5'],
  },
  nordic: {
    id: 'nordic',
    index: '03',
    name: 'Bento',
    subtitle: 'Воздушные острова · диаграммы',
    metaColor: '#ECEFF1',
    heroImage: '/images/nordic-hero.svg',
    bikeImage: '/images/nordic-bike.jpg',
    bikeImageFilter: 'saturate(0.95) brightness(1.02) contrast(1.0)',
    accentHex: '#3B627A',
    okHex: '#467465',
    warnHex: '#B97A3E',
    dangerHex: '#A84848',
    ringStroke: '#D5DCE2',
    compassBg: '#ECEFF1',
    compassTickMuted: '#8896A3',
    isDark: false,
    swatches: ['#ECEFF1', '#3B627A', '#467465'],
  },
};

export const THEME_LIST: ThemeConfig[] = [THEMES.alpine, THEMES.heritage, THEMES.nordic];
