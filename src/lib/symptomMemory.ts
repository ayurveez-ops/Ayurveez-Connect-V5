import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import type { DiagnosticFlowDoc } from './diagnosticFlowCache';

/**
 * Shared, strictly de-identified symptom-pattern -> disease diagnosis memory.
 * Layer order:
 *  1. Bundled static code seed (`src/data/trainedDiagnosticDb.ts`) — instant, 0 DB/AI calls
 *  2. Local browser cache (`localStorage`, 12h TTL) — instant
 *  3. Firestore `symptom_diagnosis_memory` (exact doc lookup + bounded top-80 index)
 *
 * NEVER stores patient names, phone numbers, emails, addresses, or appointment IDs.
 */

export type SymptomMemorySource = 'ai' | 'doctor' | 'admin' | 'seed';
export type SymptomMemoryAcuity = 'Acute' | 'Subacute' | 'Chronic' | 'Undetermined';

export interface SymptomMemoryEntry {
  memoryId: string;
  symptomSignature: string;
  symptomKeywords: string[];
  symptomSummary: string;
  diseaseName: string;
  ayurvedicName?: string;
  modernName?: string;
  acuity: SymptomMemoryAcuity;
  reasoning?: string;
  hitCount: number;
  verified: boolean;
  source: SymptomMemorySource;
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

const LOCAL_MEMORY_KEY = 'ayurveez_sx_memory_v1';
const LOCAL_INDEX_KEY = 'ayurveez_sx_memory_index_v1';
const LOCAL_TTL_MS = 12 * 60 * 60 * 1000;
const INDEX_TTL_MS = 60 * 60 * 1000;

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'have', 'has', 'had', 'been',
  'being', 'are', 'was', 'were', 'not', 'but', 'into', 'over', 'after', 'before',
  'about', 'since', 'last', 'past', 'very', 'more', 'some', 'many', 'much', 'also',
  'only', 'just', 'like', 'feels', 'feel', 'feeling', 'having', 'patient', 'complaint',
  'complaints', 'symptom', 'symptoms', 'history', 'report', 'problem', 'issue', 'issues',
  'days', 'day', 'weeks', 'week', 'months', 'month', 'years', 'year', 'today', 'yesterday',
  'mild', 'moderate', 'severe', 'heavy', 'light', 'around', 'under', 'above', 'both',
  'left', 'right', 'side', 'area', 'body', 'time', 'times', 'daily', 'night', 'morning',
  'evening', 'when', 'while', 'getting', 'keeps', 'keep', 'came', 'come', 'comes', 'going',
  'went', 'still', 'often', 'sometimes', 'always', 'never', 'none', 'nil', 'etc', 'hai',
  'aur', 'nahi', 'se', 'me', 'ka', 'ki', 'ke', 'ko', 'par', 'bhi', 'ho', 'raha', 'rahi',
]);

export function stripPiiFromSymptoms(raw: string): string {
  return String(raw || '')
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\+?\d[\d\s\-()]{6,}\d/g, ' ')
    .replace(/\b(?:mr|mrs|ms|shri|smt|dr)\.?\s+[a-z]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 280);
}

export function extractSymptomKeywords(rawSymptoms: string): string[] {
  const cleaned = stripPiiFromSymptoms(rawSymptoms).toLowerCase();
  if (!cleaned) return [];
  const rawTokens = cleaned.split(/[^a-z0-9]+/);
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const tok of rawTokens) {
    if (tok.length < 3 || /^\d+$/.test(tok) || STOP_WORDS.has(tok)) continue;
    if (!seen.has(tok)) {
      seen.add(tok);
      unique.push(tok);
      if (unique.length >= 20) break;
    }
  }
  return unique;
}

export function buildSymptomSignature(keywords: string[]): string {
  if (!keywords || keywords.length === 0) return '';
  const sig = [...keywords]
    .map((k) => k.toLowerCase().replace(/[^a-z0-9]/g, ''))
    .filter((k) => k.length >= 3)
    .sort()
    .slice(0, 8)
    .join('_')
    .slice(0, 120);
  return /^[a-z0-9_]+$/.test(sig) ? sig : '';
}

function scoreKeywordOverlap(queryKw: string[], entryKw: string[]): {
  matches: number;
  queryRatio: number;
  entryRatio: number;
  score: number;
} {
  if (queryKw.length === 0 || entryKw.length === 0) {
    return { matches: 0, queryRatio: 0, entryRatio: 0, score: 0 };
  }
  const entrySet = new Set(entryKw.map((k) => k.toLowerCase()));
  let matches = 0;
  for (const qk of queryKw) {
    if (entrySet.has(qk)) {
      matches++;
    } else if (qk.length >= 5) {
      for (const ek of entrySet) {
        if (ek.length >= 5 && (ek.startsWith(qk.slice(0, 5)) || qk.startsWith(ek.slice(0, 5)))) {
          matches += 0.75;
          break;
        }
      }
    }
  }
  const queryRatio = matches / queryKw.length;
  const entryRatio = matches / entryKw.length;
  const score = (queryRatio * 0.6 + entryRatio * 0.4);
  return { matches, queryRatio, entryRatio, score };
}

interface LocalMemoryEnvelope {
  savedAt: number;
  entry: SymptomMemoryEntry;
}

interface LocalIndexEnvelope {
  savedAt: number;
  entries: SymptomMemoryEntry[];
}

const memEntryCache = new Map<string, LocalMemoryEnvelope>();
let memIndexCache: LocalIndexEnvelope | null = null;

function readLocalMap(): Record<string, LocalMemoryEnvelope> {
  try {
    const raw = localStorage.getItem(LOCAL_MEMORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, LocalMemoryEnvelope>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalEntry(entry: SymptomMemoryEntry): void {
  const env: LocalMemoryEnvelope = { savedAt: Date.now(), entry };
  memEntryCache.set(entry.memoryId, env);
  try {
    const all = readLocalMap();
    all[entry.memoryId] = env;
    const keys = Object.keys(all);
    if (keys.length > 100) {
      keys
        .sort((a, b) => (all[a]?.savedAt || 0) - (all[b]?.savedAt || 0))
        .slice(0, keys.length - 100)
        .forEach((k) => delete all[k]);
    }
    localStorage.setItem(LOCAL_MEMORY_KEY, JSON.stringify(all));
  } catch {
    // ignore quota errors
  }
}

function getLocalEntry(memoryId: string): SymptomMemoryEntry | null {
  const mem = memEntryCache.get(memoryId);
  if (mem && Date.now() - mem.savedAt < LOCAL_TTL_MS) return mem.entry;
  const all = readLocalMap();
  const env = all[memoryId];
  if (env && Date.now() - env.savedAt < LOCAL_TTL_MS && env.entry?.diseaseName) {
    memEntryCache.set(memoryId, env);
    return env.entry;
  }
  return null;
}

async function getSharedMemoryIndex(): Promise<SymptomMemoryEntry[]> {
  if (memIndexCache && Date.now() - memIndexCache.savedAt < INDEX_TTL_MS) {
    return memIndexCache.entries;
  }
  try {
    const raw = localStorage.getItem(LOCAL_INDEX_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalIndexEnvelope;
      if (parsed && Array.isArray(parsed.entries) && Date.now() - parsed.savedAt < INDEX_TTL_MS) {
        memIndexCache = parsed;
        return parsed.entries;
      }
    }
  } catch {
    // ignore
  }
  if (!auth.currentUser) return [];
  try {
    const q = query(
      collection(db, 'symptom_diagnosis_memory'),
      orderBy('hitCount', 'desc'),
      limit(80)
    );
    const snap = await getDocs(q);
    const entries: SymptomMemoryEntry[] = snap.docs
      .map((d) => d.data() as SymptomMemoryEntry)
      .filter((e) => e && e.diseaseName && Array.isArray(e.symptomKeywords));
    const envelope: LocalIndexEnvelope = { savedAt: Date.now(), entries };
    memIndexCache = envelope;
    try {
      localStorage.setItem(LOCAL_INDEX_KEY, JSON.stringify(envelope));
    } catch {
      // ignore quota
    }
    return entries;
  } catch {
    return [];
  }
}

export function matchSymptomMemoryList(
  rawSymptoms: string,
  entries: SymptomMemoryEntry[]
): SymptomMemoryEntry | null {
  const queryKw = extractSymptomKeywords(rawSymptoms);
  if (queryKw.length < 2 || entries.length === 0) return null;
  const querySig = buildSymptomSignature(queryKw);

  // 1. Exact signature match wins immediately
  if (querySig) {
    const exact = entries.find((e) => e.symptomSignature === querySig && e.diseaseName);
    if (exact) return exact;
  }

  // 2. Fuzzy keyword overlap (stricter for unverified entries)
  let best: { entry: SymptomMemoryEntry; rank: number } | null = null;
  for (const entry of entries) {
    if (!entry?.diseaseName || !Array.isArray(entry.symptomKeywords)) continue;
    const { matches, queryRatio, score } = scoreKeywordOverlap(queryKw, entry.symptomKeywords);
    const minMatches = entry.verified ? 2 : 3;
    const minScore = entry.verified ? 0.62 : 0.78;
    const minQueryRatio = entry.verified ? 0.5 : 0.66;
    if (matches >= minMatches && score >= minScore && queryRatio >= minQueryRatio) {
      const rank = score + (entry.verified ? 0.2 : 0) + Math.min(entry.hitCount || 0, 20) * 0.005;
      if (!best || rank > best.rank) {
        best = { entry, rank };
      }
    }
  }
  return best?.entry || null;
}

/**
 * Looks up a saved symptom-to-diagnosis mapping in:
 *  local cache -> exact Firestore doc -> bounded top-80 Firestore index.
 * Seed lookup is handled synchronously by caller via `findSeedSymptomDiagnosis`.
 */
export async function lookupSymptomDiagnosisMemory(
  rawSymptoms: string
): Promise<SymptomMemoryEntry | null> {
  const keywords = extractSymptomKeywords(rawSymptoms);
  if (keywords.length < 2) return null;
  const signature = buildSymptomSignature(keywords);
  if (!signature) return null;

  // 1. Local exact hit
  const localExact = getLocalEntry(signature);
  if (localExact) return localExact;

  // 2. Local fuzzy hit
  const localAll = Object.values(readLocalMap())
    .filter((env) => Date.now() - env.savedAt < LOCAL_TTL_MS && env.entry?.diseaseName)
    .map((env) => env.entry);
  const localFuzzy = matchSymptomMemoryList(rawSymptoms, localAll);
  if (localFuzzy) return localFuzzy;

  if (!auth.currentUser) return null;

  // 3. Exact Firestore doc lookup (1 read)
  try {
    const snap = await getDoc(doc(db, 'symptom_diagnosis_memory', signature));
    if (snap.exists()) {
      const data = snap.data() as SymptomMemoryEntry;
      if (data?.diseaseName) {
        writeLocalEntry(data);
        return data;
      }
    }
  } catch {
    // non-blocking
  }

  // 4. Shared bounded index fuzzy match (cached 1h locally)
  const indexEntries = await getSharedMemoryIndex();
  const matched = matchSymptomMemoryList(rawSymptoms, indexEntries);
  if (matched) {
    writeLocalEntry(matched);
    return matched;
  }
  return null;
}

/**
 * Saves a de-identified symptom-pattern -> disease diagnosis into local cache & Firestore.
 * Safe to call silently (never blocks UI or throws to user).
 */
export async function saveSymptomDiagnosisMemory(params: {
  symptoms: string;
  diseaseName: string;
  ayurvedicName?: string;
  modernName?: string;
  acuity?: SymptomMemoryAcuity;
  reasoning?: string;
  source: SymptomMemorySource;
}): Promise<void> {
  const diseaseName = String(params.diseaseName || '').trim().slice(0, 160);
  if (diseaseName.length < 2) return;
  const symptomSummary = stripPiiFromSymptoms(params.symptoms);
  if (symptomSummary.length < 5) return;
  const symptomKeywords = extractSymptomKeywords(symptomSummary);
  if (symptomKeywords.length < 2) return;
  const symptomSignature = buildSymptomSignature(symptomKeywords);
  if (!symptomSignature) return;

  const acuity: SymptomMemoryAcuity =
    params.acuity === 'Acute' ||
    params.acuity === 'Subacute' ||
    params.acuity === 'Chronic'
      ? params.acuity
      : 'Undetermined';

  const uid = auth.currentUser?.uid || 'local';
  const existingLocal = getLocalEntry(symptomSignature);

  const nextLocal: SymptomMemoryEntry = {
    memoryId: symptomSignature,
    symptomSignature,
    symptomKeywords,
    symptomSummary,
    diseaseName,
    ayurvedicName: params.ayurvedicName?.trim().slice(0, 160) || existingLocal?.ayurvedicName || undefined,
    modernName: params.modernName?.trim().slice(0, 160) || existingLocal?.modernName || undefined,
    acuity,
    reasoning: params.reasoning?.trim().slice(0, 360) || existingLocal?.reasoning || undefined,
    hitCount: (existingLocal?.hitCount || 0) + 1,
    verified: existingLocal?.verified ?? false,
    source: params.source,
    updatedByUid: uid,
  };
  writeLocalEntry(nextLocal);

  if (!auth.currentUser) return;
  try {
    const ref = doc(db, 'symptom_diagnosis_memory', symptomSignature);
    const snap = await getDoc(ref);
    const remote = snap.exists() ? (snap.data() as SymptomMemoryEntry) : null;

    // Never overwrite a verified admin-approved mapping with an unverified AI draft
    if (remote?.verified && params.source === 'ai') {
      return;
    }

    const payload: Record<string, unknown> = {
      memoryId: symptomSignature,
      symptomSignature,
      symptomKeywords,
      symptomSummary,
      diseaseName,
      acuity,
      hitCount: remote ? (remote.hitCount || 0) + 1 : 1,
      verified: remote ? Boolean(remote.verified) : false,
      source: params.source === 'doctor' || params.source === 'admin' ? params.source : (remote?.source || 'ai'),
      updatedByUid: auth.currentUser.uid,
      createdAt: remote?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const ayu = params.ayurvedicName?.trim().slice(0, 160) || remote?.ayurvedicName || '';
    const mod = params.modernName?.trim().slice(0, 160) || remote?.modernName || '';
    const reas = params.reasoning?.trim().slice(0, 360) || remote?.reasoning || '';
    if (ayu) payload.ayurvedicName = ayu;
    if (mod) payload.modernName = mod;
    if (reas) payload.reasoning = reas;

    await setDoc(ref, payload);
    // Invalidate shared index so next lookup sees fresh data
    memIndexCache = null;
    try {
      localStorage.removeItem(LOCAL_INDEX_KEY);
    } catch {
      // ignore
    }
  } catch {
    // Non-blocking: localStorage still caches it
  }
}

// ---------------------------------------------------------------------------
// Admin Review & Export Helpers
// ---------------------------------------------------------------------------

export async function listSymptomMemoryForAdmin(maxRows = 100): Promise<SymptomMemoryEntry[]> {
  const q = query(
    collection(db, 'symptom_diagnosis_memory'),
    orderBy('hitCount', 'desc'),
    limit(Math.min(maxRows, 200))
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as SymptomMemoryEntry), memoryId: d.id }));
}

export async function listDiagnosticFlowsForAdmin(maxRows = 100): Promise<DiagnosticFlowDoc[]> {
  const q = query(
    collection(db, 'diagnostic_flows'),
    orderBy('hitCount', 'desc'),
    limit(Math.min(maxRows, 200))
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as DiagnosticFlowDoc), flowId: d.id }));
}

export async function setSymptomMemoryVerified(
  memoryId: string,
  verified: boolean
): Promise<void> {
  if (!auth.currentUser) throw new Error('Please sign in as admin.');
  await updateDoc(doc(db, 'symptom_diagnosis_memory', memoryId), {
    verified,
    source: verified ? 'admin' : 'doctor',
    updatedByUid: auth.currentUser.uid,
    updatedAt: serverTimestamp(),
  });
  memIndexCache = null;
  try {
    localStorage.removeItem(LOCAL_INDEX_KEY);
  } catch {
    // ignore
  }
}

export async function deleteSymptomMemoryEntry(memoryId: string): Promise<void> {
  await deleteDoc(doc(db, 'symptom_diagnosis_memory', memoryId));
  memEntryCache.delete(memoryId);
  memIndexCache = null;
  try {
    localStorage.removeItem(LOCAL_INDEX_KEY);
  } catch {
    // ignore
  }
}

export async function deleteDiagnosticFlowEntry(flowId: string): Promise<void> {
  await deleteDoc(doc(db, 'diagnostic_flows', flowId));
}

export function generateSymptomMemoryTsExport(entries: SymptomMemoryEntry[]): string {
  const clean = entries.map((e) => ({
    memoryId: e.memoryId,
    symptomSignature: e.symptomSignature,
    symptomKeywords: e.symptomKeywords,
    symptomSummary: e.symptomSummary,
    diseaseName: e.diseaseName,
    ...(e.ayurvedicName ? { ayurvedicName: e.ayurvedicName } : {}),
    ...(e.modernName ? { modernName: e.modernName } : {}),
    acuity: e.acuity,
    ...(e.reasoning ? { reasoning: e.reasoning } : {}),
    hitCount: e.hitCount,
    verified: true,
    source: 'seed' as const,
    updatedByUid: 'system_seed',
  }));
  return `// Exported from Ayurveez Admin -> Diagnostic Memory (${new Date().toISOString().slice(0, 10)})
// Paste items inside EXPORTED_SYMPTOM_MEMORY in src/data/trainedDiagnosticDb.ts

export const EXPORTED_SYMPTOM_MEMORY = ${JSON.stringify(clean, null, 2)};
`;
}

export function generateDiagnosticFlowsTsExport(flows: DiagnosticFlowDoc[]): string {
  const clean = flows.map((f) => ({
    flowId: f.flowId,
    diseaseKey: f.diseaseKey,
    diseaseLabel: f.diseaseLabel,
    pathyMode: f.pathyMode,
    hitCount: f.hitCount || 1,
    updatedByUid: 'system_seed',
    questions: f.questions || [],
    branches: f.branches || [],
    confirmedSubtypes: f.confirmedSubtypes || [],
  }));
  return `// Exported from Ayurveez Admin -> Diagnostic Memory (${new Date().toISOString().slice(0, 10)})
// Paste items inside EXPORTED_DIAGNOSTIC_FLOWS in src/data/trainedDiagnosticDb.ts

export const EXPORTED_DIAGNOSTIC_FLOWS = ${JSON.stringify(clean, null, 2)};
`;
}
