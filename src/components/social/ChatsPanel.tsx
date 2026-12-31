import { Image as ImageIcon, MessageSquare } from 'lucide-react';
import { formatLastSeen } from '../../services/social';
import type { ChatConversation } from '../../types';
import { Avatar } from './Avatar';

interface ChatsPanelProps {
  serverUrl: string;
  myUserId: string;
  conversations: ChatConversation[];
  loading: boolean;
  onOpenConversation: (conversation: ChatConversation) => void;
}

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    const sameDay =
      d.getDate() === now.getDate() &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear();
    if (sameDay) {
      return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' });
  } catch {
    return '';
  }
}

export function ChatsPanel({
  serverUrl,
  myUserId,
  conversations,
  loading,
  onOpenConversation,
}: ChatsPanelProps) {
  if (loading && conversations.length === 0) {
    return (
      <div className="vh-card p-6 text-center text-xs" style={{ color: 'var(--vh-text-muted)' }}>
        Загрузка диалогов...
      </div>
    );
  }

  if (conversations.length === 0) {
    return (
      <div className="vh-card p-6 text-center space-y-2">
        <div
          className="w-12 h-12 mx-auto rounded-full flex items-center justify-center"
          style={{ backgroundColor: 'var(--vh-accent-soft)', color: 'var(--vh-accent)' }}
        >
          <MessageSquare className="w-6 h-6" />
        </div>
        <p className="text-sm font-bold" style={{ color: 'var(--vh-text)' }}>
          Сообщений пока нет
        </p>
        <p className="text-xs leading-relaxed" style={{ color: 'var(--vh-text-muted)' }}>
          Открой профиль друга или нажми «Написать» на его маркере на карте, чтобы начать диалог.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {conversations.map((conv) => {
        const last = conv.lastMessage;
        const isMine = last?.senderId === myUserId;
        return (
          <button
            key={conv.id}
            type="button"
            onClick={() => onOpenConversation(conv)}
            className="w-full vh-card p-3 flex items-center gap-3 text-left active:scale-[0.99] transition"
          >
            <div className="relative shrink-0">
              <Avatar
                serverUrl={serverUrl}
                src={conv.partner.avatarUrl}
                name={conv.partner.displayName}
                size="md"
              />
              {conv.partner.isOnline && (
                <span
                  className="absolute bottom-0 right-0 w-3 h-3 rounded-full border-2"
                  style={{
                    backgroundColor: '#10B981',
                    borderColor: 'var(--vh-surface)',
                  }}
                />
              )}
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold truncate" style={{ color: 'var(--vh-text)' }}>
                  {conv.partner.displayName}
                </p>
                {last && (
                  <span className="text-[10px] tabular-nums shrink-0" style={{ color: 'var(--vh-text-soft)' }}>
                    {formatShortTime(last.createdAt)}
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 mt-0.5">
                <p
                  className="text-xs truncate flex items-center gap-1"
                  style={{
                    color: conv.unreadCount > 0 ? 'var(--vh-text)' : 'var(--vh-text-muted)',
                    fontWeight: conv.unreadCount > 0 ? 600 : 400,
                  }}
                >
                  {last ? (
                    <>
                      {isMine && <span className="opacity-70">Вы: </span>}
                      {last.photoUrl && !last.text ? (
                        <span className="inline-flex items-center gap-1">
                          <ImageIcon className="w-3.5 h-3.5 shrink-0" /> Фото
                        </span>
                      ) : (
                        <span className="truncate">{last.text}</span>
                      )}
                    </>
                  ) : (
                    <span className="opacity-70">
                      {formatLastSeen(conv.partner.isOnline, conv.partner.lastSeenAt)}
                    </span>
                  )}
                </p>

                {conv.unreadCount > 0 && (
                  <span
                    className="min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-bold flex items-center justify-center tabular-nums shrink-0"
                    style={{
                      backgroundColor: 'var(--vh-accent)',
                      color: 'var(--vh-accent-fg)',
                    }}
                  >
                    {conv.unreadCount}
                  </span>
                )}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
