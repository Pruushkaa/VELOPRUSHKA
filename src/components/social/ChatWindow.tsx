import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  ImagePlus,
  Loader2,
  Send,
} from 'lucide-react';
import { realtimeClient, syncQueue } from '../../network';
import { compressPostPhoto } from '../../services/imageUtils';
import {
  fetchMessages,
  formatLastSeen,
  markConversationRead,
  resolveMediaUrl,
  sendChatMessage,
} from '../../services/social';
import type { AuthSession, ChatConversation, ChatMessage } from '../../types';
import { Avatar } from './Avatar';

interface ChatWindowProps {
  session: AuthSession;
  conversation: ChatConversation;
  onBack: () => void;
  onOpenProfile: (userId: string) => void;
  onOpenLightbox: (photos: string[], index: number) => void;
  onConversationRead: (conversationId: string) => void;
  onMessageSent: (conversationId: string, msg: ChatMessage) => void;
  onSessionChange: (session: AuthSession) => void;
}

export function ChatWindow({
  session,
  conversation,
  onBack,
  onOpenProfile,
  onOpenLightbox,
  onConversationRead,
  onMessageSent,
  onSessionChange,
}: ChatWindowProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const partnerTypingTimerRef = useRef<number | null>(null);

  const myId = session.user.id;
  const convId = conversation.id;
  const partnerId = conversation.partner.id;

  const scrollToBottom = useCallback((smooth = true) => {
    bottomRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  // Load initial messages & mark read
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchMessages(session, convId, { limit: 30 })
      .then(async (res) => {
        if (cancelled) return;
        setMessages(res.messages);
        setHasMore(res.hasMore);
        if (res.session.accessToken !== session.accessToken) onSessionChange(res.session);
        setTimeout(() => scrollToBottom(false), 40);
        try {
          await markConversationRead(res.session, convId);
          onConversationRead(convId);
        } catch {
          // ignore
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Ошибка загрузки.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [convId]);

  // Reconcile optimistic IndexedDB messages when syncQueue confirms server delivery
  useEffect(() => {
    return syncQueue.subscribeEvents((ev) => {
      if (ev.type === 'chat:synced' && ev.conversationId === convId) {
        setMessages((prev) => {
          const withoutServerDup = prev.filter(
            (m) => m.id !== ev.message.id || m.id === ev.clientId
          );
          const hasOptimistic = withoutServerDup.some(
            (m) => m.id === ev.clientId || m.clientId === ev.clientId
          );
          if (hasOptimistic) {
            return withoutServerDup.map((m) =>
              m.id === ev.clientId || m.clientId === ev.clientId ? ev.message : m
            );
          }
          return [...withoutServerDup, ev.message];
        });
        onMessageSent(convId, ev.message);
      } else if (ev.type === 'task:failed' && ev.entityKey === `chat:${convId}`) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === ev.clientId || m.clientId === ev.clientId
              ? { ...m, deliveryStatus: 'failed' }
              : m
          )
        );
        setError(ev.error);
      }
    });
  }, [convId, onMessageSent]);

  // Realtime WS listener for incoming messages, typing & read receipts
  useEffect(() => {
    const unsub = realtimeClient.subscribe((ev) => {
      if (ev.type === 'chat:message' && ev.conversationId === convId) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === ev.message.id)) return prev;
          if (
            ev.message.clientId &&
            prev.some((m) => m.id === ev.message.clientId || m.clientId === ev.message.clientId)
          ) {
            return prev.map((m) =>
              m.id === ev.message.clientId || m.clientId === ev.message.clientId ? ev.message : m
            );
          }
          return [...prev, ev.message];
        });
        setTimeout(() => scrollToBottom(true), 40);
        if (ev.message.senderId !== myId) {
          setPartnerTyping(false);
          void markConversationRead(session, convId)
            .then(() => onConversationRead(convId))
            .catch(() => {});
        }
      } else if (ev.type === 'chat:typing' && ev.conversationId === convId && ev.userId === partnerId) {
        setPartnerTyping(ev.isTyping);
        if (partnerTypingTimerRef.current) clearTimeout(partnerTypingTimerRef.current);
        if (ev.isTyping) {
          partnerTypingTimerRef.current = window.setTimeout(() => setPartnerTyping(false), 4000);
        }
      } else if (ev.type === 'chat:read' && ev.conversationId === convId && ev.readerId === partnerId) {
        setMessages((prev) =>
          prev.map((m) =>
            m.senderId === myId && !m.readBy.includes(partnerId)
              ? { ...m, readBy: [...m.readBy, partnerId] }
              : m
          )
        );
      }
    });
    return () => {
      unsub();
      if (partnerTypingTimerRef.current) clearTimeout(partnerTypingTimerRef.current);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    };
  }, [convId, myId, partnerId, session, onConversationRead, scrollToBottom]);

  const loadOlder = async () => {
    if (!hasMore || loadingOlder || messages.length === 0) return;
    setLoadingOlder(true);
    const prevScrollHeight = listRef.current?.scrollHeight ?? 0;
    try {
      const oldest = messages[0].createdAt;
      const res = await fetchMessages(session, convId, { before: oldest, limit: 30 });
      setMessages((prev) => [...res.messages, ...prev]);
      setHasMore(res.hasMore);
      requestAnimationFrame(() => {
        if (listRef.current) {
          const delta = listRef.current.scrollHeight - prevScrollHeight;
          listRef.current.scrollTop += delta;
        }
      });
    } catch {
      // ignore
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    if (el.scrollTop < 48 && hasMore && !loadingOlder) {
      void loadOlder();
    }
  };

  const emitTyping = (val: string) => {
    setText(val);
    realtimeClient.send({
      type: 'chat:typing',
      conversationId: convId,
      isTyping: val.length > 0,
    });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      realtimeClient.send({ type: 'chat:typing', conversationId: convId, isTyping: false });
    }, 2200);
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawValue = inputRef.current?.value ?? text;
    const trimmed = rawValue.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setError(null);
    setText('');
    if (inputRef.current) inputRef.current.value = '';
    realtimeClient.send({ type: 'chat:typing', conversationId: convId, isTyping: false });
    try {
      const res = await sendChatMessage(session, convId, { text: trimmed });
      if (res.session.accessToken !== session.accessToken) onSessionChange(res.session);
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      onMessageSent(convId, res.message);
      setTimeout(() => scrollToBottom(true), 30);
    } catch (err) {
      setText(trimmed);
      if (inputRef.current) inputRef.current.value = trimmed;
      setError(err instanceof Error ? err.message : 'Не удалось отправить сообщение.');
    } finally {
      setSending(false);
    }
  };

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || sending) return;
    setSending(true);
    setError(null);
    try {
      const dataUrl = await compressPostPhoto(file, 1280, 0.8);
      const res = await sendChatMessage(session, convId, { photoDataUrl: dataUrl });
      if (res.session.accessToken !== session.accessToken) onSessionChange(res.session);
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      onMessageSent(convId, res.message);
      setTimeout(() => scrollToBottom(true), 30);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить фото.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="vh-card overflow-hidden flex flex-col" style={{ height: 'calc(100vh - 210px)', minHeight: 420 }}>
      {/* Chat Header */}
      <div
        className="px-3 py-2.5 border-b flex items-center gap-2.5 shrink-0"
        style={{ borderColor: 'var(--vh-border)' }}
      >
        <button
          type="button"
          onClick={onBack}
          aria-label="Назад к чатам"
          className="w-8 h-8 rounded-xl vh-surface-alt flex items-center justify-center shrink-0"
          style={{ color: 'var(--vh-text-muted)' }}
        >
          <ArrowLeft className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onOpenProfile(partnerId)}
          className="flex items-center gap-2.5 min-w-0 text-left flex-1"
        >
          <div className="relative shrink-0">
            <Avatar
              serverUrl={session.serverUrl}
              src={conversation.partner.avatarUrl}
              name={conversation.partner.displayName}
              size="sm"
            />
            {conversation.partner.isOnline && (
              <span
                className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2"
                style={{ backgroundColor: '#10B981', borderColor: 'var(--vh-surface)' }}
              />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold leading-tight truncate" style={{ color: 'var(--vh-text)' }}>
              {conversation.partner.displayName}
            </p>
            <p
              className="text-[10px] truncate"
              style={{
                color: partnerTyping
                  ? 'var(--vh-accent)'
                  : conversation.partner.isOnline
                  ? '#10B981'
                  : 'var(--vh-text-muted)',
              }}
            >
              {partnerTyping
                ? 'печатает...'
                : formatLastSeen(conversation.partner.isOnline, conversation.partner.lastSeenAt)}
            </p>
          </div>
        </button>
      </div>

      {/* Messages Area */}
      <div
        ref={listRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-3 py-3 space-y-2"
        style={{ backgroundColor: 'var(--vh-bg)' }}
      >
        {hasMore && (
          <div className="flex justify-center pb-1">
            <button
              type="button"
              onClick={() => void loadOlder()}
              disabled={loadingOlder}
              className="px-3 py-1 rounded-full text-[10px] font-semibold vh-surface-alt"
              style={{ color: 'var(--vh-text-muted)' }}
            >
              {loadingOlder ? 'Загрузка...' : 'Показать ранние сообщения'}
            </button>
          </div>
        )}

        {loading ? (
          <div className="h-full flex items-center justify-center text-xs gap-2" style={{ color: 'var(--vh-text-muted)' }}>
            <Loader2 className="w-4 h-4 animate-spin" /> Загрузка...
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-center px-6" style={{ color: 'var(--vh-text-muted)' }}>
            Напиши первое сообщение, чтобы начать диалог!
          </div>
        ) : (
          messages.map((m) => {
            const isMine = m.senderId === myId;
            const isRead = isMine && m.readBy.includes(partnerId);
            const fullPhoto = m.photoUrl ? resolveMediaUrl(session.serverUrl, m.photoUrl) : null;
            const timeStr = new Date(m.createdAt).toLocaleTimeString('ru-RU', {
              hour: '2-digit',
              minute: '2-digit',
            });
            return (
              <div
                key={m.id}
                className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[80%] rounded-2xl px-3 py-2 space-y-1 border ${
                    isMine ? 'rounded-br-sm' : 'rounded-bl-sm'
                  }`}
                  style={{
                    backgroundColor: isMine ? 'var(--vh-accent)' : 'var(--vh-surface)',
                    borderColor: isMine ? 'var(--vh-accent)' : 'var(--vh-border)',
                    color: isMine ? 'var(--vh-accent-fg)' : 'var(--vh-text)',
                  }}
                >
                  {fullPhoto && (
                    <button
                      type="button"
                      onClick={() => onOpenLightbox([fullPhoto], 0)}
                      className="block rounded-xl overflow-hidden max-w-[220px]"
                    >
                      <img src={fullPhoto} alt="Фото" className="w-full max-h-60 object-cover" />
                    </button>
                  )}
                  {m.text && (
                    <p className="text-xs leading-relaxed whitespace-pre-wrap break-words">
                      {m.text}
                    </p>
                  )}
                  <div
                    className={`flex items-center gap-1 text-[9px] tabular-nums ${
                      isMine ? 'justify-end opacity-80' : 'justify-end opacity-60'
                    }`}
                  >
                    <span>{timeStr}</span>
                    {isMine && (
                      m.deliveryStatus === 'pending' || m.deliveryStatus === 'syncing' ? (
                        <Clock className="w-3 h-3 opacity-80" />
                      ) : m.deliveryStatus === 'failed' ? (
                        <AlertCircle className="w-3 h-3" />
                      ) : isRead ? (
                        <CheckCheck className="w-3 h-3" />
                      ) : (
                        <Check className="w-3 h-3" />
                      )
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <p className="text-[10px] px-3 py-1" style={{ backgroundColor: 'var(--vh-danger-soft)', color: 'var(--vh-danger)' }}>
          {error}
        </p>
      )}

      {/* Input Bar */}
      <form
        onSubmit={handleSendText}
        className="p-2.5 border-t flex items-center gap-2 shrink-0"
        style={{ borderColor: 'var(--vh-border)', backgroundColor: 'var(--vh-surface)' }}
      >
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handlePickPhoto}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={sending}
          aria-label="Прикрепить фото"
          className="w-10 h-10 rounded-xl vh-surface-alt flex items-center justify-center shrink-0 disabled:opacity-40"
          style={{ color: 'var(--vh-accent)' }}
        >
          <ImagePlus className="w-4 h-4" />
        </button>

        <input
          ref={inputRef}
          type="text"
          value={text}
          onChange={(e) => emitTyping(e.target.value)}
          onCompositionUpdate={(e) => emitTyping(e.currentTarget.value)}
          onCompositionEnd={(e) => emitTyping(e.currentTarget.value)}
          enterKeyHint="send"
          placeholder="Сообщение..."
          maxLength={2000}
          className="flex-1 h-10 px-3 rounded-xl text-xs border outline-none"
          style={{
            backgroundColor: 'var(--vh-surface-alt)',
            borderColor: 'var(--vh-border)',
            color: 'var(--vh-text)',
          }}
        />

        <button
          type="submit"
          disabled={sending}
          aria-label="Отправить"
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-opacity ${
            !text.trim() || sending ? 'opacity-40' : ''
          }`}
          style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
