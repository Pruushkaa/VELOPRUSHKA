import { motion } from 'framer-motion';
import { Bike, CloudSun, Map, Plus, Wrench } from 'lucide-react';
import { hapticLight, hapticMedium, springBouncy, springSnappy, tapScale } from '../lib/motion';
import type { DesignTheme, TabId } from '../types';

interface BottomNavProps {
  activeTab: TabId;
  theme: DesignTheme;
  onSelectTab: (tab: TabId) => void;
  onAddRide: () => void;
}

const LEFT_TABS: { id: TabId; label: string; icon: typeof CloudSun }[] = [
  { id: 'ride', label: 'Выезд', icon: CloudSun },
  { id: 'garage', label: 'Гараж', icon: Bike },
];

const RIGHT_TABS: { id: TabId; label: string; icon: typeof Map }[] = [
  { id: 'map', label: 'Карта', icon: Map },
  { id: 'tools', label: 'Тулзы', icon: Wrench },
];

export function BottomNav({ activeTab, theme, onSelectTab, onAddRide }: BottomNavProps) {
  const isPoster = theme === 'alpine';
  const isCockpit = theme === 'heritage';
  const isBento = theme === 'nordic';

  const handleSelect = (id: TabId) => {
    if (id !== activeTab) hapticLight();
    onSelectTab(id);
  };

  const handleAdd = () => {
    hapticMedium();
    onAddRide();
  };

  const renderTab = (tab: { id: TabId; label: string; icon: typeof CloudSun }) => {
    const Icon = tab.icon;
    const isActive = activeTab === tab.id;
    return (
      <motion.button
        key={tab.id}
        whileTap={tapScale}
        onClick={() => handleSelect(tab.id)}
        className="relative flex flex-col items-center justify-center flex-1 h-14 text-[10px] font-extrabold uppercase tracking-wider transition-colors"
      >
        {isActive && isPoster && (
          <>
            <motion.span
              layoutId="active-tab-pill"
              transition={springSnappy}
              className="absolute top-0 w-10 h-1 bg-[#B85432]"
            />
            <motion.span
              layoutId="active-tab-bg"
              transition={springSnappy}
              className="absolute inset-x-1.5 inset-y-1.5 rounded-xl bg-[#B85432]/10"
            />
          </>
        )}
        {isActive && isCockpit && (
          <motion.span
            layoutId="active-tab-pill"
            transition={springSnappy}
            className="absolute inset-1.5 rounded bg-[#E63946]/15 border border-[#E63946]/60"
          />
        )}
        {isActive && isBento && (
          <motion.span
            layoutId="active-tab-pill"
            transition={springSnappy}
            className="absolute inset-x-1 inset-y-1.5 rounded-full bg-[#3B627A]/12"
          />
        )}
        <motion.span
          animate={{ scale: isActive ? 1.12 : 1, y: isActive ? -1 : 0 }}
          transition={springBouncy}
          className="relative z-10 mb-0.5 flex items-center justify-center"
        >
          <Icon
            className="w-5 h-5 transition-colors"
            style={{ color: isActive ? 'var(--vh-accent)' : 'var(--vh-text-soft)' }}
            strokeWidth={isActive ? 2.4 : 1.8}
          />
        </motion.span>
        <span
          className="relative z-10 transition-colors"
          style={{ color: isActive ? 'var(--vh-text)' : 'var(--vh-text-soft)' }}
        >
          {tab.label}
        </span>
      </motion.button>
    );
  };

  if (isBento) {
    // 03 Bento: Floating detached pill dock
    return (
      <nav className="fixed bottom-4 inset-x-4 z-40 safe-pb pointer-events-none flex justify-center">
        <div
          className="pointer-events-auto w-full max-w-sm rounded-full bg-white/95 backdrop-blur-xl border border-[#D5DCE2] shadow-[0_16px_38px_-12px_rgba(30,39,48,0.22)] px-2 h-16 flex items-center justify-between"
        >
          <div className="flex flex-1">{LEFT_TABS.map(renderTab)}</div>
          <motion.button
            whileTap={{ scale: 0.92 }}
            transition={springSnappy}
            onClick={handleAdd}
            aria-label="Добавить поездку"
            className="w-12 h-12 mx-1 rounded-full bg-[#3B627A] text-white shadow-md flex items-center justify-center shrink-0"
          >
            <Plus className="w-6 h-6" strokeWidth={2.5} />
          </motion.button>
          <div className="flex flex-1">{RIGHT_TABS.map(renderTab)}</div>
        </div>
      </nav>
    );
  }

  // 01 Poster (sharp architectural bar) & 02 Cockpit (industrial full-width deck)
  return (
    <nav
      className="fixed bottom-0 inset-x-0 z-40 safe-pb backdrop-blur-xl transition-colors duration-300"
      style={{
        backgroundColor: 'var(--vh-nav-bg)',
        borderTop: isPoster ? '1.5px solid #1B1917' : '1.5px solid #2C2C34',
      }}
    >
      <div className="max-w-md mx-auto px-2 h-16 flex items-center justify-between relative">
        <div className="flex flex-1">{LEFT_TABS.map(renderTab)}</div>

        <div className="w-16 flex items-center justify-center -mt-6">
          <motion.button
            whileTap={{ scale: 0.92 }}
            transition={springSnappy}
            onClick={handleAdd}
            aria-label="Добавить поездку"
            className={`w-13 h-13 flex items-center justify-center transition-colors ${
              isCockpit ? 'rounded-md border-2 border-[#0B0B0D]' : 'rounded-none border-2 border-[#1B1917]'
            }`}
            style={{
              backgroundColor: 'var(--vh-accent)',
              color: 'var(--vh-accent-fg)',
              boxShadow: 'var(--vh-shadow-fab)',
            }}
          >
            <Plus className="w-6 h-6" strokeWidth={2.8} />
          </motion.button>
        </div>

        <div className="flex flex-1">{RIGHT_TABS.map(renderTab)}</div>
      </div>
    </nav>
  );
}
