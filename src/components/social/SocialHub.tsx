import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  MessageSquare,
  Newspaper,
  RefreshCw,
  User,
  UserPlus,
  Users,
} from 'lucide-react';
import { hapticLight, springSmooth, springSnappy, staggerContainer, staggerItem, tapScale } from '../../lib/motion';
import { FeedShimmerSkeleton } from '../ui/ShimmerSkeleton';
import { getSavedServerUrl } from '../../services/auth';
import { getTransportStatus, realtimeClient, syncQueue } from '../../network';
import {
  acceptFriendRequest,
  addPostComment,
  createPost,
  declineFriendRequest,
  deletePost,
  deletePostComment,
  fetchConversations,
  fetchFeed,
  fetchFriendsManage,
  fetchMyProfile,
  fetchUserProfile,
  openConversation,
  regenerateInviteCode,
  removeFriend,
  resolveInviteCode,
  sendFriendRequest,
  togglePostLike,
  updateMyProfile,
  updatePost,
  uploadAvatar,
} from '../../services/social';
import type {
  AuthSession,
  ChatConversation,
  PostRideCard,
  SocialPost,
  SocialProfile,
} from '../../types';
import { Avatar } from './Avatar';
import { ChatsPanel } from './ChatsPanel';
import { ChatWindow } from './ChatWindow';
import { FriendsPanel } from './FriendsPanel';
import { PhotoLightbox } from './PhotoLightbox';
import { PostCard } from './PostCard';
import { PostComposer } from './PostComposer';
import { ProfileView } from './ProfileView';
import { QrCodeModal } from './QrCodeModal';
import { QrScannerModal } from './QrScannerModal';

interface SocialHubProps {
  session: AuthSession | null;
  onSessionChange: (session: AuthSession | null) => void;
  onOpenAccount: () => void;
  localTotalKm?: number;
  isRecordingRide?: boolean;
  pendingInviteCode?: string | null;
  onClearPendingInvite?: () => void;
  pendingChatPartnerId?: string | null;
  onClearPendingChatPartner?: () => void;
  onOpenLiveOnMap?: (userId: string) => void;
}

type HubTab = 'feed' | 'friends' | 'chats' | 'profile';

export function SocialHub({
  session,
  onSessionChange,
  onOpenAccount,
  localTotalKm = 0,
  isRecordingRide = false,
  pendingInviteCode,
  onClearPendingInvite,
  pendingChatPartnerId,
  onClearPendingChatPartner,
  onOpenLiveOnMap,
}: SocialHubProps) {
  const [hubTab, setHubTab] = useState<HubTab>(
    pendingChatPartnerId ? 'chats' : 'profile'
  );
  const [visibleFeedCount, setVisibleFeedCount] = useState(12);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [myProfile, setMyProfile] = useState<SocialProfile | null>(null);
  const [myPosts, setMyPosts] = useState<SocialPost[]>([]);
  const [feedPosts, setFeedPosts] = useState<SocialPost[]>([]);

  const [viewingUserId, setViewingUserId] = useState<string | null>(null);
  const [viewedProfile, setViewedProfile] = useState<SocialProfile | null>(null);
  const [viewedPosts, setViewedPosts] = useState<SocialPost[]>([]);

  const [friends, setFriends] = useState<SocialProfile[]>([]);
  const [incoming, setIncoming] = useState<SocialProfile[]>([]);
  const [outgoing, setOutgoing] = useState<SocialProfile[]>([]);

  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeConversation, setActiveConversation] = useState<ChatConversation | null>(null);

  const [qrOpen, setQrOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{ photos: string[]; index: number } | null>(null);

  const [guestInviteProfile, setGuestInviteProfile] = useState<SocialProfile | null>(null);

  const showNotice = useCallback((text: string, type: 'ok' | 'err' = 'ok') => {
    setNotice({ type, text });
    setTimeout(() => {
      setNotice((cur) => (cur?.text === text ? null : cur));
    }, 3200);
  }, []);

  const loadAll = useCallback(async (forceRefresh = false) => {
    if (!session) return;
    setLoading(true);
    setLoadError(null);
    try {
      const [meRes, feedRes, friendsRes, chatsRes] = await Promise.all([
        fetchMyProfile(session, { forceRefresh }),
        fetchFeed(session, { forceRefresh }),
        fetchFriendsManage(session, { forceRefresh }),
        fetchConversations(session, { forceRefresh }),
      ]);
      setMyProfile(meRes.profile);
      setMyPosts(meRes.posts);
      setFeedPosts(feedRes.posts);
      setFriends(friendsRes.friends);
      setIncoming(friendsRes.incoming);
      setOutgoing(friendsRes.outgoing);
      setConversations(chatsRes.conversations);
      if (chatsRes.session.accessToken !== session.accessToken) {
        onSessionChange(chatsRes.session);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось загрузить данные.';
      setLoadError(msg);
      showNotice(msg, 'err');
    } finally {
      setLoading(false);
    }
  }, [session, onSessionChange, showNotice]);

  useEffect(() => {
    if (session && !isRecordingRide) {
      void loadAll(false);
    }
  }, [session?.user.id, isRecordingRide]);

  // Reconcile optimistic IndexedDB mutations (posts, profile, chats) when background syncQueue finishes
  useEffect(() => {
    if (!session) return;
    return syncQueue.subscribeEvents((ev) => {
      if (ev.type === 'post:synced') {
        const replaceOptimistic = (list: SocialPost[]) => {
          const withoutDup = list.filter(
            (p) => p.id !== ev.post.id || p.id === ev.clientId
          );
          const found = withoutDup.some(
            (p) => p.id === ev.clientId || p.clientId === ev.clientId
          );
          if (found) {
            return withoutDup.map((p) =>
              p.id === ev.clientId || p.clientId === ev.clientId ? ev.post : p
            );
          }
          return [ev.post, ...withoutDup];
        };
        setMyPosts(replaceOptimistic);
        setFeedPosts(replaceOptimistic);
      } else if (ev.type === 'profile:synced') {
        setMyProfile(ev.profile);
        if (ev.session.accessToken !== session.accessToken) {
          onSessionChange(ev.session);
        }
      } else if (ev.type === 'chat:synced') {
        setConversations((prev) => {
          const found = prev.find((c) => c.id === ev.conversationId);
          if (!found) return prev;
          const updated: ChatConversation = {
            ...found,
            lastMessage: ev.message,
            updatedAt: ev.message.createdAt,
          };
          return [updated, ...prev.filter((c) => c.id !== ev.conversationId)];
        });
      } else if (ev.type === 'task:failed') {
        showNotice(ev.error, 'err');
      }
    });
  }, [session, onSessionChange, showNotice]);

  // Handle /invite/:code when arriving from link
  useEffect(() => {
    if (!pendingInviteCode) return;
    const serverUrl = session?.serverUrl || getSavedServerUrl();
    resolveInviteCode(serverUrl, pendingInviteCode, session)
      .then((profile) => {
        if (!session) {
          setGuestInviteProfile(profile);
        } else if (profile.id === session.user.id) {
          setViewingUserId(null);
          setHubTab('profile');
          onClearPendingInvite?.();
        } else {
          setViewingUserId(profile.id);
          setViewedProfile(profile);
          setHubTab('profile');
          fetchUserProfile(session, profile.id)
            .then((res) => {
              setViewedProfile(res.profile);
              setViewedPosts(res.posts);
            })
            .catch(() => {});
          onClearPendingInvite?.();
        }
      })
      .catch((err) => {
        showNotice(err instanceof Error ? err.message : 'Ссылка-приглашение недействительна.', 'err');
        onClearPendingInvite?.();
      });
  }, [pendingInviteCode, session, onClearPendingInvite, showNotice]);

  const handleStartChat = useCallback(
    async (partnerId: string) => {
      if (!session) return;
      try {
        const res = await openConversation(session, partnerId);
        if (res.session.accessToken !== session.accessToken) onSessionChange(res.session);
        setConversations((prev) => {
          const exists = prev.some((c) => c.id === res.conversation.id);
          return exists ? prev : [res.conversation, ...prev];
        });
        setActiveConversation(res.conversation);
        setHubTab('chats');
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Не удалось открыть диалог.', 'err');
      }
    },
    [session, onSessionChange, showNotice]
  );

  // Open chat directly when navigated from Map marker popup
  useEffect(() => {
    if (!pendingChatPartnerId || !session) return;
    void handleStartChat(pendingChatPartnerId);
    onClearPendingChatPartner?.();
  }, [pendingChatPartnerId, session, handleStartChat, onClearPendingChatPartner]);

  // Realtime WS updates for presence, live status badges & chat previews
  useEffect(() => {
    if (!session) return;
    const unsub = realtimeClient.subscribe((ev) => {
      if (ev.type === 'presence') {
        setFriends((prev) =>
          prev.map((f) =>
            f.id === ev.userId ? { ...f, isOnline: ev.isOnline, lastSeenAt: ev.lastSeenAt } : f
          )
        );
        setViewedProfile((prev) =>
          prev && prev.id === ev.userId
            ? { ...prev, isOnline: ev.isOnline, lastSeenAt: ev.lastSeenAt }
            : prev
        );
        setConversations((prev) =>
          prev.map((c) =>
            c.partner.id === ev.userId
              ? { ...c, partner: { ...c.partner, isOnline: ev.isOnline, lastSeenAt: ev.lastSeenAt } }
              : c
          )
        );
        setActiveConversation((prev) =>
          prev && prev.partner.id === ev.userId
            ? { ...prev, partner: { ...prev.partner, isOnline: ev.isOnline, lastSeenAt: ev.lastSeenAt } }
            : prev
        );
      } else if (ev.type === 'live:update') {
        setFriends((prev) =>
          prev.map((f) => (f.id === ev.friend.userId ? { ...f, isLive: true } : f))
        );
        setViewedProfile((prev) =>
          prev && prev.id === ev.friend.userId ? { ...prev, isLive: true } : prev
        );
      } else if (ev.type === 'live:stop') {
        setFriends((prev) =>
          prev.map((f) => (f.id === ev.userId ? { ...f, isLive: false } : f))
        );
        setViewedProfile((prev) =>
          prev && prev.id === ev.userId ? { ...prev, isLive: false } : prev
        );
      } else if (ev.type === 'chat:message') {
        const isViewingConv = activeConversation?.id === ev.conversationId && hubTab === 'chats';
        setConversations((prev) => {
          const exists = prev.find((c) => c.id === ev.conversationId);
          if (!exists) {
            void fetchConversations(session)
              .then((r) => setConversations(r.conversations))
              .catch(() => {});
            return prev;
          }
          const updated: ChatConversation = {
            ...exists,
            lastMessage: ev.message,
            updatedAt: ev.message.createdAt,
            unreadCount:
              ev.message.senderId !== session.user.id && !isViewingConv
                ? exists.unreadCount + 1
                : exists.unreadCount,
          };
          return [updated, ...prev.filter((c) => c.id !== ev.conversationId)];
        });
      }
    });
    return unsub;
  }, [session, activeConversation?.id, hubTab]);

  const totalUnread = conversations.reduce((sum, c) => sum + c.unreadCount, 0);

  const handleOpenProfile = useCallback(
    async (userId: string) => {
      if (!session) return;
      if (userId === session.user.id) {
        setViewingUserId(null);
        setViewedProfile(null);
        setViewedPosts([]);
        setHubTab('profile');
        return;
      }
      setViewingUserId(userId);
      setHubTab('profile');
      setLoading(true);
      try {
        const res = await fetchUserProfile(session, userId);
        setViewedProfile(res.profile);
        setViewedPosts(res.posts);
        if (res.session.accessToken !== session.accessToken) onSessionChange(res.session);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Не удалось открыть профиль.', 'err');
      } finally {
        setLoading(false);
      }
    },
    [session, onSessionChange, showNotice]
  );

  const patchPostInLists = (updated: SocialPost) => {
    setMyPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    setFeedPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    setViewedPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  };

  const handleCreatePost = async (payload: {
    text: string;
    newPhotos: string[];
    keepPhotos: string[];
    rideCard: PostRideCard | null;
  }) => {
    if (!session) return;
    const author = {
      id: session.user.id,
      displayName: myProfile?.displayName || session.user.displayName,
      nickname: myProfile?.nickname ?? session.user.nickname ?? null,
      avatarUrl: myProfile?.avatarUrl ?? session.user.avatarUrl ?? null,
      bikeModel: myProfile?.bikeModel ?? session.user.bikeModel ?? null,
      isOnline: true,
    };
    const { post } = await createPost(
      session,
      {
        text: payload.text,
        photos: payload.newPhotos,
        rideCard: payload.rideCard,
      },
      author
    );
    setMyPosts((prev) => (prev.some((p) => p.id === post.id) ? prev : [post, ...prev]));
    setFeedPosts((prev) => (prev.some((p) => p.id === post.id) ? prev : [post, ...prev]));
    setMyProfile((prev) => (prev ? { ...prev, postsCount: prev.postsCount + 1 } : prev));
    const online = getTransportStatus().connected;
    showNotice(
      online
        ? 'Пост сохранён и отправляется!'
        : 'Сохранено локально — опубликуется при появлении сети.'
    );
  };

  const handleEditPost = async (
    postId: string,
    payload: {
      text: string;
      newPhotos: string[];
      keepPhotos: string[];
      rideCard: PostRideCard | null;
    }
  ) => {
    if (!session) return;
    const { post, session: next } = await updatePost(session, postId, {
      text: payload.text,
      keepPhotos: payload.keepPhotos,
      newPhotos: payload.newPhotos,
      rideCard: payload.rideCard,
    });
    if (next.accessToken !== session.accessToken) onSessionChange(next);
    patchPostInLists(post);
    showNotice('Пост обновлён.');
  };

  const handleDeletePost = async (postId: string) => {
    if (!session) return;
    const next = await deletePost(session, postId);
    if (next.accessToken !== session.accessToken) onSessionChange(next);
    setMyPosts((prev) => prev.filter((p) => p.id !== postId));
    setFeedPosts((prev) => prev.filter((p) => p.id !== postId));
    setViewedPosts((prev) => prev.filter((p) => p.id !== postId));
    setMyProfile((prev) =>
      prev ? { ...prev, postsCount: Math.max(0, prev.postsCount - 1) } : prev
    );
    showNotice('Пост удалён.');
  };

  const handleToggleLike = async (postId: string) => {
    if (!session) return;
    const res = await togglePostLike(session, postId);
    if (res.session.accessToken !== session.accessToken) onSessionChange(res.session);
    const apply = (list: SocialPost[]) =>
      list.map((p) =>
        p.id === postId ? { ...p, likesCount: res.likesCount, likedByMe: res.likedByMe } : p
      );
    setMyPosts(apply);
    setFeedPosts(apply);
    setViewedPosts(apply);
  };

  const handleAddComment = async (postId: string, text: string) => {
    if (!session) return;
    const res = await addPostComment(session, postId, text);
    if (res.session.accessToken !== session.accessToken) onSessionChange(res.session);
    patchPostInLists(res.post);
  };

  const handleDeleteComment = async (postId: string, commentId: string) => {
    if (!session) return;
    const res = await deletePostComment(session, postId, commentId);
    if (res.session.accessToken !== session.accessToken) onSessionChange(res.session);
    patchPostInLists(res.post);
  };

  const handleSendFriendRequest = async (targetUserId: string) => {
    if (!session) return;
    try {
      const res = await sendFriendRequest(session, { targetUserId });
      if (res.session.accessToken !== session.accessToken) onSessionChange(res.session);
      showNotice(res.message);
      if (viewedProfile?.id === targetUserId) {
        setViewedProfile((prev) =>
          prev ? { ...prev, relationship: res.status, requestId: res.requestId } : prev
        );
      }
      await loadAll();
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Ошибка отправки заявки.', 'err');
    }
  };

  const handleScanInviteCode = useCallback(
    async (inviteCode: string) => {
      if (!session) return;
      try {
        const res = await sendFriendRequest(session, { inviteCode });
        if (res.session.accessToken !== session.accessToken) onSessionChange(res.session);
        showNotice(res.message);
        await loadAll();
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Не удалось добавить по QR.', 'err');
      }
    },
    [session, onSessionChange, showNotice, loadAll]
  );

  const handleAcceptRequest = async (requestId: string) => {
    if (!session) return;
    try {
      const next = await acceptFriendRequest(session, requestId);
      if (next.accessToken !== session.accessToken) onSessionChange(next);
      showNotice('Теперь вы друзья!');
      if (viewedProfile?.requestId === requestId) {
        setViewedProfile((prev) =>
          prev ? { ...prev, relationship: 'friends', friendsCount: prev.friendsCount + 1 } : prev
        );
      }
      await loadAll();
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Не удалось принять заявку.', 'err');
    }
  };

  const handleDeclineRequest = async (requestId: string) => {
    if (!session) return;
    try {
      const next = await declineFriendRequest(session, requestId);
      if (next.accessToken !== session.accessToken) onSessionChange(next);
      showNotice('Заявка отменена.');
      if (viewedProfile?.requestId === requestId) {
        setViewedProfile((prev) =>
          prev ? { ...prev, relationship: 'none', requestId: null } : prev
        );
      }
      await loadAll();
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Не удалось отменить заявку.', 'err');
    }
  };

  const handleRemoveFriend = async (userId: string) => {
    if (!session) return;
    try {
      const next = await removeFriend(session, userId);
      if (next.accessToken !== session.accessToken) onSessionChange(next);
      showNotice('Удалён из друзей.');
      if (viewedProfile?.id === userId) {
        setViewedProfile((prev) =>
          prev
            ? {
                ...prev,
                relationship: 'none',
                requestId: null,
                friendsCount: Math.max(0, prev.friendsCount - 1),
              }
            : prev
        );
      }
      await loadAll();
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Ошибка удаления.', 'err');
    }
  };

  // Guest state (not logged in)
  if (!session) {
    return (
      <div className="space-y-4">
        {guestInviteProfile && (
          <div className="vh-card p-5 text-center space-y-3">
            <div className="flex justify-center">
              <Avatar
                serverUrl={getSavedServerUrl()}
                src={guestInviteProfile.avatarUrl}
                name={guestInviteProfile.displayName}
                size="xl"
              />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold" style={{ color: 'var(--vh-text)' }}>
                {guestInviteProfile.displayName}
              </h2>
              <p className="text-xs mt-1" style={{ color: 'var(--vh-text-muted)' }}>
                приглашает тебя в друзья в VELOPRUSHKA
              </p>
              {guestInviteProfile.bikeModel && (
                <p className="text-[11px] mt-1 font-semibold" style={{ color: 'var(--vh-accent)' }}>
                  {guestInviteProfile.bikeModel} · {Math.round(guestInviteProfile.totalKm)} км
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onOpenAccount}
              className="w-full h-11 rounded-2xl text-xs font-semibold flex items-center justify-center gap-2"
              style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
            >
              <UserPlus className="w-4 h-4" /> Войти и добавить в друзья
            </button>
          </div>
        )}

        <div className="vh-card p-6 text-center space-y-3">
          <div
            className="w-14 h-14 mx-auto rounded-full flex items-center justify-center"
            style={{ backgroundColor: 'var(--vh-accent-soft)', color: 'var(--vh-accent)' }}
          >
            <Users className="w-7 h-7" />
          </div>
          <h2 className="font-display text-2xl font-bold" style={{ color: 'var(--vh-text)' }}>
            Сообщество
          </h2>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--vh-text-muted)' }}>
            Войди в аккаунт, чтобы настроить профиль с аватаром, добавлять друзей по ссылке или
            QR-коду, публиковать фото и смотреть ленту заездов.
          </p>
          <button
            type="button"
            onClick={onOpenAccount}
            className="w-full h-11 rounded-2xl text-xs font-semibold"
            style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
          >
            Войти или зарегистрироваться
          </button>
        </div>
      </div>
    );
  }

  const isViewingOther = Boolean(viewingUserId && viewingUserId !== session.user.id);

  return (
    <div className="space-y-4">
      {/* Sub-navigation bar */}
      <div className="flex items-center gap-2">
        <div className="flex-1 grid grid-cols-4 gap-1 p-1 rounded-2xl vh-surface-alt">
          {(
            [
              { id: 'feed', label: 'Лента', icon: Newspaper },
              { id: 'friends', label: 'Друзья', icon: Users, badge: incoming.length },
              { id: 'chats', label: 'Чаты', icon: MessageSquare, badge: totalUnread },
              { id: 'profile', label: 'Профиль', icon: User },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = hubTab === tab.id;
            return (
              <motion.button
                key={tab.id}
                type="button"
                whileTap={tapScale}
                onClick={() => {
                  if (hubTab !== tab.id) hapticLight();
                  if (tab.id === 'profile') {
                    setViewingUserId(null);
                  }
                  if (tab.id === 'chats') {
                    setActiveConversation(null);
                  }
                  setHubTab(tab.id);
                }}
                className="py-2 rounded-xl text-[10px] font-semibold flex flex-col items-center justify-center gap-0.5 transition-colors relative"
                style={{
                  color: active ? 'var(--vh-text)' : 'var(--vh-text-muted)',
                }}
              >
                {active && (
                  <motion.span
                    layoutId="social-hub-tab-indicator"
                    transition={springSnappy}
                    className="absolute inset-0 rounded-xl border"
                    style={{
                      backgroundColor: 'var(--vh-surface)',
                      borderColor: 'var(--vh-border)',
                    }}
                  />
                )}
                <Icon className="w-3.5 h-3.5 relative z-10" style={{ color: active ? 'var(--vh-accent)' : undefined }} />
                <span className="relative z-10">{tab.label}</span>
                {'badge' in tab && tab.badge > 0 && (
                  <motion.span
                    initial={{ scale: 0.7 }}
                    animate={{ scale: 1 }}
                    transition={springSnappy}
                    className="absolute top-1 right-1.5 min-w-[14px] h-[14px] px-1 rounded-full text-[9px] font-bold tabular-nums flex items-center justify-center z-20"
                    style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
                  >
                    {tab.badge}
                  </motion.span>
                )}
              </motion.button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void loadAll(true)}
          disabled={loading}
          aria-label="Обновить"
          className="w-10 h-10 rounded-2xl vh-surface-alt flex items-center justify-center shrink-0"
          style={{ color: 'var(--vh-text-muted)' }}
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Toast notice */}
      {notice && (
        <div
          className="px-3.5 py-2.5 rounded-2xl text-xs font-semibold border"
          style={{
            backgroundColor: notice.type === 'ok' ? 'var(--vh-ok-soft)' : 'var(--vh-danger-soft)',
            borderColor: notice.type === 'ok' ? 'var(--vh-ok)' : 'var(--vh-danger)',
            color: notice.type === 'ok' ? 'var(--vh-ok)' : 'var(--vh-danger)',
          }}
        >
          {notice.text}
        </div>
      )}

      {/* FEED */}
      <AnimatePresence mode="wait">
      {hubTab === 'feed' && (
        <motion.div
          key="social-feed"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={springSmooth}
          className="space-y-3"
        >
          <PostComposer serverUrl={session.serverUrl} onSubmit={handleCreatePost} />
          {loading && feedPosts.length === 0 ? (
            <FeedShimmerSkeleton />
          ) : feedPosts.length === 0 ? (
            <div className="vh-card p-6 text-center text-xs space-y-1.5" style={{ color: 'var(--vh-text-muted)' }}>
              <p className="font-semibold" style={{ color: 'var(--vh-text)' }}>
                Лента пока пуста
              </p>
              <p>Добавь друзей или опубликуй первый пост выше.</p>
            </div>
          ) : (
            <motion.div
              variants={staggerContainer}
              initial="hidden"
              animate="visible"
              className="space-y-3"
            >
              {feedPosts.slice(0, visibleFeedCount).map((post) => (
                <motion.div key={post.id} variants={staggerItem}>
                  <PostCard
                    serverUrl={session.serverUrl}
                    post={post}
                    onOpenAuthor={handleOpenProfile}
                    onOpenLightbox={(photos, index) => setLightbox({ photos, index })}
                    onToggleLike={handleToggleLike}
                    onAddComment={handleAddComment}
                    onDeleteComment={handleDeleteComment}
                    onEditPost={handleEditPost}
                    onDeletePost={handleDeletePost}
                  />
                </motion.div>
              ))}
              {feedPosts.length > visibleFeedCount && (
                <motion.button
                  type="button"
                  whileTap={tapScale}
                  onClick={() => {
                    hapticLight();
                    setVisibleFeedCount((n) => n + 12);
                  }}
                  className="w-full h-11 rounded-2xl vh-surface-alt text-xs font-semibold transition"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  Показать ещё ({feedPosts.length - visibleFeedCount})
                </motion.button>
              )}
            </motion.div>
          )}
        </motion.div>
      )}
      </AnimatePresence>

      {/* FRIENDS */}
      {hubTab === 'friends' && (
        <FriendsPanel
          session={session}
          friends={friends}
          incoming={incoming}
          outgoing={outgoing}
          loading={loading}
          onOpenProfile={handleOpenProfile}
          onOpenLiveOnMap={onOpenLiveOnMap}
          onOpenScanner={() => setScannerOpen(true)}
          onSendRequest={handleSendFriendRequest}
          onAcceptRequest={handleAcceptRequest}
          onDeclineRequest={handleDeclineRequest}
          onRemoveFriend={handleRemoveFriend}
          onSessionChange={onSessionChange}
        />
      )}

      {/* CHATS */}
      {hubTab === 'chats' && (
        activeConversation ? (
          <ChatWindow
            session={session}
            conversation={activeConversation}
            onBack={() => setActiveConversation(null)}
            onOpenProfile={handleOpenProfile}
            onOpenLightbox={(photos, index) => setLightbox({ photos, index })}
            onConversationRead={(convId) => {
              setConversations((prev) =>
                prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c))
              );
            }}
            onMessageSent={(convId, msg) => {
              setConversations((prev) => {
                const found = prev.find((c) => c.id === convId);
                if (!found) return prev;
                const updated = { ...found, lastMessage: msg, updatedAt: msg.createdAt };
                return [updated, ...prev.filter((c) => c.id !== convId)];
              });
            }}
            onSessionChange={onSessionChange}
          />
        ) : (
          <ChatsPanel
            serverUrl={session.serverUrl}
            myUserId={session.user.id}
            conversations={conversations}
            loading={loading}
            onOpenConversation={(conv) => setActiveConversation(conv)}
          />
        )
      )}

      {/* PROFILE (own or another user's) */}
      {hubTab === 'profile' && isViewingOther && viewedProfile && (
        <ProfileView
          serverUrl={session.serverUrl}
          profile={viewedProfile}
          posts={viewedPosts}
          isOwnProfile={false}
          onBack={() => {
            setViewingUserId(null);
            setViewedProfile(null);
            setViewedPosts([]);
          }}
          onUpdateProfile={async () => {}}
          onUploadAvatar={async () => {}}
          onCreatePost={async () => {}}
          onEditPost={handleEditPost}
          onDeletePost={handleDeletePost}
          onToggleLike={handleToggleLike}
          onAddComment={handleAddComment}
          onDeleteComment={handleDeleteComment}
          onSendFriendRequest={handleSendFriendRequest}
          onAcceptFriendRequest={handleAcceptRequest}
          onDeclineFriendRequest={handleDeclineRequest}
          onRemoveFriend={handleRemoveFriend}
          onOpenAuthor={handleOpenProfile}
          onOpenLightbox={(photos, index) => setLightbox({ photos, index })}
          onStartChat={(userId) => void handleStartChat(userId)}
          onOpenLiveOnMap={onOpenLiveOnMap}
          onNotice={(text) => showNotice(text, 'ok')}
        />
      )}

      {hubTab === 'profile' && !isViewingOther && myProfile && (
        <ProfileView
          serverUrl={session.serverUrl}
          profile={{
            ...myProfile,
            totalKm: Math.max(myProfile.totalKm || 0, localTotalKm || 0),
          }}
          posts={myPosts}
          isOwnProfile
          onOpenAccount={onOpenAccount}
          onOpenQr={() => setQrOpen(true)}
          onOpenScanner={() => setScannerOpen(true)}
          onUpdateProfile={async (payload) => {
            try {
              const res = await updateMyProfile(session, payload, myProfile);
              onSessionChange(res.session);
              setMyProfile(res.profile);
              showNotice(
                getTransportStatus().connected
                  ? 'Профиль обновлён!'
                  : 'Сохранено локально — обновится при появлении сети.'
              );
            } catch (err) {
              showNotice(err instanceof Error ? err.message : 'Ошибка сохранения.', 'err');
              throw err;
            }
          }}
          onUploadAvatar={async (dataUrl) => {
            try {
              const res = await uploadAvatar(session, dataUrl, myProfile);
              onSessionChange(res.session);
              setMyProfile(res.profile);
              showNotice(
                getTransportStatus().connected
                  ? 'Аватар обновлён!'
                  : 'Аватар сохранён локально — загрузится при появлении сети.'
              );
            } catch (err) {
              showNotice(err instanceof Error ? err.message : 'Ошибка загрузки аватара.', 'err');
              throw err;
            }
          }}
          onCreatePost={handleCreatePost}
          onEditPost={handleEditPost}
          onDeletePost={handleDeletePost}
          onToggleLike={handleToggleLike}
          onAddComment={handleAddComment}
          onDeleteComment={handleDeleteComment}
          onSendFriendRequest={handleSendFriendRequest}
          onAcceptFriendRequest={handleAcceptRequest}
          onDeclineFriendRequest={handleDeclineRequest}
          onRemoveFriend={handleRemoveFriend}
          onOpenAuthor={handleOpenProfile}
          onOpenLightbox={(photos, index) => setLightbox({ photos, index })}
          onNotice={(text) => showNotice(text, 'ok')}
        />
      )}

      {hubTab === 'profile' && !isViewingOther && !myProfile && (
        <div className="vh-card p-6 text-center text-xs space-y-3" style={{ color: 'var(--vh-text-muted)' }}>
          {loading ? (
            <p>Загрузка профиля...</p>
          ) : (
            <>
              <p className="font-semibold" style={{ color: 'var(--vh-text)' }}>
                {loadError || 'Не удалось загрузить профиль.'}
              </p>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadAll(true)}
                  className="h-9 px-4 rounded-xl text-xs font-semibold"
                  style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
                >
                  Повторить
                </button>
                <button
                  type="button"
                  onClick={onOpenAccount}
                  className="h-9 px-4 rounded-xl text-xs font-semibold vh-surface-alt"
                  style={{ color: 'var(--vh-text)' }}
                >
                  Настройки сервера
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <QrCodeModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        inviteCode={myProfile?.inviteCode || session.user.inviteCode || null}
        displayName={myProfile?.displayName || session.user.displayName}
        onRegenerate={async () => {
          const res = await regenerateInviteCode(session);
          onSessionChange(res.session);
          setMyProfile((prev) => (prev ? { ...prev, inviteCode: res.inviteCode } : prev));
          showNotice('Новая ссылка-приглашение создана.');
        }}
      />

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanCode={handleScanInviteCode}
      />

      <PhotoLightbox
        photos={lightbox?.photos ?? []}
        index={lightbox?.index ?? null}
        onIndexChange={(idx) => setLightbox((prev) => (prev ? { ...prev, index: idx } : null))}
        onClose={() => setLightbox(null)}
      />
    </div>
  );
}
