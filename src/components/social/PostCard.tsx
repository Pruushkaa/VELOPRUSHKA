import { useState } from 'react';
import {
  AlertCircle,
  Bike,
  Clock,
  Gauge,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Send,
  Trash2,
} from 'lucide-react';
import { CONDITION_LABELS } from '../../db';
import { resolveMediaUrl } from '../../services/social';
import type { PostRideCard, SocialPost } from '../../types';
import { Avatar } from './Avatar';
import { PostComposer } from './PostComposer';

interface PostCardProps {
  serverUrl: string;
  post: SocialPost;
  onOpenAuthor: (userId: string) => void;
  onOpenLightbox: (photos: string[], startIndex: number) => void;
  onToggleLike: (postId: string) => Promise<void>;
  onAddComment: (postId: string, text: string) => Promise<void>;
  onDeleteComment: (postId: string, commentId: string) => Promise<void>;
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
}

function formatRelativeTime(iso: string): string {
  try {
    const date = new Date(iso);
    const diffMs = Date.now() - date.getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'только что';
    if (mins < 60) return `${mins} мин назад`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs} ч назад`;
    return date.toLocaleString('ru-RU', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function PostCard({
  serverUrl,
  post,
  onOpenAuthor,
  onOpenLightbox,
  onToggleLike,
  onAddComment,
  onDeleteComment,
  onEditPost,
  onDeletePost,
}: PostCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [busy, setBusy] = useState(false);

  const isPendingLocal = Boolean(post.deliveryStatus && post.deliveryStatus !== 'sent');
  const resolvedPhotos = post.photos
    .map((p) => resolveMediaUrl(serverUrl, p))
    .filter((u): u is string => Boolean(u));

  const handleLike = async () => {
    if (busy || isPendingLocal) return;
    setBusy(true);
    try {
      await onToggleLike(post.id);
    } finally {
      setBusy(false);
    }
  };

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim() || busy) return;
    setBusy(true);
    try {
      await onAddComment(post.id, commentText.trim());
      setCommentText('');
      setCommentsOpen(true);
    } finally {
      setBusy(false);
    }
  };

  if (editing) {
    return (
      <PostComposer
        serverUrl={serverUrl}
        editingPost={post}
        onCancelEdit={() => setEditing(false)}
        onSubmit={async (payload) => {
          await onEditPost(post.id, payload);
          setEditing(false);
        }}
      />
    );
  }

  return (
    <article className="vh-card p-3.5 space-y-3">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => onOpenAuthor(post.authorId)}
          className="flex items-center gap-2.5 text-left min-w-0"
        >
          <Avatar
            serverUrl={serverUrl}
            src={post.author.avatarUrl}
            name={post.author.displayName}
            size="sm"
          />
          <div className="min-w-0">
            <p className="text-sm font-bold leading-tight truncate" style={{ color: 'var(--vh-text)' }}>
              {post.author.displayName}
            </p>
            <p className="text-[10px] truncate flex items-center gap-1" style={{ color: 'var(--vh-text-muted)' }}>
              <span>
                {post.author.nickname ? `@${post.author.nickname} · ` : ''}
                {formatRelativeTime(post.createdAt)}
                {post.updatedAt !== post.createdAt ? ' (изм.)' : ''}
              </span>
              {isPendingLocal && (
                <span
                  className="inline-flex items-center gap-0.5 font-semibold"
                  style={{
                    color:
                      post.deliveryStatus === 'failed' ? 'var(--vh-danger)' : 'var(--vh-warn)',
                  }}
                >
                  ·{' '}
                  {post.deliveryStatus === 'failed' ? (
                    <>
                      <AlertCircle className="w-2.5 h-2.5" /> не отправлено
                    </>
                  ) : (
                    <>
                      <Clock className="w-2.5 h-2.5" /> в очереди
                    </>
                  )}
                </span>
              )}
            </p>
          </div>
        </button>

        {(post.canEdit || isPendingLocal) && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Действия с постом"
              className="w-8 h-8 rounded-full vh-surface-alt flex items-center justify-center"
              style={{ color: 'var(--vh-text-muted)' }}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {menuOpen && (
              <div
                className="absolute right-0 top-9 z-20 w-40 rounded-xl shadow-lg border py-1"
                style={{ backgroundColor: 'var(--vh-surface)', borderColor: 'var(--vh-border)' }}
              >
                {!isPendingLocal && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setEditing(true);
                    }}
                    className="w-full px-3 py-2 text-xs font-semibold flex items-center gap-2 hover:opacity-80"
                    style={{ color: 'var(--vh-text)' }}
                  >
                    <Pencil className="w-3.5 h-3.5" /> Редактировать
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    if (window.confirm('Удалить этот пост?')) {
                      void onDeletePost(post.id);
                    }
                  }}
                  className="w-full px-3 py-2 text-xs font-semibold flex items-center gap-2 hover:opacity-80"
                  style={{ color: 'var(--vh-danger)' }}
                >
                  <Trash2 className="w-3.5 h-3.5" /> Удалить
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Text */}
      {post.text && (
        <p className="text-sm leading-relaxed whitespace-pre-wrap break-words" style={{ color: 'var(--vh-text)' }}>
          {post.text}
        </p>
      )}

      {/* Ride Card */}
      {post.rideCard && (
        <div
          className="rounded-2xl p-3 border flex items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--vh-accent-soft)',
            borderColor: 'var(--vh-accent-border)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--vh-surface)', color: 'var(--vh-accent)' }}
            >
              <Bike className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="font-display text-lg font-extrabold tabular-nums" style={{ color: 'var(--vh-text)' }}>
                  {post.rideCard.distanceKm.toFixed(1)} км
                </span>
                {post.rideCard.avgSpeedKmh ? (
                  <span className="text-xs font-semibold flex items-center gap-1 tabular-nums" style={{ color: 'var(--vh-accent)' }}>
                    <Gauge className="w-3.5 h-3.5" />
                    {post.rideCard.avgSpeedKmh.toFixed(1)} км/ч
                  </span>
                ) : null}
              </div>
              <p className="text-[11px] truncate" style={{ color: 'var(--vh-text-muted)' }}>
                {post.rideCard.bikeName || 'Велосипед'}
                {post.rideCard.condition ? ` · ${CONDITION_LABELS[post.rideCard.condition]?.label}` : ''}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Photos Grid */}
      {resolvedPhotos.length > 0 && (
        <div
          className={`grid gap-1.5 ${
            resolvedPhotos.length === 1
              ? 'grid-cols-1'
              : resolvedPhotos.length === 2
              ? 'grid-cols-2'
              : 'grid-cols-2'
          }`}
        >
          {resolvedPhotos.map((url, idx) => (
            <button
              key={url}
              type="button"
              onClick={() => onOpenLightbox(resolvedPhotos, idx)}
              className={`relative overflow-hidden rounded-xl border bg-black/5 ${
                resolvedPhotos.length === 1
                  ? 'aspect-[4/3] w-full'
                  : resolvedPhotos.length === 3 && idx === 0
                  ? 'col-span-2 aspect-[16/9]'
                  : 'aspect-square'
              }`}
              style={{ borderColor: 'var(--vh-border)' }}
            >
              <img
                src={url}
                alt={`Фото ${idx + 1}`}
                className="w-full h-full object-cover"
                loading="lazy"
                decoding="async"
              />
            </button>
          ))}
        </div>
      )}

      {/* Actions */}
      <div className="flex items-center gap-4 pt-1 border-t" style={{ borderColor: 'var(--vh-border)' }}>
        <button
          type="button"
          onClick={handleLike}
          className="flex items-center gap-1.5 text-xs font-semibold py-1 transition active:scale-95"
          style={{ color: post.likedByMe ? 'var(--vh-accent)' : 'var(--vh-text-muted)' }}
        >
          <Heart className="w-4 h-4" fill={post.likedByMe ? 'currentColor' : 'none'} />
          <span className="tabular-nums">{post.likesCount}</span>
        </button>

        <button
          type="button"
          onClick={() => setCommentsOpen((v) => !v)}
          className="flex items-center gap-1.5 text-xs font-semibold py-1 transition"
          style={{ color: commentsOpen ? 'var(--vh-text)' : 'var(--vh-text-muted)' }}
        >
          <MessageCircle className="w-4 h-4" />
          <span className="tabular-nums">{post.commentsCount}</span>
        </button>
      </div>

      {/* Comments */}
      {commentsOpen && (
        <div className="space-y-2.5 pt-1">
          {post.comments.length === 0 ? (
            <p className="text-[11px]" style={{ color: 'var(--vh-text-muted)' }}>
              Пока нет комментариев — будь первым!
            </p>
          ) : (
            <div className="space-y-2">
              {post.comments.map((c) => (
                <div
                  key={c.id}
                  className="flex items-start gap-2 rounded-xl px-2.5 py-2"
                  style={{ backgroundColor: 'var(--vh-surface-alt)' }}
                >
                  <button type="button" onClick={() => onOpenAuthor(c.authorId)} className="shrink-0">
                    <Avatar
                      serverUrl={serverUrl}
                      src={c.author.avatarUrl}
                      name={c.author.displayName}
                      size="xs"
                    />
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenAuthor(c.authorId)}
                        className="text-[11px] font-bold truncate"
                        style={{ color: 'var(--vh-text)' }}
                      >
                        {c.author.displayName}
                      </button>
                      {c.canDelete && (
                        <button
                          type="button"
                          onClick={() => void onDeleteComment(post.id, c.id)}
                          aria-label="Удалить комментарий"
                          style={{ color: 'var(--vh-text-soft)' }}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <p className="text-xs leading-snug break-words" style={{ color: 'var(--vh-text)' }}>
                      {c.text}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleCommentSubmit} className="flex gap-2">
            <input
              type="text"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Написать комментарий..."
              maxLength={500}
              className="flex-1 h-9 px-3 rounded-xl text-xs border outline-none"
              style={{
                backgroundColor: 'var(--vh-surface-alt)',
                borderColor: 'var(--vh-border)',
                color: 'var(--vh-text)',
              }}
            />
            <button
              type="submit"
              disabled={!commentText.trim() || busy}
              aria-label="Отправить комментарий"
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 disabled:opacity-40"
              style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </article>
  );
}
