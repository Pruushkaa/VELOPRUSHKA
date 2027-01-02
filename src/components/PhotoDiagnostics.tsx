import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  HelpCircle,
  ImagePlus,
  ScanLine,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../db';
import { compressPostPhoto } from '../services/imageUtils';
import type { Bike, DiagnosticPartType, DiagnosticRecord, DiagnosticStatus } from '../types';

interface PhotoDiagnosticsProps {
  bike?: Bike;
  records: DiagnosticRecord[];
}

interface SymptomOption {
  id: string;
  label: string;
  severity: 'ok' | 'warn' | 'critical';
}

const PART_CONFIG: Record<
  DiagnosticPartType,
  {
    label: string;
    tip: string;
    symptoms: SymptomOption[];
  }
> = {
  chain: {
    label: 'Цепь',
    tip: 'Снимите цепь сбоку с расстояния 15–20 см под ярким светом.',
    symptoms: [
      { id: 'clean', label: 'Чистая, лёгкий блеск смазки', severity: 'ok' },
      { id: 'dry', label: 'Сухая / пыльная / тусклая', severity: 'warn' },
      { id: 'rust', label: 'Есть рыжие пятна ржавчины', severity: 'warn' },
      { id: 'heavy_rust', label: 'Сильная коррозия / заклинивают звенья', severity: 'critical' },
      { id: 'stretch', label: 'Провисает или калибр > 0.75%', severity: 'critical' },
    ],
  },
  cassette: {
    label: 'Кассета',
    tip: 'Сфотографируйте чистые звёзды кассеты прямо сбоку.',
    symptoms: [
      { id: 'sym', label: 'Зубья ровные, симметричные', severity: 'ok' },
      { id: 'dirty', label: 'Грязь / старая смазка между звёздами', severity: 'warn' },
      { id: 'shark', label: 'Заострённые «акульи плавники»', severity: 'critical' },
      { id: 'skip', label: 'Цепь проскакивает под нагрузкой', severity: 'critical' },
    ],
  },
  tires: {
    label: 'Покрышки',
    tip: 'Снимите центр протектора и боковину при хорошем свете.',
    symptoms: [
      { id: 'tread_ok', label: 'Чёткий протектор, резина эластичная', severity: 'ok' },
      { id: 'center_worn', label: 'Центр заметно подтёрт', severity: 'warn' },
      { id: 'cracks', label: 'Мелкие трещины на боковине', severity: 'warn' },
      { id: 'bald', label: 'Лысый центр / виден корд или грыжа', severity: 'critical' },
    ],
  },
  pads: {
    label: 'Тормозные колодки',
    tip: 'Светите фонариком сверху в щель калипера (левая сторона велосипеда).',
    symptoms: [
      { id: 'thick', label: 'Остаток накладки ≥ 1.5–2 мм', severity: 'ok' },
      { id: 'thin', label: 'Остаток около 1 мм', severity: 'warn' },
      { id: 'squeal', label: 'Свист / слабое торможение', severity: 'warn' },
      { id: 'gone', label: 'Меньше 0.5 мм или металл по диску', severity: 'critical' },
    ],
  },
  brakes: {
    label: 'Тормоза и роторы',
    tip: 'Снимите диск сбоку и зону калипера на предмет потёков масла.',
    symptoms: [
      { id: 'straight', label: 'Ротор ровный, потёков нет', severity: 'ok' },
      { id: 'dark', label: 'Тёмная пыльная дорожка на диске', severity: 'warn' },
      { id: 'rub', label: 'Чиркает / есть глубокие борозды', severity: 'warn' },
      { id: 'leak', label: 'Масло на калипере / ватная ручка', severity: 'critical' },
    ],
  },
};

function getStatusMeta(status: DiagnosticStatus) {
  switch (status) {
    case 'ok':
      return {
        label: 'Норма',
        bg: 'var(--vh-ok-soft)',
        color: 'var(--vh-ok)',
        Icon: CheckCircle2,
      };
    case 'warn':
      return {
        label: 'Нужно ТО',
        bg: 'var(--vh-warn-soft)',
        color: 'var(--vh-warn)',
        Icon: AlertTriangle,
      };
    case 'critical':
      return {
        label: 'Замена!',
        bg: 'var(--vh-danger-soft)',
        color: 'var(--vh-danger)',
        Icon: AlertTriangle,
      };
    default:
      return {
        label: 'Нужно фото',
        bg: 'var(--vh-surface-alt)',
        color: 'var(--vh-text-muted)',
        Icon: HelpCircle,
      };
  }
}

/** Honest client-side surface tone indicator (rust/brightness ratio) — NOT a millimeter measurement. */
async function analyzeImageTone(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const size = 96;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve('Оценка по цвету недоступна');
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        let sumLum = 0;
        let rustPixels = 0;
        const total = size * size;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          sumLum += 0.299 * r + 0.587 * g + 0.114 * b;
          // Rough orange-brown / dry rust hue heuristic
          if (r > 110 && g > 50 && g < 150 && b < 90 && r - b > 45 && r > g) {
            rustPixels++;
          }
        }
        const avgLum = Math.round(sumLum / total);
        const rustPct = Math.round((rustPixels / total) * 100);
        if (avgLum < 45) {
          resolve('Кадр слишком тёмный — лучше переснять со вспышкой.');
        } else if (rustPct >= 14) {
          resolve(`В кадре ~${rustPct}% тёплых рыже-бурых оттенков — проверьте на ржавчину/грязь.`);
        } else {
          resolve(`Освещение хорошее (яркость ${avgLum}/255), явного рыжего налёта немного.`);
        }
      } catch {
        resolve('Не удалось проанализировать оттенок снимка.');
      }
    };
    img.onerror = () => resolve('Не удалось прочитать изображение.');
    img.src = dataUrl;
  });
}

const DIAG_DRAFT_KEY = 'veloprushka_diag_draft_v1';
const DIAG_DRAFT_MAX_AGE_MS = 15 * 60 * 1000;

interface DiagDraft {
  modalOpen: boolean;
  partType: DiagnosticPartType;
  selectedSymptoms: string[];
  savedAt: number;
}

function loadDiagDraft(): DiagDraft | null {
  try {
    const raw = localStorage.getItem(DIAG_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DiagDraft;
    if (!parsed || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > DIAG_DRAFT_MAX_AGE_MS) {
      localStorage.removeItem(DIAG_DRAFT_KEY);
      return null;
    }
    if (!parsed.modalOpen) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveDiagDraft(draft: Omit<DiagDraft, 'savedAt'> | null): void {
  try {
    if (!draft || !draft.modalOpen) {
      localStorage.removeItem(DIAG_DRAFT_KEY);
      return;
    }
    localStorage.setItem(
      DIAG_DRAFT_KEY,
      JSON.stringify({ ...draft, savedAt: Date.now() })
    );
  } catch {
    // ignore storage errors
  }
}

export function PhotoDiagnostics({ bike, records }: PhotoDiagnosticsProps) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const initialDraft = useRef<DiagDraft | null>(loadDiagDraft()).current;
  const [modalOpen, setModalOpen] = useState(() => Boolean(initialDraft?.modalOpen));
  const [partType, setPartType] = useState<DiagnosticPartType>(
    () => initialDraft?.partType ?? 'chain'
  );
  const [photoDataUrl, setPhotoDataUrl] = useState<string>('');
  const [colorHint, setColorHint] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>(
    () => initialDraft?.selectedSymptoms ?? []
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    saveDiagDraft(modalOpen ? { modalOpen, partType, selectedSymptoms } : null);
  }, [modalOpen, partType, selectedSymptoms]);

  const openAnalyzer = (part: DiagnosticPartType) => {
    setPartType(part);
    setPhotoDataUrl('');
    setColorHint('');
    setPhotoError('');
    setSelectedSymptoms([]);
    setModalOpen(true);
  };

  const closeAnalyzer = () => {
    setModalOpen(false);
    setPhotoError('');
    saveDiagDraft(null);
  };

  const triggerPicker = (kind: 'camera' | 'gallery') => {
    setPhotoError('');
    // Persist immediately before Android launches external camera/gallery activity
    saveDiagDraft({ modalOpen: true, partType, selectedSymptoms });
    if (kind === 'camera') cameraRef.current?.click();
    else galleryRef.current?.click();
  };

  const handlePhotoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError('');
    try {
      const compressed = await compressPostPhoto(file, 1024, 0.78);
      setPhotoDataUrl(compressed);
      const hint = await analyzeImageTone(compressed);
      setColorHint(hint);
    } catch (err) {
      setPhotoError(
        err instanceof Error ? err.message : 'Не удалось обработать фото. Попробуйте ещё раз.'
      );
    }
  };

  const toggleSymptom = (id: string) => {
    setSelectedSymptoms((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSaveAnalysis = async () => {
    if (!bike?.id) return;
    setSaving(true);
    try {
      const cfg = PART_CONFIG[partType];
      const chosen = cfg.symptoms.filter((s) => selectedSymptoms.includes(s.id));

      let status: DiagnosticStatus = 'unknown';
      if (chosen.some((c) => c.severity === 'critical')) status = 'critical';
      else if (chosen.some((c) => c.severity === 'warn')) status = 'warn';
      else if (chosen.some((c) => c.severity === 'ok')) status = 'ok';

      const summary =
        status === 'critical'
          ? 'Обнаружены признаки сильного износа'
          : status === 'warn'
          ? 'Рекомендуется обслуживание или проверка'
          : status === 'ok'
          ? 'Визуально в хорошем состоянии'
          : 'Добавлено фото, отметьте признаки для вердикта';

      const recommendation =
        status === 'critical'
          ? 'Не затягивайте: замените деталь или покажите веломастеру.'
          : status === 'warn'
          ? 'Почистите, смажьте или запланируйте проверку инструментом.'
          : status === 'ok'
          ? 'Продолжайте кататься, проверяйте периодически.'
          : 'Отметьте состояние по чек-листу ниже для точной рекомендации.';

      await db.diagnostics.add({
        bikeId: bike.id,
        partType,
        partLabel: cfg.label,
        status,
        summary,
        recommendation,
        photoDataUrl: photoDataUrl || undefined,
        findings: chosen.map((c) => c.label),
        colorHint: colorHint || undefined,
        createdAt: new Date().toISOString(),
      });
      setModalOpen(false);
      saveDiagDraft(null);
    } finally {
      setSaving(false);
    }
  };

  const partOrder: DiagnosticPartType[] = ['chain', 'cassette', 'tires', 'brakes', 'pads'];
  const latestByPart = new Map<DiagnosticPartType, DiagnosticRecord>();
  for (const rec of records) {
    const existing = latestByPart.get(rec.partType);
    if (!existing || rec.createdAt > existing.createdAt) {
      latestByPart.set(rec.partType, rec);
    }
  }

  return (
    <div className="space-y-3">
      {/* Launcher Card */}
      <div className="vh-card p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold flex items-center gap-1.5" style={{ color: 'var(--vh-text)' }}>
              <ScanLine className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
              Чек-лист осмотра
            </h3>
            <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--vh-text-muted)' }}>
              Отмечайте состояние узлов по признакам и прикрепляйте фото для истории ТО.
            </p>
          </div>
        </div>
        <button
          onClick={() => openAnalyzer('chain')}
          className="w-full h-11 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition"
          style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
        >
          <Camera className="w-4 h-4" />
          Добавить осмотр
        </button>
      </div>

      {/* Latest Status Cards */}
      <div className="space-y-2.5">
        {partOrder.map((part) => {
          const rec = latestByPart.get(part);
          const meta = getStatusMeta(rec?.status ?? 'unknown');
          const StatusIcon = meta.Icon;

          return (
            <div key={part} className="vh-card p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-sm font-bold" style={{ color: 'var(--vh-text)' }}>
                      {rec?.partLabel ?? PART_CONFIG[part].label}
                    </h4>
                    <span
                      className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full"
                      style={{ backgroundColor: meta.bg, color: meta.color }}
                    >
                      <StatusIcon className="w-3 h-3" />
                      {meta.label}
                    </span>
                  </div>
                  <p className="text-xs mt-1 font-medium" style={{ color: 'var(--vh-text)' }}>
                    {rec?.summary ?? 'Ещё не проверялось'}
                  </p>
                </div>

                <button
                  onClick={() => openAnalyzer(part)}
                  className="px-2.5 py-1.5 rounded-xl vh-surface-alt text-[11px] font-bold flex items-center gap-1 shrink-0"
                  style={{ color: 'var(--vh-text)' }}
                >
                  <Camera className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
                  Фото
                </button>
              </div>

              {rec && (
                <>
                  <p className="text-[11px] leading-relaxed" style={{ color: 'var(--vh-text-muted)' }}>
                    {rec.recommendation}
                  </p>
                  {rec.colorHint && (
                    <p
                      className="text-[10px] px-2.5 py-1.5 rounded-xl vh-surface-alt flex items-center gap-1.5"
                      style={{ color: 'var(--vh-text-muted)' }}
                    >
                      <Sparkles className="w-3 h-3 shrink-0" style={{ color: 'var(--vh-accent)' }} />
                      {rec.colorHint}
                    </p>
                  )}
                  <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--vh-text-soft)' }}>
                    <span className="tabular-nums">
                      Осмотр: {new Date(rec.createdAt).toLocaleDateString('ru-RU')}
                    </span>
                    {rec.id && (
                      <button
                        onClick={() => db.diagnostics.delete(rec.id!)}
                        className="flex items-center gap-1 hover:opacity-80"
                        style={{ color: 'var(--vh-text-soft)' }}
                      >
                        <Trash2 className="w-3 h-3" />
                        Удалить
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* Analyzer Modal */}
      <AnimatePresence>
        {modalOpen && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={closeAnalyzer}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 320 }}
              className="relative w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 safe-pb shadow-2xl max-h-[90vh] overflow-y-auto space-y-4"
              style={{ backgroundColor: 'var(--vh-surface)', border: '1px solid var(--vh-border)' }}
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-extrabold" style={{ color: 'var(--vh-text)' }}>
                    Чек-лист осмотра
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--vh-text-muted)' }}>
                    {PART_CONFIG[partType].tip}
                  </p>
                </div>
                <button
                  onClick={closeAnalyzer}
                  className="w-8 h-8 rounded-full vh-surface-alt flex items-center justify-center"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Part Selector */}
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
                {partOrder.map((p) => (
                  <button
                    key={p}
                    onClick={() => {
                      setPartType(p);
                      setSelectedSymptoms([]);
                    }}
                    className="px-3 py-1.5 rounded-full text-xs font-bold shrink-0 border transition"
                    style={{
                      backgroundColor: partType === p ? 'var(--vh-accent)' : 'var(--vh-surface-alt)',
                      borderColor: partType === p ? 'var(--vh-accent)' : 'var(--vh-border)',
                      color: partType === p ? 'var(--vh-accent-fg)' : 'var(--vh-text-muted)',
                    }}
                  >
                    {PART_CONFIG[p].label}
                  </button>
                ))}
              </div>

              {/* Photo Pickers: separate Camera & Gallery so Android WebView handles both cleanly */}
              <input
                ref={cameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoPick}
                className="hidden"
              />
              <input
                ref={galleryRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoPick}
                className="hidden"
              />
              {photoDataUrl ? (
                <div className="relative rounded-2xl overflow-hidden border" style={{ borderColor: 'var(--vh-border)' }}>
                  <img src={photoDataUrl} alt="Осмотр" className="w-full h-48 object-cover" />
                  <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => triggerPicker('gallery')}
                      className="px-2.5 py-1.5 rounded-full bg-black/60 backdrop-blur-md text-white text-xs font-bold flex items-center gap-1"
                    >
                      <ImagePlus className="w-3.5 h-3.5" /> Галерея
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerPicker('camera')}
                      className="px-3 py-1.5 rounded-full bg-black/60 backdrop-blur-md text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      <Camera className="w-3.5 h-3.5" /> Переснять
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => triggerPicker('camera')}
                    className="h-28 rounded-2xl border border-dashed flex flex-col items-center justify-center gap-2 transition"
                    style={{
                      borderColor: 'var(--vh-accent-border)',
                      backgroundColor: 'var(--vh-accent-soft)',
                      color: 'var(--vh-accent)',
                    }}
                  >
                    <Camera className="w-6 h-6" />
                    <span className="text-xs font-bold">Камера</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerPicker('gallery')}
                    className="h-28 rounded-2xl border border-dashed flex flex-col items-center justify-center gap-2 transition vh-surface-alt"
                    style={{
                      borderColor: 'var(--vh-border)',
                      color: 'var(--vh-text)',
                    }}
                  >
                    <ImagePlus className="w-6 h-6" style={{ color: 'var(--vh-accent)' }} />
                    <span className="text-xs font-bold">Галерея</span>
                  </button>
                </div>
              )}

              {photoError && (
                <div
                  className="rounded-xl px-3 py-2 text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--vh-danger-soft)',
                    color: 'var(--vh-danger)',
                  }}
                >
                  {photoError}
                </div>
              )}

              {colorHint && (
                <div
                  className="rounded-2xl p-3 text-xs flex items-start gap-2 vh-surface-alt"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  <Sparkles className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--vh-accent)' }} />
                  <div>
                    <span className="font-bold" style={{ color: 'var(--vh-text)' }}>
                      Подсказка по цвету:
                    </span>{' '}
                    {colorHint}
                  </div>
                </div>
              )}

              {/* Visual Symptoms Checklist */}
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--vh-text-muted)' }}>
                  Что видно на снимке?
                </p>
                {PART_CONFIG[partType].symptoms.map((sym) => {
                  const active = selectedSymptoms.includes(sym.id);
                  const tone =
                    sym.severity === 'critical'
                      ? 'var(--vh-danger)'
                      : sym.severity === 'warn'
                      ? 'var(--vh-warn)'
                      : 'var(--vh-ok)';
                  return (
                    <button
                      key={sym.id}
                      onClick={() => toggleSymptom(sym.id)}
                      className="w-full p-3 rounded-2xl border text-left flex items-center justify-between gap-2 transition"
                      style={{
                        backgroundColor: active ? 'var(--vh-surface-alt)' : 'transparent',
                        borderColor: active ? tone : 'var(--vh-border)',
                      }}
                    >
                      <span className="text-xs font-semibold" style={{ color: 'var(--vh-text)' }}>
                        {sym.label}
                      </span>
                      <span
                        className="w-4 h-4 rounded-full border-2 shrink-0"
                        style={{
                          borderColor: active ? tone : 'var(--vh-text-soft)',
                          backgroundColor: active ? tone : 'transparent',
                        }}
                      />
                    </button>
                  );
                })}
              </div>

              <button
                onClick={handleSaveAnalysis}
                disabled={saving}
                className="w-full h-12 rounded-2xl font-bold text-sm active:scale-[0.98] transition"
                style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
              >
                {saving ? 'Сохраняем...' : 'Сохранить результат осмотра'}
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
