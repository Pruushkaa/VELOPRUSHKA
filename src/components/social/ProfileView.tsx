import { useRef, useState } from 'react';
import {
  ArrowLeft,
  Bike,
  Camera,
  Check,
  Cloud,
  Copy,
  MessageSquare,
  Pencil,
  QrCode,
  Radio,
  ScanLine,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { buildInviteUrl, formatLastSeen } from '../../services/social';
import type { PostRideCard, SocialPost, SocialProfile } from '../../types';
import { Avatar } from './Avatar';
import { AvatarCropModal } from './AvatarCropModal';
import { PostCard } from './PostCard';
import { PostComposer } from './PostComposer';

interface ProfileViewProps {
  serverUrl: string;
  profile: SocialProfile;
  posts: SocialPost[];
  isOwnProfile: boolean;
  onBack?: () => void;
  onOpenAccount?: () => void;
  onOpenQr?: () => void;
  onOpenScanner?: () => void;
  onUpdateProfile: (payload: {
    displayName: string;
    nickname: string;
    bio: string;
    bikeModel: string;
  }) => Promise<void>;
  onUploadAvatar: (dataUrl: string) => Promise<void>;
  onCreatePost: (payload: {
    text: string;
    newPhotos: string[];
    keepPhotos: string[];
    rideCard: PostRideCard | null;
  }) => Promise<void>;
  onEditPost: (
    postId: string,
    payload: {
      text: string;
      newPhotos: string[];
      keepPhotos: string[];
      rideCard: PostRideCard | null;
    }
  ) => Promise<void>;
  onDeletePost: (postId: string) => Promise<void>;
  onToggleLike: (postId: string) => Promise<void>;
  onAddComment: (postId: string, text: string) => Promise<void>;
  onDeleteComment: (postId: string, commentId: string) => Promise<void>;
  onSendFriendRequest: (targetUserId: string) => Promise<void>;
  onAcceptFriendRequest: (requestId: string) => Promise<void>;
  onDeclineFriendRequest: (requestId: string) => Promise<void>;
  onRemoveFriend: (userId: string) => Promise<void>;
  onOpenAuthor: (userId: string) => void;
  onOpenLightbox: (photos: string[], startIndex: number) => void;
  onStartChat?: (userId: string) => void;
  onOpenLiveOnMap?: (userId: string) => void;
  onNotice: (text: string) => void;
}

export function ProfileView({
  serverUrl,
  profile,
  posts,
  isOwnProfile,
  onBack,
  onOpenAccount,
  onOpenQr,
  onOpenScanner,
  onUpdateProfile,
  onUploadAvatar,
  onCreatePost,
  onEditPost,
  onDeletePost,
  onToggleLike,
  onAddComment,
  onDeleteComment,
  onSendFriendRequest,
  onAcceptFriendRequest,
  onDeclineFriendRequest,
  onRemoveFriend,
  onOpenAuthor,
  onOpenLightbox,
  onStartChat,
  onOpenLiveOnMap,
  onNotice,
}: ProfileViewProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [visiblePostsCount, setVisiblePostsCount] = useState(12);
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [nickname, setNickname] = useState(profile.nickname || '');
  const [bio, setBio] = useState(profile.bio || '');
  const [bikeModel, setBikeModel] = useState(profile.bikeModel || '');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const inviteUrl = profile.inviteCode ? buildInviteUrl(profile.inviteCode) : '';

  const startEdit = () => {
    setDisplayName(profile.displayName);
    setNickname(profile.nickname || '');
    setBio(profile.bio || '');
    setBikeModel(profile.bikeModel || '');
    setEditing(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onUpdateProfile({ displayName, nickname, bio, bikeModel });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      onNotice('Ссылка-приглашение скопирована!');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotice('Не удалось скопировать ссылку.');
    }
  };

  return (
    <div className="space-y-4">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold px-1"
          style={{ color: 'var(--vh-accent)' }}
        >
          <ArrowLeft className="w-4 h-4" /> Назад
        </button>
      )}

      {/* Profile Header Card */}
      <section className="vh-card p-4 space-y-4">
        <div className="flex items-start gap-3.5">
          <div className="relative shrink-0">
            <Avatar
              serverUrl={serverUrl}
              src={profile.avatarUrl}
              name={profile.displayName}
              size="xl"
            />
            {isOwnProfile && (
              <>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) setCropFile(f);
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  aria-label="Сменить аватар"
                  className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full border-2 flex items-center justify-center shadow-md"
                  style={{
                    backgroundColor: 'var(--vh-accent)',
                    color: 'var(--vh-accent-fg)',
                    borderColor: 'var(--vh-surface)',
                  }}
                >
                  <Camera className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-display text-xl font-black leading-tight truncate" style={{ color: 'var(--vh-text)' }}>
                  {profile.displayName}
                </h2>
                {profile.nickname && (
                  <p className="text-xs font-semibold truncate" style={{ color: 'var(--vh-accent)' }}>
                    @{profile.nickname}
                  </p>
                )}
              </div>
              {isOwnProfile && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={startEdit}
                    aria-label="Редактировать профиль"
                    className="w-8 h-8 rounded-xl vh-surface-alt flex items-center justify-center"
                    style={{ color: 'var(--vh-text-muted)' }}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  {onOpenAccount && (
                    <button
                      type="button"
                      onClick={onOpenAccount}
                      aria-label="Облако и безопасность"
                      className="w-8 h-8 rounded-xl vh-surface-alt flex items-center justify-center"
                      style={{ color: 'var(--vh-text-muted)' }}
                    >
                      <Cloud className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {profile.bio && (
              <p className="text-xs leading-relaxed mt-1.5 break-words" style={{ color: 'var(--vh-text)' }}>
                {profile.bio}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              {!isOwnProfile && (
                <span
                  className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full"
                  style={{
                    backgroundColor: profile.isOnline ? 'rgba(16,185,129,0.12)' : 'var(--vh-surface-alt)',
                    color: profile.isOnline ? '#059669' : 'var(--vh-text-muted)',
                  }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: profile.isOnline ? '#10B981' : 'var(--vh-text-soft)' }}
                  />
                  {formatLastSeen(profile.isOnline, profile.lastSeenAt)}
                </span>
              )}

              {!isOwnProfile && profile.isLive && onOpenLiveOnMap && (
                <button
                  type="button"
                  onClick={() => onOpenLiveOnMap(profile.id)}
                  className="inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-0.5 rounded-full border transition active:scale-95"
                  style={{
                    backgroundColor: 'rgba(16,185,129,0.14)',
                    borderColor: '#10B981',
                    color: '#059669',
                  }}
                >
                  <Radio className="w-3 h-3 animate-pulse" />
                  На маршруте
                </button>
              )}

              {profile.bikeModel && (
                <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full vh-surface-alt" style={{ color: 'var(--vh-text)' }}>
                  <Bike className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
                  <span className="truncate max-w-[180px]">{profile.bikeModel}</span>
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Counters */}
        <div className="grid grid-cols-3 gap-2 pt-1 border-t" style={{ borderColor: 'var(--vh-border)' }}>
          <div className="text-center py-1">
            <p className="font-display text-lg font-extrabold tabular-nums" style={{ color: 'var(--vh-text)' }}>
              {profile.friendsCount}
            </p>
            <p className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--vh-text-muted)' }}>
              Друзей
            </p>
          </div>
          <div className="text-center py-1 border-x" style={{ borderColor: 'var(--vh-border)' }}>
            <p className="font-display text-lg font-extrabold tabular-nums" style={{ color: 'var(--vh-text)' }}>
              {profile.postsCount}
            </p>
            <p className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--vh-text-muted)' }}>
              Постов
            </p>
          </div>
          <div className="text-center py-1">
            <p className="font-display text-lg font-extrabold tabular-nums" style={{ color: 'var(--vh-text)' }}>
              {Math.round(profile.totalKm).toLocaleString('ru-RU')}
            </p>
            <p className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--vh-text-muted)' }}>
              Км всего
            </p>
          </div>
        </div>

        {/* Own Profile: Invite Link & QR actions */}
        {isOwnProfile && !editing && (
          <div className="space-y-2 pt-1">
            {inviteUrl && (
              <div
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border"
                style={{ backgroundColor: 'var(--vh-surface-alt)', borderColor: 'var(--vh-border)' }}
              >
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--vh-text-muted)' }}>
                    Личная ссылка-приглашение
                  </p>
                  <p className="text-[11px] font-mono truncate" style={{ color: 'var(--vh-text)' }}>
                    {inviteUrl}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="h-8 px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 shrink-0"
                  style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Ок' : 'Копия'}
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              {onOpenQr && (
                <button
                  type="button"
                  onClick={onOpenQr}
                  className="h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 vh-surface-alt"
                  style={{ color: 'var(--vh-text)' }}
                >
                  <QrCode className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
                  Мой QR-код
                </button>
              )}
              {onOpenScanner && (
                <button
                  type="button"
                  onClick={onOpenScanner}
                  className="h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 vh-surface-alt"
                  style={{ color: 'var(--vh-text)' }}
                >
                  <ScanLine className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
                  Сканировать QR
                </button>
              )}
            </div>
          </div>
        )}

        {/* Other User Profile: Relationship + Message placeholder */}
        {!isOwnProfile && (
          <div className="grid grid-cols-2 gap-2 pt-1">
            {profile.relationship === 'friends' && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(`Удалить ${profile.displayName} из друзей?`)) {
                    void onRemoveFriend(profile.id);
                  }
                }}
                className="h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border"
                style={{
                  backgroundColor: 'var(--vh-ok-soft)',
                  borderColor: 'var(--vh-ok)',
                  color: 'var(--vh-ok)',
                }}
              >
                <UserCheck className="w-4 h-4" /> В друзьях
                <UserMinus className="w-3.5 h-3.5 opacity-60 ml-0.5" />
              </button>
            )}
            {profile.relationship === 'outgoing' && (
              <button
                type="button"
                onClick={() => profile.requestId && void onDeclineFriendRequest(profile.requestId)}
                className="h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 vh-surface-alt"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                Заявка отправлена
              </button>
            )}
            {profile.relationship === 'incoming' && (
              <button
                type="button"
                onClick={() => profile.requestId && void onAcceptFriendRequest(profile.requestId)}
                className="h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
              >
                <Check className="w-4 h-4" /> Принять заявку
              </button>
            )}
            {profile.relationship === 'none' && (
              <button
                type="button"
                onClick={() => void onSendFriendRequest(profile.id)}
                className="h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
              >
                <UserPlus className="w-4 h-4" /> Добавить в друзья
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (onStartChat) onStartChat(profile.id);
                else onNotice('Чат скоро будет доступен.');
              }}
              className="h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 vh-surface-alt"
              style={{ color: 'var(--vh-text)' }}
            >
              <MessageSquare className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
              Написать
            </button>
          </div>
        )}

        {/* Edit Profile Form */}
        {isOwnProfile && editing && (
          <form onSubmit={handleSaveProfile} className="space-y-2.5 pt-2 border-t" style={{ borderColor: 'var(--vh-border)' }}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold" style={{ color: 'var(--vh-accent)' }}>
                Редактирование профиля
              </span>
              <button type="button" onClick={() => setEditing(false)} style={{ color: 'var(--vh-text-muted)' }}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Имя"
              maxLength={40}
              required
              className="w-full h-10 px-3 rounded-xl text-xs border outline-none"
              style={{ backgroundColor: 'var(--vh-surface-alt)', borderColor: 'var(--vh-border)', color: 'var(--vh-text)' }}
            />
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="Никнейм (латиница, например rider_pro)"
              maxLength={32}
              className="w-full h-10 px-3 rounded-xl text-xs border outline-none"
              style={{ backgroundColor: 'var(--vh-surface-alt)', borderColor: 'var(--vh-border)', color: 'var(--vh-text)' }}
            />
            <input
              type="text"
              value={bikeModel}
              onChange={(e) => setBikeModel(e.target.value)}
              placeholder="Основной велосипед (например, Cube Aim 27.5)"
              maxLength={80}
              className="w-full h-10 px-3 rounded-xl text-xs border outline-none"
              style={{ backgroundColor: 'var(--vh-surface-alt)', borderColor: 'var(--vh-border)', color: 'var(--vh-text)' }}
            />
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Коротко о себе (стиль катания, город...)"
              rows={2}
              maxLength={240}
              className="w-full p-3 rounded-xl text-xs border outline-none resize-none"
              style={{ backgroundColor: 'var(--vh-surface-alt)', borderColor: 'var(--vh-border)', color: 'var(--vh-text)' }}
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="h-10 rounded-xl text-xs font-semibold vh-surface-alt"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-10 rounded-xl text-xs font-semibold disabled:opacity-50"
                style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
              >
                {saving ? 'Сохраняем...' : 'Сохранить'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Wall Composer (own profile only) */}
      {isOwnProfile && (
        <PostComposer serverUrl={serverUrl} onSubmit={onCreatePost} />
      )}

      {/* Wall Posts */}
      <div className="space-y-3">
        <h3 className="text-xs font-extrabold uppercase tracking-wider px-1" style={{ color: 'var(--vh-text-muted)' }}>
          Стена ({posts.length})
        </h3>
        {posts.length === 0 ? (
          <div className="vh-card p-6 text-center text-xs" style={{ color: 'var(--vh-text-muted)' }}>
            {isOwnProfile
              ? 'На стене пока пусто — опубликуй свой первый заезд или фото!'
              : 'У пользователя пока нет постов.'}
          </div>
        ) : (
          <>
            {posts.slice(0, visiblePostsCount).map((post) => (
              <PostCard
                key={post.id}
                serverUrl={serverUrl}
                post={post}
                onOpenAuthor={onOpenAuthor}
                onOpenLightbox={onOpenLightbox}
                onToggleLike={onToggleLike}
                onAddComment={onAddComment}
                onDeleteComment={onDeleteComment}
                onEditPost={onEditPost}
                onDeletePost={onDeletePost}
              />
            ))}
            {posts.length > visiblePostsCount && (
              <button
                type="button"
                onClick={() => setVisiblePostsCount((n) => n + 12)}
                className="w-full h-11 rounded-2xl vh-surface-alt text-xs font-semibold transition"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                Показать ещё ({posts.length - visiblePostsCount})
              </button>
            )}
          </>
        )}
      </div>

      <AvatarCropModal
        file={cropFile}
        onCancel={() => setCropFile(null)}
        onConfirm={async (webpDataUrl) => {
          await onUploadAvatar(webpDataUrl);
          setCropFile(null);
        }}
      />
    </div>
  );
}
