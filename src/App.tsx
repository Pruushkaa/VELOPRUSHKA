import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AnimatePresence, motion } from 'framer-motion';
import { AddRideModal } from './components/AddRideModal';
import { BottomNav } from './components/BottomNav';
import { GarageTab } from './components/GarageTab';
import { Header } from './components/Header';
import { LiveRideHUD } from './components/LiveRideHUD';
import { MapTab } from './components/MapTab';
import { OnboardingModal } from './components/OnboardingModal';
import { RideTab } from './components/RideTab';
import { SettingsModal } from './components/SettingsModal';
import { ToolsTab } from './components/ToolsTab';
import { IS_PUBLIC_EDITION } from './config/edition';
import { db, seedDatabaseIfNeeded } from './db';
import { THEMES } from './themes';
import type { ComponentItem, DesignTheme, DiagnosticRecord, TabId } from './types';

export default function App() {
  const [ready, setReady] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>('ride');
  const [addRideOpen, setAddRideOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [liveHudOpen, setLiveHudOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    seedDatabaseIfNeeded().then(() => setReady(true));
  }, []);

  const settings = useLiveQuery(() => db.settings.get('default'), []);
  const activeTheme: DesignTheme = settings?.theme ?? 'alpine';

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', activeTheme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEMES[activeTheme].metaColor);
  }, [activeTheme]);

  const handleChangeTheme = async (theme: DesignTheme) => {
    await db.settings.update('default', { theme });
  };

  const bikesQuery = useLiveQuery(() => db.bikes.toArray(), []);
  const bikes = bikesQuery ?? [];
  const activeBike = bikes.find((b) => b.id === settings?.activeBikeId) ?? bikes[0];
  const needsOnboarding = IS_PUBLIC_EDITION && bikesQuery !== undefined && bikesQuery.length === 0;

  const components =
    useLiveQuery<ComponentItem[]>(
      async () =>
        activeBike?.id
          ? db.components.where('bikeId').equals(activeBike.id).toArray()
          : [],
      [activeBike?.id]
    ) ?? [];

  const rides =
    useLiveQuery(
      async () => {
        if (!activeBike?.id) return [];
        const list = await db.rides.where('bikeId').equals(activeBike.id).toArray();
        return list.sort((a, b) => b.date.localeCompare(a.date));
      },
      [activeBike?.id]
    ) ?? [];

  const serviceLogs =
    useLiveQuery(
      async () => {
        if (!activeBike?.id) return [];
        const list = await db.serviceLogs.where('bikeId').equals(activeBike.id).toArray();
        return list.sort((a, b) => b.date.localeCompare(a.date));
      },
      [activeBike?.id]
    ) ?? [];

  const checklist =
    useLiveQuery(() => db.checklist.orderBy('sortOrder').toArray(), []) ?? [];

  const diagnostics =
    useLiveQuery<DiagnosticRecord[]>(
      async () => {
        if (!activeBike?.id) return [];
        const list = await db.diagnostics.where('bikeId').equals(activeBike.id).toArray();
        return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      },
      [activeBike?.id]
    ) ?? [];

  const chainLube = components.find((c) => c.isChainLube);

  if (!ready) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center gap-3"
        style={{ backgroundColor: 'var(--vh-bg)' }}
      >
        <div className="w-12 h-12 rounded-full vh-card flex items-center justify-center animate-pulse">
          <span className="font-display text-2xl font-semibold" style={{ color: 'var(--vh-accent)' }}>
            V
          </span>
        </div>
        <p className="text-xs font-medium" style={{ color: 'var(--vh-text-muted)' }}>
          Загрузка VELOPRUSHKA...
        </p>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen flex flex-col transition-colors duration-300"
      style={{ backgroundColor: 'var(--vh-bg)', color: 'var(--vh-text)' }}
    >
      <Header
        activeBike={activeBike}
        theme={activeTheme}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="flex-1 w-full max-w-md mx-auto px-4 pt-4 pb-28 space-y-4">
        <AnimatePresence mode="wait">
          <motion.div
            key={`${activeTab}-${activeTheme}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
          >
            {activeTab === 'ride' && (
              <RideTab
                settings={settings}
                checklist={checklist}
                theme={activeTheme}
                chainLube={chainLube}
                lastRide={rides[0]}
                onStartLiveRide={() => setLiveHudOpen(true)}
              />
            )}
            {activeTab === 'garage' && (
              <GarageTab
                bikes={bikes}
                bike={activeBike}
                components={components}
                rides={rides}
                serviceLogs={serviceLogs}
                diagnostics={diagnostics}
                theme={activeTheme}
                onSelectBike={async (bikeId) => {
                  await db.settings.update('default', { activeBikeId: bikeId });
                }}
              />
            )}
            {activeTab === 'map' && (
              <MapTab
                theme={activeTheme}
                bike={activeBike}
                location={settings?.location}
                onOpenLiveHUD={() => setLiveHudOpen(true)}
              />
            )}
            {activeTab === 'tools' && <ToolsTab />}
          </motion.div>
        </AnimatePresence>
      </main>

      <BottomNav
        activeTab={activeTab}
        theme={activeTheme}
        onSelectTab={setActiveTab}
        onAddRide={() => setAddRideOpen(true)}
      />

      <AddRideModal
        open={addRideOpen}
        onClose={() => setAddRideOpen(false)}
        bike={activeBike}
        chainLube={chainLube}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        theme={activeTheme}
        onChangeTheme={handleChangeTheme}
        onOpenGuide={() => {
          setSettingsOpen(false);
          setGuideOpen(true);
        }}
      />

      <OnboardingModal
        open={needsOnboarding || guideOpen}
        canClose={!needsOnboarding}
        onClose={() => setGuideOpen(false)}
        onComplete={() => setGuideOpen(false)}
      />

      <LiveRideHUD
        open={liveHudOpen}
        onClose={() => setLiveHudOpen(false)}
        bike={activeBike}
        theme={activeTheme}
      />
    </div>
  );
}
