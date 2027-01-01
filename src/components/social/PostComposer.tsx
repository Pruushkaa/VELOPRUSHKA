import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Bike, Check, ImagePlus, Send, Trash2, X } from 'lucide-react';
import { CONDITION_LABELS, db } from '../../db';
import { MAX_POST_PHOTOS, compressPostPhoto } from '../../services/imageUtils';
import { trimTrackForPrivacy } from '../../services/rideAnalytics';
import { resolveMediaUrl } from '../../services/social';
import type { PostRideCard, SocialPost } from '../../types';

interface PostComposerProps {
  serverUrl: string;
  editingPost?: SocialPost | null;
  onCancelEdit?: () => void;
  onSubmit: (payload: {
    text: string;
    newPhotos: string[];
    keepPhotos: string[];
    rideCard: PostRideCard | null;
  }) => Promise<void>;
}

export function PostComposer({
  serverUrl,
  editingPost,
  onCancelEdit,
  onSubmit,
}: PostComposerProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [text, setText] = useState(editingPost?.text ?? '');
  const [keepPhotos, setKeepPhotos] = useState<string[]>(editingPost?.photos ?? []);
  const [newPhotos, setNewPhotos] = useState<string[]>([]);
  const [rideCard, setRideCard] = useState<PostRideCard | null>(editingPost?.rideCard ?? null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rides = useLiveQuery(async () => {
    const list = await db.rides.toArray();
    return list.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
  }, []);
  const bikes = useLiveQuery(() => db.bikes.toArray(), []);
  const settings = useLiveQuery(() => db.settings.get('default'), []);

  const totalPhotos = keepPhotos.length + newPhotos.length;

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    setError(null);

    const remaining = MAX_POST_PHOTOS - totalPhotos;
    if (remaining <= 0) {
      setError(`Можно прикрепить не более ${MAX_POST_PHOTOS} фото.`);
      return;
    }

    const toProcess = files.slice(0, remaining);
    if (files.length > remaining) {
      setError(`Добавлено ${remaining} фото (лимит ${MAX_POST_PHOTOS} шт.).`);
    }

    setCompressing(true);
    try {
      const compressed: string[] = [];
      for (const file of toProcess) {
        const dataUrl = await compressPostPhoto(file, 1280, 0.8);
        compressed.push(dataUrl);
      }
      setNewPhotos((prev) => [...prev, ...compressed]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка обработки фото.');
    } finally {
      setCompressing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() && totalPhotos === 0 && !rideCard) {
      setError('Напиши текст, прикрепи фото или карточку поездки.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        text: text.trim(),
        newPhotos,
        keepPhotos,
        rideCard,
      });
      if (!editingPost) {
        setText('');
        setKeepPhotos([]);
        setNewPhotos([]);
        setRideCard(null);
        setPickerOpen(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить пост.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelectRide = (rideId: number) => {
    const ride = rides?.find((r) => r.id === rideId);
    if (!ride) return;
    const bike = bikes?.find((b) => b.id === ride.bikeId);
    const trimMeters = settings?.privacyTrimMeters ?? 0;
    const trimmedTrack =
      ride.track && ride.track.length >= 2
        ? (trimMeters > 0 ? trimTrackForPrivacy(ride.track, trimMeters) : ride.track).map(
            (p) => ({ lat: p.lat, lon: p.lon })
          )
        : undefined;
    setRideCard({
      distanceKm: ride.distanceKm,
      avgSpeedKmh: ride.avgSpeedKmh,
      durationSec: ride.durationSec,
      elevationGainM: ride.elevationGainM,
      date: ride.date,
      bikeName: bike?.name,
      condition: ride.condition,
      track: trimmedTrack,
      privacyTrimMeters: trimMeters > 0 ? trimMeters : undefined,
    });
    setPickerOpen(false);
  };

  return (
    <form onSubmit={handleSubmit} className="vh-card p-3.5 space-y-3">
      {editingPost && (
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold" style={{ color: 'var(--vh-accent)' }}>
            Редактирование поста
          </span>
          {onCancelEdit && (
            <button
              type="button"
              onClick={onCancelEdit}
              className="text-[11px] font-semibold flex items-center gap-1"
              style={{ color: 'var(--vh-text-muted)' }}
            >
              <X className="w-3.5 h-3.5" /> Отмена
            </button>
          )}
        </div>
      )}

      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Поделись заездом, маршрутом или фото велосипеда..."
        rows={editingPost ? 3 : 2}
        maxLength={2000}
        className="w-full rounded-xl p-3 text-sm outline-none border resize-none"
        style={{
          backgroundColor: 'var(--vh-surface-alt)',
          borderColor: 'var(--vh-border)',
          color: 'var(--vh-text)',
        }}
      />

      {/* Selected ride card preview */}
      {rideCard && (
        <div
          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border"
          style={{
            backgroundColor: 'var(--vh-accent-soft)',
            borderColor: 'var(--vh-accent-border)',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Bike className="w-4 h-4 shrink-0" style={{ color: 'var(--vh-accent)' }} />
            <div className="text-xs truncate">
              <span className="font-bold tabular-nums" style={{ color: 'var(--vh-text)' }}>
                {rideCard.distanceKm.toFixed(1)} км
              </span>
              {rideCard.avgSpeedKmh ? (
                <span style={{ color: 'var(--vh-text-muted)' }}>
                  {' · '}
                  {rideCard.avgSpeedKmh.toFixed(1)} км/ч
                </span>
              ) : null}
              {rideCard.condition ? (
                <span style={{ color: 'var(--vh-text-muted)' }}>
                  {' · '}
                  {CONDITION_LABELS[rideCard.condition]?.short || rideCard.condition}
                </span>
              ) : null}
              {rideCard.bikeName ? (
                <span className="block text-[10px] truncate" style={{ color: 'var(--vh-text-muted)' }}>
                  {rideCard.bikeName}
                </span>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRideCard(null)}
            aria-label="Убрать поездку"
            className="p-1 rounded-lg"
            style={{ color: 'var(--vh-text-muted)' }}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Photo previews */}
      {totalPhotos > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {keepPhotos.map((url) => {
            const fullUrl = resolveMediaUrl(serverUrl, url) || url;
            return (
              <div key={url} className="relative aspect-square rounded-xl overflow-hidden border" style={{ borderColor: 'var(--vh-border)' }}>
                <img src={fullUrl} alt="Фото" className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => setKeepPhotos((prev) => prev.filter((p) => p !== url))}
                  aria-label="Удалить фото"
                  className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            );
          })}
          {newPhotos.map((dataUrl, idx) => (
            <div key={`new-${idx}`} className="relative aspect-square rounded-xl overflow-hidden border" style={{ borderColor: 'var(--vh-accent-border)' }}>
              <img src={dataUrl} alt={`Новое фото ${idx + 1}`} className="w-full h-full object-cover" />
              <button
                type="button"
                onClick={() => setNewPhotos((prev) => prev.filter((_, i) => i !== idx))}
                aria-label="Удалить фото"
                className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Ride picker dropdown */}
      {pickerOpen && (
        <div
          className="rounded-xl border p-2 space-y-1 max-h-48 overflow-y-auto"
          style={{ backgroundColor: 'var(--vh-surface-alt)', borderColor: 'var(--vh-border)' }}
        >
          {!rides || rides.length === 0 ? (
            <p className="text-[11px] p-2 text-center" style={{ color: 'var(--vh-text-muted)' }}>
              В гараже пока нет сохранённых поездок.
            </p>
          ) : (
            rides.map((r) => {
              const bike = bikes?.find((b) => b.id === r.bikeId);
              const dateStr = new Date(r.date).toLocaleDateString('ru-RU', {
                day: '2-digit',
                month: 'short',
              });
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => r.id && handleSelectRide(r.id)}
                  className="w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between hover:opacity-85 transition text-xs"
                  style={{ backgroundColor: 'var(--vh-surface)', color: 'var(--vh-text)' }}
                >
                  <div className="min-w-0">
                    <span className="font-bold tabular-nums">{r.distanceKm.toFixed(1)} км</span>
                    {r.avgSpeedKmh ? (
                      <span style={{ color: 'var(--vh-text-muted)' }}>
                        {' · '}
                        {r.avgSpeedKmh.toFixed(1)} км/ч
                      </span>
                    ) : null}
                    <span className="block text-[10px] truncate" style={{ color: 'var(--vh-text-muted)' }}>
                      {bike?.name || 'Велосипед'} · {CONDITION_LABELS[r.condition]?.short}
                    </span>
                  </div>
                  <span className="text-[10px] shrink-0" style={{ color: 'var(--vh-text-soft)' }}>
                    {dateStr}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}

      {error && (
        <p className="text-[11px] px-2.5 py-1.5 rounded-lg" style={{ backgroundColor: 'var(--vh-danger-soft)', color: 'var(--vh-danger)' }}>
          {error}
        </p>
      )}

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleFiles}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={compressing || totalPhotos >= MAX_POST_PHOTOS}
            className="h-9 px-3 rounded-xl text-[11px] font-semibold flex items-center gap-1.5 vh-surface-alt disabled:opacity-50"
            style={{ color: 'var(--vh-text)' }}
          >
            <ImagePlus className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
            {compressing ? 'Сжимаем...' : `Фото (${totalPhotos}/${MAX_POST_PHOTOS})`}
          </button>
          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            className="h-9 px-3 rounded-xl text-[11px] font-semibold flex items-center gap-1.5 vh-surface-alt"
            style={{ color: rideCard ? 'var(--vh-accent)' : 'var(--vh-text)' }}
          >
            <Bike className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
            Поездка
          </button>
        </div>

        <button
          type="submit"
          disabled={submitting || compressing}
          className="h-9 px-4 rounded-xl text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
          style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
        >
          {editingPost ? <Check className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
          {submitting ? '...' : editingPost ? 'Сохранить' : 'Опубликовать'}
        </button>
      </div>
    </form>
  );
}
