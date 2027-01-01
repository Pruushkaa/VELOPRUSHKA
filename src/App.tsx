import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AnimatePresence, motion } from 'framer-motion';
import { BottomNav } from './components/BottomNav';
import { Header } from './components/Header';
import { NetworkStatusBanner } from './components/NetworkStatusBanner';
import { RideTab } from './components/RideTab';
import { TabShimmerSkeleton } from './components/ui/ShimmerSkeleton';
import { db, seedDatabaseIfNeeded } from './db';
import { hapticMedium, springSmooth } from './lib/motion';

// Lazy-load heavy tabs and modals so the home screen ("Выезд") renders immediately
const GarageTab = lazy(() =>
  import('./components/GarageTab').then((m) => ({ default: m.GarageTab }))
);
const MapTab = lazy(() =>
  import('./components/MapTab').then((m) => ({ default: m.MapTab }))
);
const ToolsTab = lazy(() =>
  import('./components/ToolsTab').then((m) => ({ default: m.ToolsTab }))
);
const SocialHub = lazy(() =>
  import('./components/social/SocialHub').then((m) => ({ default: m.SocialHub }))
);
const LiveRideHUD = lazy(() =>
  import('./components/LiveRideHUD').then((m) => ({ default: m.LiveRideHUD }))
);
const AddRideModal = lazy(() =>
  import('./components/AddRideModal').then((m) => ({ default: m.AddRideModal }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const AccountModal = lazy(() =>
  import('./components/AccountModal').then((m) => ({ default: m.AccountModal }))
);
const OnboardingModal = lazy(() =>
  import('./components/OnboardingModal').then((m) => ({ default: m.OnboardingModal }))
);
const UpdateModal = lazy(() =>
  import('./components/UpdateModal').then((m) => ({ default: m.UpdateModal }))
);

const TAB_ORDER: Record<TabId, number> = {
  ride: 0,
  garage: 1,
  map: 2,
  tools: 3,
  social: 4,
};
import { fetchCurrentUser, loadAuthSession, pushSyncData } from './services/auth';
import { getCurrentLocationSafe } from './services/location';
import { startNetworkMonitor } from './services/networkMonitor';
import {
  clearPendingRides,
  getPendingMessages,
  getPendingPosts,
  getPendingRides,
  removePendingMessage,
  removePendingPost,
} from './services/offlineQueue';
import { realtimeClient } from './services/realtime';
import {
  createPost,
  detectInviteCodeFromLocation,
  fetchLiveFriends,
  pushLiveLocation,
  sendChatMessage,
  stopLiveLocation,
} from './services/social';
import {
  checkForAppUpdate,
  clearSkippedVersion,
  getCurrentAppVersion,
  isVersionSkippedToday,
  skipVersionForToday,
  type AppUpdateInfo,
} from './services/updater';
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
  const [appVersion, setAppVersion] = useState('1.6.2');
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<AppUpdateInfo | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updateToast, setUpdateToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showUpdateToast = useCallback((type: 'ok' | 'err', text: string) => {
    setUpdateToast({ type, text });
  }, []);

  useEffect(() => {
    if (!updateToast) return;
    const timer = window.setTimeout(() => setUpdateToast(null), 4000);
    return () => clearTimeout(timer);
  }, [updateToast]);

  const handleCheckUpdatesManual = useCallback(async () => {
    if (checkingUpdates) return;
    setCheckingUpdates(true);
    try {
      const result = await checkForAppUpdate();
      setAppVersion(result.currentVersion);
      if (result.status === 'update_available') {
        clearSkippedVersion();
        setAvailableUpdate(result.update);
        setSettingsOpen(false);
        setUpdateModalOpen(true);
      } else if (result.status === 'up_to_date') {
        showUpdateToast('ok', `У вас установлена последняя версия (v${result.currentVersion}).`);
      } else if (result.status === 'no_apk') {
        showUpdateToast('err', `Найдена версия v${result.latestVersion}, но APK-файл ещё не прикреплён.`);
      } else {
        showUpdateToast('err', result.message);
      }
    } finally {
      setCheckingUpdates(false);
    }
  }, [checkingUpdates, showUpdateToast]);

  useEffect(() => {
    let cancelled = false;
    getCurrentAppVersion().then((v) => {
      if (!cancelled) setAppVersion(v);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Silent automatic update check on startup
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      checkForAppUpdate()
        .then((result) => {
          if (cancelled) return;
          setAppVersion(result.currentVersion);
          if (
            result.status === 'update_available' &&
            !isVersionSkippedToday(result.update.version)
          ) {
            setAvailableUpdate(result.update);
            setUpdateModalOpen(true);
          }
        })
        .catch(() => {
          // Silently ignore errors on background startup check
        });
    }, 1500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [ready]);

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
    let cancelled = false;

    const pushCurrent = () => {
      getCurrentLocationSafe(true, { maximumAge: 5000, timeout: 10000 })
        .then((p) => {
          if (cancelled) return;
          const speedKmh = p.speed && p.speed > 0 ? p.speed * 3.6 : 0;
          sendLivePosition({
            lat: p.latitude,
            lon: p.longitude,
            speedKmh,
          });
        })
        .catch(() => {});
    };

    pushCurrent();
    const timer = window.setInterval(pushCurrent, 7000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [authSession, isSharingLocation, liveHudOpen, sendLivePosition]);

  // Flush offline-queued rides, posts, and messages when online or after VPN switch
  const syncPendingRides = useCallback(async (sessionToUse: AuthSession) => {
    let activeSession = sessionToUse;
    if (getPendingRides().length > 0) {
      try {
        activeSession = await pushSyncData(activeSession);
        clearPendingRides();
        setAuthSession(activeSession);
      } catch {
        // keep queued for next online event
      }
    }

    const pendingPosts = getPendingPosts();
    for (const draft of pendingPosts) {
      try {
        const res = await createPost(activeSession, {
          text: draft.text,
          photos: draft.photos,
          rideCard: draft.rideCard ?? undefined,
        });
        activeSession = res.session;
        removePendingPost(draft.id);
        setAuthSession(activeSession);
      } catch {
        break;
      }
    }

    const pendingMessages = getPendingMessages();
    for (const msg of pendingMessages) {
      try {
        const res = await sendChatMessage(activeSession, msg.conversationId, { text: msg.text });
        activeSession = res.session;
        removePendingMessage(msg.id);
        setAuthSession(activeSession);
      } catch {
        break;
      }
    }
  }, []);

  useEffect(() => {
    const monitor = startNetworkMonitor(() => {
      if (authSession) {
        void syncPendingRides(authSession);
      }
    });
    if (authSession) {
      void syncPendingRides(authSession);
    }
    return () => {
      monitor.stop();
    };
  }, [authSession, syncPendingRides]);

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
  const localTotalKm = bikes.reduce((sum, b) => sum + (b.totalKm || 0), 0);
  const needsOnboarding = bikesQuery !== undefined && bikesQuery.length === 0;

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
        appVersion={appVersion}
        checkingUpdates={checkingUpdates}
        hasUpdate={Boolean(availableUpdate)}
        latestVersion={availableUpdate?.version ?? null}
        socialActive={activeTab === 'social'}
        onOpenAccount={() => setActiveTab((prev) => (prev === 'social' ? 'ride' : 'social'))}
        onOpenSettings={() => setSettingsOpen(true)}
        onCheckUpdates={() => {
          if (availableUpdate) {
            setUpdateModalOpen(true);
          } else {
            void handleCheckUpdatesManual();
          }
        }}
      />

      <main className="flex-1 w-full max-w-md mx-auto px-4 pt-4 pb-28 space-y-4">
        <AnimatePresence mode="wait">
          <motion.div
            key={`${activeTab}-${activeTheme}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={springSmooth}
            data-tab-index={TAB_ORDER[activeTab]}
            style={{ willChange: 'transform, opacity' }}
          >
            {activeTab === 'ride' && (
              <RideTab
                settings={settings}
                checklist={checklist}
                theme={activeTheme}
                chainLube={chainLube}
                lastRide={rides[0]}
                isRecordingRide={liveHudOpen}
                onStartLiveRide={() => {
                  hapticMedium();
                  setLiveHudOpen(true);
                }}
              />
            )}
            {activeTab === 'garage' && (
              <Suspense fallback={<TabShimmerSkeleton />}>
                <GarageTab
                  bikes={bikes}
                  bike={activeBike}
                  components={components}
                  rides={rides}
                  serviceLogs={serviceLogs}
                  diagnostics={diagnostics}
                  theme={activeTheme}
                  privacyTrimMeters={settings?.privacyTrimMeters ?? 0}
                  onSelectBike={async (bikeId) => {
                    await db.settings.update('default', { activeBikeId: bikeId });
                  }}
                />
              </Suspense>
            )}
            {activeTab === 'map' && (
              <Suspense fallback={<TabShimmerSkeleton />}>
                <MapTab
                  theme={activeTheme}
                  bike={activeBike}
                  location={settings?.location}
                  onOpenLiveHUD={() => {
                    hapticMedium();
                    setLiveHudOpen(true);
                  }}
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
              </Suspense>
            )}
            {activeTab === 'tools' && (
              <Suspense fallback={<TabShimmerSkeleton />}>
                <ToolsTab />
              </Suspense>
            )}
            {activeTab === 'social' && (
              <Suspense fallback={<TabShimmerSkeleton />}>
                <SocialHub
                  session={authSession}
                  onSessionChange={setAuthSession}
                  onOpenAccount={() => setAccountOpen(true)}
                  localTotalKm={localTotalKm}
                  isRecordingRide={liveHudOpen}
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
              </Suspense>
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      <NetworkStatusBanner
        onRetry={() => {
          realtimeClient.forceReconnect();
          if (authSession) {
            void syncPendingRides(authSession);
          }
        }}
      />

      <BottomNav
        activeTab={activeTab}
        theme={activeTheme}
        onSelectTab={setActiveTab}
        onAddRide={() => setAddRideOpen(true)}
      />

      {addRideOpen && (
        <Suspense fallback={null}>
          <AddRideModal
            open={addRideOpen}
            onClose={() => setAddRideOpen(false)}
            bike={activeBike}
            chainLube={chainLube}
          />
        </Suspense>
      )}

      {settingsOpen && (
        <Suspense fallback={null}>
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
            appVersion={appVersion}
            checkingUpdates={checkingUpdates}
            onCheckUpdates={handleCheckUpdatesManual}
          />
        </Suspense>
      )}

      {updateModalOpen && availableUpdate && (
        <Suspense fallback={null}>
          <UpdateModal
            open={updateModalOpen}
            currentVersion={appVersion}
            update={availableUpdate}
            onDismissForToday={(v) => skipVersionForToday(v)}
            onClose={() => setUpdateModalOpen(false)}
          />
        </Suspense>
      )}

      <AnimatePresence>
        {updateToast && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={springSmooth}
            className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[80] w-[calc(100%-2rem)] max-w-sm rounded-2xl px-4 py-3 text-xs font-medium shadow-xl border"
            style={{
              backgroundColor: 'var(--vh-surface)',
              borderColor: updateToast.type === 'ok' ? 'var(--vh-ok)' : 'var(--vh-danger)',
              color: updateToast.type === 'ok' ? 'var(--vh-ok)' : 'var(--vh-danger)',
            }}
            role="status"
          >
            {updateToast.text}
          </motion.div>
        )}
      </AnimatePresence>

      {accountOpen && (
        <Suspense fallback={null}>
          <AccountModal
            open={accountOpen}
            onClose={() => setAccountOpen(false)}
            session={authSession}
            onSessionChange={setAuthSession}
            initialResetToken={resetToken}
          />
        </Suspense>
      )}

      {(needsOnboarding || guideOpen) && (
        <Suspense fallback={null}>
          <OnboardingModal
            open={needsOnboarding || guideOpen}
            canClose={!needsOnboarding}
            onClose={() => setGuideOpen(false)}
            onComplete={() => setGuideOpen(false)}
          />
        </Suspense>
      )}

      {liveHudOpen && (
        <Suspense fallback={null}>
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
            splitNotifyKm={settings?.splitNotifyKm ?? 5}
            privacyTrimMeters={settings?.privacyTrimMeters ?? 0}
            defaultAutoPause={settings?.autoPauseEnabled ?? true}
            defaultKeepAwake={settings?.keepAwakeEnabled ?? true}
            onRideSaved={() => {
              if (authSession) {
                void syncPendingRides(authSession);
              }
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
