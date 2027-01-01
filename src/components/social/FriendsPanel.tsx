import { useEffect, useState } from 'react';
import {
  Check,
  QrCode,
  Radio,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { searchUsers } from '../../services/social';
import type { AuthSession, SocialProfile } from '../../types';
import { Avatar } from './Avatar';

interface FriendsPanelProps {
  session: AuthSession;
  friends: SocialProfile[];
  incoming: SocialProfile[];
  outgoing: SocialProfile[];
  loading: boolean;
  onOpenProfile: (userId: string) => void;
  onOpenLiveOnMap?: (userId: string) => void;
  onOpenScanner: () => void;
  onSendRequest: (targetUserId: string) => Promise<void>;
  onAcceptRequest: (requestId: string) => Promise<void>;
  onDeclineRequest: (requestId: string) => Promise<void>;
  onRemoveFriend: (userId: string) => Promise<void>;
  onSessionChange: (next: AuthSession) => void;
}

type FriendsSubTab = 'friends' | 'incoming' | 'outgoing';

export function FriendsPanel({
  session,
  friends,
  incoming,
  outgoing,
  loading,
  onOpenProfile,
  onOpenLiveOnMap,
  onOpenScanner,
  onSendRequest,
  onAcceptRequest,
  onDeclineRequest,
  onRemoveFriend,
  onSessionChange,
}: FriendsPanelProps) {
  const [subTab, setSubTab] = useState<FriendsSubTab>('friends');
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SocialProfile[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(() => {
      setSearching(true);
      searchUsers(session, trimmed)
        .then(({ users, session: next }) => {
          if (next.accessToken !== session.accessToken) onSessionChange(next);
          setSearchResults(users);
        })
        .catch(() => setSearchResults([]))
        .finally(() => setSearching(false));
    }, 280);
    return () => clearTimeout(timer);
  }, [query, session, onSessionChange]);

  const activeList =
    subTab === 'friends' ? friends : subTab === 'incoming' ? incoming : outgoing;

  const renderUserRow = (user: SocialProfile, mode: 'friends' | 'incoming' | 'outgoing' | 'search') => (
    <div
      key={user.id}
      className="vh-card p-3 flex items-center justify-between gap-2.5"
    >
      <button
        type="button"
        onClick={() => onOpenProfile(user.id)}
        className="flex items-center gap-2.5 min-w-0 text-left flex-1"
      >
        <div className="relative shrink-0">
          <Avatar
            serverUrl={session.serverUrl}
            src={user.avatarUrl}
            name={user.displayName}
            size="md"
          />
          {user.isOnline && (
            <span
              className="absolute bottom-0 right-0 w-3 h-3 rounded-full border-2"
              style={{ backgroundColor: '#10B981', borderColor: 'var(--vh-surface)' }}
            />
          )}
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <p className="text-sm font-bold truncate" style={{ color: 'var(--vh-text)' }}>
              {user.displayName}
            </p>
            {mode === 'friends' && user.isLive && onOpenLiveOnMap && (
              <span
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenLiveOnMap(user.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.stopPropagation();
                    onOpenLiveOnMap(user.id);
                  }
                }}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0 border"
                style={{
                  backgroundColor: 'rgba(16,185,129,0.14)',
                  borderColor: '#10B981',
                  color: '#059669',
                }}
              >
                <Radio className="w-2.5 h-2.5 animate-pulse" />
                На маршруте
              </span>
            )}
          </div>
          <p className="text-[11px] truncate" style={{ color: 'var(--vh-text-muted)' }}>
            {user.nickname ? `@${user.nickname}` : user.bikeModel || 'Велосипедист'}
            {user.totalKm > 0 ? ` · ${Math.round(user.totalKm)} км` : ''}
          </p>
        </div>
      </button>

      <div className="flex items-center gap-1.5 shrink-0">
        {mode === 'friends' && (
          <button
            type="button"
            onClick={() => {
              if (window.confirm(`Удалить ${user.displayName} из друзей?`)) {
                void onRemoveFriend(user.id);
              }
            }}
            title="Удалить из друзей"
            className="w-8 h-8 rounded-xl vh-surface-alt flex items-center justify-center"
            style={{ color: 'var(--vh-text-muted)' }}
          >
            <UserMinus className="w-4 h-4" />
          </button>
        )}

        {mode === 'incoming' && user.requestId && (
          <>
            <button
              type="button"
              onClick={() => void onAcceptRequest(user.requestId!)}
              title="Принять"
              className="h-8 px-2.5 rounded-xl text-[11px] font-semibold flex items-center gap-1"
              style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
            >
              <Check className="w-3.5 h-3.5" /> Принять
            </button>
            <button
              type="button"
              onClick={() => void onDeclineRequest(user.requestId!)}
              title="Отклонить"
              className="w-8 h-8 rounded-xl vh-surface-alt flex items-center justify-center"
              style={{ color: 'var(--vh-text-muted)' }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </>
        )}

        {mode === 'outgoing' && user.requestId && (
          <button
            type="button"
            onClick={() => void onDeclineRequest(user.requestId!)}
            className="h-8 px-2.5 rounded-xl text-[11px] font-semibold vh-surface-alt"
            style={{ color: 'var(--vh-text-muted)' }}
          >
            Отменить
          </button>
        )}

        {mode === 'search' && (
          <>
            {user.relationship === 'friends' && (
              <span
                className="h-8 px-2.5 rounded-xl text-[11px] font-semibold flex items-center gap-1"
                style={{ backgroundColor: 'var(--vh-ok-soft)', color: 'var(--vh-ok)' }}
              >
                <UserCheck className="w-3.5 h-3.5" /> Друг
              </span>
            )}
            {user.relationship === 'outgoing' && (
              <span
                className="h-8 px-2.5 rounded-xl text-[11px] font-semibold flex items-center"
                style={{ backgroundColor: 'var(--vh-surface-alt)', color: 'var(--vh-text-muted)' }}
              >
                Отправлена
              </span>
            )}
            {user.relationship === 'incoming' && user.requestId && (
              <button
                type="button"
                onClick={async () => {
                  await onAcceptRequest(user.requestId!);
                  setSearchResults((prev) =>
                    prev.map((u) => (u.id === user.id ? { ...u, relationship: 'friends' } : u))
                  );
                }}
                className="h-8 px-2.5 rounded-xl text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
              >
                Принять
              </button>
            )}
            {user.relationship === 'none' && (
              <button
                type="button"
                onClick={async () => {
                  await onSendRequest(user.id);
                  setSearchResults((prev) =>
                    prev.map((u) => (u.id === user.id ? { ...u, relationship: 'outgoing' } : u))
                  );
                }}
                className="h-8 px-2.5 rounded-xl text-[11px] font-semibold flex items-center gap-1"
                style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
              >
                <UserPlus className="w-3.5 h-3.5" /> Добавить
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      {/* Search + QR Scanner */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--vh-text-soft)' }}
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск по нику или имени..."
            className="w-full h-11 pl-9 pr-8 rounded-2xl text-xs border outline-none"
            style={{
              backgroundColor: 'var(--vh-surface)',
              borderColor: 'var(--vh-border)',
              color: 'var(--vh-text)',
            }}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2"
              style={{ color: 'var(--vh-text-soft)' }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={onOpenScanner}
          className="h-11 px-3.5 rounded-2xl text-xs font-semibold flex items-center gap-1.5 shrink-0"
          style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
        >
          <QrCode className="w-4 h-4" />
          <span className="hidden xs:inline">QR</span>
        </button>
      </div>

      {/* Live Search Results */}
      {query.trim().length >= 2 ? (
        <div className="space-y-2">
          <p className="text-[11px] font-semibold px-1" style={{ color: 'var(--vh-text-muted)' }}>
            {searching ? 'Ищем...' : `Результаты поиска (${searchResults.length})`}
          </p>
          {!searching && searchResults.length === 0 && (
            <div className="vh-card p-5 text-center text-xs" style={{ color: 'var(--vh-text-muted)' }}>
              Никого не найдено по запросу «{query.trim()}».
            </div>
          )}
          {searchResults.map((u) => renderUserRow(u, 'search'))}
        </div>
      ) : (
        <>
          {/* Friends / Incoming / Outgoing Tabs */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl vh-surface-alt">
            {(
              [
                { id: 'friends', label: 'Друзья', count: friends.length },
                { id: 'incoming', label: 'Входящие', count: incoming.length },
                { id: 'outgoing', label: 'Исходящие', count: outgoing.length },
              ] as const
            ).map((t) => {
              const active = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className="py-2 rounded-xl text-[11px] font-semibold transition flex items-center justify-center gap-1"
                  style={{
                    backgroundColor: active ? 'var(--vh-surface)' : 'transparent',
                    color: active ? 'var(--vh-text)' : 'var(--vh-text-muted)',
                  }}
                >
                  <span>{t.label}</span>
                  {t.count > 0 && (
                    <span
                      className="px-1.5 py-0.2 rounded-full text-[10px] tabular-nums font-bold"
                      style={{
                        backgroundColor:
                          t.id === 'incoming' ? 'var(--vh-accent)' : 'var(--vh-surface-alt)',
                        color: t.id === 'incoming' ? 'var(--vh-accent-fg)' : 'var(--vh-text-muted)',
                      }}
                    >
                      {t.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {loading ? (
            <div className="vh-card p-6 text-center text-xs" style={{ color: 'var(--vh-text-muted)' }}>
              Загрузка списка...
            </div>
          ) : activeList.length === 0 ? (
            <div className="vh-card p-6 text-center space-y-2">
              <p className="text-xs font-semibold" style={{ color: 'var(--vh-text)' }}>
                {subTab === 'friends' && 'Список друзей пока пуст'}
                {subTab === 'incoming' && 'Нет входящих заявок'}
                {subTab === 'outgoing' && 'Нет исходящих заявок'}
              </p>
              <p className="text-[11px]" style={{ color: 'var(--vh-text-muted)' }}>
                {subTab === 'friends'
                  ? 'Найди друзей по нику/имени или отсканируй QR-код при встрече.'
                  : 'Новые заявки появятся здесь.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {activeList.map((u) => renderUserRow(u, subTab))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
