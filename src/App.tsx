import { useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AnimatePresence, motion } from 'framer-motion';
import { AccountModal } from './components/AccountModal';
import { AddRideModal } from './components/AddRideModal';
import { BottomNav } from './components/BottomNav';
import { GarageTab } from './components/GarageTab';
import { Header } from './components/Header';
import { LiveRideHUD } from './components/LiveRideHUD';
import { MapTab } from './components/MapTab';
import { OnboardingModal } from './components/OnboardingModal';
import { RideTab } from './components/RideTab';
import { SettingsModal } from './components/SettingsModal';
import { SocialHub } from './components/social/SocialHub';
import { ToolsTab } from './components/ToolsTab';
import { IS_PUBLIC_EDITION } from './config/edition';
import { db, seedDatabaseIfNeeded } from './db';
import { fetchCurrentUser, loadAuthSession } from './services/auth';
import { realtimeClient } from './services/realtime';
import {
  detectInviteCodeFromLocation,
  fetchLiveFriends,
  pushLiveLocation,
  stopLiveLocation,
} from './services/social';
import { THEMES } from './themes';
import type {
  AuthSession,
  ComponentItem,
  DesignTheme,
  DiagnosticRecord,
  LiveFriend,
  TabId,
} from './types';

export default function App() {
  const [ready, setReady] = useState(false);
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(() =>
    detectInviteCodeFromLocation()
  );
  const [activeTab, setActiveTab] = useState<TabId>(() =>
    detectInviteCodeFromLocation() ? 'social' : 'ride'
  );
  const [addRideOpen, setAddRideOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(() =>
    new URLSearchParams(window.location.search).has('reset_token')
  );
  const [resetToken] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get('reset_token')
  );
  const [liveHudOpen, setLiveHudOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [authSession, setAuthSession] = useState<AuthSession | null>(() => loadAuthSession());
  const [liveFriends, setLiveFriends] = useState<LiveFriend[]>([]);
  const [isSharingLocation, setIsSharingLocation] = useState(false);
  const [focusFriendId, setFocusFriendId] = useState<string | null>(null);
  const [pendingChatPartnerId, setPendingChatPartnerId] = useState<string | null>(null);

  // Connect WebSocket & load active live friends whenever auth session is active
  useEffect(() => {
    if (!authSession) {
      realtimeClient.disconnect();
      setLiveFriends([]);
      setIsSharingLocation(false);
      return;
    }
    realtimeClient.connect(authSession);
    fetchLiveFriends(authSession)
      .then((res) => setLiveFriends(res.friends))
      .catch(() => {});

    const unsub = realtimeClient.subscribe((ev) => {
      if (ev.type === 'live:update') {
        setLiveFriends((prev) => {
          const rest = prev.filter((f) => f.userId !== ev.friend.userId);
          return [ev.friend, ...rest];
        });
      } else if (ev.type === 'live:stop') {
        setLiveFriends((prev) => prev.filter((f) => f.userId !== ev.userId));
      }
    });
    return unsub;
  }, [authSession?.user.id, authSession?.accessToken]);

  const sendLivePosition = useCallback(
    (pos: { lat: number; lon: number; speedKmh: number }) => {
      if (!authSession) return;
      const sentViaWs = realtimeClient.send({ type: 'live:update', ...pos });
      if (!sentViaWs) {
        void pushLiveLocation(authSession, pos).catch(() => {});
      }
    },
    [authSession]
  );

  const stopSharingLocation = useCallback(() => {
    setIsSharingLocation(false);
    if (!authSession) return;
    const sentViaWs = realtimeClient.send({ type: 'live:stop' });
    if (!sentViaWs) {
      void stopLiveLocation(authSession).catch(() => {});
    }
  }, [authSession]);

  const toggleShareLocation = useCallback(() => {
    if (isSharingLocation) {
      stopSharingLocation();
    } else {
      setIsSharingLocation(true);
    }
  }, [isSharingLocation, stopSharingLocation]);

  // Background GPS broadcast when sharing is enabled outside LiveRideHUD (e.g. from Map tab)
  useEffect(() => {
    if (!authSession || !isSharingLocation || liveHudOpen) return;
    if (!navigator.geolocation) return;

    const pushCurrent = () => {
      navigator.geolocation.getCurrentPosition(
        (p) => {
          const speedKmh = p.coords.speed && p.coords.speed > 0 ? p.coords.speed * 3.6 : 0;
          sendLivePosition({
            lat: p.coords.latitude,
            lon: p.coords.longitude,
            speedKmh,
          });
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
      );
    };

    pushCurrent();
    const timer = window.setInterval(pushCurrent, 7000);
    return () => clearInterval(timer);
  }, [authSession, isSharingLocation, liveHudOpen, sendLivePosition]);

  useEffect(() => {
    seedDatabaseIfNeeded().then(() => setReady(true));
  }, []);

  useEffect(() => {
    const initial = loadAuthSession();
    if (!initial) return;
    fetchCurrentUser(initial)
      .then((updated) => setAuthSession(updated))
      .catch(() => {
        // Keep cached session while offline
      });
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
        session={authSession}
        socialActive={activeTab === 'social'}
        onOpenAccount={() => setActiveTab((prev) => (prev === 'social' ? 'ride' : 'social'))}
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
                isSignedIn={Boolean(authSession)}
                serverUrl={authSession?.serverUrl}
                liveFriends={liveFriends}
                isSharingLocation={isSharingLocation}
                onToggleShareLocation={toggleShareLocation}
                focusFriendId={focusFriendId}
                onFocusHandled={() => setFocusFriendId(null)}
                onMessageFriend={(userId) => {
                  setPendingChatPartnerId(userId);
                  setActiveTab('social');
                }}
              />
            )}
            {activeTab === 'tools' && <ToolsTab />}
            {activeTab === 'social' && (
              <SocialHub
                session={authSession}
                onSessionChange={setAuthSession}
                onOpenAccount={() => setAccountOpen(true)}
                pendingInviteCode={pendingInviteCode}
                onClearPendingInvite={() => {
                  setPendingInviteCode(null);
                  if (
                    window.location.pathname.startsWith('/invite/') ||
                    window.location.search.includes('invite=')
                  ) {
                    window.history.replaceState({}, '', '/');
                  }
                }}
                pendingChatPartnerId={pendingChatPartnerId}
                onClearPendingChatPartner={() => setPendingChatPartnerId(null)}
                onOpenLiveOnMap={(userId) => {
                  setFocusFriendId(userId);
                  setActiveTab('map');
                }}
              />
            )}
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
        session={authSession}
        onOpenAccount={() => {
          setSettingsOpen(false);
          setAccountOpen(true);
        }}
        onOpenGuide={() => {
          setSettingsOpen(false);
          setGuideOpen(true);
        }}
      />

      <AccountModal
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        session={authSession}
        onSessionChange={setAuthSession}
        initialResetToken={resetToken}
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
        isSignedIn={Boolean(authSession)}
        isSharingLocation={isSharingLocation}
        onToggleShareLocation={toggleShareLocation}
        onLivePosition={sendLivePosition}
        onStopShareLocation={stopSharingLocation}
      />
    </div>
  );
}
