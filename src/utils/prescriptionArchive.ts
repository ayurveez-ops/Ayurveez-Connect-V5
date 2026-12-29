import type { MedicalAnalysisResult } from '../services/geminiMedical';

export interface SavedPrescriptionRecord {
  id: string;
  createdAt: string;
  patientName: string;
  patientAddress: string;
  patientContact: string;
  patientAge: string | number;
  patientGender: string;
  patientPrakriti: string;
  patientAgni: string;
  patientKostha: string;
  diseaseInput: string;
  diagnosisTitle: string;
  selectedAcharya: string;
  confirmedMedicines: Record<string, boolean>;
  confirmedShodhana: Record<string, boolean>;
  confirmedInvestigations: Record<string, boolean>;
  confirmedModernMedicines: Record<string, boolean>;
  result: MedicalAnalysisResult;
}

const ARCHIVE_KEY = 'ayurveez_b2b_saved_rx';

export function loadSavedPrescriptions(): SavedPrescriptionRecord[] {
  try {
    const raw = localStorage.getItem(ARCHIVE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePrescriptionRecord(
  record: Omit<SavedPrescriptionRecord, 'id' | 'createdAt'>
): SavedPrescriptionRecord {
  const existing = loadSavedPrescriptions();
  const entry: SavedPrescriptionRecord = {
    ...record,
    id: `rx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
  };
  const updated = [entry, ...existing].slice(0, 50);
  try {
    localStorage.setItem(ARCHIVE_KEY, JSON.stringify(updated));
  } catch {
    // ignore storage quota errors
  }
  return entry;
}

export function deletePrescriptionRecord(id: string): SavedPrescriptionRecord[] {
  const updated = loadSavedPrescriptions().filter((r) => r.id !== id);
  try {
    localStorage.setItem(ARCHIVE_KEY, JSON.stringify(updated));
  } catch {
    // ignore storage quota errors
  }
  return updated;
}

/**
 * Extracts a concise diagnosis label containing only the disease name
 * and its type/subtype (or Acute/Chronic qualifier when present).
 */
export function formatShortDiagnosis(
  raw?: string,
  fallback?: string,
  duration?: string
): string {
  const source = (raw || fallback || 'Clinical Evaluation').trim();
  if (!source) return 'Clinical Evaluation';

  // Detect acute / chronic qualifier from diagnosis text or duration before trimming
  const combinedHint = `${source} ${duration || ''}`.toLowerCase();
  const hasAcute = /\bacute\b/.test(source.toLowerCase());
  const hasChronic = /\bchronic\b|\bjeerna\b|\bjirna\b/.test(source.toLowerCase());
  let acuity = '';
  if (hasAcute) acuity = 'Acute';
  else if (hasChronic) acuity = 'Chronic';
  else if (/\bacute\b|\bdays?\b|\bhours?\b/.test(combinedHint) && !/\bmonths?\b|\byears?\b/.test(combinedHint) && duration?.trim()) {
    acuity = 'Acute';
  } else if (/\bchronic\b|\bmonths?\b|\byears?\b/.test((duration || '').toLowerCase())) {
    acuity = 'Chronic';
  }

  let cleaned = source
    .replace(/\s*[-–—•|]?\s*Samprapti Evaluation[^[\n]*/gi, '')
    .replace(/\s*\(Primary Confirmed Diagnosis\)/gi, '')
    .replace(/\s*\(Differential[^)]*\)/gi, '')
    .replace(/\s*\(confirm via[^)]*\)/gi, '')
    .replace(/\s*\(rule out[^)]*\)/gi, '')
    .replace(/\s*\(ACR[^)]*\)/gi, '')
    .replace(/\s*\(WHO[^)]*\)/gi, '')
    .replace(/\s*\(GINA[^)]*\)/gi, '')
    .replace(/\s*\(ACG[^)]*\)/gi, '')
    .replace(/\s*\(IDSA[^)]*\)/gi, '')
    .replace(/\s*\b(suspected|suspect|evaluate|evaluating|strongly points|based on|presenting with|characterized by)\b.*$/i, '')
    .replace(/\.[\s\S]*$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Keep at most the primary name + one concise subtype segment after dash/colon
  const segments = cleaned.split(/\s*[—–:]\s*/).map((s) => s.trim()).filter(Boolean);
  if (segments.length >= 2) {
    const first = segments[0];
    const second = segments[1].split(/[;,]/)[0].trim();
    const candidate = second && second.length <= 36 && !second.toLowerCase().includes(first.toLowerCase())
      ? `${first} — ${second}`
      : first;
    cleaned = candidate;
  } else if (cleaned.includes(';')) {
    cleaned = cleaned.split(';')[0].trim();
  }

  // Strip trailing punctuation
  cleaned = cleaned.replace(/[-–—,:;\s]+$/, '').trim();

  // Hard cap length without cutting a word in half
  if (cleaned.length > 74) {
    const sliced = cleaned.slice(0, 74);
    const lastSpace = sliced.lastIndexOf(' ');
    cleaned = (lastSpace > 36 ? sliced.slice(0, lastSpace) : sliced).replace(/[-–—,:;\s]+$/, '');
    // Close unmatched parenthesis if needed
    const opens = (cleaned.match(/\(/g) || []).length;
    const closes = (cleaned.match(/\)/g) || []).length;
    if (opens > closes) {
      cleaned = cleaned.replace(/\s*\([^)]*$/, '').trim();
    }
  }

  if (
    acuity &&
    !cleaned.toLowerCase().includes(acuity.toLowerCase()) &&
    cleaned.length <= 64
  ) {
    cleaned = `${cleaned} (${acuity})`;
  }

  return cleaned || 'Clinical Evaluation';
}

