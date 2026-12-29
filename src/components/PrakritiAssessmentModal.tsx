import React, { useEffect, useState } from 'react';
import { X, CheckCircle2, Flame, Droplets, Wind, Compass } from 'lucide-react';

export interface PrakritiAssessmentResult {
  prakriti: string;
  dominantDoshas: string[];
  agni: string;
  kostha: string;
  scores: {
    vata: number;
    pitta: number;
    kapha: number;
  };
  summary: string;
}

interface PrakritiAssessmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (result: PrakritiAssessmentResult) => void;
  existingPrakriti?: string;
  existingAgni?: string;
  existingKostha?: string;
  isDark?: boolean;
}

type DoshaChoice = '' | 'vata' | 'pitta' | 'kapha';
type AgniChoice = '' | 'Vishamagni' | 'Tikshnagni' | 'Mandagni' | 'Samagni';
type KosthaChoice = '' | 'Krura Kostha' | 'Mridu Kostha' | 'Madhyama Kostha';

const AGNI_VALUES: AgniChoice[] = ['Vishamagni', 'Tikshnagni', 'Mandagni', 'Samagni'];
const KOSTHA_VALUES: KosthaChoice[] = ['Krura Kostha', 'Mridu Kostha', 'Madhyama Kostha'];

export const PrakritiAssessmentModal: React.FC<PrakritiAssessmentModalProps> = ({
  isOpen,
  onClose,
  onSave,
  existingPrakriti = '',
  existingAgni = '',
  existingKostha = '',
}) => {
  const [qBodyFrame, setQBodyFrame] = useState<DoshaChoice>('');
  const [qSkinHair, setQSkinHair] = useState<DoshaChoice>('');
  const [qWeather, setQWeather] = useState<DoshaChoice>('');
  const [qSleepMind, setQSleepMind] = useState<DoshaChoice>('');
  const [qJointsMove, setQJointsMove] = useState<DoshaChoice>('');

  const [selectedAgni, setSelectedAgni] = useState<AgniChoice>('');
  const [selectedKostha, setSelectedKostha] = useState<KosthaChoice>('');

  useEffect(() => {
    if (!isOpen) return;
    const validAgni = AGNI_VALUES.includes(existingAgni as AgniChoice)
      ? (existingAgni as AgniChoice)
      : '';
    const validKostha = KOSTHA_VALUES.includes(existingKostha as KosthaChoice)
      ? (existingKostha as KosthaChoice)
      : '';
    setSelectedAgni(validAgni);
    setSelectedKostha(validKostha);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose, existingAgni, existingKostha]);

  if (!isOpen) return null;

  const answeredDosha = [qBodyFrame, qSkinHair, qWeather, qSleepMind, qJointsMove].filter(
    (v): v is 'vata' | 'pitta' | 'kapha' => Boolean(v)
  );
  const answeredCount = answeredDosha.length;

  const calculatePrakriti = (): PrakritiAssessmentResult => {
    const scores = { vata: 0, pitta: 0, kapha: 0 };
    answeredDosha.forEach((val) => {
      scores[val]++;
    });

    const trimmedExistingPrakriti = existingPrakriti.trim();
    if (answeredCount === 0) {
      return {
        prakriti: trimmedExistingPrakriti,
        dominantDoshas: [],
        agni: selectedAgni,
        kostha: selectedKostha,
        scores,
        summary: trimmedExistingPrakriti
          ? `Keeping selected Prakriti: ${trimmedExistingPrakriti}${selectedAgni ? ` | Agni: ${selectedAgni}` : ''}${selectedKostha ? ` | Kostha: ${selectedKostha}` : ''}`
          : 'Answer Section 1 for Prakriti, or directly select Agni & Kostha below.',
      };
    }

    const entries = Object.entries(scores).sort((a, b) => b[1] - a[1]);
    const first = entries[0];
    const second = entries[1];

    let computedPrakriti = '';
    const dominant: string[] = [];

    if (scores.vata === scores.pitta && scores.pitta === scores.kapha && answeredCount >= 3) {
      computedPrakriti = 'Sama-Prakriti (Tridoshic)';
      dominant.push('vata', 'pitta', 'kapha');
    } else if (first[1] >= Math.max(2, answeredCount - 1) && second[1] <= 1) {
      computedPrakriti =
        first[0] === 'vata'
          ? 'Vata Pradhana'
          : first[0] === 'pitta'
            ? 'Pitta Pradhana'
            : 'Kapha Pradhana';
      dominant.push(first[0]);
    } else {
      const d1 = first[0].charAt(0).toUpperCase() + first[0].slice(1);
      const d2 = second[0].charAt(0).toUpperCase() + second[0].slice(1);
      computedPrakriti = second[1] > 0 ? `${d1}-${d2}` : `${d1} Pradhana`;
      dominant.push(first[0]);
      if (second[1] > 0) dominant.push(second[0]);
    }

    const agniLabel = selectedAgni || (first[0] === 'vata' ? 'Vishamagni' : first[0] === 'pitta' ? 'Tikshnagni' : 'Mandagni');
    const kosthaLabel =
      selectedKostha || (first[0] === 'vata' ? 'Krura Kostha' : first[0] === 'pitta' ? 'Mridu Kostha' : 'Madhyama Kostha');

    return {
      prakriti: computedPrakriti,
      dominantDoshas: dominant,
      agni: agniLabel,
      kostha: kosthaLabel,
      scores,
      summary: `Auto-Assessed Prakriti: ${computedPrakriti} | Agni: ${agniLabel} | Kostha: ${kosthaLabel}`,
    };
  };

  const preview = calculatePrakriti();
  const canApply = answeredCount > 0 || Boolean(selectedAgni) || Boolean(selectedKostha);

  const handleSaveAndApply = () => {
    if (!canApply) return;
    onSave(preview);
    onClose();
  };

  const handleReset = () => {
    setQBodyFrame('');
    setQSkinHair('');
    setQWeather('');
    setQSleepMind('');
    setQJointsMove('');
    setSelectedAgni('');
    setSelectedKostha('');
  };

  const selectCls =
    'w-full px-3 py-2.5 rounded-xl bg-white border border-[#E4D9BE] text-xs text-[#102A22] focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650] cursor-pointer';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#09261E]/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="prakriti-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[90vh] rounded-2xl border border-[#E4D9BE] bg-[#FAF6EE] text-[#102A22] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#0D3B2E] text-[#FAF6EE] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#134E3C] border border-[#C49A3B]/50 flex items-center justify-center shrink-0">
              <Compass className="w-5 h-5 text-[#D8B45F]" />
            </div>
            <div className="min-w-0">
              <h3 id="prakriti-modal-title" className="font-display text-lg sm:text-xl font-semibold tracking-tight truncate">
                Prakriti, Agni &amp; Kostha Pariksha
              </h3>
              <p className="text-[11px] text-[#D8B45F]">
                Ask the patient below — AI auto-assesses Prakriti from your replies
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[#FAF6EE]/80 hover:text-white hover:bg-[#134E3C] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Result Summary Strip */}
        <div className="px-5 py-3 bg-[#E3EFEA] border-b border-[#1B6650]/25 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="text-[#0D3B2E]">
            <span className="font-bold">
              {answeredCount > 0 ? 'Auto-Assessment:' : existingPrakriti.trim() ? 'Current Selection:' : 'Auto-Assessment:'}
            </span>{' '}
            {answeredCount > 0 ? (
              <>
                <strong className="text-[#0D3B2E]">{preview.prakriti}</strong>
                <span className="mx-1.5 text-[#1B6650]">·</span>
                <span>{preview.agni}</span>
                <span className="mx-1.5 text-[#1B6650]">·</span>
                <span>{preview.kostha}</span>
              </>
            ) : existingPrakriti.trim() ? (
              <>
                <strong className="text-[#0D3B2E]">{existingPrakriti.trim()}</strong>
                <span className="text-[#4A645B]"> (kept)</span>
                {selectedAgni && (
                  <>
                    <span className="mx-1.5 text-[#1B6650]">·</span>
                    <span>{selectedAgni}</span>
                  </>
                )}
                {selectedKostha && (
                  <>
                    <span className="mx-1.5 text-[#1B6650]">·</span>
                    <span>{selectedKostha}</span>
                  </>
                )}
              </>
            ) : (
              <span className="text-[#4A645B] italic">
                Answer Section 1 below, or skip straight to Agni &amp; Kostha
              </span>
            )}
          </div>
          <div className="font-mono text-[11px] font-semibold text-[#0D3B2E] tabular-nums">
            V:{preview.scores.vata} · P:{preview.scores.pitta} · K:{preview.scores.kapha}
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {existingPrakriti.trim() && answeredCount === 0 && (
            <div className="p-3 rounded-xl bg-[#FDF4DF] border border-[#C49A3B]/50 text-xs text-[#6B4B10] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#9E7420] shrink-0 mt-0.5" />
              <div>
                <strong>Prakriti already selected ({existingPrakriti.trim()}).</strong> You do{' '}
                <strong>not</strong> need to fill the 5 questions in Section 1 — just select{' '}
                <strong>Agni Pariksha</strong> and <strong>Kostha Pariksha</strong> below and click{' '}
                <strong>Save Agni &amp; Kostha</strong>.
              </div>
            </div>
          )}

          <section className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#E4D9BE]">
              <div className="flex items-center gap-2">
                <Wind className="w-4 h-4 text-[#1B6650]" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#0D3B2E]">
                  1. Sharirika Dosha Questions ({answeredCount}/5)
                  {existingPrakriti.trim() ? ' · Optional' : ''}
                </h4>
              </div>
              {canApply && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="text-[11px] font-semibold text-rose-700 hover:underline cursor-pointer"
                >
                  Clear replies
                </button>
              )}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#0D3B2E] block">
                1. Body Frame &amp; Physical Stature (Sharira Rachana)
              </label>
              <select
                value={qBodyFrame}
                onChange={(e) => setQBodyFrame(e.target.value as DoshaChoice)}
                className={selectCls}
              >
                <option value="">-- Select patient reply --</option>
                <option value="vata">Vata — Slender, lean frame, prominent veins/bones, hard to gain weight</option>
                <option value="pitta">Pitta — Medium build, well-proportioned musculature, stable weight</option>
                <option value="kapha">Kapha — Broad, sturdy frame, gains weight easily, broad shoulders</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#0D3B2E] block">
                2. Skin Texture &amp; Hair Quality (Twak &amp; Kesha)
              </label>
              <select
                value={qSkinHair}
                onChange={(e) => setQSkinHair(e.target.value as DoshaChoice)}
                className={selectCls}
              >
                <option value="">-- Select patient reply --</option>
                <option value="vata">Vata — Dry, rough, cool skin; dry, brittle, thin hair</option>
                <option value="pitta">Pitta — Warm, sensitive, prone to redness; early graying or thinning</option>
                <option value="kapha">Kapha — Thick, smooth, cool skin; dense, dark, lustrous hair</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#0D3B2E] block">
                3. Weather &amp; Thermal Tolerance (Ritu Satmya)
              </label>
              <select
                value={qWeather}
                onChange={(e) => setQWeather(e.target.value as DoshaChoice)}
                className={selectCls}
              >
                <option value="">-- Select patient reply --</option>
                <option value="vata">Vata — Dislikes cold dry wind; prefers warmth and warm drinks</option>
                <option value="pitta">Pitta — Intolerant to summer heat; prefers cool air and beverages</option>
                <option value="kapha">Kapha — Dislikes cold damp weather; tolerates sunny weather well</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#0D3B2E] block">
                4. Sleep Pattern &amp; Mental Agility (Nidra &amp; Manas)
              </label>
              <select
                value={qSleepMind}
                onChange={(e) => setQSleepMind(e.target.value as DoshaChoice)}
                className={selectCls}
              >
                <option value="">-- Select patient reply --</option>
                <option value="vata">Vata — Light, restless sleep; quick, anxious, creative mind</option>
                <option value="pitta">Pitta — Moderate sound sleep (6–7h); sharp, focused, irritable under stress</option>
                <option value="kapha">Kapha — Deep, prolonged sleep (&gt;8h); calm, patient, steady temperament</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#0D3B2E] block">
                5. Joint Mobility &amp; Pace (Sandhi &amp; Cheshta)
              </label>
              <select
                value={qJointsMove}
                onChange={(e) => setQJointsMove(e.target.value as DoshaChoice)}
                className={selectCls}
              >
                <option value="">-- Select patient reply --</option>
                <option value="vata">Vata — Crepitus/clicking joints, prominent tendons; swift pace</option>
                <option value="pitta">Pitta — Flexible, warm joints; purposeful, brisk gait</option>
                <option value="kapha">Kapha — Well-cushioned, stable joints; deliberate, calm movement</option>
              </select>
            </div>
          </section>

          <section className="space-y-2 pt-1">
            <div className="flex items-center gap-2 pb-1.5 border-b border-[#E4D9BE]">
              <Flame className="w-4 h-4 text-[#9E7420]" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#0D3B2E]">
                2. Agni Pariksha (Digestive Fire)
              </h4>
            </div>
            <select
              value={selectedAgni}
              onChange={(e) => setSelectedAgni(e.target.value as AgniChoice)}
              className={selectCls}
            >
              <option value="">-- Auto-infer from Prakriti or select --</option>
              <option value="Vishamagni">Vishamagni (Erratic / Vata) — Variable appetite, gas &amp; distension</option>
              <option value="Tikshnagni">Tikshnagni (Sharp / Pitta) — Strong hunger, acidity &amp; burning</option>
              <option value="Mandagni">Mandagni (Sluggish / Kapha) — Low appetite, prolonged fullness</option>
              <option value="Samagni">Samagni (Balanced) — Regular appetite, comfortable digestion</option>
            </select>
          </section>

          <section className="space-y-2 pt-1">
            <div className="flex items-center gap-2 pb-1.5 border-b border-[#E4D9BE]">
              <Droplets className="w-4 h-4 text-[#1B6650]" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#0D3B2E]">
                3. Kostha Pariksha (Bowel Tendency)
              </h4>
            </div>
            <select
              value={selectedKostha}
              onChange={(e) => setSelectedKostha(e.target.value as KosthaChoice)}
              className={selectCls}
            >
              <option value="">-- Auto-infer from Prakriti or select --</option>
              <option value="Krura Kostha">Krura Kostha (Hard / Vata) — Dry hard stools, constipation tendency</option>
              <option value="Mridu Kostha">Mridu Kostha (Soft / Pitta) — Loose/frequent stools, sensitive to mild laxatives</option>
              <option value="Madhyama Kostha">Madhyama Kostha (Medium / Balanced) — Regular once-daily formed stools</option>
            </select>
          </section>
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-[#E4D9BE] flex items-center justify-between gap-3 shrink-0 bg-[#F2EBD9]/60">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[#E4D9BE] bg-white text-xs font-semibold text-[#0D3B2E] hover:bg-[#FAF6EE] cursor-pointer transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canApply}
            onClick={handleSaveAndApply}
            className="px-5 py-2.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <CheckCircle2 className="w-4 h-4 text-[#D8B45F]" />
            <span>
              {answeredCount > 0 ? 'Apply Auto-Assessed Prakriti' : 'Save Agni & Kostha'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
