import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import type {
  DiagnosticCandidate,
  DiagnosticQAHistoryItem,
  DiagnosticQuestionItem,
  PathyMode,
} from '../services/geminiMedical';
import { findSeedDiagnosticFlow } from '../data/trainedDiagnosticDb';

/**
 * Shared, strictly de-identified diagnostic decision-tree cache.
 * Stores ONLY generic medical questions, options, answer -> next-question branches,
 * and confirmed disease subtypes keyed by normalized (diseaseKey + pathyMode).
 * NEVER stores patient names, phone numbers, emails, addresses, or free-text notes.
 */

export interface DiagnosticFlowBranch {
  triggerSignature: string;
  answerSummary: string;
  nextQuestionId: string;
  subtypeHint?: string;
  reasoningHint?: string;
}

export interface DiagnosticFlowSubtype {
  typeOrSubtype: string;
  ayurvedicType?: string;
  modernType?: string;
  reasoning: string;
  pathyMode: PathyMode;
  hitCount: number;
}

export interface DiagnosticFlowDoc {
  flowId: string;
  diseaseKey: string;
  diseaseLabel: string;
  pathyMode: PathyMode;
  questions: DiagnosticQuestionItem[];
  branches: DiagnosticFlowBranch[];
  confirmedSubtypes: DiagnosticFlowSubtype[];
  hitCount: number;
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

const LOCAL_CACHE_KEY = 'ayurveez_diag_flows_v1';
const LOCAL_TTL_MS = 12 * 60 * 60 * 1000;

interface LocalFlowEnvelope {
  savedAt: number;
  flow: DiagnosticFlowDoc;
}

const memoryCache = new Map<string, LocalFlowEnvelope>();

export function normalizeDiseaseKey(raw?: string): string {
  if (!raw) return '';
  // Strip parenthetical hints like "Raktapitta (Bleeding Disorder)" -> "raktapitta"
  const primary = raw.split('(')[0].split('/')[0].split('—')[0].split('-')[0].trim();
  const slug = primary
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  if (slug.length >= 3) return slug;
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
}

export function buildDiagnosticFlowId(
  diseaseHint: string | undefined,
  pathyMode: PathyMode,
  language: 'en' | 'hi' = 'en'
): string {
  const key = normalizeDiseaseKey(diseaseHint);
  if (!key || key.length < 3) return '';
  const langSuffix = language === 'hi' ? '__hi' : '';
  const id = `${key}__${pathyMode}${langSuffix}`.replace(/[^a-z0-9_-]/g, '_').slice(0, 120);
  return id;
}

export function buildAnswerTriggerSignature(answer: string): string {
  return answer
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 3)
    .slice(0, 6)
    .sort()
    .join('_')
    .slice(0, 120);
}

function readLocalCache(): Record<string, LocalFlowEnvelope> {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, LocalFlowEnvelope>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalFlow(flow: DiagnosticFlowDoc): void {
  const env: LocalFlowEnvelope = { savedAt: Date.now(), flow };
  memoryCache.set(flow.flowId, env);
  try {
    const all = readLocalCache();
    all[flow.flowId] = env;
    // Keep at most 40 recent disease flows locally
    const keys = Object.keys(all);
    if (keys.length > 40) {
      keys
        .sort((a, b) => (all[a]?.savedAt || 0) - (all[b]?.savedAt || 0))
        .slice(0, keys.length - 40)
        .forEach((k) => delete all[k]);
    }
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota errors
  }
}

function getLocalFlow(flowId: string): DiagnosticFlowDoc | null {
  const mem = memoryCache.get(flowId);
  if (mem && Date.now() - mem.savedAt < LOCAL_TTL_MS) {
    return mem.flow;
  }
  const all = readLocalCache();
  const entry = all[flowId];
  if (entry && Date.now() - entry.savedAt < LOCAL_TTL_MS && entry.flow) {
    memoryCache.set(flowId, entry);
    return entry.flow;
  }
  return null;
}

/**
 * Loads a saved diagnostic flow from memory -> localStorage -> Firestore.
 * Uses at most ONE Firestore getDoc per uncached disease/pathy pair.
 */
export async function loadDiagnosticFlow(
  diseaseHint: string | undefined,
  pathyMode: PathyMode,
  language: 'en' | 'hi' = 'en'
): Promise<DiagnosticFlowDoc | null> {
  const flowId = buildDiagnosticFlowId(diseaseHint, pathyMode, language);
  if (!flowId) return null;

  const cached = getLocalFlow(flowId);
  if (cached) return cached;

  // Instant bundled code database lookup (zero latency, no AI call needed)
  const diseaseKey = normalizeDiseaseKey(diseaseHint);
  const seedFlow = findSeedDiagnosticFlow(diseaseKey, pathyMode, language);
  if (seedFlow && !auth.currentUser) {
    return seedFlow;
  }

  if (!auth.currentUser) return null;

  try {
    const snap = await getDoc(doc(db, 'diagnostic_flows', flowId));
    if (snap.exists()) {
      const data = snap.data() as DiagnosticFlowDoc;
      if (data && Array.isArray(data.questions)) {
        writeLocalFlow(data);
        return data;
      }
    }
  } catch {
    // Non-blocking: silently fall back to bundled code DB / live AI / offline bank
  }
  return seedFlow || null;
}

/**
 * Picks the best stored NEXT question from a cached flow based on answered history.
 * Returns null if no unasked stored question matches.
 */
export function pickNextCachedQuestion(
  flow: DiagnosticFlowDoc,
  qaHistory: DiagnosticQAHistoryItem[],
  pathyMode: PathyMode
): {
  question: DiagnosticQuestionItem;
  branchHint?: DiagnosticFlowBranch;
  matchedSubtype?: DiagnosticFlowSubtype;
} | null {
  const askedSet = new Set(
    qaHistory.map((h) => h.question.trim().toLowerCase()).filter(Boolean)
  );

  // 1. Check branch match using the latest patient answer
  let branchHint: DiagnosticFlowBranch | undefined;
  const lastAnswer = qaHistory[qaHistory.length - 1];
  if (lastAnswer && Array.isArray(flow.branches) && flow.branches.length > 0) {
    const sig = buildAnswerTriggerSignature(lastAnswer.answer);
    const sigWords = new Set(sig.split('_').filter(Boolean));
    let bestScore = 0;
    for (const b of flow.branches) {
      if (!b.nextQuestionId) continue;
      const targetQ = flow.questions.find((q) => q.id === b.nextQuestionId);
      if (!targetQ || askedSet.has(targetQ.question.trim().toLowerCase())) continue;
      if (pathyMode !== 'both' && targetQ.pathy !== pathyMode && targetQ.pathy !== 'both') continue;

      if (b.triggerSignature === sig && sig.length > 0) {
        branchHint = b;
        break;
      }
      const bWords = b.triggerSignature.split('_').filter(Boolean);
      const overlap = bWords.filter((w) => sigWords.has(w)).length;
      if (overlap > bestScore && overlap >= 2) {
        bestScore = overlap;
        branchHint = b;
      }
    }
  }

  if (branchHint) {
    const q = flow.questions.find((item) => item.id === branchHint!.nextQuestionId);
    if (q) {
      const matchedSubtype =
        branchHint.subtypeHint
          ? flow.confirmedSubtypes?.find((s) =>
              s.typeOrSubtype.toLowerCase().includes(branchHint!.subtypeHint!.toLowerCase())
            )
          : flow.confirmedSubtypes?.[0];
      return { question: q, branchHint, matchedSubtype };
    }
  }

  // 2. Fallback to the next unasked ordered question in the saved flow
  const nextQ = flow.questions.find((q) => {
    if (!q?.question || askedSet.has(q.question.trim().toLowerCase())) return false;
    if (pathyMode === 'ayurveda') return q.pathy === 'ayurveda' || q.pathy === 'both';
    if (pathyMode === 'allopathy') return q.pathy === 'allopathy' || q.pathy === 'both';
    return true;
  });

  if (!nextQ) return null;
  return {
    question: nextQ,
    matchedSubtype: flow.confirmedSubtypes?.[0],
  };
}

function sanitizeQuestionForStore(q: DiagnosticQuestionItem, fallbackId: string): DiagnosticQuestionItem {
  const safeId = (q.id || fallbackId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || fallbackId;
  return {
    id: safeId,
    question: String(q.question || '').trim().slice(0, 320),
    pathy: q.pathy === 'ayurveda' || q.pathy === 'allopathy' || q.pathy === 'both' ? q.pathy : 'both',
    purpose: String(q.purpose || '').trim().slice(0, 200),
    options: (Array.isArray(q.options) ? q.options : [])
      .map((o) => String(o || '').trim().slice(0, 140))
      .filter(Boolean)
      .slice(0, 6),
  };
}

/**
 * Merges newly asked live AI questions, answer->next-question branches, and
 * confirmed disease subtypes into localStorage + Firestore (de-identified only).
 */
export async function saveDiagnosticFlowUpdate(params: {
  diseaseHint?: string;
  diseaseLabel?: string;
  pathyMode: PathyMode;
  language?: 'en' | 'hi';
  askedQuestions?: DiagnosticQuestionItem[];
  qaHistory?: DiagnosticQAHistoryItem[];
  confirmedCandidate?: DiagnosticCandidate | null;
  persistRemote?: boolean;
}): Promise<void> {
  const label = (params.diseaseLabel || params.diseaseHint || '').trim().slice(0, 160);
  const flowId = buildDiagnosticFlowId(label, params.pathyMode, params.language || 'en');
  const diseaseKey = normalizeDiseaseKey(label);
  if (!flowId || !diseaseKey) return;

  const existing = getLocalFlow(flowId);
  const questionsMap = new Map<string, DiagnosticQuestionItem>();
  const questionsList: DiagnosticQuestionItem[] = [];

  const pushQuestion = (rawQ: DiagnosticQuestionItem) => {
    const clean = sanitizeQuestionForStore(rawQ, `q_${questionsList.length + 1}`);
    const normText = clean.question.toLowerCase();
    if (!normText || clean.options.length === 0) return;
    if (questionsMap.has(normText)) return;
    if (questionsList.length >= 15) return;
    questionsMap.set(normText, clean);
    questionsList.push(clean);
  };

  (existing?.questions || []).forEach(pushQuestion);
  (params.askedQuestions || []).forEach(pushQuestion);

  const branches: DiagnosticFlowBranch[] = [...(existing?.branches || [])];
  const history = params.qaHistory || [];
  for (let i = 0; i < history.length - 1; i++) {
    const cur = history[i];
    const nxt = history[i + 1];
    if (!cur?.answer || !nxt?.question) continue;
    const nextQ = questionsMap.get(nxt.question.trim().toLowerCase());
    if (!nextQ) continue;
    const triggerSignature = buildAnswerTriggerSignature(cur.answer);
    if (!triggerSignature) continue;
    const exists = branches.some(
      (b) => b.triggerSignature === triggerSignature && b.nextQuestionId === nextQ.id
    );
    if (!exists && branches.length < 40) {
      branches.push({
        triggerSignature,
        answerSummary: cur.answer.trim().slice(0, 140),
        nextQuestionId: nextQ.id,
        subtypeHint: params.confirmedCandidate?.typeOrSubtype?.slice(0, 160) || undefined,
        reasoningHint: params.confirmedCandidate?.reasoning?.slice(0, 260) || undefined,
      });
    }
  }

  const confirmedSubtypes: DiagnosticFlowSubtype[] = [...(existing?.confirmedSubtypes || [])];
  if (params.confirmedCandidate?.typeOrSubtype) {
    const subKey = params.confirmedCandidate.typeOrSubtype.trim().toLowerCase();
    const idx = confirmedSubtypes.findIndex((s) => s.typeOrSubtype.trim().toLowerCase() === subKey);
    if (idx >= 0) {
      confirmedSubtypes[idx] = {
        ...confirmedSubtypes[idx],
        ayurvedicType:
          params.confirmedCandidate.ayurvedicType?.slice(0, 180) ||
          confirmedSubtypes[idx].ayurvedicType,
        modernType:
          params.confirmedCandidate.modernType?.slice(0, 180) ||
          confirmedSubtypes[idx].modernType,
        reasoning:
          params.confirmedCandidate.reasoning?.slice(0, 360) || confirmedSubtypes[idx].reasoning,
        hitCount: (confirmedSubtypes[idx].hitCount || 1) + 1,
      };
    } else if (confirmedSubtypes.length < 20) {
      confirmedSubtypes.unshift({
        typeOrSubtype: params.confirmedCandidate.typeOrSubtype.trim().slice(0, 180),
        ayurvedicType: params.confirmedCandidate.ayurvedicType?.trim().slice(0, 180),
        modernType: params.confirmedCandidate.modernType?.trim().slice(0, 180),
        reasoning: (params.confirmedCandidate.reasoning || '').trim().slice(0, 360),
        pathyMode: params.pathyMode,
        hitCount: 1,
      });
    }
  }

  if (questionsList.length === 0) return;

  const uid = auth.currentUser?.uid || 'local';
  const nextDoc: DiagnosticFlowDoc = {
    flowId,
    diseaseKey,
    diseaseLabel: label,
    pathyMode: params.pathyMode,
    questions: questionsList,
    branches,
    confirmedSubtypes,
    hitCount: (existing?.hitCount || 0) + 1,
    updatedByUid: uid,
  };

  writeLocalFlow(nextDoc);

  if (params.persistRemote === false || !auth.currentUser) return;

  try {
    const ref = doc(db, 'diagnostic_flows', flowId);
    const remoteSnap = await getDoc(ref);
    const remoteData = remoteSnap.exists() ? (remoteSnap.data() as DiagnosticFlowDoc) : null;
    await setDoc(ref, {
      flowId: nextDoc.flowId,
      diseaseKey: nextDoc.diseaseKey,
      diseaseLabel: nextDoc.diseaseLabel,
      pathyMode: nextDoc.pathyMode,
      questions: nextDoc.questions,
      branches: nextDoc.branches,
      confirmedSubtypes: nextDoc.confirmedSubtypes,
      hitCount: remoteData ? Math.max(remoteData.hitCount || 0, nextDoc.hitCount) : 1,
      updatedByUid: auth.currentUser.uid,
      createdAt: remoteData?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking: localStorage cache still accelerates future consultations
  }
}
