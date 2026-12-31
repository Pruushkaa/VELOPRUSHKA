import { Compass, MapPin, Navigation, Route } from 'lucide-react';
import { THEMES } from '../themes';
import type { DesignTheme } from '../types';

export function MapPlaceholderTab({ theme }: { theme: DesignTheme }) {
  const cfg = THEMES[theme];
  const upcoming = [
    { icon: Route, title: 'Импорт и просмотр GPX', desc: 'Треки с профилем набора высоты' },
    { icon: Navigation, title: 'Офлайн-карта заездов', desc: 'Кэш тайлов для катания без связи' },
    { icon: MapPin, title: 'Точки интереса', desc: 'Веломастерские, вода, кофейни' },
  ];

  return (
    <div className="space-y-4">
      <div className="vh-card overflow-hidden">
        <div className="relative h-44 overflow-hidden">
          <img src={cfg.heroImage} alt="Карта" className="w-full h-full object-cover" />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(16,14,12,0.18) 0%, rgba(16,14,12,0.72) 100%)',
            }}
          />
          <div className="absolute inset-0 flex flex-col items-center justify-center text-white p-5 text-center">
            <div className="w-12 h-12 rounded-full bg-white/15 backdrop-blur-md border border-white/25 flex items-center justify-center mb-3">
              <Compass className="w-6 h-6 text-white" strokeWidth={1.8} />
            </div>
            <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/80 mb-1">
              Скоро · Этап 2
            </span>
            <h2 className="font-display text-3xl font-semibold">Карта и маршруты</h2>
          </div>
        </div>
        <p className="text-xs text-center p-4 leading-relaxed" style={{ color: 'var(--vh-text-muted)' }}>
          Здесь появятся GPX-треки, профиль высот и велокомпьютер с живой телеметрией.
        </p>
      </div>

      <div className="space-y-2.5">
        {upcoming.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.title} className="vh-card p-4 flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-xl vh-surface-alt flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5" style={{ color: 'var(--vh-accent)' }} />
              </div>
              <div>
                <p className="text-sm font-semibold" style={{ color: 'var(--vh-text)' }}>
                  {item.title}
                </p>
                <p className="text-xs mt-0.5" style={{ color: 'var(--vh-text-muted)' }}>
                  {item.desc}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
