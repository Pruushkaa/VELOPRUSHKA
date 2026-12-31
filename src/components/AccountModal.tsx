import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  CloudDownload,
  CloudUpload,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  RefreshCw,
  Server,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  EMAIL_REGEX,
  changePassword,
  checkServerHealth,
  confirmPasswordReset,
  fetchFriends,
  getSavedServerUrl,
  hasLocalUserData,
  loginAccount,
  logoutAccount,
  pullSyncData,
  pushSyncData,
  registerAccount,
  requestPasswordReset,
  saveServerUrl,
} from '../services/auth';
import type { AuthSession, FriendSummary } from '../types';

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
  session: AuthSession | null;
  onSessionChange: (session: AuthSession | null) => void;
  initialResetToken?: string | null;
}

type AuthTab = 'login' | 'register' | 'forgot';
type SignedInTab = 'profile' | 'security' | 'friends';

function formatSyncTime(iso?: string | null): string {
  if (!iso) return 'ещё не синхронизировано';
  try {
    return new Date(iso).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function AccountModal({
  open,
  onClose,
  session,
  onSessionChange,
  initialResetToken,
}: AccountModalProps) {
  const [authTab, setAuthTab] = useState<AuthTab>(initialResetToken ? 'forgot' : 'login');
  const [signedInTab, setSignedInTab] = useState<SignedInTab>('profile');
  const [serverUrl, setServerUrl] = useState(getSavedServerUrl());
  const [showServerInput, setShowServerInput] = useState(false);

  // Auth form fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  // Forgot/reset password fields
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>(
    initialResetToken ? 'confirm' : 'request'
  );
  const [resetToken, setResetToken] = useState(initialResetToken || '');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');

  // Change password fields
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');

  // Conflict prompt when both local & cloud data exist after login
  const [syncChoicePending, setSyncChoicePending] = useState(false);

  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [friendsLoading, setFriendsLoading] = useState(false);

  const loadFriends = useCallback(async () => {
    if (!session) return;
    setFriendsLoading(true);
    try {
      const { friends: list, session: next } = await fetchFriends(session);
      if (next.accessToken !== session.accessToken) onSessionChange(next);
      setFriends(list);
    } catch (err) {
      setStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Не удалось загрузить список друзей.',
      });
    } finally {
      setFriendsLoading(false);
    }
  }, [session, onSessionChange]);

  useEffect(() => {
    if (!open) return;
    setStatus(null);
    setServerUrl(session?.serverUrl || getSavedServerUrl());
    if (initialResetToken && !session) {
      setAuthTab('forgot');
      setResetStep('confirm');
      setResetToken(initialResetToken);
    }
  }, [open, session, initialResetToken]);

  useEffect(() => {
    if (open && session && signedInTab === 'friends') {
      void loadFriends();
    }
  }, [open, session, signedInTab, loadFriends]);

  const handleTestServer = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const clean = saveServerUrl(serverUrl);
      setServerUrl(clean);
      const health = await checkServerHealth(clean);
      setStatus({
        type: 'ok',
        text: `Сервер на связи! Пользователей: ${health.usersCount}${
          health.inviteRequired ? ' · нужен код приглашения' : ''
        }`,
      });
    } catch (err) {
      setStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Сервер недоступен.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      setStatus({ type: 'err', text: 'Введите корректный email (например, name@example.com).' });
      return;
    }
    if (authTab === 'register') {
      if (password.length < 8) {
        setStatus({ type: 'err', text: 'Пароль должен быть не короче 8 символов.' });
        return;
      }
      if (password !== confirmPassword) {
        setStatus({ type: 'err', text: 'Пароли не совпадают.' });
        return;
      }
    } else if (!password) {
      setStatus({ type: 'err', text: 'Введите пароль.' });
      return;
    }

    setBusy(true);
    try {
      const cleanUrl = saveServerUrl(serverUrl);
      setServerUrl(cleanUrl);
      const hasLocal = await hasLocalUserData();

      if (authTab === 'register') {
        let newSession = await registerAccount({
          serverUrl: cleanUrl,
          email: normalizedEmail,
          password,
          displayName: displayName.trim() || undefined,
          inviteCode: inviteCode.trim() || undefined,
          remember: rememberMe,
        });
        if (hasLocal) {
          try {
            newSession = await pushSyncData(newSession);
            setStatus({
              type: 'ok',
              text: `Аккаунт ${newSession.user.email} создан, локальные данные перенесены в облако!`,
            });
          } catch {
            setStatus({
              type: 'ok',
              text: `Аккаунт ${newSession.user.email} создан!`,
            });
          }
        } else {
          setStatus({ type: 'ok', text: `Аккаунт ${newSession.user.email} создан!` });
        }
        onSessionChange(newSession);
        setPassword('');
        setConfirmPassword('');
        setSyncChoicePending(false);
        return;
      }

      // Login
      let newSession = await loginAccount({
        serverUrl: cleanUrl,
        email: normalizedEmail,
        password,
        remember: rememberMe,
      });

      if (newSession.user.hasCloudData && !hasLocal) {
        const pulled = await pullSyncData(newSession);
        newSession = pulled.session;
        setStatus({
          type: 'ok',
          text: `С возвращением! Данные аккаунта загружены из облака.`,
        });
        setSyncChoicePending(false);
      } else if (!newSession.user.hasCloudData && hasLocal) {
        newSession = await pushSyncData(newSession);
        setStatus({
          type: 'ok',
          text: `С возвращением! Ваши локальные данные сохранены в аккаунт.`,
        });
        setSyncChoicePending(false);
      } else if (newSession.user.hasCloudData && hasLocal) {
        setSyncChoicePending(true);
        setStatus({
          type: 'ok',
          text: 'Вход выполнен! Есть данные и на устройстве, и в облаке — выбери, какие оставить.',
        });
      } else {
        setStatus({ type: 'ok', text: `С возвращением, ${newSession.user.displayName}!` });
        setSyncChoicePending(false);
      }

      onSessionChange(newSession);
      setPassword('');
    } catch (err) {
      setStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Ошибка авторизации.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus(null);
    const normalizedEmail = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      setStatus({ type: 'err', text: 'Введите корректный email.' });
      return;
    }
    setBusy(true);
    try {
      const cleanUrl = saveServerUrl(serverUrl);
      const res = await requestPasswordReset(cleanUrl, normalizedEmail);
      setResetStep('confirm');
      setStatus({ type: 'ok', text: res.message });
    } catch (err) {
      setStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Не удалось запросить сброс пароля.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus(null);
    if (!resetToken.trim()) {
      setStatus({ type: 'err', text: 'Вставьте токен сброса из ссылки.' });
      return;
    }
    if (resetNewPassword.length < 8) {
      setStatus({ type: 'err', text: 'Новый пароль должен быть не короче 8 символов.' });
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setStatus({ type: 'err', text: 'Пароли не совпадают.' });
      return;
    }
    setBusy(true);
    try {
      const cleanUrl = saveServerUrl(serverUrl);
      const res = await confirmPasswordReset(cleanUrl, resetToken, resetNewPassword);
      setStatus({ type: 'ok', text: res.message });
      setResetToken('');
      setResetNewPassword('');
      setResetConfirmPassword('');
      setResetStep('request');
      setAuthTab('login');
      if (window.location.search.includes('reset_token=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch (err) {
      setStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Не удалось сбросить пароль.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setStatus(null);
    if (!currentPassword) {
      setStatus({ type: 'err', text: 'Введите текущий пароль.' });
      return;
    }
    if (newPassword.length < 8) {
      setStatus({ type: 'err', text: 'Новый пароль должен быть не короче 8 символов.' });
      return;
    }
    if (newPassword !== newPasswordConfirm) {
      setStatus({ type: 'err', text: 'Новые пароли не совпадают.' });
      return;
    }
    setBusy(true);
    try {
      const updated = await changePassword(session, currentPassword, newPassword);
      onSessionChange(updated);
      setCurrentPassword('');
      setNewPassword('');
      setNewPasswordConfirm('');
      setStatus({
        type: 'ok',
        text: 'Пароль обновлён. Остальные сессии отозваны.',
      });
    } catch (err) {
      setStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Не удалось сменить пароль.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePush = async () => {
    if (!session) return;
    setBusy(true);
    setStatus(null);
    try {
      const updated = await pushSyncData(session);
      onSessionChange(updated);
      setSyncChoicePending(false);
      setStatus({ type: 'ok', text: 'Данные отправлены в облако на NAS.' });
    } catch (err) {
      setStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Не удалось отправить данные.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePull = async () => {
    if (!session) return;
    setBusy(true);
    setStatus(null);
    try {
      const { session: updated } = await pullSyncData(session);
      onSessionChange(updated);
      setSyncChoicePending(false);
      setStatus({ type: 'ok', text: 'Локальные данные обновлены из облака!' });
    } catch (err) {
      setStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Не удалось загрузить данные.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    if (!session) return;
    setBusy(true);
    await logoutAccount(session);
    onSessionChange(null);
    setFriends([]);
    setSyncChoicePending(false);
    setBusy(false);
    setStatus(null);
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className="relative w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 safe-pb shadow-2xl max-h-[88vh] overflow-y-auto"
            style={{ backgroundColor: 'var(--vh-surface)', border: '1px solid var(--vh-border)' }}
          >
            <div className="flex items-center justify-between mb-4">
              <div className="min-w-0">
                <h2 className="font-display text-2xl font-semibold" style={{ color: 'var(--vh-text)' }}>
                  {session ? 'Аккаунт' : authTab === 'forgot' ? 'Сброс пароля' : 'Аккаунт для друзей'}
                </h2>
                <p className="text-xs truncate" style={{ color: 'var(--vh-text-muted)' }}>
                  {session
                    ? `${session.user.email} · облако NAS`
                    : 'Синхронизация гаража, поездок и список друзей'}
                </p>
              </div>
              <button
                onClick={onClose}
                aria-label="Закрыть"
                className="w-8 h-8 rounded-full vh-surface-alt flex items-center justify-center shrink-0"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!session ? (
              <div className="space-y-4">
                {authTab !== 'forgot' ? (
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl vh-surface-alt">
                    {(
                      [
                        { id: 'login', label: 'Вход' },
                        { id: 'register', label: 'Регистрация' },
                      ] as const
                    ).map((t) => {
                      const active = authTab === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setAuthTab(t.id);
                            setStatus(null);
                          }}
                          className="py-2 rounded-xl text-xs font-semibold transition"
                          style={{
                            backgroundColor: active ? 'var(--vh-surface)' : 'transparent',
                            color: active ? 'var(--vh-text)' : 'var(--vh-text-muted)',
                          }}
                        >
                          {t.label}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('login');
                      setStatus(null);
                    }}
                    className="text-xs font-semibold"
                    style={{ color: 'var(--vh-accent)' }}
                  >
                    ← Вернуться ко входу
                  </button>
                )}

                {authTab === 'forgot' ? (
                  resetStep === 'request' ? (
                    <form onSubmit={handleRequestReset} className="space-y-3">
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--vh-text-muted)' }}>
                        Укажи email аккаунта. В режиме без SMTP ссылка и токен сброса появятся в
                        логах сервера (`docker logs veloprushka-api`).
                      </p>
                      <div>
                        <label
                          className="block text-[11px] font-semibold mb-1"
                          style={{ color: 'var(--vh-text-muted)' }}
                        >
                          Email
                        </label>
                        <input
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="name@example.com"
                          autoComplete="email"
                          required
                          className="w-full h-11 px-3.5 rounded-xl text-sm outline-none border"
                          style={{
                            backgroundColor: 'var(--vh-surface-alt)',
                            borderColor: 'var(--vh-border)',
                            color: 'var(--vh-text)',
                          }}
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full h-11 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
                        style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
                      >
                        <KeyRound className="w-4 h-4" />
                        {busy ? 'Отправляем...' : 'Создать ссылку сброса'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setResetStep('confirm')}
                        className="w-full text-[11px] font-semibold py-1"
                        style={{ color: 'var(--vh-text-muted)' }}
                      >
                        У меня уже есть токен сброса
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleConfirmReset} className="space-y-3">
                      <div>
                        <label
                          className="block text-[11px] font-semibold mb-1"
                          style={{ color: 'var(--vh-text-muted)' }}
                        >
                          Токен сброса
                        </label>
                        <input
                          type="text"
                          value={resetToken}
                          onChange={(e) => setResetToken(e.target.value)}
                          placeholder="вставь токен из ссылки"
                          required
                          className="w-full h-11 px-3.5 rounded-xl text-xs font-mono outline-none border"
                          style={{
                            backgroundColor: 'var(--vh-surface-alt)',
                            borderColor: 'var(--vh-border)',
                            color: 'var(--vh-text)',
                          }}
                        />
                      </div>
                      <div>
                        <label
                          className="block text-[11px] font-semibold mb-1"
                          style={{ color: 'var(--vh-text-muted)' }}
                        >
                          Новый пароль (минимум 8 символов)
                        </label>
                        <input
                          type="password"
                          value={resetNewPassword}
                          onChange={(e) => setResetNewPassword(e.target.value)}
                          placeholder="минимум 8 символов"
                          autoComplete="new-password"
                          minLength={8}
                          required
                          className="w-full h-11 px-3.5 rounded-xl text-sm outline-none border"
                          style={{
                            backgroundColor: 'var(--vh-surface-alt)',
                            borderColor: 'var(--vh-border)',
                            color: 'var(--vh-text)',
                          }}
                        />
                      </div>
                      <div>
                        <label
                          className="block text-[11px] font-semibold mb-1"
                          style={{ color: 'var(--vh-text-muted)' }}
                        >
                          Подтверждение нового пароля
                        </label>
                        <input
                          type="password"
                          value={resetConfirmPassword}
                          onChange={(e) => setResetConfirmPassword(e.target.value)}
                          placeholder="повтори новый пароль"
                          autoComplete="new-password"
                          minLength={8}
                          required
                          className="w-full h-11 px-3.5 rounded-xl text-sm outline-none border"
                          style={{
                            backgroundColor: 'var(--vh-surface-alt)',
                            borderColor: 'var(--vh-border)',
                            color: 'var(--vh-text)',
                          }}
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full h-11 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
                        style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
                      >
                        <KeyRound className="w-4 h-4" />
                        {busy ? 'Сохраняем...' : 'Установить новый пароль'}
                      </button>
                    </form>
                  )
                ) : (
                  <form onSubmit={handleAuthSubmit} className="space-y-3" noValidate>
                    <div>
                      <label
                        className="block text-[11px] font-semibold mb-1"
                        style={{ color: 'var(--vh-text-muted)' }}
                      >
                        Email
                      </label>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@example.com"
                        autoCapitalize="none"
                        autoComplete="email"
                        required
                        className="w-full h-11 px-3.5 rounded-xl text-sm outline-none border"
                        style={{
                          backgroundColor: 'var(--vh-surface-alt)',
                          borderColor: 'var(--vh-border)',
                          color: 'var(--vh-text)',
                        }}
                      />
                    </div>

                    {authTab === 'register' && (
                      <div>
                        <label
                          className="block text-[11px] font-semibold mb-1"
                          style={{ color: 'var(--vh-text-muted)' }}
                        >
                          Имя (необязательно, видно друзьям)
                        </label>
                        <input
                          type="text"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="Лёва"
                          className="w-full h-11 px-3.5 rounded-xl text-sm outline-none border"
                          style={{
                            backgroundColor: 'var(--vh-surface-alt)',
                            borderColor: 'var(--vh-border)',
                            color: 'var(--vh-text)',
                          }}
                        />
                      </div>
                    )}

                    <div>
                      <label
                        className="block text-[11px] font-semibold mb-1"
                        style={{ color: 'var(--vh-text-muted)' }}
                      >
                        Пароль{authTab === 'register' ? ' (минимум 8 символов)' : ''}
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={authTab === 'register' ? 'минимум 8 символов' : 'введи пароль'}
                          autoComplete={authTab === 'login' ? 'current-password' : 'new-password'}
                          required
                          className="w-full h-11 pl-3.5 pr-11 rounded-xl text-sm outline-none border"
                          style={{
                            backgroundColor: 'var(--vh-surface-alt)',
                            borderColor: 'var(--vh-border)',
                            color: 'var(--vh-text)',
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1"
                          style={{ color: 'var(--vh-text-muted)' }}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {authTab === 'register' && (
                      <>
                        <div>
                          <label
                            className="block text-[11px] font-semibold mb-1"
                            style={{ color: 'var(--vh-text-muted)' }}
                          >
                            Подтверждение пароля
                          </label>
                          <input
                            type={showPassword ? 'text' : 'password'}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="повтори пароль"
                            autoComplete="new-password"
                            required
                            className="w-full h-11 px-3.5 rounded-xl text-sm outline-none border"
                            style={{
                              backgroundColor: 'var(--vh-surface-alt)',
                              borderColor: 'var(--vh-border)',
                              color: 'var(--vh-text)',
                            }}
                          />
                        </div>

                        <div>
                          <label
                            className="block text-[11px] font-semibold mb-1"
                            style={{ color: 'var(--vh-text-muted)' }}
                          >
                            Код приглашения (если нужен)
                          </label>
                          <input
                            type="text"
                            value={inviteCode}
                            onChange={(e) => setInviteCode(e.target.value)}
                            placeholder="спроси у Димы"
                            autoCapitalize="none"
                            className="w-full h-11 px-3.5 rounded-xl text-sm outline-none border"
                            style={{
                              backgroundColor: 'var(--vh-surface-alt)',
                              borderColor: 'var(--vh-border)',
                              color: 'var(--vh-text)',
                            }}
                          />
                        </div>
                      </>
                    )}

                    <div className="flex items-center justify-between pt-0.5">
                      <label
                        className="flex items-center gap-2 text-xs cursor-pointer select-none"
                        style={{ color: 'var(--vh-text-muted)' }}
                      >
                        <input
                          type="checkbox"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          className="rounded accent-current"
                        />
                        Запомнить меня
                      </label>

                      {authTab === 'login' && (
                        <button
                          type="button"
                          onClick={() => {
                            setAuthTab('forgot');
                            setResetStep('request');
                            setStatus(null);
                          }}
                          className="text-xs font-semibold"
                          style={{ color: 'var(--vh-accent)' }}
                        >
                          Забыли пароль?
                        </button>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full h-11 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
                      style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
                    >
                      <User className="w-4 h-4" />
                      {busy
                        ? 'Подожди...'
                        : authTab === 'login'
                          ? 'Войти'
                          : 'Создать аккаунт'}
                    </button>
                  </form>
                )}

                <div className="vh-surface-alt rounded-2xl p-3 space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowServerInput((v) => !v)}
                    className="w-full flex items-center justify-between text-xs font-semibold"
                    style={{ color: 'var(--vh-text-muted)' }}
                  >
                    <span className="flex items-center gap-2">
                      <Server className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
                      Адрес сервера
                    </span>
                    <span className="truncate max-w-[170px] font-normal">{serverUrl}</span>
                  </button>

                  {showServerInput && (
                    <div className="flex gap-2 pt-1">
                      <input
                        type="url"
                        value={serverUrl}
                        onChange={(e) => setServerUrl(e.target.value)}
                        placeholder="https://velo.kdnfx.space"
                        className="flex-1 h-9 px-3 rounded-lg text-xs outline-none border"
                        style={{
                          backgroundColor: 'var(--vh-surface)',
                          borderColor: 'var(--vh-border)',
                          color: 'var(--vh-text)',
                        }}
                      />
                      <button
                        type="button"
                        onClick={handleTestServer}
                        disabled={busy}
                        className="h-9 px-3 rounded-lg text-xs font-semibold border shrink-0"
                        style={{
                          backgroundColor: 'var(--vh-surface)',
                          borderColor: 'var(--vh-border)',
                          color: 'var(--vh-text)',
                        }}
                      >
                        Проверить
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl vh-surface-alt">
                  {(
                    [
                      { id: 'profile', label: 'Профиль' },
                      { id: 'security', label: 'Пароль' },
                      { id: 'friends', label: 'Друзья' },
                    ] as const
                  ).map((t) => {
                    const active = signedInTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setSignedInTab(t.id);
                          setStatus(null);
                        }}
                        className="py-2 rounded-xl text-xs font-semibold transition"
                        style={{
                          backgroundColor: active ? 'var(--vh-surface)' : 'transparent',
                          color: active ? 'var(--vh-text)' : 'var(--vh-text-muted)',
                        }}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>

                {signedInTab === 'profile' && (
                  <div className="space-y-3">
                    <div className="vh-surface-alt rounded-2xl p-4 flex items-center gap-3">
                      <div
                        className="w-11 h-11 rounded-full flex items-center justify-center font-display text-lg font-bold shrink-0"
                        style={{
                          backgroundColor: 'var(--vh-accent-soft)',
                          color: 'var(--vh-accent)',
                        }}
                      >
                        {session.user.displayName.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold truncate" style={{ color: 'var(--vh-text)' }}>
                          {session.user.displayName}
                        </p>
                        <p className="text-[11px] truncate" style={{ color: 'var(--vh-text-muted)' }}>
                          {session.user.email}
                        </p>
                        <p className="text-[11px] mt-0.5" style={{ color: 'var(--vh-text-soft)' }}>
                          Синхронизация: {formatSyncTime(session.user.lastSyncedAt)}
                        </p>
                      </div>
                    </div>

                    {syncChoicePending && (
                      <div
                        className="rounded-2xl p-3 text-xs border"
                        style={{
                          backgroundColor: 'var(--vh-accent-soft)',
                          borderColor: 'var(--vh-accent)',
                          color: 'var(--vh-text)',
                        }}
                      >
                        Обнаружены данные и локально, и в облаке. Выбери нужное действие ниже:
                      </div>
                    )}

                    <button
                      onClick={handlePush}
                      disabled={busy}
                      className="w-full h-11 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
                      style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
                    >
                      <CloudUpload className="w-4 h-4" />
                      {busy ? 'Синхронизация...' : 'Сохранить данные в облако'}
                    </button>

                    <button
                      onClick={handlePull}
                      disabled={busy}
                      className="w-full h-11 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--vh-surface-alt)',
                        border: '1px solid var(--vh-border)',
                        color: 'var(--vh-text)',
                      }}
                    >
                      <CloudDownload className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
                      Загрузить данные из облака
                    </button>

                    <button
                      onClick={handleLogout}
                      disabled={busy}
                      className="w-full h-10 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 transition disabled:opacity-50"
                      style={{ color: 'var(--vh-danger)' }}
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Выйти из аккаунта
                    </button>
                  </div>
                )}

                {signedInTab === 'security' && (
                  <form onSubmit={handleChangePassword} className="space-y-3" noValidate>
                    <div>
                      <label
                        className="block text-[11px] font-semibold mb-1"
                        style={{ color: 'var(--vh-text-muted)' }}
                      >
                        Текущий пароль
                      </label>
                      <input
                        type="password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        autoComplete="current-password"
                        required
                        className="w-full h-11 px-3.5 rounded-xl text-sm outline-none border"
                        style={{
                          backgroundColor: 'var(--vh-surface-alt)',
                          borderColor: 'var(--vh-border)',
                          color: 'var(--vh-text)',
                        }}
                      />
                    </div>
                    <div>
                      <label
                        className="block text-[11px] font-semibold mb-1"
                        style={{ color: 'var(--vh-text-muted)' }}
                      >
                        Новый пароль (минимум 8 символов)
                      </label>
                      <input
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        autoComplete="new-password"
                        required
                        className="w-full h-11 px-3.5 rounded-xl text-sm outline-none border"
                        style={{
                          backgroundColor: 'var(--vh-surface-alt)',
                          borderColor: 'var(--vh-border)',
                          color: 'var(--vh-text)',
                        }}
                      />
                    </div>
                    <div>
                      <label
                        className="block text-[11px] font-semibold mb-1"
                        style={{ color: 'var(--vh-text-muted)' }}
                      >
                        Подтверждение нового пароля
                      </label>
                      <input
                        type="password"
                        value={newPasswordConfirm}
                        onChange={(e) => setNewPasswordConfirm(e.target.value)}
                        autoComplete="new-password"
                        required
                        className="w-full h-11 px-3.5 rounded-xl text-sm outline-none border"
                        style={{
                          backgroundColor: 'var(--vh-surface-alt)',
                          borderColor: 'var(--vh-border)',
                          color: 'var(--vh-text)',
                        }}
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full h-11 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
                      style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
                    >
                      <KeyRound className="w-4 h-4" />
                      {busy ? 'Обновляем...' : 'Сменить пароль'}
                    </button>
                  </form>
                )}

                {signedInTab === 'friends' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <p
                        className="text-xs font-semibold flex items-center gap-1.5"
                        style={{ color: 'var(--vh-text-muted)' }}
                      >
                        <Users className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
                        Участники ({friends.length})
                      </p>
                      <button
                        type="button"
                        onClick={() => void loadFriends()}
                        disabled={friendsLoading}
                        className="text-xs font-semibold flex items-center gap-1"
                        style={{ color: 'var(--vh-accent)' }}
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${friendsLoading ? 'animate-spin' : ''}`} />
                        Обновить
                      </button>
                    </div>

                    {friendsLoading && friends.length === 0 ? (
                      <p className="text-xs text-center py-6" style={{ color: 'var(--vh-text-muted)' }}>
                        Загрузка списка друзей...
                      </p>
                    ) : friends.length === 0 ? (
                      <p className="text-xs text-center py-6" style={{ color: 'var(--vh-text-muted)' }}>
                        Пока никого нет. Позови друзей по коду приглашения!
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {friends.map((f, idx) => (
                          <div
                            key={f.id}
                            className="vh-surface-alt rounded-2xl p-3 flex items-center gap-3 border"
                            style={{
                              borderColor: f.isMe ? 'var(--vh-accent)' : 'transparent',
                            }}
                          >
                            <span
                              className="w-6 text-center text-xs font-bold tabular-nums"
                              style={{ color: 'var(--vh-text-soft)' }}
                            >
                              {idx + 1}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold truncate" style={{ color: 'var(--vh-text)' }}>
                                {f.displayName}
                                {f.isMe ? ' (ты)' : ''}
                              </p>
                              <p className="text-[11px] truncate" style={{ color: 'var(--vh-text-muted)' }}>
                                {f.bikeName || 'Без велосипеда'}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="text-xs font-bold tabular-nums" style={{ color: 'var(--vh-text)' }}>
                                {f.totalKm.toLocaleString('ru-RU')} км
                              </p>
                              <p className="text-[10px] tabular-nums" style={{ color: 'var(--vh-text-muted)' }}>
                                поездок: {f.ridesCount}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {status && (
              <div
                className="mt-4 flex items-start gap-2 rounded-xl p-3 text-xs border"
                style={{
                  backgroundColor: status.type === 'ok' ? 'var(--vh-ok-soft)' : 'var(--vh-danger-soft)',
                  borderColor: status.type === 'ok' ? 'var(--vh-ok)' : 'var(--vh-danger)',
                  color: status.type === 'ok' ? 'var(--vh-ok)' : 'var(--vh-danger)',
                }}
              >
                {status.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{status.text}</span>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
