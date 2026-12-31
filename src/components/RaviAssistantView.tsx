import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Sparkles,
  Bot,
  ShieldCheck,
  CheckCircle2,
  BookOpen,
  Stethoscope,
  Search,
  Printer,
  Copy,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ArrowLeft,
  RefreshCw,
  FileText,
  Info,
  RotateCcw,
  HelpCircle,
  AlertTriangle,
  ListFilter,
  X,
  Compass,
  BookmarkCheck,
  MessageCircle,
  ExternalLink,
  Eye,
  Lock,
  Mail,
  Plus,
  ImagePlus,
  Trash2,
  ScanEye,
  Loader2,
} from 'lucide-react';
import {
  AYURVEEZ_MEDICATIONS_STORE_URL,
  buildDoctorPrescriptionLink,
  buildPatientMedicationWhatsAppUrl,
  formatConsultationModeLabel,
  isSafeHttpsUrl,
  type ConsultationMode,
} from '../lib/types';
import {
  compressClinicalImageFile,
  formatImageExpiryDate,
  isClinicalImageExpired,
} from '../lib/imageUtils';
import {
  queryMedicalAssistant,
  getInstantClinicalAnalysis,
  getInvestigationReferenceDetails,
  searchShlokasWithAI,
  runAdaptiveDiagnosticInterview,
  analyzeClinicalImage,
  suggestSuspectedDiagnosis,
  type AIShlokaSearchResult,
  type ClinicalImageAnalysisResult,
  type DiagnosticCandidate,
  type DiagnosticLanguage,
  type DiagnosticQAHistoryItem,
  type DiagnosticQuestionItem,
  type InvestigationReferenceGuide,
  type MedicalAnalysisResult,
  type PathyMode,
  type SuspectedDiagnosisSuggestion,
} from '../services/geminiMedical';
import { CLINICAL_DISEASE_PRESETS } from '../data/clinicalDiseasePresets';
import { PrakritiAssessmentModal, type PrakritiAssessmentResult } from './PrakritiAssessmentModal';
import { PrescriptionPadView, type PrescriptionDoctorInfo } from './PrescriptionPadView';
import { DifferentialDiagnosisModal } from './DifferentialDiagnosisModal';
import {
  formatShortDiagnosis,
  type SavedPrescriptionRecord,
} from '../utils/prescriptionArchive';
import { saveDiagnosticFlowUpdate } from '../lib/diagnosticFlowCache';
import { saveSymptomDiagnosisMemory } from '../lib/symptomMemory';

export interface MedicosInitialPatient {
  name?: string;
  contact?: string;
  email?: string;
  address?: string;
  age?: string | number;
  gender?: 'Male' | 'Female' | 'Other' | '';
  symptoms?: string;
  duration?: string;
  notes?: string;
  visitType?: 'new' | 'follow_up' | string;
  consultationMode?: string;
  onlineCallType?: string;
  date?: string;
  slot?: string;
  bookingId?: string;
  weightKg?: number;
  heightCm?: number;
  bmi?: number;
  driveRecordsUrl?: string;
  clinicalImageDataUrl?: string;
  clinicalImageName?: string;
  clinicalImageUploadedAt?: unknown;
  clinicalImageExpiresAt?: unknown;
}

function detectPresetAndDiseaseFromPatient(rawSymptoms?: string): {
  presetId: string;
  diseaseName: string;
} {
  const cleaned = (rawSymptoms || '').trim();
  if (!cleaned) return { presetId: '', diseaseName: '' };
  const lower = cleaned.toLowerCase();
  const prefix = cleaned.split(':')[0]?.trim() || '';
  const prefixLower = prefix.toLowerCase();

  // 1. Exact or prefix match against preset name (e.g. demo cases: "Amavata (Rheumatoid Arthritis): ...")
  const exactPrefixMatch = CLINICAL_DISEASE_PRESETS.find((p) => {
    const pName = p.name.toLowerCase();
    const pShort = pName.split('(')[0].trim();
    return (
      prefixLower === pName ||
      (pShort.length >= 4 && prefixLower === pShort) ||
      lower.startsWith(pName)
    );
  });
  if (exactPrefixMatch) {
    return { presetId: exactPrefixMatch.id, diseaseName: exactPrefixMatch.name };
  }

  // 2. Substring match against name, Ayurvedic name, or modern name
  const subMatch = CLINICAL_DISEASE_PRESETS.find((p) => {
    const candidates = [
      p.name.toLowerCase(),
      p.name.toLowerCase().split('(')[0].trim(),
      (p.ayurvedicName || '').toLowerCase().split('(')[0].trim(),
      (p.modernName || '').toLowerCase().split('(')[0].trim(),
    ].filter((c) => c.length >= 4);
    return candidates.some((c) => lower.includes(c));
  });
  if (subMatch) {
    return { presetId: subMatch.id, diseaseName: subMatch.name };
  }

  if (prefix.length >= 2 && prefix.length <= 80 && cleaned.includes(':')) {
    return { presetId: '', diseaseName: prefix };
  }
  return { presetId: '', diseaseName: '' };
}

export interface MedicosPrescriptionActionPayload {
  result: MedicalAnalysisResult;
  patientName: string;
  patientAddress: string;
  patientContact: string;
  patientAge: string | number;
  patientGender: string;
  patientPrakriti: string;
  patientAgni: string;
  patientKostha: string;
  chiefComplaint?: string;
  diseaseInput: string;
  selectedAcharya: string;
  confirmedMedicines: Record<string, boolean>;
  confirmedShodhana: Record<string, boolean>;
  confirmedInvestigations: Record<string, boolean>;
  confirmedModernMedicines: Record<string, boolean>;
}

export interface MedicosInitialSnapshot {
  result: MedicalAnalysisResult;
  patientAddress?: string;
  patientContact?: string;
  diseaseInput: string;
  selectedAcharya: string;
  confirmedMedicines: Record<string, boolean>;
  confirmedShodhana: Record<string, boolean>;
  confirmedInvestigations: Record<string, boolean>;
  confirmedModernMedicines: Record<string, boolean>;
  prakriti?: string;
  agni?: string;
  kostha?: string;
  openPadInitially?: boolean;
}

const getStoredData = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const setStoredData = <T,>(key: string, value: T): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
};

const ACHARYA_TABS = [
  { id: 'charaka', label: 'Charaka', text: 'Charaka Samhita' },
  { id: 'sushruta', label: 'Sushruta', text: 'Sushruta Samhita' },
  { id: 'vagbhata', label: 'Vagbhata', text: 'Ashtanga Hridaya' },
  { id: 'chakradatta', label: 'Chakradatta', text: 'Chakradatta' },
  { id: 'sharangadhara', label: 'Sharangadhara', text: 'Sharangadhara Samhita' },
  { id: 'kashyapa', label: 'Kashyapa', text: 'Kashyapa Samhita (Kaumarabhritya)' },
];

export interface MedicosAssistantViewProps {
  isDark?: boolean;
  externalPresetId?: string | null;
  externalAcharyaId?: string | null;
  externalRecord?: SavedPrescriptionRecord | null;
  onClearExternalTriggers?: () => void;
  onSavePrescriptionToArchive?: (
    record: Omit<SavedPrescriptionRecord, 'id' | 'createdAt'>
  ) => void;
  onResetSignal?: number;
  initialPatient?: MedicosInitialPatient;
  initialSnapshot?: MedicosInitialSnapshot | null;
  doctorInfo?: PrescriptionDoctorInfo;
  onApprovePrescription?: (payload: MedicosPrescriptionActionPayload) => void | Promise<void>;
  approveBusy?: boolean;
  approveLabel?: string;
  onSaveDraftPrescription?: (payload: MedicosPrescriptionActionPayload) => void | Promise<void>;
  saveDraftBusy?: boolean;
  dateOverride?: string;
  customFooterNote?: string;
  hideHeading?: boolean;
  followUpSlot?: React.ReactNode;
  followUpDurationLabel?: string;
  followUpDateIso?: string;
  doctorSlug?: string;
  bookingId?: string;
  prescriptionId?: string;
  patientEmailNote?: string;
  onPatientEmailNoteChange?: (note: string) => void;
  patientEmailAddress?: string;
  onSendPatientEmail?: (
    payload: MedicosPrescriptionActionPayload | null,
    note: string
  ) => void | Promise<void>;
  sendEmailBusy?: boolean;
  patientPhoneForWhatsApp?: string;
  medicineFulfillmentMode?: 'ayurveez' | 'self';
  doctorWhatsapp?: string;
}

export const RaviAssistantView: React.FC<MedicosAssistantViewProps> = ({
  isDark = false,
  externalPresetId = null,
  externalAcharyaId = null,
  externalRecord = null,
  onClearExternalTriggers,
  onSavePrescriptionToArchive,
  onResetSignal = 0,
  initialPatient,
  initialSnapshot = null,
  doctorInfo,
  onApprovePrescription,
  approveBusy = false,
  approveLabel = 'Approve & Send to Patient',
  onSaveDraftPrescription,
  saveDraftBusy = false,
  dateOverride,
  customFooterNote,
  hideHeading = false,
  followUpSlot,
  followUpDurationLabel,
  followUpDateIso,
  doctorSlug,
  bookingId,
  prescriptionId,
  patientEmailNote,
  onPatientEmailNoteChange,
  patientEmailAddress,
  onSendPatientEmail,
  sendEmailBusy = false,
  patientPhoneForWhatsApp,
  medicineFulfillmentMode = 'ayurveez',
  doctorWhatsapp = '',
}) => {
  const isCheckupMode = Boolean(initialPatient || initialSnapshot);

  const savedMedicsDraft = useMemo(
    () => {
      if (isCheckupMode) {
        const draftKey = bookingId ? `avz_consult_draft_${bookingId}` : '';
        if (!initialSnapshot && draftKey) {
          try {
            const rawDraft = localStorage.getItem(draftKey);
            if (rawDraft) {
              const parsed = JSON.parse(rawDraft) as Record<string, any>;
              const maxAgeMs = 14 * 24 * 60 * 60 * 1000;
              if (parsed && typeof parsed.savedAt === 'number' && Date.now() - parsed.savedAt < maxAgeMs) {
                return {
                  patientName: parsed.patientName ?? initialPatient?.name ?? '',
                  patientAddress: parsed.patientAddress ?? initialPatient?.address ?? '',
                  patientContact: parsed.patientContact ?? initialPatient?.contact ?? '',
                  patientAge: parsed.patientAge ?? initialPatient?.age ?? '',
                  patientGender: parsed.patientGender ?? initialPatient?.gender ?? 'Female',
                  patientPrakriti: parsed.patientPrakriti ?? '',
                  patientAgni: parsed.patientAgni ?? '',
                  patientKostha: parsed.patientKostha ?? '',
                  selectedPresetId: parsed.selectedPresetId ?? '',
                  diseaseInput: parsed.diseaseInput ?? '',
                  symptomsInput: parsed.symptomsInput ?? initialPatient?.symptoms ?? '',
                  durationInput: parsed.durationInput ?? initialPatient?.duration ?? '',
                  notesInput: parsed.notesInput ?? initialPatient?.notes ?? '',
                  __restoredConsultDraft: parsed,
                };
              }
            }
          } catch {
            // ignore corrupted draft
          }
        }
        const detected = initialSnapshot
          ? { presetId: '', diseaseName: initialSnapshot.diseaseInput || '' }
          : detectPresetAndDiseaseFromPatient(initialPatient?.symptoms);
        return {
          patientName: initialPatient?.name ?? '',
          patientAddress: initialSnapshot?.patientAddress ?? initialPatient?.address ?? '',
          patientContact: initialSnapshot?.patientContact ?? initialPatient?.contact ?? '',
          patientAge: initialPatient?.age ?? '',
          patientGender: initialPatient?.gender ?? 'Female',
          patientPrakriti: initialSnapshot?.prakriti || '',
          patientAgni: initialSnapshot?.agni || '',
          patientKostha: initialSnapshot?.kostha || '',
          selectedPresetId: detected.presetId,
          diseaseInput: detected.diseaseName,
          symptomsInput: initialPatient?.symptoms ?? '',
          durationInput: initialPatient?.duration ?? '',
          notesInput: initialPatient?.notes ?? '',
        };
      }
      return getStoredData<Record<string, any>>('ayurlife_medics_state', {
        patientName: '',
        patientAddress: '',
        patientContact: '',
        patientAge: '38',
        patientGender: 'Female',
        patientPrakriti: '',
        patientAgni: '',
        patientKostha: '',
        selectedPresetId: 'amavata',
        diseaseInput: 'Amavata (Rheumatoid Arthritis)',
        symptomsInput: '',
        durationInput: '',
        notesInput: '',
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [patientName, setPatientName] = useState<string>(savedMedicsDraft.patientName ?? '');
  const [patientAddress, setPatientAddress] = useState<string>(savedMedicsDraft.patientAddress ?? '');
  const [patientContact, setPatientContact] = useState<string>(savedMedicsDraft.patientContact ?? '');
  const [patientAge, setPatientAge] = useState<string | number>(savedMedicsDraft.patientAge ?? '38');
  const [patientGender, setPatientGender] = useState<'Male' | 'Female' | 'Other' | ''>(
    savedMedicsDraft.patientGender ?? 'Female'
  );
  const [patientPrakriti, setPatientPrakriti] = useState<string>(
    isCheckupMode ? (savedMedicsDraft.patientPrakriti ?? '') : (savedMedicsDraft.patientPrakriti ?? '')
  );
  const [patientAgni, setPatientAgni] = useState<string>(savedMedicsDraft.patientAgni ?? '');
  const [patientKostha, setPatientKostha] = useState<string>(savedMedicsDraft.patientKostha ?? '');
  const [isPrakritiModalOpen, setIsPrakritiModalOpen] = useState(false);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(savedMedicsDraft.selectedPresetId ?? 'amavata');

  // Clinical Image Upload & AI Visual Analysis state
  const validInitialClinicalImage =
    initialPatient?.clinicalImageDataUrl &&
    !isClinicalImageExpired(
      initialPatient?.clinicalImageExpiresAt,
      initialPatient?.clinicalImageUploadedAt
    )
      ? initialPatient.clinicalImageDataUrl
      : '';
  const [clinicalImageDataUrl, setClinicalImageDataUrl] = useState<string>(validInitialClinicalImage);
  const [clinicalImageName, setClinicalImageName] = useState<string>(
    validInitialClinicalImage ? initialPatient?.clinicalImageName || 'patient-photo.jpg' : ''
  );
  const [clinicalImageExpiresAt, setClinicalImageExpiresAt] = useState<unknown>(
    validInitialClinicalImage ? initialPatient?.clinicalImageExpiresAt : undefined
  );
  const [clinicalImageUploading, setClinicalImageUploading] = useState(false);
  const [clinicalImageAnalyzing, setClinicalImageAnalyzing] = useState(false);
  const [clinicalImageError, setClinicalImageError] = useState<string | null>(null);
  const [clinicalImageAnalysis, setClinicalImageAnalysis] =
    useState<ClinicalImageAnalysisResult | null>(null);
  const [imageQuestionAnswers, setImageQuestionAnswers] = useState<Record<number, string>>({});

  const [diseaseInput, setDiseaseInput] = useState(
    savedMedicsDraft.diseaseInput ?? (isCheckupMode ? '' : 'Amavata (Rheumatoid Arthritis)')
  );
  const [symptomsInput, setSymptomsInput] = useState(savedMedicsDraft.symptomsInput ?? '');
  const [durationInput, setDurationInput] = useState(savedMedicsDraft.durationInput ?? '');
  const [notesInput, setNotesInput] = useState(savedMedicsDraft.notesInput ?? '');

  useEffect(() => {
    if (isCheckupMode) return;
    setStoredData('ayurlife_medics_state', {
      patientName,
      patientAddress,
      patientContact,
      patientAge,
      patientGender,
      patientPrakriti,
      patientAgni,
      patientKostha,
      selectedPresetId,
      diseaseInput,
      symptomsInput,
      durationInput,
      notesInput,
    });
  }, [
    isCheckupMode,
    patientName,
    patientAddress,
    patientContact,
    patientAge,
    patientGender,
    patientPrakriti,
    patientAgni,
    patientKostha,
    selectedPresetId,
    diseaseInput,
    symptomsInput,
    durationInput,
    notesInput,
  ]);

  const consultDraftStorageKey = isCheckupMode && bookingId ? `avz_consult_draft_${bookingId}` : '';
  const restoredConsultDraft = savedMedicsDraft.__restoredConsultDraft as Record<string, any> | undefined;
  const [consultDraftRestored, setConsultDraftRestored] = useState<boolean>(Boolean(restoredConsultDraft));
  const clearConsultDraft = () => {
    if (!consultDraftStorageKey) return;
    try {
      localStorage.removeItem(consultDraftStorageKey);
    } catch {
      // ignore
    }
    setConsultDraftRestored(false);
  };

  const [isSearchingMedics, setIsSearchingMedics] = useState(false);
  const [medicsResult, setMedicsResult] = useState<MedicalAnalysisResult | null>(() => {
    if (initialSnapshot?.result) return initialSnapshot.result;
    return getInstantClinicalAnalysis({
      diseaseName:
        savedMedicsDraft.diseaseInput || (isCheckupMode ? '' : 'Amavata (Rheumatoid Arthritis)'),
      symptoms: savedMedicsDraft.symptomsInput || '',
      duration: savedMedicsDraft.durationInput || undefined,
      notes: savedMedicsDraft.notesInput || undefined,
      patientAge: Number(savedMedicsDraft.patientAge) || 38,
      patientGender: savedMedicsDraft.patientGender || 'Female',
      prakriti: savedMedicsDraft.patientPrakriti
        ? `${savedMedicsDraft.patientPrakriti}${savedMedicsDraft.patientAgni ? ` (Agni: ${savedMedicsDraft.patientAgni}${savedMedicsDraft.patientKostha ? `, Kostha: ${savedMedicsDraft.patientKostha}` : ''})` : ''}`
        : undefined,
      agni: savedMedicsDraft.patientAgni || undefined,
      kostha: savedMedicsDraft.patientKostha || undefined,
    });
  });

  const [notice, setNotice] = useState<{ type: 'info' | 'error' | 'success'; text: string } | null>(null);
  const [isCopiedDDx, setIsCopiedDDx] = useState(false);
  const [selectedAcharya, setSelectedAcharya] = useState<string>(
    initialSnapshot?.selectedAcharya || 'charaka'
  );
  const [activeShlokaIndex, setActiveShlokaIndex] = useState<number>(0);
  const [activeDiseaseShlokaIndex, setActiveDiseaseShlokaIndex] = useState<number>(0);
  const [showAllChikitsaShlokas, setShowAllChikitsaShlokas] = useState<boolean>(false);
  const [aiShlokaQuery, setAiShlokaQuery] = useState<string>(
    savedMedicsDraft.diseaseInput || (isCheckupMode ? savedMedicsDraft.symptomsInput || '' : 'Amavata (Rheumatoid Arthritis)')
  );
  const [isSearchingShlokaAI, setIsSearchingShlokaAI] = useState<boolean>(false);
  const [isShlokaAISourced, setIsShlokaAISourced] = useState<boolean>(false);
  const [confirmedMedicines, setConfirmedMedicines] = useState<Record<string, boolean>>(
    initialSnapshot?.confirmedMedicines || {}
  );
  const [confirmedShodhana, setConfirmedShodhana] = useState<Record<string, boolean>>(
    initialSnapshot?.confirmedShodhana || {}
  );
  const [confirmedInvestigations, setConfirmedInvestigations] = useState<Record<string, boolean>>(
    initialSnapshot?.confirmedInvestigations || {}
  );
  const [confirmedModernMedicines, setConfirmedModernMedicines] = useState<Record<string, boolean>>(
    initialSnapshot?.confirmedModernMedicines || {}
  );
  const [prashnaAnswers, setPrashnaAnswers] = useState<Record<number, string>>({});
  const [additionalPrashnaNote, setAdditionalPrashnaNote] = useState<string>('');
  const [isRefreshingPrashna, setIsRefreshingPrashna] = useState<boolean>(false);
  const [prashnaRefreshedBanner, setPrashnaRefreshedBanner] = useState<string | null>(null);
  const [activeInvestigationInfo, setActiveInvestigationInfo] =
    useState<InvestigationReferenceGuide | null>(null);
  const [showPrescriptionPad, setShowPrescriptionPad] = useState<boolean>(
    Boolean(initialSnapshot?.openPadInitially)
  );
  const [workspaceStep, setWorkspaceStep] = useState<'intake' | 'questionnaire' | 'diagnosis'>(
    initialSnapshot ? 'diagnosis' : 'intake'
  );
  const [hasTriggeredDiagnosis, setHasTriggeredDiagnosis] = useState<boolean>(
    Boolean(initialSnapshot)
  );
  const [pathyMode, setPathyMode] = useState<PathyMode>('both');
  const [diagnosticEntryMode, setDiagnosticEntryMode] = useState<'questionnaire' | 'skip'>('questionnaire');
  const [questionnaireLanguage, setQuestionnaireLanguage] = useState<DiagnosticLanguage>('en');
  const [showManualDiagnosisPanel, setShowManualDiagnosisPanel] = useState<boolean>(false);
  const [showPatientFormDetails, setShowPatientFormDetails] = useState<boolean>(false);
  const [showClinicalSuggestionInfo, setShowClinicalSuggestionInfo] = useState<boolean>(false);
  const [showSelectedAuthority, setShowSelectedAuthority] = useState<boolean>(false);
  const [showDiseaseShloka, setShowDiseaseShloka] = useState<boolean>(false);
  const [showChikitsaShlokas, setShowChikitsaShlokas] = useState<boolean>(false);
  const [showSection3DDx, setShowSection3DDx] = useState<boolean>(false);
  const [localShareNote, setLocalShareNote] = useState<string>('');
  const [refreshingFollowUpIdx, setRefreshingFollowUpIdx] = useState<number | null>(null);
  const [archivedFeedback, setArchivedFeedback] = useState<boolean>(false);
  const [interviewRound, setInterviewRound] = useState<number>(1);
  const [interviewQuestions, setInterviewQuestions] = useState<DiagnosticQuestionItem[]>([]);
  const [interviewHistory, setInterviewHistory] = useState<DiagnosticQAHistoryItem[]>([]);
  const [workingHypothesis, setWorkingHypothesis] = useState<string>('');
  const [confidencePercent, setConfidencePercent] = useState<number>(0);
  const [primaryCandidate, setPrimaryCandidate] = useState<DiagnosticCandidate | null>(null);
  const [readyForDiagnosis, setReadyForDiagnosis] = useState<boolean>(false);
  const [interviewLiveAI, setInterviewLiveAI] = useState<boolean>(true);
  const [interviewSource, setInterviewSource] = useState<'live_ai' | 'cached_flow' | 'offline'>('live_ai');
  const [interviewError, setInterviewError] = useState<string | null>(null);
  const [isLoadingNextRound, setIsLoadingNextRound] = useState<boolean>(false);
  const [selectedOptionsMap, setSelectedOptionsMap] = useState<Record<string, string[]>>({});
  const [customAnswerMap, setCustomAnswerMap] = useState<Record<string, string>>({});
  const [showAnsweredHistory, setShowAnsweredHistory] = useState<boolean>(false);
  const [askedQuestionTrail, setAskedQuestionTrail] = useState<DiagnosticQuestionItem[]>([]);
  const [questionStepIndex, setQuestionStepIndex] = useState<number>(0);
  const [estimatedTotalSteps, setEstimatedTotalSteps] = useState<number>(5);
  const [interviewExhausted, setInterviewExhausted] = useState<boolean>(false);
  const [revealKashyapaForAdult, setRevealKashyapaForAdult] = useState<boolean>(false);
  const [isDDxModalOpen, setIsDDxModalOpen] = useState(false);

  // Track AI-suggested baseline disease so "Manual Diagnosis" button shows ONLY after doctor edits it
  const [aiBaselineDisease, setAiBaselineDisease] = useState<string>(() => {
    const initialSuggested =
      initialSnapshot?.diseaseInput ||
      savedMedicsDraft.diseaseInput ||
      (isCheckupMode ? '' : 'Amavata (Rheumatoid Arthritis)');
    return initialSuggested.trim();
  });
  const [showDiagnosisReasoning, setShowDiagnosisReasoning] = useState<boolean>(false);
  const [isAutoDiagnosing, setIsAutoDiagnosing] = useState<boolean>(false);
  const [autoDiagnosisInfo, setAutoDiagnosisInfo] =
    useState<SuspectedDiagnosisSuggestion | null>(null);
  const [autoDiagnoseError, setAutoDiagnoseError] = useState<string | null>(null);
  const doctorEditedDiseaseRef = useRef<boolean>(false);

  // Inline click-to-edit state (no extra Edit button)
  const [editingShamana, setEditingShamana] = useState<{
    idx: number;
    origName: string;
    field: 'medicineName' | 'dosage' | 'anupana' | 'timing';
    value: string;
  } | null>(null);
  const [editingModern, setEditingModern] = useState<{
    idx: number;
    origName: string;
    field: 'genericName' | 'standardRegimen';
    value: string;
  } | null>(null);

  // Custom "+" add forms for Shamana, Panchakarma, Investigation, and Modern Medicine
  const [showAddShamana, setShowAddShamana] = useState(false);
  const [newShamana, setNewShamana] = useState({ medicineName: '', dosage: '', anupana: '', timing: '' });
  const [showAddShodhana, setShowAddShodhana] = useState(false);
  const [newShodhana, setNewShodhana] = useState({ procedure: '', details: '' });
  const [showAddInvestigation, setShowAddInvestigation] = useState(false);
  const [newInvestigation, setNewInvestigation] = useState({ testName: '', diagnosticPurpose: '' });
  const [showAddModern, setShowAddModern] = useState(false);
  const [newModern, setNewModern] = useState({ genericName: '', dosage: '', timing: '' });

  // Staged questionnaire tracking (Q1-Q2 -> Q3-Q4 -> Q5-Q6 optional)
  const [questionStage, setQuestionStage] = useState<1 | 2 | 3>(1);
  const q2UpdatedFromQ1Ref = useRef<boolean>(false);

  const effectiveShareNote = onPatientEmailNoteChange
    ? (patientEmailNote ?? '')
    : localShareNote;
  const setEffectiveShareNote = (val: string) => {
    if (onPatientEmailNoteChange) onPatientEmailNoteChange(val);
    else setLocalShareNote(val);
  };

  useEffect(() => {
    if (!showManualDiagnosisPanel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowManualDiagnosisPanel(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showManualDiagnosisPanel]);

  useEffect(() => {
    setArchivedFeedback(false);
  }, [medicsResult, diseaseInput]);
  const didMountSyncRef = useRef(false);
  const symptomsTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const numericPatientAge = useMemo(() => {
    const m = String(patientAge ?? '').match(/\d+/);
    return m ? Number(m[0]) : null;
  }, [patientAge]);
  const isAdultForKashyapa = numericPatientAge !== null && numericPatientAge >= 19;
  const isPediatricForKashyapa = numericPatientAge !== null && numericPatientAge <= 18;

  useEffect(() => {
    setRevealKashyapaForAdult(false);
  }, [patientAge, selectedAcharya]);

  const resizeSymptomsTextarea = () => {
    const el = symptomsTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(88, el.scrollHeight)}px`;
  };

  useEffect(() => {
    if (workspaceStep === 'intake') {
      resizeSymptomsTextarea();
    }
  }, [symptomsInput, workspaceStep]);

  const showNotice = (type: 'info' | 'error' | 'success', text: string) => {
    setNotice({ type, text });
    if (type !== 'error') {
      setTimeout(() => {
        setNotice((cur) => (cur?.text === text ? null : cur));
      }, 4500);
    }
  };

  useEffect(() => {
    if (!activeInvestigationInfo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveInvestigationInfo(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeInvestigationInfo]);

  const applyAIShlokaToMedicsResult = (
    aiShloka: AIShlokaSearchResult,
    targetAcharyaKey: string
  ) => {
    setIsShlokaAISourced(Boolean(aiShloka.isLiveAI));
    setActiveShlokaIndex(0);
    setMedicsResult((prev) => {
      if (!prev) return prev;
      const acharyaNames: Record<string, string> = {
        charaka: 'Acharya Charaka (Charaka Samhita)',
        sushruta: 'Acharya Sushruta (Sushruta Samhita)',
        vagbhata: 'Acharya Vagbhata (Ashtanga Hridaya)',
        chakradatta: 'Acharya Chakrapani Datta (Chakradatta)',
        sharangadhara: 'Acharya Sharangadhara (Sharangadhara Samhita)',
        kashyapa: 'Acharya Kashyapa (Kashyapa Samhita — Kaumarabhritya)',
      };
      const existingProtocols = prev.ayurvedicAnalysis.acharyaProtocols || {};
      const currentProto = existingProtocols[targetAcharyaKey];

      const updatedProto = {
        acharyaId: targetAcharyaKey,
        acharyaName:
          currentProto?.acharyaName ||
          acharyaNames[targetAcharyaKey] ||
          aiShloka.acharyaAuthority ||
          'Classical Samhita',
        sourceTextbook:
          aiShloka.diseaseShloka.sourceBook ||
          currentProto?.sourceTextbook ||
          'Classical Samhita',
        isDirectlyMentioned: true,
        mentionStatusNote:
          currentProto?.mentionStatusNote ||
          `Classical verse from ${aiShloka.diseaseShloka.sourceBook} (${aiShloka.diseaseShloka.chapterAndVerse}).`,
        clinicalPhilosophy:
          currentProto?.clinicalPhilosophy || aiShloka.diseaseShloka.meaning,
        diseaseReference: `${aiShloka.diseaseShloka.sourceBook} (${aiShloka.diseaseShloka.chapterAndVerse})`,
        shlokaReference: aiShloka.diseaseShloka,
        chikitsaSutra: aiShloka.chikitsaSutra || prev.ayurvedicAnalysis.chikitsaSutra,
        chikitsaSutraReference:
          aiShloka.chikitsaSutraReference ||
          `${aiShloka.diseaseShloka.sourceBook} (${aiShloka.diseaseShloka.chapterAndVerse})`,
        chikitsaShlokas:
          aiShloka.chikitsaShlokas && aiShloka.chikitsaShlokas.length > 0
            ? aiShloka.chikitsaShlokas
            : currentProto?.chikitsaShlokas || [],
        shamanaChikitsa: currentProto?.shamanaChikitsa || prev.ayurvedicAnalysis.shamanaChikitsa,
        shodhanaChikitsa: currentProto?.shodhanaChikitsa || prev.ayurvedicAnalysis.shodhanaChikitsa,
        paraSurgicalTherapy:
          currentProto?.paraSurgicalTherapy || prev.ayurvedicAnalysis.paraSurgicalTherapy,
      };

      return {
        ...prev,
        ayurvedicAnalysis: {
          ...prev.ayurvedicAnalysis,
          shlokaReference: aiShloka.diseaseShloka,
          chikitsaSutra: aiShloka.chikitsaSutra || prev.ayurvedicAnalysis.chikitsaSutra,
          chikitsaShlokas:
            aiShloka.chikitsaShlokas && aiShloka.chikitsaShlokas.length > 0
              ? aiShloka.chikitsaShlokas
              : prev.ayurvedicAnalysis.chikitsaShlokas,
          acharyaProtocols: {
            ...existingProtocols,
            [targetAcharyaKey]: updatedProto,
          },
        },
      };
    });
  };

  const handleSearchShlokaWithAI = async (customQuery?: string, customAcharya?: string) => {
    const queryToUse =
      (customQuery !== undefined ? customQuery : aiShlokaQuery).trim() ||
      diseaseInput.trim() ||
      symptomsInput.trim() ||
      medicsResult?.ayurvedicAnalysis.vyadhiVinischaya ||
      'Amavata';
    const acharyaToUse = customAcharya || selectedAcharya || 'charaka';

    setAiShlokaQuery(queryToUse);
    setIsSearchingShlokaAI(true);
    try {
      const aiRes = await searchShlokasWithAI(queryToUse, acharyaToUse);
      applyAIShlokaToMedicsResult(aiRes, acharyaToUse);
    } catch {
      showNotice('info', 'Showing classical Samhita library reference for this condition.');
    } finally {
      setIsSearchingShlokaAI(false);
    }
  };

  // On initial mount (when no saved snapshot is loaded), pre-tick suggested therapies
  // and auto-pick the first directly-mentioned Acharya if Charaka is N/A.
  // Live AI shloka search runs when the doctor clicks "Diagnosis & Treatments".
  useEffect(() => {
    if (didMountSyncRef.current) return;
    didMountSyncRef.current = true;
    if (initialSnapshot || !medicsResult) return;

    initializeChecksFromResult(medicsResult);

    if (
      selectedAcharya !== 'all' &&
      medicsResult.ayurvedicAnalysis.acharyaProtocols &&
      medicsResult.ayurvedicAnalysis.acharyaProtocols[selectedAcharya]?.isDirectlyMentioned === false
    ) {
      const firstDirect = Object.keys(medicsResult.ayurvedicAnalysis.acharyaProtocols).find(
        (k) => medicsResult.ayurvedicAnalysis.acharyaProtocols?.[k]?.isDirectlyMentioned
      );
      if (firstDirect) {
        setSelectedAcharya(firstDirect);
      }
    }

    if (restoredConsultDraft) {
      if (restoredConsultDraft.pathyMode) setPathyMode(restoredConsultDraft.pathyMode);
      if (restoredConsultDraft.questionnaireLanguage) {
        setQuestionnaireLanguage(restoredConsultDraft.questionnaireLanguage);
      }
      if (restoredConsultDraft.selectedAcharya) setSelectedAcharya(restoredConsultDraft.selectedAcharya);
      if (Array.isArray(restoredConsultDraft.interviewHistory)) {
        setInterviewHistory(restoredConsultDraft.interviewHistory);
      }
      if (Array.isArray(restoredConsultDraft.askedQuestionTrail)) {
        setAskedQuestionTrail(restoredConsultDraft.askedQuestionTrail);
      }
      if (restoredConsultDraft.selectedOptionsMap) {
        setSelectedOptionsMap(restoredConsultDraft.selectedOptionsMap);
      }
      if (restoredConsultDraft.customAnswerMap) {
        setCustomAnswerMap(restoredConsultDraft.customAnswerMap);
      }
      if (typeof restoredConsultDraft.additionalPrashnaNote === 'string') {
        setAdditionalPrashnaNote(restoredConsultDraft.additionalPrashnaNote);
      }
      if (restoredConsultDraft.prashnaAnswers) {
        setPrashnaAnswers(restoredConsultDraft.prashnaAnswers);
      }
      if (restoredConsultDraft.autoDiagnosisInfo) {
        setAutoDiagnosisInfo(restoredConsultDraft.autoDiagnosisInfo);
      }
      if (restoredConsultDraft.confirmedMedicines) {
        setConfirmedMedicines(restoredConsultDraft.confirmedMedicines);
      }
      if (restoredConsultDraft.confirmedShodhana) {
        setConfirmedShodhana(restoredConsultDraft.confirmedShodhana);
      }
      if (restoredConsultDraft.confirmedInvestigations) {
        setConfirmedInvestigations(restoredConsultDraft.confirmedInvestigations);
      }
      if (restoredConsultDraft.confirmedModernMedicines) {
        setConfirmedModernMedicines(restoredConsultDraft.confirmedModernMedicines);
      }
      if (restoredConsultDraft.workingHypothesis) {
        setWorkingHypothesis(restoredConsultDraft.workingHypothesis);
      }
      if (typeof restoredConsultDraft.confidencePercent === 'number') {
        setConfidencePercent(restoredConsultDraft.confidencePercent);
      }
      if (restoredConsultDraft.hasTriggeredDiagnosis) {
        setHasTriggeredDiagnosis(true);
      }
      if (
        restoredConsultDraft.workspaceStep === 'intake' ||
        restoredConsultDraft.workspaceStep === 'questionnaire' ||
        restoredConsultDraft.workspaceStep === 'diagnosis'
      ) {
        setWorkspaceStep(restoredConsultDraft.workspaceStep);
      }
      if (restoredConsultDraft.diseaseInput) {
        doctorEditedDiseaseRef.current = true;
      }
      return;
    }

    // Trigger live AI suspected diagnosis automatically in the background when opening a patient
    // consultation, only if the doctor does not already have an entered diagnosis.
    if (
      isCheckupMode &&
      !diseaseInput.trim() &&
      !doctorEditedDiseaseRef.current &&
      (initialPatient?.symptoms || '').trim()
    ) {
      void runAutoSuggestDiagnosis(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced auto-save for doctor's live consultation draft (survives sudden tab close)
  useEffect(() => {
    if (!consultDraftStorageKey || initialSnapshot) return;
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(
          consultDraftStorageKey,
          JSON.stringify({
            savedAt: Date.now(),
            patientName,
            patientAddress,
            patientContact,
            patientAge,
            patientGender,
            patientPrakriti,
            patientAgni,
            patientKostha,
            selectedPresetId,
            diseaseInput,
            symptomsInput,
            durationInput,
            notesInput,
            pathyMode,
            questionnaireLanguage,
            workspaceStep,
            hasTriggeredDiagnosis,
            selectedAcharya,
            interviewHistory: interviewHistory.slice(0, 20),
            askedQuestionTrail: askedQuestionTrail.slice(0, 15),
            selectedOptionsMap,
            customAnswerMap,
            additionalPrashnaNote,
            prashnaAnswers,
            autoDiagnosisInfo,
            confirmedMedicines,
            confirmedShodhana,
            confirmedInvestigations,
            confirmedModernMedicines,
            workingHypothesis,
            confidencePercent,
          })
        );
      } catch {
        // ignore quota errors
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [
    consultDraftStorageKey,
    initialSnapshot,
    patientName,
    patientAddress,
    patientContact,
    patientAge,
    patientGender,
    patientPrakriti,
    patientAgni,
    patientKostha,
    selectedPresetId,
    diseaseInput,
    symptomsInput,
    durationInput,
    notesInput,
    pathyMode,
    questionnaireLanguage,
    workspaceStep,
    hasTriggeredDiagnosis,
    selectedAcharya,
    interviewHistory,
    askedQuestionTrail,
    selectedOptionsMap,
    customAnswerMap,
    additionalPrashnaNote,
    prashnaAnswers,
    autoDiagnosisInfo,
    confirmedMedicines,
    confirmedShodhana,
    confirmedInvestigations,
    confirmedModernMedicines,
    workingHypothesis,
    confidencePercent,
  ]);

  const runAutoSuggestDiagnosis = async (force = false) => {
    const rawSymptoms = (symptomsInput || initialPatient?.symptoms || '').trim();
    if (!rawSymptoms) return;
    if (!force && doctorEditedDiseaseRef.current) return;
    if (force) {
      doctorEditedDiseaseRef.current = false;
    }
    setIsAutoDiagnosing(true);
    setAutoDiagnoseError(null);
    try {
      const suggestion = await suggestSuspectedDiagnosis({
        appointmentId: bookingId || undefined,
        forceRefresh: force,
        symptoms: rawSymptoms,
        duration: (durationInput || initialPatient?.duration || '').trim() || undefined,
        notes: (notesInput || initialPatient?.notes || '').trim() || undefined,
        patientAge: patientAge || initialPatient?.age || undefined,
        patientGender: patientGender || initialPatient?.gender || undefined,
        prakriti: patientPrakriti || undefined,
        agni: patientAgni || undefined,
        kostha: patientKostha || undefined,
      });
      setAutoDiagnosisInfo(suggestion);
      if (force || !doctorEditedDiseaseRef.current) {
        setDiseaseInput(suggestion.diseaseName);
        setAiBaselineDisease(suggestion.diseaseName);
        setAiShlokaQuery(suggestion.diseaseName);
        const matchedId = findMatchingPresetId(suggestion.diseaseName);
        setSelectedPresetId(matchedId);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to auto-diagnose right now.';
      setAutoDiagnoseError(msg);
      // Fallback only if field is completely empty and offline baseline exists
      if (
        !doctorEditedDiseaseRef.current &&
        !diseaseInput.trim() &&
        medicsResult?.ayurvedicAnalysis?.vyadhiVinischaya
      ) {
        const fallbackName = medicsResult.ayurvedicAnalysis.vyadhiVinischaya.trim();
        setDiseaseInput(fallbackName);
        setAiBaselineDisease(fallbackName);
      }
    } finally {
      setIsAutoDiagnosing(false);
    }
  };

  const findMatchingPresetId = (rawText: string): string => {
    const cleaned = rawText.trim().toLowerCase();
    if (cleaned.length < 3) return '';
    const exact = CLINICAL_DISEASE_PRESETS.find((p) => {
      const pName = p.name.toLowerCase();
      const pShort = pName.split('(')[0].trim();
      const pAyu = (p.ayurvedicName || '').toLowerCase().split('(')[0].trim();
      const pMod = (p.modernName || '').toLowerCase().split('(')[0].trim();
      return (
        pName === cleaned ||
        (pShort.length >= 3 && pShort === cleaned) ||
        (pAyu.length >= 3 && pAyu === cleaned) ||
        (pMod.length >= 3 && pMod === cleaned)
      );
    });
    if (exact) return exact.id;
    const partial = CLINICAL_DISEASE_PRESETS.find((p) => {
      const pName = p.name.toLowerCase();
      const pShort = pName.split('(')[0].trim();
      const pMod = (p.modernName || '').toLowerCase().split('(')[0].trim();
      return (
        pName.includes(cleaned) ||
        (pShort.length >= 4 && cleaned.includes(pShort)) ||
        (pMod.length >= 4 && cleaned.includes(pMod))
      );
    });
    return partial?.id || '';
  };

  const handleManualDiseaseChange = (value: string) => {
    doctorEditedDiseaseRef.current = true;
    setDiseaseInput(value);
    const matchedId = findMatchingPresetId(value);
    setSelectedPresetId(matchedId);
  };

  const handleProceedManualDiagnosis = () => {
    const trimmed = diseaseInput.trim();
    const matchedId = selectedPresetId || findMatchingPresetId(trimmed);
    const matchedPreset = matchedId
      ? CLINICAL_DISEASE_PRESETS.find((d) => d.id === matchedId)
      : undefined;

    if (!trimmed && !matchedPreset) {
      showNotice(
        'error',
        'Please enter a disease name or select one from the 70 Diseases A-Z preset list.'
      );
      return;
    }

    const finalName = matchedPreset?.name || trimmed;
    setDiseaseInput(finalName);
    setSelectedPresetId(matchedPreset?.id || '');
    setAiShlokaQuery(finalName);
    setActiveShlokaIndex(0);
    setActiveDiseaseShlokaIndex(0);
    setShowPrescriptionPad(false);

    const instantRes = getInstantClinicalAnalysis({
      diseaseName: finalName,
      symptoms: symptomsInput.trim() || matchedPreset?.symptoms || '',
      duration: durationInput.trim() || undefined,
      notes: notesInput.trim() || undefined,
      patientAge: Number(patientAge) || 38,
      patientGender: patientGender || 'Female',
      prakriti: patientPrakriti
        ? `${patientPrakriti}${patientAgni ? ` (Agni: ${patientAgni}${patientKostha ? `, Kostha: ${patientKostha}` : ''})` : ''}`
        : undefined,
      agni: patientAgni || undefined,
      kostha: patientKostha || undefined,
    });
    setMedicsResult(instantRes);
    initializeChecksFromResult(instantRes);

    let targetAcharya = selectedAcharya;
    if (
      selectedAcharya !== 'all' &&
      instantRes.ayurvedicAnalysis.acharyaProtocols &&
      instantRes.ayurvedicAnalysis.acharyaProtocols[selectedAcharya]?.isDirectlyMentioned === false
    ) {
      const firstDirect = Object.keys(instantRes.ayurvedicAnalysis.acharyaProtocols).find(
        (k) => instantRes.ayurvedicAnalysis.acharyaProtocols?.[k]?.isDirectlyMentioned
      );
      if (firstDirect) {
        targetAcharya = firstDirect;
        setSelectedAcharya(firstDirect);
      }
    }
    if (targetAcharya !== 'all') {
      void handleSearchShlokaWithAI(finalName, targetAcharya);
    }

    setHasTriggeredDiagnosis(true);
    setWorkspaceStep('diagnosis');
    setPrashnaRefreshedBanner(`Manual diagnosis applied: ${formatShortDiagnosis(finalName, undefined, durationInput)}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectPreset = (presetId: string) => {
    doctorEditedDiseaseRef.current = true;
    setSelectedPresetId(presetId);
    if (!presetId) return;
    const p = CLINICAL_DISEASE_PRESETS.find((d) => d.id === presetId);
    if (p) {
      setDiseaseInput(p.name);
      setAiShlokaQuery(p.name);
      setPrashnaAnswers({});
      setAdditionalPrashnaNote('');
      setPrashnaRefreshedBanner(null);
      setActiveShlokaIndex(0);
      setActiveDiseaseShlokaIndex(0);
      setShowPrescriptionPad(false);

      const instantRes = getInstantClinicalAnalysis({
        diseaseName: p.name,
        symptoms: symptomsInput.trim() || p.symptoms,
        duration: durationInput.trim() || undefined,
        notes: notesInput.trim() || undefined,
        patientAge: Number(patientAge) || 38,
        patientGender: patientGender || 'Female',
        prakriti: patientPrakriti
          ? `${patientPrakriti}${patientAgni ? ` (Agni: ${patientAgni}${patientKostha ? `, Kostha: ${patientKostha}` : ''})` : ''}`
          : undefined,
        agni: patientAgni || undefined,
        kostha: patientKostha || undefined,
      });
      setMedicsResult(instantRes);
      initializeChecksFromResult(instantRes);

      let targetAcharya = selectedAcharya;
      if (
        selectedAcharya !== 'all' &&
        instantRes.ayurvedicAnalysis.acharyaProtocols &&
        instantRes.ayurvedicAnalysis.acharyaProtocols[selectedAcharya]?.isDirectlyMentioned === false
      ) {
        const firstDirect = Object.keys(instantRes.ayurvedicAnalysis.acharyaProtocols).find(
          (k) => instantRes.ayurvedicAnalysis.acharyaProtocols?.[k]?.isDirectlyMentioned
        );
        if (firstDirect) {
          targetAcharya = firstDirect;
          setSelectedAcharya(firstDirect);
        }
      }
      if (targetAcharya !== 'all') {
        void handleSearchShlokaWithAI(p.name, targetAcharya);
      }
    }
  };

  // Sync external navigation triggers (from Disease Directory, Acharyas, Saved Rx, or New Case)
  useEffect(() => {
    if (externalPresetId) {
      handleSelectPreset(externalPresetId);
      onClearExternalTriggers?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPresetId]);

  useEffect(() => {
    if (externalAcharyaId) {
      setSelectedAcharya(externalAcharyaId);
      setActiveShlokaIndex(0);
      setShowPrescriptionPad(false);
      onClearExternalTriggers?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalAcharyaId]);

  useEffect(() => {
    if (externalRecord) {
      setPatientName(externalRecord.patientName);
      setPatientAddress(externalRecord.patientAddress);
      setPatientContact(externalRecord.patientContact);
      setPatientAge(externalRecord.patientAge);
      setPatientGender(externalRecord.patientGender as 'Male' | 'Female' | 'Other' | '');
      setPatientPrakriti(externalRecord.patientPrakriti);
      setPatientAgni(externalRecord.patientAgni);
      setPatientKostha(externalRecord.patientKostha);
      setDiseaseInput(externalRecord.diseaseInput);
      setSelectedAcharya(externalRecord.selectedAcharya);
      setConfirmedMedicines(externalRecord.confirmedMedicines);
      setConfirmedShodhana(externalRecord.confirmedShodhana);
      setConfirmedInvestigations(externalRecord.confirmedInvestigations);
      setConfirmedModernMedicines(externalRecord.confirmedModernMedicines);
      setMedicsResult(externalRecord.result);
      setHasTriggeredDiagnosis(true);
      setWorkspaceStep('diagnosis');
      setShowPrescriptionPad(true);
      onClearExternalTriggers?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalRecord]);

  useEffect(() => {
    if (onResetSignal > 0) {
      setSelectedPresetId('');
      setDiseaseInput('');
      setSymptomsInput('');
      setDurationInput('');
      setNotesInput('');
      setPatientName('');
      setPatientAddress('');
      setPatientContact('');
      setPatientAge('');
      setPrashnaAnswers({});
      setAdditionalPrashnaNote('');
      setPrashnaRefreshedBanner(null);
      setInterviewRound(1);
      setInterviewQuestions([]);
      setInterviewHistory([]);
      setWorkingHypothesis('');
      setConfidencePercent(0);
      setPrimaryCandidate(null);
      setReadyForDiagnosis(false);
      setInterviewError(null);
      setSelectedOptionsMap({});
      setCustomAnswerMap({});
      setAskedQuestionTrail([]);
      setQuestionStepIndex(0);
      setEstimatedTotalSteps(6);
      setInterviewExhausted(false);
      setHasTriggeredDiagnosis(false);
      setWorkspaceStep('intake');
      setShowPrescriptionPad(false);
      showNotice('info', 'Started a fresh consultation sheet.');
    }
  }, [onResetSignal]);

  const handleClearAllFields = () => {
    clearConsultDraft();
    setSelectedPresetId('');
    setDiseaseInput('');
    setSymptomsInput('');
    setDurationInput('');
    setNotesInput('');
    setPatientName('');
    setPatientAddress('');
    setPatientContact('');
    setPatientAge('');
    setInterviewRound(1);
    setInterviewQuestions([]);
    setInterviewHistory([]);
    setWorkingHypothesis('');
    setConfidencePercent(0);
    setPrimaryCandidate(null);
    setReadyForDiagnosis(false);
    setInterviewError(null);
    setSelectedOptionsMap({});
    setCustomAnswerMap({});
    setAskedQuestionTrail([]);
    setQuestionStepIndex(0);
    setEstimatedTotalSteps(6);
    setInterviewExhausted(false);
    setAdditionalPrashnaNote('');
    setHasTriggeredDiagnosis(false);
    setWorkspaceStep('intake');
    setNotice(null);
  };

  const handleFillPresetDefaultSymptoms = () => {
    if (!selectedPresetId) return;
    const p = CLINICAL_DISEASE_PRESETS.find((d) => d.id === selectedPresetId);
    if (p) {
      setSymptomsInput(p.symptoms);
      setDurationInput(p.typicalDuration);
    }
  };

  const handleSavePrakritiAssessment = (result: PrakritiAssessmentResult) => {
    const nextPrakriti = result.prakriti?.trim() || patientPrakriti;
    if (result.prakriti?.trim()) setPatientPrakriti(result.prakriti.trim());
    if (result.agni?.trim()) setPatientAgni(result.agni.trim());
    if (result.kostha?.trim()) setPatientKostha(result.kostha.trim());
    const parts = [
      nextPrakriti || '',
      result.agni?.trim() || patientAgni || '',
      result.kostha?.trim() || patientKostha || '',
    ].filter(Boolean);
    showNotice(
      'success',
      parts.length > 0 ? `Updated constitution: ${parts.join(' · ')}.` : 'Updated Pariksha details.'
    );
  };

  const handleClinicalImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setClinicalImageUploading(true);
    setClinicalImageError(null);
    setClinicalImageAnalysis(null);
    setImageQuestionAnswers({});
    try {
      const compressed = await compressClinicalImageFile(file);
      setClinicalImageDataUrl(compressed.dataUrl);
      setClinicalImageName(compressed.fileName);
      setClinicalImageExpiresAt(compressed.expiresAtMs);
    } catch (err) {
      setClinicalImageError(
        err instanceof Error ? err.message : 'Could not process the selected image.'
      );
    } finally {
      setClinicalImageUploading(false);
    }
  };

  const handleAnalyzeClinicalImage = async () => {
    if (!clinicalImageDataUrl) return;
    setClinicalImageAnalyzing(true);
    setClinicalImageError(null);
    setImageQuestionAnswers({});
    try {
      const result = await analyzeClinicalImage({
        imageDataUrl: clinicalImageDataUrl,
        symptoms: symptomsInput.trim() || undefined,
        duration: durationInput.trim() || undefined,
        diseaseHint: diseaseInput.trim() || undefined,
        patientAge,
        patientGender: patientGender || undefined,
        prakriti: patientPrakriti || undefined,
        agni: patientAgni || undefined,
        kostha: patientKostha || undefined,
        notes: notesInput.trim() || undefined,
      });
      setClinicalImageAnalysis(result);
    } catch (err) {
      setClinicalImageError(
        err instanceof Error ? err.message : 'Could not analyze this clinical image right now.'
      );
    } finally {
      setClinicalImageAnalyzing(false);
    }
  };

  const getAnsweredImageQAs = (): DiagnosticQAHistoryItem[] => {
    if (!clinicalImageAnalysis?.questionsToConfirm?.length) return [];
    const items: DiagnosticQAHistoryItem[] = [];
    clinicalImageAnalysis.questionsToConfirm.forEach((question: string, idx: number) => {
      const answer = (imageQuestionAnswers[idx] || '').trim();
      if (answer) {
        items.push({
          round: idx + 1,
          question,
          answer,
          pathy: 'both',
          purpose: 'Clinical image visual differential confirmation',
        });
      }
    });
    return items;
  };

  const getImageClinicalSummaryNote = (): string => {
    if (!clinicalImageAnalysis) return '';
    const parts: string[] = [];
    const imp = clinicalImageAnalysis.primaryImpression;
    if (imp?.conditionName) {
      parts.push(
        `Clinical Image AI Visual Impression (${imp.confidencePercent}%): ${imp.conditionName}` +
          (imp.ayurvedicName ? ` | Ayurveda: ${imp.ayurvedicName}` : '') +
          (imp.modernName ? ` | Modern: ${imp.modernName}` : '')
      );
    }
    if (clinicalImageAnalysis.visualFindings.length > 0) {
      parts.push(`Observed Visual Findings: ${clinicalImageAnalysis.visualFindings.join('; ')}`);
    }
    if (clinicalImageAnalysis.symptomCorrelation) {
      parts.push(`Image-Symptom Correlation: ${clinicalImageAnalysis.symptomCorrelation}`);
    }
    return parts.join('\n');
  };

  const mergeImageQAsWithHistory = (
    baseHistory: DiagnosticQAHistoryItem[]
  ): DiagnosticQAHistoryItem[] => {
    const imgQAs = getAnsweredImageQAs();
    if (imgQAs.length === 0) return baseHistory;
    const merged: DiagnosticQAHistoryItem[] = [...imgQAs];
    for (const item of baseHistory) {
      const qNorm = item.question.trim().toLowerCase();
      if (!merged.some((m) => m.question.trim().toLowerCase() === qNorm)) {
        merged.push(item);
      }
    }
    return merged;
  };

  const initializeChecksFromResult = (res: MedicalAnalysisResult) => {
    const initChecks: Record<string, boolean> = {};
    res.ayurvedicAnalysis.shamanaChikitsa.forEach((m) => {
      initChecks[m.medicineName] = true;
    });
    if (res.ayurvedicAnalysis.acharyaProtocols) {
      Object.values(res.ayurvedicAnalysis.acharyaProtocols).forEach((proto) => {
        proto.shamanaChikitsa?.forEach((m) => {
          initChecks[m.medicineName] = true;
        });
      });
    }
    setConfirmedMedicines(initChecks);

    const initShodh: Record<string, boolean> = {};
    res.ayurvedicAnalysis.shodhanaChikitsa.forEach((s) => {
      initShodh[s.procedure] = true;
    });
    if (res.ayurvedicAnalysis.acharyaProtocols) {
      Object.values(res.ayurvedicAnalysis.acharyaProtocols).forEach((proto) => {
        proto.shodhanaChikitsa?.forEach((s) => {
          initShodh[s.procedure] = true;
        });
      });
    }
    setConfirmedShodhana(initShodh);

    const initInv: Record<string, boolean> = {};
    res.modernMedicineAnalysis.recommendedInvestigations.forEach((inv) => {
      const key = typeof inv === 'string' ? inv : inv.testName;
      initInv[key] = true;
    });
    setConfirmedInvestigations(initInv);

    const initModern: Record<string, boolean> = {};
    res.modernMedicineAnalysis.pharmacotherapyStandard.forEach((p) => {
      initModern[p.genericName] = true;
    });
    setConfirmedModernMedicines(initModern);
  };

  const buildAnswerForQuestion = (
    q: DiagnosticQuestionItem,
    roundNum: number
  ): DiagnosticQAHistoryItem | null => {
    const selected = selectedOptionsMap[q.id] || [];
    const custom = (customAnswerMap[q.id] || '').trim();
    const parts = [...selected];
    if (custom) parts.push(custom);
    if (parts.length === 0) return null;
    return {
      round: roundNum,
      question: q.question,
      answer: parts.join('; '),
      pathy: q.pathy,
      purpose: q.purpose,
    };
  };

  const buildFullHistoryFromTrail = (
    trail: DiagnosticQuestionItem[] = askedQuestionTrail
  ): DiagnosticQAHistoryItem[] => {
    const items: DiagnosticQAHistoryItem[] = [];
    trail.forEach((q, idx) => {
      const ans = buildAnswerForQuestion(q, idx + 1);
      if (ans) items.push(ans);
    });
    if (additionalPrashnaNote.trim()) {
      items.push({
        round: trail.length + 1,
        question: 'Additional Clinical Observations / Examination Notes',
        answer: additionalPrashnaNote.trim(),
        pathy: pathyMode,
      });
    }
    return items;
  };

  const toggleOptionForQuestion = (qId: string, opt: string) => {
    const cur = selectedOptionsMap[qId] || [];
    const exists = cur.includes(opt);
    const nextList = exists ? cur.filter((x) => x !== opt) : [...cur, opt];
    const nextMap = { ...selectedOptionsMap, [qId]: nextList };
    setSelectedOptionsMap(nextMap);

    // Deterministic ONE-TIME update: after answering Q1 (idx 0) in Stage 1, update Q2 ONCE if still unanswered
    const qIdx = askedQuestionTrail.findIndex((item) => item.id === qId);
    if (
      qIdx === 0 &&
      askedQuestionTrail.length >= 2 &&
      !q2UpdatedFromQ1Ref.current &&
      nextList.length > 0
    ) {
      const q2 = askedQuestionTrail[1];
      const q2AlreadyAnswered =
        (nextMap[q2.id]?.length || 0) > 0 || (customAnswerMap[q2.id] || '').trim().length > 0;
      if (!q2AlreadyAnswered) {
        q2UpdatedFromQ1Ref.current = true;
        const firstHistory: DiagnosticQAHistoryItem[] = [
          {
            round: 1,
            question: askedQuestionTrail[0].question,
            answer: nextList.join('; '),
            pathy: askedQuestionTrail[0].pathy,
          },
        ];
        void refreshSubsequentQuestions(0, firstHistory);
      }
    }
  };

  const refreshSubsequentQuestions = async (
    afterIndex: number,
    historyUpToHere: DiagnosticQAHistoryItem[]
  ) => {
    setRefreshingFollowUpIdx(afterIndex);
    try {
      const prakritiSummary = patientPrakriti
        ? `${patientPrakriti}${patientAgni ? ` (Agni: ${patientAgni}${patientKostha ? `, Kostha: ${patientKostha}` : ''})` : ''}`
        : undefined;
      const resp = await runAdaptiveDiagnosticInterview({
        patientAge: patientAge ? Number(patientAge) || patientAge : undefined,
        patientGender: patientGender || undefined,
        prakriti: prakritiSummary,
        agni: patientAgni || undefined,
        kostha: patientKostha || undefined,
        symptoms: symptomsInput.trim() || undefined,
        diseaseHint: diseaseInput.trim() || undefined,
        duration: durationInput.trim() || undefined,
        notes: notesInput.trim() || undefined,
        pathyMode,
        language: questionnaireLanguage,
        qaHistory: historyUpToHere,
        round: afterIndex + 2,
        oneByOne: true,
        forceFreshAI: false,
      });
      setWorkingHypothesis(resp.workingHypothesis);
      setConfidencePercent(resp.confidencePercent);
      setPrimaryCandidate(resp.primaryDiagnosisCandidate);
      setInterviewSource(resp.source || (resp.isLiveAI ? 'live_ai' : 'offline'));
      if (resp.readyForDiagnosis || resp.confidencePercent >= 82) {
        setReadyForDiagnosis(true);
        setInterviewExhausted(true);
      }
      const replacementQ2 = resp.nextQuestions[0];
      if (replacementQ2 && afterIndex === 0) {
        setAskedQuestionTrail((prev) => {
          if (prev.length < 2) return prev;
          const next = [prev[0], replacementQ2, ...prev.slice(2)];
          setInterviewQuestions(next);
          return next;
        });
      }
    } catch {
      // Keep existing Q2 intact on silent refresh failure
    } finally {
      setRefreshingFollowUpIdx(null);
    }
  };

  const startOrRefreshInterview = async (
    targetPathy: PathyMode,
    targetRound: number,
    historyToSend: DiagnosticQAHistoryItem[],
    resetTrail = false,
    forceFreshAI = false,
    targetLanguage: DiagnosticLanguage = questionnaireLanguage
  ) => {
    const prakritiSummary = patientPrakriti
      ? `${patientPrakriti}${patientAgni ? ` (Agni: ${patientAgni}${patientKostha ? `, Kostha: ${patientKostha}` : ''})` : ''}`
      : undefined;

    const imgNote = getImageClinicalSummaryNote();
    const interviewNotes = [notesInput.trim(), imgNote].filter(Boolean).join('\n');
    const mergedHistoryToSend = mergeImageQAsWithHistory(historyToSend);

    const resp = await runAdaptiveDiagnosticInterview({
      patientAge: patientAge ? Number(patientAge) || patientAge : undefined,
      patientGender: patientGender || undefined,
      prakriti: prakritiSummary,
      agni: patientAgni || undefined,
      kostha: patientKostha || undefined,
      symptoms: symptomsInput.trim() || undefined,
      diseaseHint: diseaseInput.trim() || undefined,
      duration: durationInput.trim() || undefined,
      notes: interviewNotes || undefined,
      pathyMode: targetPathy,
      language: targetLanguage,
      qaHistory: mergedHistoryToSend,
      round: targetRound,
      oneByOne: false,
      forceFreshAI,
    });

    const batchQuestions = resp.nextQuestions.slice(0, 2);
    const isConfirmedNow =
      Boolean(resp.exhausted) ||
      Boolean(resp.readyForDiagnosis) ||
      resp.confidencePercent >= 82 ||
      batchQuestions.length === 0;

    setInterviewRound(resp.round);
    setWorkingHypothesis(resp.workingHypothesis);
    setConfidencePercent(resp.confidencePercent);
    setPrimaryCandidate(resp.primaryDiagnosisCandidate);
    setReadyForDiagnosis(Boolean(resp.readyForDiagnosis) || isConfirmedNow);
    setInterviewLiveAI(resp.isLiveAI);
    setInterviewSource(resp.source || (resp.isLiveAI ? 'live_ai' : 'offline'));
    setInterviewError(resp.errorMessage || null);
    setInterviewExhausted(isConfirmedNow);
    setEstimatedTotalSteps(resp.totalEstimatedQuestions ? Math.min(6, Math.max(2, resp.totalEstimatedQuestions)) : 4);

    if (resetTrail) {
      q2UpdatedFromQ1Ref.current = false;
      setQuestionStage(1);
      setAskedQuestionTrail(batchQuestions);
      setInterviewQuestions(batchQuestions);
      setQuestionStepIndex(0);
      setSelectedOptionsMap({});
      setCustomAnswerMap({});
    } else if (batchQuestions.length > 0 && !isConfirmedNow) {
      setAskedQuestionTrail((prev) => {
        const merged = [...prev];
        for (const q of batchQuestions) {
          if (merged.length >= 6) break;
          if (!merged.some((e) => e.question.trim().toLowerCase() === q.question.trim().toLowerCase())) {
            merged.push(q);
          }
        }
        setInterviewQuestions(merged);
        return merged;
      });
    } else {
      setInterviewQuestions([]);
    }
  };

  const handleExecuteMedicsSearch = async () => {
    const answeredImageQAs = getAnsweredImageQAs();
    if (!diseaseInput.trim() && !symptomsInput.trim() && !clinicalImageAnalysis) {
      showNotice('error', 'Enter symptoms, a suspected disease name, or analyze a clinical image first.');
      return;
    }
    setNotice(null);
    setIsSearchingMedics(true);
    setPrashnaAnswers({});
    setAdditionalPrashnaNote('');
    setPrashnaRefreshedBanner(null);
    setInterviewHistory([]);
    setAskedQuestionTrail([]);
    setQuestionStepIndex(0);
    setInterviewExhausted(false);
    setShowAnsweredHistory(false);

    try {
      // If doctor answered the Image AI confirmation questions (or selected Skip Questionnaire),
      // generate the final integrated diagnosis directly using Image findings + Q&A answers + Suspected Diagnosis.
      if (diagnosticEntryMode === 'skip' || answeredImageQAs.length > 0) {
        await finalizeDiagnosisToPage(answeredImageQAs);
        return;
      }
      await startOrRefreshInterview(pathyMode, 1, [], true);
      setHasTriggeredDiagnosis(false);
      setWorkspaceStep('questionnaire');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'Unable to start diagnostic questionnaire.';
      showNotice('error', message);
    } finally {
      setIsSearchingMedics(false);
    }
  };

  const handleSwitchPathyAndReload = async (nextPathy: PathyMode) => {
    if (nextPathy === pathyMode || isLoadingNextRound) return;
    setPathyMode(nextPathy);
    if (workspaceStep !== 'questionnaire') return;
    setIsLoadingNextRound(true);
    setInterviewHistory([]);
    setAskedQuestionTrail([]);
    setQuestionStepIndex(0);
    setInterviewExhausted(false);
    setAdditionalPrashnaNote('');
    try {
      await startOrRefreshInterview(nextPathy, 1, [], true, false, questionnaireLanguage);
      showNotice(
        'info',
        `Restarted step-by-step questionnaire for ${
          nextPathy === 'both'
            ? 'Ayurveda + Allopathy (Both)'
            : nextPathy === 'ayurveda'
              ? 'Ayurveda'
              : 'Allopathy / Modern Medicine'
        }.`
      );
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'Failed to reload questions.';
      showNotice('error', message);
    } finally {
      setIsLoadingNextRound(false);
    }
  };

  const handleSwitchLanguageAndReload = async (nextLang: DiagnosticLanguage) => {
    if (nextLang === questionnaireLanguage || isLoadingNextRound) return;
    setQuestionnaireLanguage(nextLang);
    if (workspaceStep !== 'questionnaire') return;
    setIsLoadingNextRound(true);
    setInterviewHistory([]);
    setAskedQuestionTrail([]);
    setQuestionStepIndex(0);
    setInterviewExhausted(false);
    setAdditionalPrashnaNote('');
    try {
      await startOrRefreshInterview(pathyMode, 1, [], true, false, nextLang);
      showNotice(
        'info',
        nextLang === 'hi'
          ? 'प्रश्नावली हिंदी भाषा में शुरू की गई।'
          : 'Questionnaire switched to English.'
      );
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'Failed to switch language.';
      showNotice('error', message);
    } finally {
      setIsLoadingNextRound(false);
    }
  };

  const handlePreviousQuestion = () => {
    if (questionStepIndex <= 0) return;
    const prevIdx = questionStepIndex - 1;
    setQuestionStepIndex(prevIdx);
    const prevQ = askedQuestionTrail[prevIdx];
    if (prevQ) {
      setInterviewQuestions([prevQ]);
      setInterviewExhausted(false);
    }
  };

  const handleNextQuestion = async () => {
    const mergedHistory = buildFullHistoryFromTrail(askedQuestionTrail);
    if (mergedHistory.length === 0) {
      showNotice(
        'error',
        'Please answer at least the first question before requesting the next set.'
      );
      return;
    }

    setInterviewHistory(mergedHistory);
    const nextStage: 1 | 2 | 3 = questionStage === 1 ? 2 : 3;
    setIsLoadingNextRound(true);
    setNotice(null);

    try {
      await startOrRefreshInterview(pathyMode, nextStage, mergedHistory, false);
      setQuestionStage(nextStage);
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'Unable to fetch the next questions.';
      showNotice('error', message);
    } finally {
      setIsLoadingNextRound(false);
    }
  };

  const finalizeDiagnosisToPage = async (qaHistoryToUse: DiagnosticQAHistoryItem[]) => {
    setIsRefreshingPrashna(true);
    setPrashnaRefreshedBanner(null);
    setNotice(null);

    const prakritiSummary = patientPrakriti
      ? `${patientPrakriti}${patientAgni ? ` (Agni: ${patientAgni}${patientKostha ? `, Kostha: ${patientKostha}` : ''})` : ''}`
      : undefined;

    const mergedQA = mergeImageQAsWithHistory(qaHistoryToUse);
    const imgSummaryNote = getImageClinicalSummaryNote();
    const combinedNotes = [
      notesInput.trim(),
      imgSummaryNote,
      mergedQA.length > 0
        ? `Diagnostic Interview (${pathyMode.toUpperCase()}): ${mergedQA
            .map((a) => `[${a.pathy || pathyMode}] ${a.question} -> ${a.answer}`)
            .join(' | ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const candidateHint =
      diseaseInput.trim() ||
      clinicalImageAnalysis?.primaryImpression?.conditionName ||
      (primaryCandidate?.name && primaryCandidate?.typeOrSubtype
        ? `${primaryCandidate.name} — ${primaryCandidate.typeOrSubtype}`
        : primaryCandidate?.name || '');

    try {
      const matchedPreset = candidateHint ? findMatchingPresetId(candidateHint) : '';
      const canResolveInstantly =
        Boolean(matchedPreset) &&
        !clinicalImageAnalysis &&
        mergedQA.length === 0 &&
        (diagnosticEntryMode === 'skip' || Boolean(diseaseInput.trim()));

      const res = canResolveInstantly
        ? getInstantClinicalAnalysis({
            diseaseName: candidateHint || undefined,
            symptoms:
              symptomsInput.trim() ||
              `Suspected case of ${candidateHint}. Classical Ayurvedic Shlokas, subtype confirmation and Modern Medicine therapeutics requested.`,
            duration: durationInput.trim() || undefined,
            notes: combinedNotes || undefined,
            patientAge: patientAge ? Number(patientAge) || patientAge : undefined,
            patientGender: patientGender || undefined,
            prakriti: prakritiSummary,
            agni: patientAgni || undefined,
            kostha: patientKostha || undefined,
          })
        : await queryMedicalAssistant({
            patientAge: patientAge ? Number(patientAge) || patientAge : undefined,
            patientGender: patientGender || undefined,
            prakriti: prakritiSummary,
            agni: patientAgni || undefined,
            kostha: patientKostha || undefined,
            diseaseName: candidateHint || undefined,
            symptoms:
              symptomsInput.trim() ||
              (candidateHint
                ? `Suspected case of ${candidateHint}. Classical Ayurvedic Shlokas, subtype confirmation and Modern Medicine therapeutics requested.`
                : ''),
            duration: durationInput.trim() || undefined,
            notes: combinedNotes || undefined,
            pathyMode,
            qaHistory: mergedQA,
            prashnaAnswers: mergedQA.map((x) => ({ question: x.question, answer: x.answer })),
          });

      setMedicsResult(res);
      setActiveShlokaIndex(0);
      setActiveDiseaseShlokaIndex(0);
      initializeChecksFromResult(res);

      let targetAcharya = selectedAcharya;
      if (
        selectedAcharya !== 'all' &&
        res.ayurvedicAnalysis.acharyaProtocols &&
        res.ayurvedicAnalysis.acharyaProtocols[selectedAcharya]?.isDirectlyMentioned === false
      ) {
        const firstDirect = Object.keys(res.ayurvedicAnalysis.acharyaProtocols).find(
          (k) => res.ayurvedicAnalysis.acharyaProtocols?.[k]?.isDirectlyMentioned
        );
        if (firstDirect) {
          targetAcharya = firstDirect;
          setSelectedAcharya(firstDirect);
        }
      }

      const confirmedTitle =
        res.diagnosisSubtype?.primaryType ||
        res.ayurvedicAnalysis.vyadhiVinischaya ||
        diseaseInput.trim();
      const baseConfirmed = res.ayurvedicAnalysis.vyadhiVinischaya || confirmedTitle;
      if (baseConfirmed) {
        setDiseaseInput(baseConfirmed);
        setAiBaselineDisease(baseConfirmed);
      }

      // Persist de-identified question tree + confirmed subtype for instant reuse on future patients
      if (askedQuestionTrail.length > 0 && confirmedTitle) {
        void saveDiagnosticFlowUpdate({
          diseaseHint: diseaseInput.trim() || res.ayurvedicAnalysis.vyadhiVinischaya || confirmedTitle,
          diseaseLabel: res.ayurvedicAnalysis.vyadhiVinischaya || confirmedTitle,
          pathyMode,
          language: questionnaireLanguage,
          askedQuestions: askedQuestionTrail,
          qaHistory: qaHistoryToUse,
          confirmedCandidate: {
            name: res.ayurvedicAnalysis.vyadhiVinischaya || confirmedTitle,
            typeOrSubtype: confirmedTitle,
            ayurvedicType: res.diagnosisSubtype?.ayurvedicType || primaryCandidate?.ayurvedicType,
            modernType: res.diagnosisSubtype?.modernType || primaryCandidate?.modernType,
            reasoning:
              res.diagnosisSubtype?.reasoning ||
              primaryCandidate?.reasoning ||
              res.doctorVerificationSummary ||
              '',
          },
          persistRemote: true,
        });
      }

      // Save doctor-confirmed symptom -> disease mapping into shared de-identified memory
      if ((symptomsInput || initialPatient?.symptoms || '').trim() && baseConfirmed) {
        void saveSymptomDiagnosisMemory({
          symptoms: symptomsInput || initialPatient?.symptoms || '',
          diseaseName: baseConfirmed,
          ayurvedicName: res.diagnosisSubtype?.ayurvedicType || res.ayurvedicAnalysis.vyadhiVinischaya || undefined,
          modernName: res.diagnosisSubtype?.modernType || res.modernMedicineAnalysis?.diagnosisDifferential?.[0] || undefined,
          acuity: autoDiagnosisInfo?.acuity || 'Undetermined',
          reasoning:
            res.diagnosisSubtype?.reasoning ||
            res.doctorVerificationSummary ||
            autoDiagnosisInfo?.reasoning ||
            undefined,
          source: 'doctor',
        });
      }

      const shlokaSearchTerm =
        res.ayurvedicAnalysis.vyadhiVinischaya || diseaseInput.trim() || symptomsInput.trim();
      setAiShlokaQuery(shlokaSearchTerm);
      if (targetAcharya !== 'all') {
        void handleSearchShlokaWithAI(shlokaSearchTerm, targetAcharya);
      }

      setHasTriggeredDiagnosis(true);
      setWorkspaceStep('diagnosis');
      setPrashnaRefreshedBanner(
        mergedQA.length > 0
          ? `Confirmed final diagnosis from ${mergedQA.length} patient answer(s)${
              clinicalImageAnalysis ? ' + clinical image analysis' : ''
            } (${pathyMode === 'both' ? 'Ayurveda + Allopathy' : pathyMode}): ${confirmedTitle}`
          : `Diagnosis generated directly from presenting complaints${
              clinicalImageAnalysis ? ' + clinical image analysis' : ''
            }: ${confirmedTitle}`
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'Unable to confirm diagnosis right now.';
      showNotice('error', message);
    } finally {
      setIsRefreshingPrashna(false);
    }
  };

  const handleConfirmSkipToDiagnosis = () => {
    const mergedHistory = buildFullHistoryFromTrail(askedQuestionTrail);
    if (mergedHistory.length > 0) {
      setInterviewHistory(mergedHistory);
    }
    void finalizeDiagnosisToPage(mergedHistory);
  };

  const handleSubmitAnswersAndDiagnose = () => {
    const mergedHistory = buildFullHistoryFromTrail(askedQuestionTrail);
    if (mergedHistory.length > 0) {
      setInterviewHistory(mergedHistory);
    }
    void finalizeDiagnosisToPage(mergedHistory);
  };

  const handleSaveCurrentToArchive = () => {
    if (!medicsResult || !onSavePrescriptionToArchive) return;
    const shortTitle = formatShortDiagnosis(
      diseaseInput.trim() ||
        medicsResult.diagnosisSubtype?.primaryType ||
        medicsResult.ayurvedicAnalysis.vyadhiVinischaya,
      medicsResult.ayurvedicAnalysis.vyadhiVinischaya,
      durationInput
    );
    onSavePrescriptionToArchive({
      patientName,
      patientAddress,
      patientContact,
      patientAge,
      patientGender,
      patientPrakriti,
      patientAgni,
      patientKostha,
      diseaseInput: shortTitle,
      diagnosisTitle: shortTitle,
      selectedAcharya,
      confirmedMedicines,
      confirmedShodhana,
      confirmedInvestigations,
      confirmedModernMedicines,
      result: medicsResult,
    });
    setArchivedFeedback(true);
    showNotice('success', 'Prescription saved to local Clinic Archive.');
  };

  const handleCopyDifferentialQuestions = () => {
    const qList = interviewQuestions
      .map((q, idx) => {
        const selected = selectedOptionsMap[q.id] || [];
        const custom = (customAnswerMap[q.id] || '').trim();
        const ans = [...selected, ...(custom ? [custom] : [])].join('; ');
        return `${idx + 1}. [${q.pathy.toUpperCase()}] ${q.question}${
          ans ? `\n   Answer: ${ans}` : ''
        }`;
      })
      .join('\n');
    const ageStr = patientAge ? `${patientAge}Y` : 'Adult';
    const text = `AYURVEEZ B2B — ADAPTIVE DIAGNOSTIC INTERVIEW (Round ${interviewRound})
Pathy Focus: ${pathyMode.toUpperCase()}
Working Impression: ${workingHypothesis || primaryCandidate?.typeOrSubtype || diseaseInput || 'Evaluating'}
Patient: ${patientName || 'Patient'} · ${ageStr} / ${patientGender || 'Unspecified'} · ${patientPrakriti || 'Not assessed'}

${qList}

${doctorInfo?.name || 'Dr. Ravi Shankar Kumar, BAMS (U.A.U, U.K)'}`;

    navigator.clipboard?.writeText(text);
    setIsCopiedDDx(true);
    setTimeout(() => setIsCopiedDDx(false), 2000);
  };

  const buildCurrentActionPayload = (): MedicosPrescriptionActionPayload | null => {
    if (!medicsResult) return null;
    return {
      result: medicsResult,
      patientName,
      patientAddress,
      patientContact,
      patientAge,
      patientGender,
      patientPrakriti,
      patientAgni,
      patientKostha,
      chiefComplaint: symptomsInput.trim(),
      diseaseInput,
      selectedAcharya,
      confirmedMedicines,
      confirmedShodhana,
      confirmedInvestigations,
      confirmedModernMedicines,
    };
  };

  // Properly render Prescription Pad when toggled
  if (showPrescriptionPad && medicsResult) {
    const actionPayload = buildCurrentActionPayload();
    return (
      <PrescriptionPadView
        result={medicsResult}
        patientName={patientName}
        patientAddress={patientAddress}
        patientContact={patientContact}
        patientAge={patientAge}
        patientGender={patientGender}
        patientPrakriti={patientPrakriti}
        patientAgni={patientAgni}
        patientKostha={patientKostha}
        chiefComplaint={symptomsInput.trim()}
        diseaseInput={diseaseInput}
        confirmedMedicines={confirmedMedicines}
        confirmedShodhana={confirmedShodhana}
        confirmedInvestigations={confirmedInvestigations}
        confirmedModernMedicines={confirmedModernMedicines}
        selectedAcharya={selectedAcharya}
        onBack={() => setShowPrescriptionPad(false)}
        onSaveToArchive={onSavePrescriptionToArchive ? handleSaveCurrentToArchive : undefined}
        onApproveAndSend={
          onApprovePrescription && actionPayload
            ? async () => {
                const confirmedDiag = (diseaseInput || medicsResult.ayurvedicAnalysis.vyadhiVinischaya || '').trim();
                const confirmedSx = (symptomsInput || initialPatient?.symptoms || '').trim();
                if (confirmedDiag && confirmedSx) {
                  void saveSymptomDiagnosisMemory({
                    symptoms: confirmedSx,
                    diseaseName: confirmedDiag,
                    ayurvedicName: medicsResult.ayurvedicAnalysis.vyadhiVinischaya || undefined,
                    modernName: medicsResult.modernMedicineAnalysis?.diagnosisDifferential?.[0] || undefined,
                    acuity: autoDiagnosisInfo?.acuity || 'Undetermined',
                    reasoning:
                      medicsResult.diagnosisSubtype?.reasoning ||
                      autoDiagnosisInfo?.reasoning ||
                      undefined,
                    source: 'doctor',
                  });
                }
                await onApprovePrescription(actionPayload);
                clearConsultDraft();
              }
            : undefined
        }
        approveBusy={approveBusy}
        approveLabel={approveLabel}
        backLabel={isCheckupMode ? 'Back to Diagnosis & Protocols' : 'Back to Workspace'}
        dateOverride={dateOverride}
        doctorInfo={doctorInfo}
        customFooterNote={customFooterNote}
        isEmbedded={isCheckupMode}
        isDark={isDark}
      />
    );
  }

  const isAllAcharyaView = selectedAcharya === 'all';
  const isKashyapaSelected = selectedAcharya === 'kashyapa';
  const shouldBlurKashyapa = isKashyapaSelected && isAdultForKashyapa && !revealKashyapaForAdult;
  const allDirectProtocols = (() => {
    const map = medicsResult?.ayurvedicAnalysis.acharyaProtocols;
    if (!map) return [];
    return Object.values(map).filter((p) => {
      if (!p || p.isDirectlyMentioned === false) return false;
      if (p.acharyaId === 'kashyapa' && isAdultForKashyapa && !revealKashyapaForAdult) return false;
      return true;
    });
  })();

  const activeAcharyaProto = isAllAcharyaView
    ? undefined
    : medicsResult?.ayurvedicAnalysis.acharyaProtocols?.[selectedAcharya];

  const isDiseaseMentionedByAcharya = isAllAcharyaView
    ? true
    : activeAcharyaProto
      ? activeAcharyaProto.isDirectlyMentioned !== false
      : true;

  // All disease shlokas (for sliding across every Acharya in "All Acharya Ref" view)
  const diseaseShlokasList = (() => {
    const items: Array<{
      acharyaLabel: string;
      sourceBook: string;
      chapterAndVerse: string;
      shlokaSanskrit: string;
      shlokaTransliteration: string;
      meaning: string;
    }> = [];
    const seen = new Set<string>();
    const add = (
      acharyaLabel: string,
      s?: {
        sourceBook: string;
        chapterAndVerse: string;
        shlokaSanskrit: string;
        shlokaTransliteration: string;
        meaning: string;
      }
    ) => {
      if (!s || !s.shlokaSanskrit || s.shlokaSanskrit === 'NA') return;
      const key = s.shlokaSanskrit.replace(/\s+/g, '').slice(0, 80);
      if (seen.has(key)) return;
      seen.add(key);
      items.push({ acharyaLabel, ...s });
    };

    if (isAllAcharyaView) {
      allDirectProtocols.forEach((p) => {
        add(p.acharyaName, p.shlokaReference);
      });
      if (items.length === 0) {
        add('Classical Samhita', medicsResult?.ayurvedicAnalysis.shlokaReference);
      }
    } else {
      add(
        activeAcharyaProto?.acharyaName || 'Classical Samhita',
        activeAcharyaProto?.shlokaReference || medicsResult?.ayurvedicAnalysis.shlokaReference
      );
    }
    return items;
  })();

  const safeDiseaseShlokaIdx =
    diseaseShlokasList.length > 0
      ? Math.min(activeDiseaseShlokaIndex, diseaseShlokasList.length - 1)
      : 0;
  const currentShloka = isAllAcharyaView
    ? diseaseShlokasList[safeDiseaseShlokaIdx] || medicsResult?.ayurvedicAnalysis.shlokaReference
    : activeAcharyaProto?.shlokaReference || medicsResult?.ayurvedicAnalysis.shlokaReference;

  const currentDiseaseRef = isAllAcharyaView
    ? allDirectProtocols.length > 0
      ? `${allDirectProtocols.length} Classical Samhitas Combined`
      : currentShloka
        ? `${currentShloka.sourceBook} (${currentShloka.chapterAndVerse})`
        : 'NA'
    : activeAcharyaProto
      ? activeAcharyaProto.diseaseReference ||
        (isDiseaseMentionedByAcharya && currentShloka
          ? `${currentShloka.sourceBook} (${currentShloka.chapterAndVerse})`
          : 'NA')
      : currentShloka
        ? `${currentShloka.sourceBook} (${currentShloka.chapterAndVerse})`
        : 'NA';

  const currentChikitsaSutra = isAllAcharyaView
    ? allDirectProtocols
        .map((p) => (p.chikitsaSutra && p.chikitsaSutra !== 'NA' ? `${p.acharyaName}: ${p.chikitsaSutra}` : ''))
        .filter(Boolean)
        .join(' • ') ||
      medicsResult?.ayurvedicAnalysis.chikitsaSutra ||
      'NA'
    : activeAcharyaProto
      ? activeAcharyaProto.chikitsaSutra
      : medicsResult?.ayurvedicAnalysis.chikitsaSutra || 'NA';

  const currentChikitsaSutraRef = isAllAcharyaView
    ? `${allDirectProtocols.length} Samhita References`
    : activeAcharyaProto
      ? activeAcharyaProto.chikitsaSutraReference || 'NA'
      : currentShloka
        ? `${currentShloka.sourceBook} (${currentShloka.chapterAndVerse})`
        : 'NA';

  const chikitsaShlokasList = (() => {
    if (!isAllAcharyaView) {
      return activeAcharyaProto?.chikitsaShlokas && activeAcharyaProto.chikitsaShlokas.length > 0
        ? activeAcharyaProto.chikitsaShlokas
        : medicsResult?.ayurvedicAnalysis.chikitsaShlokas || [];
    }
    const combined: Array<{
      title: string;
      reference: string;
      shlokaSanskrit: string;
      shlokaTransliteration: string;
      meaning: string;
    }> = [];
    const seen = new Set<string>();
    const addShloka = (item: {
      title: string;
      reference: string;
      shlokaSanskrit: string;
      shlokaTransliteration: string;
      meaning: string;
    }) => {
      if (!item.shlokaSanskrit || item.shlokaSanskrit === 'NA') return;
      const key = item.shlokaSanskrit.replace(/\s+/g, '').slice(0, 80);
      if (seen.has(key)) return;
      seen.add(key);
      combined.push(item);
    };

    allDirectProtocols.forEach((p) => {
      (p.chikitsaShlokas || []).forEach((s) => {
        addShloka({
          ...s,
          title: s.title?.includes(p.acharyaName) ? s.title : `${p.acharyaName} — ${s.title}`,
        });
      });
      if (p.shlokaReference && p.shlokaReference.shlokaSanskrit !== 'NA') {
        addShloka({
          title: `${p.acharyaName} — Disease Reference Shloka`,
          reference: `${p.shlokaReference.sourceBook} (${p.shlokaReference.chapterAndVerse})`,
          shlokaSanskrit: p.shlokaReference.shlokaSanskrit,
          shlokaTransliteration: p.shlokaReference.shlokaTransliteration,
          meaning: p.shlokaReference.meaning,
        });
      }
    });
    (medicsResult?.ayurvedicAnalysis.chikitsaShlokas || []).forEach((s) => addShloka(s));
    return combined;
  })();

  const safeShlokaIdx =
    chikitsaShlokasList.length > 0
      ? Math.min(activeShlokaIndex, chikitsaShlokasList.length - 1)
      : 0;
  const activeChikitsaShlokaItem = chikitsaShlokasList[safeShlokaIdx];

  const currentShamana = (() => {
    const base = medicsResult?.ayurvedicAnalysis.shamanaChikitsa || [];
    if (!isAllAcharyaView) {
      return activeAcharyaProto
        ? isDiseaseMentionedByAcharya
          ? activeAcharyaProto.shamanaChikitsa
          : []
        : base;
    }
    const seen = new Set<string>();
    const deduped: Array<typeof base[number] & { reference?: string }> = [];
    const pushMed = (m: typeof base[number] & { reference?: string }, refFallback?: string) => {
      const key = (m.medicineName || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ');
      if (!key || seen.has(key)) return;
      seen.add(key);
      deduped.push({ ...m, reference: m.reference || refFallback });
    };
    allDirectProtocols.forEach((p) => {
      (p.shamanaChikitsa || []).forEach((m) => pushMed(m, `${p.sourceTextbook} (${p.acharyaName})`));
    });
    base.forEach((m) => pushMed(m, 'Classical Samhita'));
    return deduped;
  })();

  const currentShodhana = (() => {
    const base = medicsResult?.ayurvedicAnalysis.shodhanaChikitsa || [];
    if (!isAllAcharyaView) {
      const list = activeAcharyaProto
        ? isDiseaseMentionedByAcharya
          ? activeAcharyaProto.shodhanaChikitsa
          : []
        : base;
      const fallbackRef = activeAcharyaProto
        ? `${activeAcharyaProto.acharyaName} — ${
            activeAcharyaProto.chikitsaSutraReference || activeAcharyaProto.sourceTextbook
          }`
        : 'Classical Samhita';
      return list.map((s) => ({
        ...s,
        reference: (s as { reference?: string }).reference || fallbackRef,
      }));
    }
    const seen = new Set<string>();
    const deduped: Array<typeof base[number] & { reference?: string }> = [];
    const pushProc = (
      s: typeof base[number] & { reference?: string },
      refFallback?: string
    ) => {
      const key = (s.procedure || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ');
      if (!key || seen.has(key)) return;
      seen.add(key);
      deduped.push({ ...s, reference: s.reference || refFallback });
    };
    allDirectProtocols.forEach((p) =>
      (p.shodhanaChikitsa || []).forEach((s) =>
        pushProc(
          s,
          `${p.acharyaName} — ${p.chikitsaSutraReference || p.sourceTextbook}`
        )
      )
    );
    base.forEach((s) => pushProc(s, 'Classical Samhita'));
    return deduped;
  })();

  const currentParaSurgical = isDiseaseMentionedByAcharya
    ? activeAcharyaProto?.paraSurgicalTherapy ||
      allDirectProtocols.find((p) => p.paraSurgicalTherapy)?.paraSurgicalTherapy ||
      medicsResult?.ayurvedicAnalysis.paraSurgicalTherapy
    : undefined;

  const activeAuthorityLabel = isAllAcharyaView
    ? 'All Acharya References'
    : activeAcharyaProto?.acharyaName || 'Classical Samhita';

  const tickedWhatsAppMedicines = currentShamana.filter(
    (m) => confirmedMedicines[m.medicineName] !== false
  );
  const tickedInvestigationsList = (
    medicsResult?.modernMedicineAnalysis?.recommendedInvestigations || []
  )
    .map((inv) => (typeof inv === 'string' ? inv : inv.testName))
    .filter((name) => Boolean(name?.trim()) && confirmedInvestigations[name] !== false);
  const effectiveDiagnosisTitle =
    diseaseInput.trim() || medicsResult?.ayurvedicAnalysis.vyadhiVinischaya || '';
  const prescriptionShareUrl = buildDoctorPrescriptionLink({
    prescriptionId,
    doctorSlug,
    bookingId: bookingId || initialPatient?.bookingId,
  });
  const patientWhatsAppUrl = buildPatientMedicationWhatsAppUrl({
    patientPhone: patientPhoneForWhatsApp || patientContact,
    patientName,
    doctorName: doctorInfo?.name,
    doctorWhatsapp,
    medicineFulfillmentMode,
    clinicName: doctorInfo?.clinicName,
    bookingId: bookingId || initialPatient?.bookingId,
    prescriptionId,
    prescriptionUrl: prescriptionShareUrl,
    diagnosis: effectiveDiagnosisTitle,
    investigations: tickedInvestigationsList,
    medicines: tickedWhatsAppMedicines,
    followUpDuration: followUpDurationLabel,
    followUpDate: followUpDateIso,
    note: effectiveShareNote,
  });

  const isDiseaseEditedByDoctor =
    diseaseInput.trim().length > 0 &&
    diseaseInput.trim().toLowerCase() !== aiBaselineDisease.trim().toLowerCase();
  const showAyurvedaSection = pathyMode === 'ayurveda' || pathyMode === 'both';
  const showModernDrugsSection = pathyMode === 'allopathy' || pathyMode === 'both';

  // Inline edit committers (update medicsResult directly so Pad, Archive, WhatsApp & Email all stay synced)
  const commitShamanaEdit = () => {
    if (!editingShamana || !medicsResult) {
      setEditingShamana(null);
      return;
    }
    const { origName, field, value } = editingShamana;
    const trimmed = value.trim();
    if (!trimmed) {
      setEditingShamana(null);
      return;
    }
    setMedicsResult((prev) => {
      if (!prev) return prev;
      const updateArr = (arr: typeof prev.ayurvedicAnalysis.shamanaChikitsa) =>
        arr.map((m) => (m.medicineName === origName ? { ...m, [field]: trimmed } : m));
      const nextProtocols = prev.ayurvedicAnalysis.acharyaProtocols
        ? Object.fromEntries(
            Object.entries(prev.ayurvedicAnalysis.acharyaProtocols).map(([k, p]) => [
              k,
              p ? { ...p, shamanaChikitsa: updateArr(p.shamanaChikitsa || []) } : p,
            ])
          )
        : undefined;
      return {
        ...prev,
        ayurvedicAnalysis: {
          ...prev.ayurvedicAnalysis,
          shamanaChikitsa: updateArr(prev.ayurvedicAnalysis.shamanaChikitsa || []),
          acharyaProtocols: nextProtocols,
        },
      };
    });
    if (field === 'medicineName' && trimmed !== origName) {
      setConfirmedMedicines((prev) => {
        const next = { ...prev };
        next[trimmed] = prev[origName] !== false;
        delete next[origName];
        return next;
      });
    }
    setEditingShamana(null);
  };

  const commitModernEdit = () => {
    if (!editingModern || !medicsResult) {
      setEditingModern(null);
      return;
    }
    const { origName, field, value } = editingModern;
    const trimmed = value.trim();
    if (!trimmed) {
      setEditingModern(null);
      return;
    }
    setMedicsResult((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        modernMedicineAnalysis: {
          ...prev.modernMedicineAnalysis,
          pharmacotherapyStandard: prev.modernMedicineAnalysis.pharmacotherapyStandard.map((m) =>
            m.genericName === origName ? { ...m, [field]: trimmed } : m
          ),
        },
      };
    });
    if (field === 'genericName' && trimmed !== origName) {
      setConfirmedModernMedicines((prev) => {
        const next = { ...prev };
        next[trimmed] = prev[origName] !== false;
        delete next[origName];
        return next;
      });
    }
    setEditingModern(null);
  };

  const handleAddCustomShamana = () => {
    const name = newShamana.medicineName.trim();
    if (!name || !medicsResult) return;
    const item = {
      medicineName: name,
      category: 'Custom Rx',
      dosage: newShamana.dosage.trim() || 'As directed',
      anupana: newShamana.anupana.trim() || 'Lukewarm water',
      timing: newShamana.timing.trim() || 'After meals',
      indications: 'Added by doctor',
    };
    setMedicsResult((prev) => {
      if (!prev) return prev;
      const nextProtocols = prev.ayurvedicAnalysis.acharyaProtocols
        ? { ...prev.ayurvedicAnalysis.acharyaProtocols }
        : undefined;
      if (nextProtocols && selectedAcharya !== 'all' && nextProtocols[selectedAcharya]) {
        const proto = nextProtocols[selectedAcharya];
        nextProtocols[selectedAcharya] = {
          ...proto,
          shamanaChikitsa: [...(proto.shamanaChikitsa || []), item],
        };
      }
      return {
        ...prev,
        ayurvedicAnalysis: {
          ...prev.ayurvedicAnalysis,
          shamanaChikitsa: [...(prev.ayurvedicAnalysis.shamanaChikitsa || []), item],
          acharyaProtocols: nextProtocols,
        },
      };
    });
    setConfirmedMedicines((prev) => ({ ...prev, [name]: true }));
    setNewShamana({ medicineName: '', dosage: '', anupana: '', timing: '' });
    setShowAddShamana(false);
  };

  const handleAddCustomShodhana = () => {
    const proc = newShodhana.procedure.trim();
    if (!proc || !medicsResult) return;
    const item = {
      procedure: proc,
      indication: 'Added by doctor',
      details: newShodhana.details.trim() || 'As advised by doctor',
    };
    setMedicsResult((prev) => {
      if (!prev) return prev;
      const nextProtocols = prev.ayurvedicAnalysis.acharyaProtocols
        ? { ...prev.ayurvedicAnalysis.acharyaProtocols }
        : undefined;
      if (nextProtocols && selectedAcharya !== 'all' && nextProtocols[selectedAcharya]) {
        const proto = nextProtocols[selectedAcharya];
        nextProtocols[selectedAcharya] = {
          ...proto,
          shodhanaChikitsa: [...(proto.shodhanaChikitsa || []), item],
        };
      }
      return {
        ...prev,
        ayurvedicAnalysis: {
          ...prev.ayurvedicAnalysis,
          shodhanaChikitsa: [...(prev.ayurvedicAnalysis.shodhanaChikitsa || []), item],
          acharyaProtocols: nextProtocols,
        },
      };
    });
    setConfirmedShodhana((prev) => ({ ...prev, [proc]: true }));
    setNewShodhana({ procedure: '', details: '' });
    setShowAddShodhana(false);
  };

  const handleAddCustomInvestigation = () => {
    const testName = newInvestigation.testName.trim();
    if (!testName || !medicsResult) return;
    const item = {
      testName,
      diagnosticPurpose: newInvestigation.diagnosticPurpose.trim() || 'Ordered by doctor',
      isMandatory: false,
    };
    setMedicsResult((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        modernMedicineAnalysis: {
          ...prev.modernMedicineAnalysis,
          recommendedInvestigations: [
            ...prev.modernMedicineAnalysis.recommendedInvestigations,
            item,
          ],
        },
      };
    });
    setConfirmedInvestigations((prev) => ({ ...prev, [testName]: true }));
    setNewInvestigation({ testName: '', diagnosticPurpose: '' });
    setShowAddInvestigation(false);
  };

  const handleAddCustomModern = () => {
    const name = newModern.genericName.trim();
    if (!name || !medicsResult) return;
    const regimen = [newModern.dosage.trim(), newModern.timing.trim()].filter(Boolean).join(' · ') || 'As directed';
    const item = {
      genericName: name,
      drugClass: 'Custom Rx',
      standardRegimen: regimen,
      cautionOrMonitoring: 'Use as clinically indicated by doctor',
    };
    setMedicsResult((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        modernMedicineAnalysis: {
          ...prev.modernMedicineAnalysis,
          pharmacotherapyStandard: [
            ...prev.modernMedicineAnalysis.pharmacotherapyStandard,
            item,
          ],
        },
      };
    });
    setConfirmedModernMedicines((prev) => ({ ...prev, [name]: true }));
    setNewModern({ genericName: '', dosage: '', timing: '' });
    setShowAddModern(false);
  };

  return (
    <div
      className={`${hideHeading ? 'w-full max-w-full min-w-0' : 'max-w-7xl mx-auto px-3 sm:px-6 py-5 sm:py-7'} space-y-4 pb-20 overflow-x-hidden`}
    >
      {/* Top Banner — Ayurveez Connect Theme */}
      {!hideHeading && (
        <div className="p-4 sm:p-5 rounded-2xl bg-[#0D3B2E] border border-[#1B6650]/40 text-[#FAF6EE] shadow-sm relative overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 relative z-10">
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-[#134E3C] border border-[#C49A3B]/50 flex items-center justify-center shrink-0">
                <Bot className="w-6 h-6 text-[#D8B45F]" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#FAF6EE]">
                    {doctorInfo?.name ? `${doctorInfo.name} — Medicos Assistant` : "Ravi's Medicos Assistant"}
                  </h2>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#134E3C] text-[#D8B45F] border border-[#C49A3B]/40">
                    AI Shloka &amp; Clinical Engine
                  </span>
                </div>
                <p className="text-xs text-[#FAF6EE]/80 font-medium mt-0.5">
                  Ayurvedic Samhita Shlokas, Prakriti Assessment, Differential Diagnosis &amp; Prescription Pad
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap shrink-0">
              <button
                type="button"
                onClick={() => setIsPrakritiModalOpen(true)}
                className="px-3 py-2 rounded-xl bg-[#134E3C] hover:bg-[#1B6650] border border-[#C49A3B]/40 text-[#FAF6EE] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Compass className="w-3.5 h-3.5 text-[#D8B45F]" />
                <span>Prakriti</span>
              </button>
              {hasTriggeredDiagnosis && medicsResult && (
                <button
                  type="button"
                  onClick={() => setShowPrescriptionPad(true)}
                  className="px-3.5 py-2 rounded-xl bg-[#C49A3B] hover:bg-[#D8B45F] text-[#09261E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Prescription Pad</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {notice && (
        <div
          className={`p-3 rounded-2xl border text-xs font-semibold flex items-center justify-between gap-2 ${
            notice.type === 'error'
              ? 'bg-rose-50 border-rose-300 text-rose-800'
              : notice.type === 'success'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-teal-50 border-teal-300 text-teal-800'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* SECTION: MEDICOS (AYURVEDIC TEXTBOOKS & MODERN MEDICINE) */}
      <div className="space-y-4 w-full min-w-0">
        {/* ================= PAGE 1: PATIENT INTAKE & SYMPTOMS ================= */}
        {workspaceStep === 'intake' && (
        <div className="w-full min-w-0 p-4 sm:p-5 rounded-2xl border border-[#E4D9BE] bg-[#FDFBF6] shadow-xs space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E4D9BE] flex-wrap">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 rounded-xl bg-[#E3EFEA] text-[#0D3B2E] border border-[#1B6650]/20 shrink-0">
                <Stethoscope className="w-4 h-4" />
              </div>
              <h3 className="font-display text-xl sm:text-2xl font-semibold text-[#0D3B2E] truncate">
                Medicos Area
              </h3>
            </div>
            <button
              type="button"
              onClick={handleClearAllFields}
              className="text-[11px] font-semibold text-rose-700 hover:text-rose-800 flex items-center gap-1 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Clear All Fields</span>
            </button>
          </div>

          {consultDraftRestored && (
            <div className="px-3.5 py-2 rounded-xl bg-[#E3EFEA]/75 border border-[#1B6650]/25 text-[11.5px] text-[#0D3B2E] flex flex-wrap items-center justify-between gap-2">
              <span>Restored your unsaved consultation draft from where you left off.</span>
              <button
                type="button"
                onClick={handleClearAllFields}
                className="font-semibold text-[#1B6650] underline cursor-pointer shrink-0"
              >
                Discard draft
              </button>
            </div>
          )}

          {/* Complete Appointment & Patient Details Summary (shown inside Medicos Area in Checkup Mode) */}
          {isCheckupMode && initialPatient && (
            <div className="p-3.5 sm:p-4 rounded-xl bg-[#FAF6EE] border border-[#C49A3B]/45 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E4D9BE]">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-display text-lg font-semibold text-[#0D3B2E]">
                    {initialPatient.name || patientName || 'Patient'}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-[#E3EFEA] border border-[#1B6650]/30 text-[10px] font-bold uppercase tracking-wider text-[#0D3B2E]">
                    {initialPatient.visitType === 'follow_up' ? 'Follow-up' : 'New Registration'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#355248] tabular-nums">
                  {initialPatient.bookingId && (
                    <span className="font-mono text-[#9E7420]">ID: {initialPatient.bookingId}</span>
                  )}
                  {(initialPatient.date || initialPatient.slot) && (
                    <span>
                      {initialPatient.date}
                      {initialPatient.slot ? ` · ${initialPatient.slot}` : ''}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowPatientFormDetails((prev) => !prev)}
                    className="px-2.5 py-1 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-[10.5px] font-bold cursor-pointer transition-colors"
                  >
                    {showPatientFormDetails ? 'Hide Info' : 'Get Info'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-[11.5px]">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#4A645B] block">
                    Demographics &amp; Mode
                  </span>
                  <span className="text-[#102A22] font-medium">
                    {[
                      initialPatient.age ? `${initialPatient.age} yrs` : '',
                      initialPatient.gender || '',
                      initialPatient.consultationMode
                        ? formatConsultationModeLabel(
                            initialPatient.consultationMode as ConsultationMode
                          )
                        : '',
                      initialPatient.onlineCallType ? `(${initialPatient.onlineCallType})` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#4A645B] block">
                    Contact / Email
                  </span>
                  <span className="text-[#102A22] font-medium break-words">
                    {[
                      initialPatient.contact || patientContact || '',
                      initialPatient.email || '',
                    ]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#4A645B] block">
                    Vitals (Weight / Height / BMI)
                  </span>
                  <span className="text-[#102A22] font-medium tabular-nums">
                    {initialPatient.weightKg || initialPatient.heightCm || initialPatient.bmi
                      ? [
                          initialPatient.weightKg ? `${initialPatient.weightKg} kg` : '',
                          initialPatient.heightCm ? `${initialPatient.heightCm} cm` : '',
                          initialPatient.bmi ? `BMI ${initialPatient.bmi}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : 'Not recorded'}
                  </span>
                </div>
              </div>

              {(initialPatient.symptoms || initialPatient.duration || initialPatient.notes) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-[#E4D9BE] text-[11.5px]">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#9E7420] block">
                      Chief Complaint &amp; Duration
                    </span>
                    <p className="text-[#102A22] leading-relaxed mt-0.5 break-words">
                      {initialPatient.symptoms || '—'}
                    </p>
                    {initialPatient.duration && (
                      <p className="text-[11px] font-semibold text-[#1B6650] mt-0.5">
                        Duration: {initialPatient.duration}
                      </p>
                    )}
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#9E7420] block">
                      Medical History / Past Medications
                    </span>
                    <p className="text-[#102A22] leading-relaxed mt-0.5 break-words">
                      {initialPatient.notes || 'None provided'}
                    </p>
                  </div>
                </div>
              )}
              {isSafeHttpsUrl(initialPatient.driveRecordsUrl) && (
                <div className="pt-2 border-t border-[#E4D9BE] flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                  <span className="font-semibold text-[#1B6650]">
                    Previous Prescription / Reports / Photos (Google Drive)
                  </span>
                  <a
                    href={initialPatient.driveRecordsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-[11px] font-semibold"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Open Drive Link</span>
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Duplicate Patient Identity & Contact Form (Hidden in Checkup Mode until Doctor clicks Get Info) */}
          {(!isCheckupMode || !initialPatient || showPatientFormDetails) && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="min-w-0">
                  <label className="text-[11px] font-semibold text-[#355248] uppercase tracking-wider block mb-1">
                    Patient Name (Optional)
                  </label>
                  <input
                    type="text"
                    value={patientName}
                    onChange={(e) => setPatientName(e.target.value)}
                    placeholder="e.g. Ramesh Kumar or blank"
                    className="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-[#E4D9BE] text-xs sm:text-sm text-[#102A22] placeholder-[#4A645B]/60 focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
                  />
                </div>

                <div className="min-w-0">
                  <label className="text-[11px] font-semibold text-[#355248] uppercase tracking-wider block mb-1">
                    Address (Optional)
                  </label>
                  <input
                    type="text"
                    value={patientAddress}
                    onChange={(e) => setPatientAddress(e.target.value)}
                    placeholder="e.g. Gaya, Bihar or blank"
                    className="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-[#E4D9BE] text-xs sm:text-sm text-[#102A22] placeholder-[#4A645B]/60 focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
                  />
                </div>

                <div className="min-w-0">
                  <label className="text-[11px] font-semibold text-[#355248] uppercase tracking-wider block mb-1">
                    Contact (Optional)
                  </label>
                  <input
                    type="text"
                    value={patientContact}
                    onChange={(e) => setPatientContact(e.target.value)}
                    placeholder="e.g. +91 9876543210 or blank"
                    className="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-[#E4D9BE] text-xs sm:text-sm text-[#102A22] placeholder-[#4A645B]/60 focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="min-w-0">
                  <label className="text-[11px] font-semibold text-[#355248] uppercase tracking-wider block mb-1">
                    Age (Optional)
                  </label>
                  <input
                    type="text"
                    value={patientAge}
                    onChange={(e) => setPatientAge(e.target.value)}
                    placeholder="e.g. 38 or blank"
                    className="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-[#E4D9BE] text-xs sm:text-sm text-[#102A22] placeholder-[#4A645B]/60 focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
                  />
                </div>

                <div className="min-w-0">
                  <label className="text-[11px] font-semibold text-[#355248] uppercase tracking-wider block mb-1">
                    Gender
                  </label>
                  <select
                    value={patientGender}
                    onChange={(e) =>
                      setPatientGender(e.target.value as 'Male' | 'Female' | 'Other' | '')
                    }
                    className="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-[#E4D9BE] text-xs sm:text-sm text-[#102A22] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
                  >
                    <option value="Female">Female</option>
                    <option value="Male">Male</option>
                    <option value="Other">Other</option>
                    <option value="">Unspecified</option>
                  </select>
                </div>

                <div className="min-w-0">
                  <label className="text-[11px] font-semibold text-[#355248] uppercase tracking-wider block mb-1">
                    Duration / Kala (Optional)
                  </label>
                  <input
                    type="text"
                    value={durationInput}
                    onChange={(e) => setDurationInput(e.target.value)}
                    placeholder="e.g. 3 weeks, 6 months"
                    className="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-[#E4D9BE] text-xs sm:text-sm text-[#102A22] placeholder-[#4A645B]/60 focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
                  />
                </div>
              </div>
            </>
          )}

          {/* Prakriti Selector — Always Visible */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-1 mb-1">
                <label className="text-[11px] font-semibold text-[#355248] uppercase tracking-wider">
                  Prakriti
                </label>
                <button
                  type="button"
                  onClick={() => setIsPrakritiModalOpen(true)}
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-[#0D3B2E] hover:bg-[#D5E6DE] bg-[#E3EFEA] px-2 py-0.5 rounded-md border border-[#1B6650]/30 cursor-pointer transition-colors shrink-0"
                  title="Open Prakriti, Agni & Kostha Pariksha Questionnaire (i)"
                >
                  <Info className="w-3 h-3 text-[#1B6650]" />
                  <span>Pariksha (i)</span>
                </button>
              </div>
              <select
                value={patientPrakriti}
                onChange={(e) => setPatientPrakriti(e.target.value)}
                className="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-[#E4D9BE] text-xs sm:text-sm text-[#102A22] cursor-pointer font-medium focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
              >
                <option value="">-- Not Assessed (Click Pariksha) --</option>
                <option value="Vata-Pitta">Vata-Pitta</option>
                <option value="Pitta-Kapha">Pitta-Kapha</option>
                <option value="Vata-Kapha">Vata-Kapha</option>
                <option value="Vata Pradhana">Vata Pradhana</option>
                <option value="Pitta Pradhana">Pitta Pradhana</option>
                <option value="Kapha Pradhana">Kapha Pradhana</option>
                <option value="Sama-Prakriti">Sama Prakriti</option>
              </select>
              {patientAgni ? (
                <div className="mt-1 flex items-center gap-1 text-[10px] text-[#1B6650] font-semibold truncate">
                  <span>{patientAgni}</span>
                  {patientKostha && (
                    <>
                      <span>•</span>
                      <span>{patientKostha}</span>
                    </>
                  )}
                </div>
              ) : (
                <div className="mt-1 text-[10px] text-[#4A645B]">
                  Ask Pariksha (i) questions to auto-assess
                </div>
              )}
            </div>
          </div>

          {/* Disease Name & Symptoms */}
          <div className="space-y-3 text-xs">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-[#355248] uppercase tracking-wider">
                  Disease / Vyadhi Name or Suspected Diagnosis
                </label>
                {isAutoDiagnosing ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#1B6650]">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>AI diagnosing from complaint...</span>
                  </span>
                ) : aiBaselineDisease && !isDiseaseEditedByDoctor ? (
                  <span className="text-[10px] font-semibold text-[#1B6650]">
                    AI suggested — edit to diagnose manually
                  </span>
                ) : isDiseaseEditedByDoctor ? (
                  <span className="text-[10px] font-semibold text-[#9E7420]">
                    Doctor override — questionnaire will verify this disease
                  </span>
                ) : null}
              </div>
              <input
                type="text"
                list="ayurveez-disease-presets-list"
                value={diseaseInput}
                onChange={(e) => handleManualDiseaseChange(e.target.value)}
                placeholder={
                  isAutoDiagnosing
                    ? 'AI is analyzing chief complaint...'
                    : 'e.g. Amavata / Rheumatoid Arthritis, Sandhivata, Amlapitta, Gridhrasi'
                }
                className="w-full min-w-0 px-3 py-2.5 rounded-xl bg-white border border-[#E4D9BE] text-xs sm:text-sm text-[#102A22] font-semibold placeholder-[#4A645B]/60 focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
              />
              {autoDiagnosisInfo && !isAutoDiagnosing && (
                <div className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-[#E3EFEA]/70 border border-[#1B6650]/20 px-2.5 py-1.5 text-[11px] text-[#0D3B2E]">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                      <span>AI Initial Diagnosis:</span>
                      <span>{autoDiagnosisInfo.diseaseName}</span>
                      {autoDiagnosisInfo.acuity && autoDiagnosisInfo.acuity !== 'Undetermined' && (
                        <span className="rounded bg-white/90 border border-[#1B6650]/25 px-1.5 py-0.5 text-[10px] font-bold text-[#1B6650]">
                          {autoDiagnosisInfo.acuity}
                        </span>
                      )}
                      <span className="text-[10px] text-[#4A645B]">
                        ({autoDiagnosisInfo.confidencePercent}%)
                      </span>
                      {(autoDiagnosisInfo.providerUsed || autoDiagnosisInfo.fromCache) && (
                        <span className="text-[9.5px] font-semibold uppercase tracking-wide text-[#5A736A]">
                          · {autoDiagnosisInfo.fromCache ? 'Cached' : autoDiagnosisInfo.providerUsed}
                        </span>
                      )}
                    </div>
                    {autoDiagnosisInfo.reasoning && (
                      <p className="text-[10.5px] text-[#355248] leading-snug">
                        {autoDiagnosisInfo.reasoning}
                      </p>
                    )}
                  </div>
                  {(symptomsInput || initialPatient?.symptoms || '').trim() && (
                    <button
                      type="button"
                      onClick={() => void runAutoSuggestDiagnosis(true)}
                      className="shrink-0 text-[10.5px] font-bold text-[#1B6650] underline cursor-pointer"
                    >
                      Re-analyze
                    </button>
                  )}
                </div>
              )}
              {autoDiagnoseError && !isAutoDiagnosing && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-[#FAF6EE] border border-[#E4D9BE] px-2.5 py-1.5 text-[10.5px] text-[#4A645B]">
                  <span>
                    {/timed?\s*out/i.test(autoDiagnoseError)
                      ? 'AI is still taking longer than expected. You can keep working or retry.'
                      : `AI auto-diagnosis unavailable: ${autoDiagnoseError}`}
                  </span>
                  {(symptomsInput || initialPatient?.symptoms || '').trim() && (
                    <button
                      type="button"
                      onClick={() => void runAutoSuggestDiagnosis(true)}
                      className="shrink-0 font-bold text-[#1B6650] underline cursor-pointer"
                    >
                      Retry
                    </button>
                  )}
                </div>
              )}
              <datalist id="ayurveez-disease-presets-list">
                {CLINICAL_DISEASE_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.name}>
                    {preset.category}
                  </option>
                ))}
              </datalist>
              {!medicsResult && (
                <select
                  value={selectedPresetId}
                  onChange={(e) => handleSelectPreset(e.target.value)}
                  className="w-full min-w-0 px-3 py-2 rounded-xl bg-[#FAF6EE] border border-[#C49A3B]/50 text-xs font-medium text-[#0D3B2E] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
                >
                  <option value="">
                    Or select from all {CLINICAL_DISEASE_PRESETS.length} Preset Diseases (A-Z)...
                  </option>
                  {CLINICAL_DISEASE_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name} [{preset.category}]
                    </option>
                  ))}
                </select>
              )}
            </div>

            {(!isCheckupMode || !initialPatient || showPatientFormDetails) && (
              <div className="min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label className="text-[11px] font-semibold text-[#355248] uppercase tracking-wider">
                    Presenting Symptoms, Chief Complaints &amp; Rogi Lakshanas{' '}
                    <span className="text-[#1B6650] font-normal lowercase">
                      (optional)
                    </span>
                  </label>
                  {diseaseInput && !symptomsInput && (
                    <span className="text-[10px] text-[#4A645B]">
                      Empty by default — enter only what you want
                    </span>
                  )}
                </div>
                <textarea
                  ref={symptomsTextareaRef}
                  rows={3}
                  value={symptomsInput}
                  onChange={(e) => {
                    setSymptomsInput(e.target.value);
                    e.target.style.height = 'auto';
                    e.target.style.height = `${Math.max(88, e.target.scrollHeight)}px`;
                  }}
                  placeholder="Optional: Enter specific complaints (joint stiffness, digestion, burning, fever), or leave blank to evaluate pure disease entity..."
                  className="w-full min-w-0 px-3 py-2.5 rounded-xl bg-white border border-[#E4D9BE] text-xs sm:text-sm text-[#102A22] placeholder-[#4A645B]/60 leading-relaxed overflow-hidden resize-none min-h-[88px] focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
                />
              </div>
            )}

            {/* Clinical Image Upload & AI Visual Analysis */}
            <div className="p-3.5 rounded-xl bg-[#FAF6EE] border border-[#E4D9BE] space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#0D3B2E] uppercase tracking-wider">
                    <ScanEye className="w-3.5 h-3.5 text-[#1B6650]" />
                    <span>Clinical Image &amp; AI Visual Check (Optional)</span>
                  </div>
                  <p className="text-[11px] text-[#4A645B] mt-0.5">
                    Upload a skin lesion, rash, or clinical photo from gallery/files. AI correlates it
                    with symptoms &amp; duration. Auto-deleted after 3 months.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#0D3B2E]/35 hover:bg-[#E3EFEA] text-[#0D3B2E] text-[11px] font-bold cursor-pointer">
                    <ImagePlus className="w-3.5 h-3.5 text-[#1B6650]" />
                    <span>
                      {clinicalImageUploading
                        ? 'Processing...'
                        : clinicalImageDataUrl
                          ? 'Replace Image'
                          : 'Gallery / Files'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={clinicalImageUploading}
                      onChange={(e) => void handleClinicalImageSelect(e)}
                      className="hidden"
                    />
                  </label>
                  {clinicalImageDataUrl && (
                    <button
                      type="button"
                      disabled={clinicalImageAnalyzing}
                      onClick={() => void handleAnalyzeClinicalImage()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-[11px] font-bold cursor-pointer disabled:opacity-60"
                    >
                      {clinicalImageAnalyzing ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#D8B45F]" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-[#D8B45F]" />
                      )}
                      <span>
                        {clinicalImageAnalyzing ? 'Analyzing Photo...' : 'Analyze Image with AI'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {clinicalImageError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] font-medium text-rose-700 flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{clinicalImageError}</span>
                </div>
              )}

              {clinicalImageDataUrl && (
                <div className="flex flex-wrap items-center gap-3 p-2.5 rounded-xl bg-white border border-[#E4D9BE]">
                  <img
                    src={clinicalImageDataUrl}
                    alt="Patient clinical photo"
                    className="w-20 h-20 rounded-lg object-cover border border-[#E4D9BE] shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-xs font-bold text-[#0D3B2E] truncate">
                      {clinicalImageName || 'patient-clinical-photo.jpg'}
                    </div>
                    <div className="text-[10.5px] text-[#4A645B]">
                      Retention: Auto-deletes {formatImageExpiryDate(clinicalImageExpiresAt)} (90 days).
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setClinicalImageDataUrl('');
                      setClinicalImageName('');
                      setClinicalImageExpiresAt(undefined);
                      setClinicalImageAnalysis(null);
                      setImageQuestionAnswers({});
                      setClinicalImageError(null);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </button>
                </div>
              )}

              {clinicalImageAnalysis && (
                <div className="p-3.5 rounded-xl bg-white border border-[#1B6650]/35 space-y-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-[#E4D9BE]">
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#1B6650]">
                        Primary Visual + Symptom Match ({clinicalImageAnalysis.primaryImpression.confidencePercent}%)
                      </div>
                      <div className="font-display text-lg font-semibold text-[#0D3B2E] leading-tight">
                        {clinicalImageAnalysis.primaryImpression.conditionName}
                      </div>
                      {(clinicalImageAnalysis.primaryImpression.ayurvedicName ||
                        clinicalImageAnalysis.primaryImpression.modernName) && (
                        <div className="text-[11px] text-[#4A645B] mt-0.5">
                          {clinicalImageAnalysis.primaryImpression.ayurvedicName && (
                            <span>
                              <strong>Ayurveda:</strong>{' '}
                              {clinicalImageAnalysis.primaryImpression.ayurvedicName}
                            </span>
                          )}
                          {clinicalImageAnalysis.primaryImpression.ayurvedicName &&
                            clinicalImageAnalysis.primaryImpression.modernName && <span> · </span>}
                          {clinicalImageAnalysis.primaryImpression.modernName && (
                            <span>
                              <strong>Modern:</strong>{' '}
                              {clinicalImageAnalysis.primaryImpression.modernName}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          const label =
                            clinicalImageAnalysis.primaryImpression.conditionName ||
                            clinicalImageAnalysis.primaryImpression.modernName ||
                            clinicalImageAnalysis.primaryImpression.ayurvedicName;
                          if (label) {
                            setDiseaseInput(label);
                            showNotice('success', `Applied image-supported impression: ${label}`);
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-[10.5px] font-bold cursor-pointer"
                      >
                        Use Diagnosis
                      </button>
                      {clinicalImageAnalysis.suggestedSummaryForSymptoms && (
                        <button
                          type="button"
                          onClick={() => {
                            const add = clinicalImageAnalysis.suggestedSummaryForSymptoms.trim();
                            setSymptomsInput((prev: string) =>
                              prev.trim().includes(add)
                                ? prev
                                : `${prev.trim() ? `${prev.trim()}\n` : ''}Visual Exam: ${add}`
                            );
                            showNotice('success', 'Appended visual findings to symptoms.');
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-[#1B6650]/40 bg-[#E3EFEA] hover:bg-[#D5E6DE] text-[#0D3B2E] text-[10.5px] font-bold cursor-pointer"
                        >
                          Add to Symptoms
                        </button>
                      )}
                    </div>
                  </div>

                  {clinicalImageAnalysis.imageQualityNote && (
                    <div
                      className={`text-[11px] px-2.5 py-1.5 rounded-lg border ${
                        clinicalImageAnalysis.imageQuality === 'good'
                          ? 'bg-[#E3EFEA] border-[#1B6650]/25 text-[#0D3B2E]'
                          : 'bg-[#FDF4DF] border-[#C49A3B]/45 text-[#6B4B10]'
                      }`}
                    >
                      <strong>Photo quality ({clinicalImageAnalysis.imageQuality}):</strong>{' '}
                      {clinicalImageAnalysis.imageQualityNote}
                    </div>
                  )}

                  {clinicalImageAnalysis.symptomCorrelation && (
                    <p className="text-[11.5px] text-[#2C4A3F] leading-relaxed">
                      <strong>Correlation with symptoms &amp; duration:</strong>{' '}
                      {clinicalImageAnalysis.symptomCorrelation}
                    </p>
                  )}

                  {clinicalImageAnalysis.visualFindings.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#355248]">
                        Observed Visual Features
                      </div>
                      <ul className="list-disc list-inside text-[11px] text-[#2C4A3F] space-y-0.5">
                        {clinicalImageAnalysis.visualFindings.map((f, idx) => (
                          <li key={idx}>{f}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {clinicalImageAnalysis.differentials.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#355248]">
                        Close Differentials
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {clinicalImageAnalysis.differentials.map((d, idx) => (
                          <div
                            key={idx}
                            className="p-2.5 rounded-lg bg-[#FAF6EE] border border-[#E4D9BE] space-y-0.5"
                          >
                            <div className="flex items-center justify-between gap-2 font-bold text-[#0D3B2E]">
                              <span className="truncate">{d.conditionName}</span>
                              <span className="font-mono text-[10.5px] text-[#1B6650] tabular-nums shrink-0">
                                {d.confidencePercent}%
                              </span>
                            </div>
                            <div className="text-[10.5px] text-[#4A645B]">{d.whyConsider}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {clinicalImageAnalysis.questionsToConfirm.length > 0 && (() => {
                    const totalQs = clinicalImageAnalysis.questionsToConfirm.length;
                    const answeredCount = clinicalImageAnalysis.questionsToConfirm.filter(
                      (_: string, i: number) => (imageQuestionAnswers[i] || '').trim().length > 0
                    ).length;
                    return (
                      <div className="space-y-2.5 pt-1 border-t border-[#E4D9BE]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#0D3B2E]">
                            Questions to Ask Patient (Fill Answers for Final Diagnosis)
                          </div>
                          <span className="text-[10.5px] font-semibold text-[#1B6650] tabular-nums">
                            {answeredCount} / {totalQs} answered
                          </span>
                        </div>
                        <div className="space-y-2">
                          {clinicalImageAnalysis.questionsToConfirm.map((q: string, idx: number) => {
                            const currentAns = imageQuestionAnswers[idx] || '';
                            const isAnswered = currentAns.trim().length > 0;
                            return (
                              <div
                                key={idx}
                                className={`p-2.5 rounded-xl border transition-colors space-y-1.5 ${
                                  isAnswered
                                    ? 'bg-[#EEF5F1]/70 border-[#1B6650]/40'
                                    : 'bg-[#FAF6EE] border-[#E4D9BE]'
                                }`}
                              >
                                <label
                                  htmlFor={`img-ai-q-${idx}`}
                                  className="flex items-start gap-2 text-[11.5px] font-semibold text-[#0D3B2E] leading-snug"
                                >
                                  <span className="shrink-0 w-5 h-5 rounded-md bg-[#0D3B2E] text-[#FAF6EE] text-[10px] font-bold flex items-center justify-center mt-0.5 tabular-nums">
                                    Q{idx + 1}
                                  </span>
                                  <span className="flex-1 min-w-0">{q}</span>
                                  {isAnswered && (
                                    <CheckCircle2 className="w-4 h-4 text-[#1B6650] shrink-0 mt-0.5" />
                                  )}
                                </label>
                                <textarea
                                  id={`img-ai-q-${idx}`}
                                  rows={2}
                                  value={currentAns}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setImageQuestionAnswers((prev) => ({
                                      ...prev,
                                      [idx]: val,
                                    }));
                                  }}
                                  placeholder="Type patient's answer here..."
                                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#E4D9BE] text-xs text-[#102A22] placeholder-[#4A645B]/55 leading-relaxed resize-y focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
                                />
                              </div>
                            );
                          })}
                        </div>
                        <p className="text-[10.5px] text-[#355248] leading-snug">
                          Enter the patient&apos;s answers above, confirm or edit{' '}
                          <strong>Disease / Vyadhi Name or Suspected Diagnosis</strong>, then click{' '}
                          <strong>Diagnose by AI</strong> below to generate the final diagnosis.
                        </p>
                      </div>
                    );
                  })()}

                  {clinicalImageAnalysis.recommendedInvestigations.length > 0 && (
                    <div className="text-[11px] text-[#2C4A3F]">
                      <strong>Suggested Tests:</strong>{' '}
                      {clinicalImageAnalysis.recommendedInvestigations.join(', ')}
                    </div>
                  )}

                  {clinicalImageAnalysis.redFlags.length > 0 && (
                    <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-800 space-y-0.5">
                      <div className="font-bold">Red Flags to Rule Out</div>
                      <div>{clinicalImageAnalysis.redFlags.join(' • ')}</div>
                    </div>
                  )}

                  <div className="text-[10px] text-[#5A736A] italic pt-1 border-t border-[#E4D9BE]">
                    {clinicalImageAnalysis.clinicalDisclaimer}
                  </div>
                </div>
              )}
            </div>

            {/* Diagnostic Pathy Mode & Questionnaire Choice */}
            <div className="p-3.5 rounded-xl bg-[#FAF6EE] border border-[#E4D9BE] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-bold text-[#0D3B2E] uppercase tracking-wider">
                  AI Diagnostic Questioning Pathy &amp; Mode
                </label>
                <div className="inline-flex items-center gap-1 bg-white p-0.5 rounded-lg border border-[#E4D9BE]">
                  {([
                    { id: 'questionnaire', label: 'Questionnaire by AI' },
                    { id: 'skip', label: 'Skip Questionnaire' },
                  ] as const).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setDiagnosticEntryMode(m.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                        diagnosticEntryMode === m.id
                          ? 'bg-[#0D3B2E] text-[#FAF6EE]'
                          : 'text-[#355248] hover:bg-[#FAF6EE]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {diagnosticEntryMode === 'questionnaire' && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#E4D9BE]/70">
                  <span className="text-[11px] font-semibold text-[#355248]">
                    Questionnaire Language:
                  </span>
                  <div className="inline-flex items-center gap-1 bg-white p-0.5 rounded-lg border border-[#E4D9BE]">
                    {([
                      { id: 'en', label: 'English' },
                      { id: 'hi', label: 'हिंदी' },
                    ] as const).map((lang) => (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() => setQuestionnaireLanguage(lang.id)}
                        className={`px-3 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                          questionnaireLanguage === lang.id
                            ? 'bg-[#C49A3B] text-[#09261E]'
                            : 'text-[#355248] hover:bg-[#FAF6EE]'
                        }`}
                      >
                        {lang.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="grid grid-cols-3 gap-2">
                {([
                  { id: 'ayurveda', label: 'Ayurveda', sub: 'Dosha / Nidana' },
                  { id: 'allopathy', label: 'Allopathy', sub: 'Modern Clinical' },
                  { id: 'both', label: 'Both Pathies', sub: 'Integrated AI' },
                ] as const).map((opt) => {
                  const active = pathyMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPathyMode(opt.id)}
                      className={`px-2.5 py-2 rounded-xl border text-center transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0D3B2E] border-[#0D3B2E] text-[#FAF6EE]'
                          : 'bg-white border-[#E4D9BE] text-[#102A22] hover:bg-[#E3EFEA]/60'
                      }`}
                    >
                      <div className="text-xs font-bold leading-tight">{opt.label}</div>
                      <div
                        className={`text-[9.5px] mt-0.5 ${
                          active ? 'text-[#D8B45F]' : 'text-[#4A645B]'
                        }`}
                      >
                        {opt.sub}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Primary Action Buttons: Manual Diagnosis shows ONLY when doctor edits the disease name (redirects directly to treatments, no popup) */}
          <div className={`grid grid-cols-1 ${isDiseaseEditedByDoctor ? 'sm:grid-cols-2' : ''} gap-2.5`}>
            {isDiseaseEditedByDoctor && (
              <button
                type="button"
                onClick={handleProceedManualDiagnosis}
                className="w-full py-3 px-4 rounded-xl border-2 border-[#C49A3B] bg-[#FDF4DF] hover:bg-[#F6ECD1] text-[#0D3B2E] font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Stethoscope className="w-4 h-4 text-[#9E7420]" />
                <span>Manual Diagnosis</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleExecuteMedicsSearch()}
              disabled={isSearchingMedics}
              className="w-full py-3 px-4 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              {(() => {
                const answeredImageQACount = getAnsweredImageQAs().length;
                if (isSearchingMedics) {
                  return (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin text-[#D8B45F]" />
                      <span>
                        {diagnosticEntryMode === 'skip' || answeredImageQACount > 0
                          ? 'Generating Final Diagnosis...'
                          : questionnaireLanguage === 'hi'
                            ? 'प्रश्न तैयार हो रहे हैं...'
                            : 'Preparing AI Questions...'}
                      </span>
                    </>
                  );
                }
                return (
                  <>
                    <Sparkles className="w-4 h-4 text-[#D8B45F]" />
                    <span>
                      {answeredImageQACount > 0
                        ? `Diagnose by AI (Final · ${answeredImageQACount} Image Q&A)`
                        : diagnosticEntryMode === 'skip'
                          ? 'Diagnose by AI (Direct)'
                          : `Diagnose by AI (${questionnaireLanguage === 'hi' ? 'हिंदी' : 'ENG'})`}
                    </span>
                  </>
                );
              })()}
            </button>
          </div>

          {/* Manual Diagnosis — Skip Questionnaire Popup Modal */}
          {showManualDiagnosisPanel && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
              role="dialog"
              aria-modal="true"
              onClick={(e) => {
                if (e.target === e.currentTarget) setShowManualDiagnosisPanel(false);
              }}
            >
              <div className="w-full max-w-xl rounded-2xl bg-[#FDFBF6] border-2 border-[#C49A3B] shadow-2xl overflow-hidden">
                <div className="px-5 py-3.5 bg-[#0D3B2E] text-[#FAF6EE] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Stethoscope className="w-4 h-4 text-[#D8B45F]" />
                    <h4 className="font-display text-lg font-semibold">
                      Manual Diagnosis — Skip Questionnaire
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowManualDiagnosisPanel(false)}
                    aria-label="Close manual diagnosis dialog"
                    className="p-1.5 rounded-lg hover:bg-white/10 text-[#FAF6EE] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-5 space-y-4 text-xs">
                  <div className="space-y-1.5 min-w-0">
                    <label className="text-[10.5px] font-bold text-[#0D3B2E] uppercase tracking-wider block">
                      Confirmed Diagnosis (Edit or Enter Manually):
                    </label>
                    <input
                      type="text"
                      value={diseaseInput}
                      onChange={(e) => handleManualDiseaseChange(e.target.value)}
                      placeholder="Type disease name (auto-matches 70 Diseases A-Z preset)..."
                      className="w-full min-w-0 px-3 py-2.5 rounded-xl bg-white border border-[#C49A3B]/55 text-xs sm:text-sm font-semibold text-[#102A22] focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
                    />
                  </div>

                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[10.5px] font-bold text-[#0D3B2E] uppercase tracking-wider flex items-center gap-1.5">
                        <ListFilter className="w-3.5 h-3.5 text-[#9E7420] shrink-0" />
                        <span>
                          Quick Clinical Disease Preset ({CLINICAL_DISEASE_PRESETS.length} Diseases A-Z):
                        </span>
                      </span>
                      {selectedPresetId && (
                        <button
                          type="button"
                          onClick={handleFillPresetDefaultSymptoms}
                          className="text-[10.5px] font-semibold text-[#1B6650] hover:underline cursor-pointer"
                        >
                          + Fill Sample Symptoms
                        </button>
                      )}
                    </div>
                    <select
                      value={selectedPresetId}
                      onChange={(e) => handleSelectPreset(e.target.value)}
                      className="w-full min-w-0 px-3 py-2.5 rounded-xl bg-white border border-[#C49A3B]/55 text-xs font-medium text-[#102A22] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
                    >
                      <option value="">
                        -- Choose Disease Preset ({CLINICAL_DISEASE_PRESETS.length} Conditions A-Z) --
                      </option>
                      {CLINICAL_DISEASE_PRESETS.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.name} [{preset.category}]
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E4D9BE]">
                    <button
                      type="button"
                      onClick={() => setShowManualDiagnosisPanel(false)}
                      className="px-4 py-2.5 rounded-xl border border-[#E4D9BE] bg-white text-[#0D3B2E] font-semibold text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleProceedManualDiagnosis}
                      className="px-5 py-2.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
                    >
                      <CheckCircle2 className="w-4 h-4 text-[#D8B45F]" />
                      <span>Apply Diagnosis &amp; View Treatments</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
        )}

        {/* ================= PAGE 2: ONE-BY-ONE ADAPTIVE AI DIAGNOSTIC QUESTIONNAIRE ================= */}
        {workspaceStep === 'questionnaire' && (() => {
          const activeQuestion = askedQuestionTrail[questionStepIndex] || null;
          const totalDisplaySteps = Math.max(estimatedTotalSteps, askedQuestionTrail.length, 1);
          const answeredCount = askedQuestionTrail.filter(
            (q) =>
              (selectedOptionsMap[q.id]?.length || 0) > 0 ||
              (customAnswerMap[q.id] || '').trim().length > 0
          ).length;
          const isInterviewConfirmed =
            interviewExhausted || readyForDiagnosis || confidencePercent >= 82;
          const progressPct = isInterviewConfirmed
            ? 100
            : Math.min(98, Math.max(8, Math.round((answeredCount / totalDisplaySteps) * 100)));
          const activeSelectedList = activeQuestion ? selectedOptionsMap[activeQuestion.id] || [] : [];
          const activeCustomText = activeQuestion ? customAnswerMap[activeQuestion.id] || '' : '';
          const isActiveAnswered =
            activeSelectedList.length > 0 || activeCustomText.trim().length > 0;
          const pathyBadgeClass = activeQuestion
            ? activeQuestion.pathy === 'allopathy'
              ? 'bg-sky-50 border-sky-300 text-sky-900'
              : activeQuestion.pathy === 'ayurveda'
                ? 'bg-[#E3EFEA] border-[#1B6650]/40 text-[#0D3B2E]'
                : 'bg-[#FDF4DF] border-[#C49A3B]/50 text-[#9E7420]'
            : 'bg-[#FDF4DF] border-[#C49A3B]/50 text-[#9E7420]';

          return (
          <div className="w-full min-w-0 p-4 sm:p-5 rounded-2xl border-2 border-[#C49A3B]/60 bg-[#FDFBF6] shadow-sm space-y-4">
            {/* Top Navigation & Status Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pb-3 border-b border-[#E4D9BE]">
              <button
                type="button"
                onClick={() => setWorkspaceStep('intake')}
                className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-[#FAF6EE] border border-[#E4D9BE] text-[#0D3B2E] text-xs font-semibold cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Patient Details</span>
              </button>

              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider tabular-nums ${
                    isInterviewConfirmed
                      ? 'bg-[#1B6650] text-[#FAF6EE]'
                      : 'bg-[#0D3B2E] text-[#FAF6EE]'
                  }`}
                >
                  {isInterviewConfirmed
                    ? `Diagnosis Confirmed (${answeredCount} Qs)`
                    : `Question ${questionStepIndex + 1} of ${totalDisplaySteps}`}
                </span>
                <span
                  className={`px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                    interviewSource === 'cached_flow'
                      ? 'bg-[#FDF4DF] border-[#C49A3B] text-[#9E7420]'
                      : interviewLiveAI
                        ? 'bg-[#E3EFEA] border-[#1B6650]/40 text-[#0D3B2E]'
                        : 'bg-amber-50 border-amber-300 text-amber-800'
                  }`}
                >
                  {interviewSource === 'cached_flow'
                    ? 'Instant Saved Flow'
                    : interviewLiveAI
                      ? 'Live AI Doctor'
                      : 'Offline Clinical Mode'}
                </span>
                {interviewSource === 'cached_flow' && !isInterviewConfirmed && (
                  <button
                    type="button"
                    disabled={isLoadingNextRound}
                    onClick={() => {
                      const hist = buildFullHistoryFromTrail(askedQuestionTrail);
                      setIsLoadingNextRound(true);
                      void startOrRefreshInterview(pathyMode, hist.length + 1, hist, false, true)
                        .finally(() => setIsLoadingNextRound(false));
                    }}
                    className="px-2.5 py-1 rounded-md bg-white hover:bg-[#FDF4DF] border border-[#C49A3B]/60 text-[#0D3B2E] text-[10px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    Ask Fresh AI
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCopyDifferentialQuestions}
                  className="px-3 py-1.5 rounded-xl bg-[#E3EFEA] hover:bg-[#D5E6DE] border border-[#1B6650]/30 text-[#0D3B2E] text-[11px] font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {isCopiedDDx ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{isCopiedDDx ? 'Copied!' : 'Copy'}</span>
                </button>
              </div>
            </div>

            {/* Step-by-Step Progress Bar & Dots */}
            <div className="p-3 rounded-xl bg-[#FAF6EE] border border-[#E4D9BE] space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-[#0D3B2E]">
                <span>Diagnostic Interview Progress</span>
                <span className="text-[#9E7420] tabular-nums">{progressPct}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-[#E4D9BE] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#0D3B2E] via-[#1B6650] to-[#C49A3B] transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                {Array.from({ length: totalDisplaySteps }).map((_, idx) => {
                  const trailQ = askedQuestionTrail[idx];
                  const stepAnswered =
                    trailQ &&
                    ((selectedOptionsMap[trailQ.id]?.length || 0) > 0 ||
                      (customAnswerMap[trailQ.id] || '').trim().length > 0);
                  const isCurrent = !interviewExhausted && idx === questionStepIndex;
                  const canJump = idx < askedQuestionTrail.length;
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={!canJump}
                      onClick={() => {
                        if (!canJump) return;
                        setQuestionStepIndex(idx);
                        setInterviewQuestions([askedQuestionTrail[idx]]);
                        setInterviewExhausted(false);
                      }}
                      className={`w-6 h-6 rounded-full text-[10px] font-bold flex items-center justify-center border transition-all ${
                        isCurrent
                          ? 'bg-[#C49A3B] border-[#0D3B2E] text-[#09261E] ring-2 ring-[#C49A3B]/40 cursor-pointer'
                          : stepAnswered
                            ? 'bg-[#0D3B2E] border-[#0D3B2E] text-[#FAF6EE] cursor-pointer'
                            : 'bg-white border-[#E4D9BE] text-[#4A645B] cursor-default'
                      }`}
                      title={
                        trailQ
                          ? `Q${idx + 1}: ${trailQ.question}`
                          : `Upcoming Step ${idx + 1}`
                      }
                    >
                      {stepAnswered && !isCurrent ? <Check className="w-3 h-3" /> : idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Heading + Pathy Switcher */}
            <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="p-2 rounded-xl bg-[#FDF4DF] border border-[#C49A3B]/45 text-[#9E7420] shrink-0">
                  <HelpCircle className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-[#9E7420] block">
                    Adaptive One-by-One Inquiry (Prashna &amp; History)
                  </span>
                  <h4 className="font-display text-xl sm:text-2xl font-semibold text-[#0D3B2E]">
                    Ask Patient These Questions to Confirm Diagnosis
                  </h4>
                  <p className="text-[11px] text-[#4A645B] mt-0.5 leading-relaxed">
                    Answer <strong>2 questions at a time</strong> — Q2 adjusts once based on Q1, then
                    click <strong>Next 2 Questions →</strong> (remaining questions are optional once
                    diagnosis is confirmed).
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 self-start shrink-0">
                <div className="flex items-center gap-1 bg-[#FAF6EE] p-1 rounded-xl border border-[#C49A3B]/55">
                  {([
                    { id: 'en', label: 'EN' },
                    { id: 'hi', label: 'हिंदी' },
                  ] as const).map((lang) => (
                    <button
                      key={lang.id}
                      type="button"
                      disabled={isLoadingNextRound}
                      onClick={() => void handleSwitchLanguageAndReload(lang.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                        questionnaireLanguage === lang.id
                          ? 'bg-[#C49A3B] text-[#09261E]'
                          : 'text-[#355248] hover:bg-white'
                      }`}
                    >
                      {lang.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5 bg-[#FAF6EE] p-1 rounded-xl border border-[#E4D9BE]">
                  {([
                    { id: 'ayurveda', label: 'Ayurveda' },
                    { id: 'allopathy', label: 'Allopathy' },
                    { id: 'both', label: 'Both' },
                  ] as const).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      disabled={isLoadingNextRound}
                      onClick={() => void handleSwitchPathyAndReload(tab.id)}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                        pathyMode === tab.id
                          ? 'bg-[#0D3B2E] text-[#FAF6EE]'
                          : 'text-[#355248] hover:bg-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {!interviewLiveAI && interviewError && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-[11.5px] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span className="leading-snug">{interviewError}</span>
              </div>
            )}

            {/* Working Hypothesis, Subtype & Confidence Card */}
            {(workingHypothesis || primaryCandidate) && (
              <div className="p-3.5 sm:p-4 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-[#D8B45F] block">
                      Current Working Impression &amp; Leading Subtype
                    </span>
                    <div className="font-display text-lg sm:text-xl font-semibold text-[#FAF6EE] break-words">
                      {primaryCandidate?.name || diseaseInput || 'Evaluating Presentation'}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[10px] uppercase tracking-wider text-[#C8DBD3]">
                      Diagnostic Confidence
                    </div>
                    <div className="text-base font-bold text-[#D8B45F] tabular-nums">
                      {confidencePercent}%
                    </div>
                  </div>
                </div>

                <div className="w-full h-1.5 rounded-full bg-[#134E3C] overflow-hidden">
                  <div
                    className="h-full bg-[#D8B45F] transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(8, confidencePercent))}%` }}
                  />
                </div>

                <p className="text-[11.5px] text-[#FAF6EE]/90 leading-relaxed flex flex-wrap items-center gap-1.5">
                  <span>
                    <strong className="text-[#D8B45F]">Leading Type / Subtype:</strong>{' '}
                    {primaryCandidate?.typeOrSubtype || workingHypothesis}
                  </span>
                  {primaryCandidate?.acuity && primaryCandidate.acuity !== 'Undetermined' && (
                    <span className="rounded bg-[#D8B45F] text-[#09261E] px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider">
                      {primaryCandidate.acuity}
                    </span>
                  )}
                </p>

                {primaryCandidate?.reasoning && (
                  <p className="text-[11px] text-[#C8DBD3] leading-relaxed">
                    <strong className="text-[#FAF6EE]">Why:</strong> {primaryCandidate.reasoning}
                  </p>
                )}

                {(primaryCandidate?.ayurvedicType || primaryCandidate?.modernType) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1.5 border-t border-[#1B6650]/60 text-[11px]">
                    {primaryCandidate?.ayurvedicType && (
                      <div>
                        <span className="text-[9.5px] font-bold uppercase tracking-wider text-[#D8B45F] block">
                          Ayurvedic Subtype
                        </span>
                        <span className="text-[#FAF6EE]/90">{primaryCandidate.ayurvedicType}</span>
                      </div>
                    )}
                    {primaryCandidate?.modernType && (
                      <div>
                        <span className="text-[9.5px] font-bold uppercase tracking-wider text-[#D8B45F] block">
                          Modern / Allopathic Subtype
                        </span>
                        <span className="text-[#FAF6EE]/90">{primaryCandidate.modernType}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Collapsible Previous Answers Summary */}
            {answeredCount > 0 && (
              <div className="rounded-xl border border-[#E4D9BE] bg-[#FAF6EE] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAnsweredHistory((v) => !v)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-[#0D3B2E] cursor-pointer hover:bg-[#F6ECD1]/50"
                >
                  <span>
                    Collected Patient Answers ({answeredCount}) — Click to review
                  </span>
                  {showAnsweredHistory ? (
                    <ChevronUp className="w-4 h-4 text-[#1B6650]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#1B6650]" />
                  )}
                </button>
                {showAnsweredHistory && (
                  <div className="px-3.5 pb-3 pt-1 space-y-2 border-t border-[#E4D9BE]">
                    {buildFullHistoryFromTrail(askedQuestionTrail).map((item, i) => (
                      <div key={`${i}_${item.question.slice(0, 12)}`} className="text-[11px]">
                        <span className="font-bold text-[#0D3B2E]">
                          {i + 1}.{' '}
                          {item.pathy ? `[${item.pathy.toUpperCase()}] ` : ''}
                          {item.question}
                        </span>
                        <div className="text-[#1B6650] font-semibold pl-3 mt-0.5">
                          → {item.answer}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Staged 2-2-2 Diagnostic Questions (Q2 updates once from Q1; Q5-Q6 or post-confirm are Optional) */}
            {isLoadingNextRound ? (
              <div className="p-8 rounded-xl bg-white border border-[#E4D9BE] flex flex-col items-center justify-center gap-2 text-center">
                <RefreshCw className="w-6 h-6 animate-spin text-[#1B6650]" />
                <p className="text-xs font-semibold text-[#0D3B2E]">
                  Loading next 2 targeted clinical questions...
                </p>
              </div>
            ) : askedQuestionTrail.length === 0 ? (
              <div className="p-6 rounded-xl bg-[#E3EFEA]/80 border-2 border-[#1B6650]/50 text-center space-y-2.5">
                <CheckCircle2 className="w-9 h-9 text-[#0D3B2E] mx-auto" />
                <h5 className="font-display text-xl font-semibold text-[#0D3B2E]">
                  Disease &amp; Subtype Confirmed
                </h5>
                <p className="text-xs font-bold text-[#1B6650]">
                  {primaryCandidate?.typeOrSubtype || workingHypothesis || diseaseInput}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {refreshingFollowUpIdx !== null && (
                  <div className="px-3 py-2 rounded-xl bg-[#FDF4DF] border border-[#C49A3B]/50 text-[11px] font-semibold text-[#0D3B2E] flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#9E7420]" />
                    <span>Updating Q2 based on your Q1 answer...</span>
                  </div>
                )}
                {askedQuestionTrail.map((qItem, qIdx) => {
                  const selList = selectedOptionsMap[qItem.id] || [];
                  const custText = customAnswerMap[qItem.id] || '';
                  const isQAnswered = selList.length > 0 || custText.trim().length > 0;
                  const isOptionalQ = qIdx >= 4 || (isInterviewConfirmed && !isQAnswered);
                  const qBadgeClass =
                    qItem.pathy === 'allopathy'
                      ? 'bg-sky-50 border-sky-300 text-sky-900'
                      : qItem.pathy === 'ayurveda'
                        ? 'bg-[#E3EFEA] border-[#1B6650]/40 text-[#0D3B2E]'
                        : 'bg-[#FDF4DF] border-[#C49A3B]/50 text-[#9E7420]';

                  return (
                    <div
                      key={qItem.id}
                      className={`p-4 rounded-xl border-2 space-y-2.5 transition-colors ${
                        isQAnswered
                          ? 'bg-[#E3EFEA]/50 border-[#1B6650]/50'
                          : isOptionalQ
                            ? 'bg-[#FAF6EE]/70 border-dashed border-[#C49A3B]/55'
                            : 'bg-white border-[#C49A3B]/45'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center justify-center px-2 h-6 rounded-md bg-[#0D3B2E] text-[#FAF6EE] text-[10.5px] font-bold shrink-0">
                            Q{qIdx + 1}
                          </span>
                          <span className={`px-2 py-0.5 rounded-md border text-[9.5px] font-bold uppercase tracking-wider ${qBadgeClass}`}>
                            {qItem.pathy === 'allopathy'
                              ? 'Allopathy / Modern'
                              : qItem.pathy === 'ayurveda'
                                ? 'Ayurveda'
                                : 'Integrated'}
                          </span>
                          {isOptionalQ && (
                            <span className="px-2 py-0.5 rounded-md bg-[#FDF4DF] border border-[#C49A3B]/50 text-[#9E7420] text-[9.5px] font-bold uppercase tracking-wider">
                              Optional
                            </span>
                          )}
                          {isQAnswered && (
                            <span className="text-[10px] font-bold text-[#1B6650] inline-flex items-center gap-0.5">
                              <Check className="w-3 h-3" /> Answered
                            </span>
                          )}
                        </div>
                        <p className="font-semibold text-[#102A22] text-sm leading-snug break-words">
                          {qItem.question}
                        </p>
                        {qItem.purpose && (
                          <p className="text-[11px] text-[#4A645B] italic">
                            Differentiates: {qItem.purpose}
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {qItem.options.map((opt) => {
                          const active = selList.includes(opt);
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => toggleOptionForQuestion(qItem.id, opt)}
                              className={`px-3 py-2 rounded-xl border text-left text-xs font-medium cursor-pointer transition-colors ${
                                active
                                  ? 'bg-[#0D3B2E] border-[#0D3B2E] text-[#FAF6EE]'
                                  : 'bg-[#FDF4DF]/70 hover:bg-[#F6ECD1] border-[#C49A3B]/45 text-[#0D3B2E]'
                              }`}
                            >
                              {active ? '✓ ' : '+ '}
                              {opt}
                            </button>
                          );
                        })}
                      </div>

                      <input
                        type="text"
                        value={custText}
                        onChange={(e) =>
                          setCustomAnswerMap((prev) => ({
                            ...prev,
                            [qItem.id]: e.target.value,
                          }))
                        }
                        placeholder="Or type patient's exact reply..."
                        className="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-[#E4D9BE] text-xs text-[#102A22] focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
                      />
                    </div>
                  );
                })}
              </div>
            )}

            <div>
              <label className="text-[10px] font-bold text-[#355248] uppercase tracking-wider block mb-1">
                Additional Clinical Observations (Optional):
              </label>
              <input
                type="text"
                value={additionalPrashnaNote}
                onChange={(e) => setAdditionalPrashnaNote(e.target.value)}
                placeholder="Any extra sign, vitals, Nadi/Jihwa observation, or lab finding..."
                className="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-[#E4D9BE] text-xs text-[#102A22] focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
              />
            </div>

            {/* Step Navigation Action Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-2 border-t border-[#E4D9BE]">
              <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={handlePreviousQuestion}
                  disabled={questionStepIndex === 0 || isLoadingNextRound || isRefreshingPrashna}
                  className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl border border-[#E4D9BE] bg-white hover:bg-[#FAF6EE] text-[#0D3B2E] font-semibold text-xs inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSkipToDiagnosis}
                  disabled={isRefreshingPrashna || isLoadingNextRound}
                  className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl border border-[#E4D9BE] bg-white hover:bg-[#FAF6EE] text-[#355248] font-semibold text-xs cursor-pointer disabled:opacity-50"
                >
                  Skip &amp; Diagnose Now
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
                {!isInterviewConfirmed && questionStage < 3 && (
                  <button
                    type="button"
                    onClick={() => void handleNextQuestion()}
                    disabled={isRefreshingPrashna || isLoadingNextRound}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#C49A3B] hover:bg-[#D8B45F] text-[#09261E] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <span>
                      {questionStage === 1
                        ? 'Next 2 Questions →'
                        : 'Next 2 Optional Questions →'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSubmitAnswersAndDiagnose}
                  disabled={isRefreshingPrashna || isLoadingNextRound}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isRefreshingPrashna ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin text-[#D8B45F]" />
                      <span>Confirming Diagnosis...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-[#D8B45F]" />
                      <span>
                        {isInterviewConfirmed
                          ? 'Confirm Final Diagnosis & Treatments'
                          : 'Confirm Diagnosis Now'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
          );
        })()}

        {/* ================= PAGE 3: DEDICATED DIAGNOSIS, SHLOKAS & TREATMENTS PAGE ================= */}
        {workspaceStep === 'diagnosis' && hasTriggeredDiagnosis && medicsResult && (
          <div className="space-y-4 w-full min-w-0">
            {/* Dedicated Page Navigation Bar — Single Row */}
            <div className="flex items-center gap-2 flex-nowrap overflow-x-auto p-2.5 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE]">
              <button
                type="button"
                onClick={() => {
                  setWorkspaceStep('intake');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-[#FAF6EE] border border-[#E4D9BE] text-[#0D3B2E] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span>Back to Patient Details</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (interviewQuestions.length > 0) {
                    setWorkspaceStep('questionnaire');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  } else {
                    void handleExecuteMedicsSearch();
                  }
                }}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#E3EFEA] hover:bg-[#D5E6DE] border border-[#1B6650]/30 text-[#0D3B2E] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <HelpCircle className="w-3.5 h-3.5 text-[#1B6650] shrink-0" />
                <span>
                  {interviewQuestions.length > 0 ? 'Back to Questionnaire' : 'Re-run AI Questions'}
                </span>
              </button>
            </div>

            {/* Subtype & Diagnostic Reasoning Banner — Details revealed via View button */}
            {(medicsResult.diagnosisSubtype || primaryCandidate) && (
              <div className="p-4 sm:p-5 rounded-2xl bg-[#0D3B2E] text-[#FAF6EE] border border-[#0D3B2E] space-y-2.5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-[#D8B45F]">
                    Confirmed Diagnosis, Type / Subtype &amp; Reasoning
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-[#134E3C] border border-[#D8B45F]/40 text-[10px] font-bold text-[#D8B45F] uppercase">
                      Pathy:{' '}
                      {(medicsResult.diagnosisSubtype?.pathyMode || pathyMode) === 'both'
                        ? 'Ayurveda + Allopathy'
                        : medicsResult.diagnosisSubtype?.pathyMode || pathyMode}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowDiagnosisReasoning((v) => !v)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#C49A3B] hover:bg-[#D8B45F] text-[#09261E] text-[10.5px] font-bold cursor-pointer transition-colors"
                    >
                      <Eye className="w-3 h-3" />
                      <span>{showDiagnosisReasoning ? 'Hide' : 'View'}</span>
                    </button>
                  </div>
                </div>
                <h3 className="font-display text-xl sm:text-2xl font-semibold text-[#FAF6EE] break-words">
                  {formatShortDiagnosis(
                    medicsResult.diagnosisSubtype?.primaryType ||
                      primaryCandidate?.typeOrSubtype ||
                      medicsResult.ayurvedicAnalysis.vyadhiVinischaya,
                    medicsResult.ayurvedicAnalysis.vyadhiVinischaya,
                    durationInput
                  )}
                </h3>
                {showDiagnosisReasoning && (
                  <div className="space-y-2.5 pt-2 border-t border-[#1B6650]/60">
                    <p className="text-xs text-[#FAF6EE]/90 leading-relaxed">
                      <strong className="text-[#D8B45F]">Why this diagnosis &amp; type:</strong>{' '}
                      {medicsResult.diagnosisSubtype?.reasoning ||
                        primaryCandidate?.reasoning ||
                        medicsResult.doctorVerificationSummary}
                    </p>
                    {(medicsResult.diagnosisSubtype?.ayurvedicType ||
                      medicsResult.diagnosisSubtype?.modernType ||
                      primaryCandidate?.ayurvedicType ||
                      primaryCandidate?.modernType) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        {showAyurvedaSection &&
                          (medicsResult.diagnosisSubtype?.ayurvedicType || primaryCandidate?.ayurvedicType) && (
                            <div className="p-2.5 rounded-xl bg-[#09261E]/60 border border-[#1B6650]/40">
                              <span className="text-[9.5px] font-bold uppercase tracking-wider text-[#D8B45F] block">
                                Ayurvedic Classification / Type
                              </span>
                              <span className="text-[#FAF6EE] font-medium">
                                {medicsResult.diagnosisSubtype?.ayurvedicType ||
                                  primaryCandidate?.ayurvedicType}
                              </span>
                            </div>
                          )}
                        {showModernDrugsSection &&
                          (medicsResult.diagnosisSubtype?.modernType || primaryCandidate?.modernType) && (
                            <div className="p-2.5 rounded-xl bg-[#09261E]/60 border border-[#1B6650]/40">
                              <span className="text-[9.5px] font-bold uppercase tracking-wider text-[#D8B45F] block">
                                Modern / Allopathic Classification / Type
                              </span>
                              <span className="text-[#FAF6EE] font-medium">
                                {medicsResult.diagnosisSubtype?.modernType ||
                                  primaryCandidate?.modernType}
                              </span>
                            </div>
                          )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {prashnaRefreshedBanner && (
              <div className="p-3.5 rounded-2xl bg-[#E3EFEA] border border-[#1B6650]/40 text-[#0D3B2E] text-xs font-semibold flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-[#1B6650] shrink-0" />
                  <span className="break-words">{prashnaRefreshedBanner}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setPrashnaRefreshedBanner(null)}
                  className="text-[11px] underline cursor-pointer shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Doctor Review Banner with Save Prescription & Save Draft Buttons */}
            <div className="p-4 rounded-2xl bg-[#FDF4DF] border border-[#C49A3B]/50 text-[#102A22] text-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="flex flex-col gap-1.5 min-w-0">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#9E7420] shrink-0" />
                  <strong className="text-[#0D3B2E]">
                    {doctorInfo?.name || 'Dr. Ravi Shankar (BAMS)'} Clinical Suggestion
                  </strong>
                  <button
                    type="button"
                    onClick={() => setShowClinicalSuggestionInfo((v) => !v)}
                    aria-label="Clinical suggestion guidance"
                    title="View clinical review instructions"
                    className="w-5 h-5 rounded-full bg-[#0D3B2E] text-[#FAF6EE] inline-flex items-center justify-center text-[10px] font-bold cursor-pointer hover:bg-[#134E3C] shrink-0"
                  >
                    i
                  </button>
                </div>
                {showClinicalSuggestionInfo && (
                  <p className="text-[11.5px] text-[#355248] leading-relaxed pl-6">
                    Review the therapy below, tick desired medicines &amp; investigations, choose classical Acharya reference, and open the official clinic prescription pad.
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {onSavePrescriptionToArchive && (
                  <button
                    type="button"
                    onClick={handleSaveCurrentToArchive}
                    className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                      archivedFeedback
                        ? 'border-[#1B6650] bg-[#E3EFEA] text-[#0D3B2E]'
                        : 'border-[#1B6650]/40 bg-white hover:bg-[#E3EFEA] text-[#0D3B2E]'
                    }`}
                  >
                    <BookmarkCheck className="w-3.5 h-3.5 text-[#1B6650]" />
                    <span>{archivedFeedback ? 'Saved to Archive ✓' : 'Archive'}</span>
                  </button>
                )}
                {onSaveDraftPrescription && (
                  <button
                    type="button"
                    disabled={saveDraftBusy}
                    onClick={() => {
                      const payload = buildCurrentActionPayload();
                      if (payload) void onSaveDraftPrescription(payload);
                    }}
                    className="px-3 py-2 rounded-xl border border-[#C49A3B]/60 bg-white hover:bg-[#F6ECD1] text-[#0D3B2E] text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                  >
                    <BookmarkCheck className="w-3.5 h-3.5 text-[#9E7420]" />
                    <span>{saveDraftBusy ? 'Saving...' : 'Save Draft'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowPrescriptionPad(true)}
                  className="px-4 py-2 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
                >
                  <FileText className="w-3.5 h-3.5 text-[#D8B45F]" />
                  <span>Save Prescription</span>
                </button>
              </div>
            </div>

            {/* Follow-up Duration & Email Note Slot (passed from ConsultationView) */}
            {followUpSlot && <div className="w-full min-w-0">{followUpSlot}</div>}

            {/* Send Ticked Medications & Discounted Store Link via WhatsApp & Email */}
            <div className="p-4 rounded-2xl bg-[#E3EFEA]/70 border border-[#1B6650]/35 space-y-3">
              <div className="min-w-0 space-y-0.5">
                <div className="text-xs font-bold text-[#0D3B2E] flex items-center gap-1.5">
                  <MessageCircle className="w-4 h-4 text-[#1B6650] shrink-0" />
                  <span>Share Prescribed Medications &amp; Discounted Store Link</span>
                </div>
                <p className="text-[11px] text-[#355248] break-words">
                  Sends <strong>{tickedWhatsAppMedicines.length}</strong> ticked medicine(s)
                  {tickedInvestigationsList.length > 0
                    ? ` · ${tickedInvestigationsList.length} investigation(s) + upload link`
                    : ''}
                  {followUpDurationLabel ? ` · Follow-up: ${followUpDurationLabel}` : ''} · Order Desk:{' '}
                  {medicineFulfillmentMode === 'self' && doctorWhatsapp.replace(/\D/g, '').slice(-10).length === 10 ? (
                    <a
                      href={`https://wa.me/91${doctorWhatsapp.replace(/\D/g, '').slice(-10)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-[#1B6650] underline inline-flex items-center gap-0.5"
                    >
                      <span>Doctor WhatsApp +91 {doctorWhatsapp.replace(/\D/g, '').slice(-10)}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : (
                    <a
                      href={AYURVEEZ_MEDICATIONS_STORE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-[#1B6650] underline inline-flex items-center gap-0.5"
                    >
                      <span>WhatsApp +91 8271890090</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={effectiveShareNote}
                  onChange={(e) => setEffectiveShareNote(e.target.value)}
                  placeholder={`Optional note for patient (${patientEmailAddress || patientPhoneForWhatsApp || 'WhatsApp / Email'})...`}
                  className="flex-1 min-w-0 px-3.5 py-2 rounded-xl bg-white border border-[#1B6650]/30 text-xs text-[#102A22] focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25"
                />
                <div className="flex flex-wrap sm:flex-nowrap gap-2 shrink-0">
                  <a
                    href={patientWhatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-[#1B6650] hover:bg-[#0D3B2E] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Send WhatsApp</span>
                  </a>
                  {onSendPatientEmail && (
                    <button
                      type="button"
                      disabled={sendEmailBusy || !patientEmailAddress}
                      onClick={() => void onSendPatientEmail(buildCurrentActionPayload(), effectiveShareNote)}
                      className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                    >
                      <Mail className="w-4 h-4 text-[#D8B45F]" />
                      <span>{sendEmailBusy ? 'Sending...' : 'Send Email'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Quick Actions Bar Directly Above Classical Ayurvedic Box (Hidden in Allopathy-only mode) */}
            {showAyurvedaSection && (
              <div className="flex items-center justify-start flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setIsDDxModalOpen(true)}
                  className="w-full sm:w-auto inline-flex items-center justify-center sm:justify-start flex-wrap gap-2 px-4 py-2.5 rounded-xl bg-[#E3EFEA] hover:bg-[#D5E6DE] border border-[#1B6650]/30 text-[#0D3B2E] text-xs font-bold cursor-pointer transition-colors"
                >
                  <Search className="w-4 h-4 text-[#1B6650] shrink-0" />
                  <span>Differential Diagnosis (Vyavacchedaka Nidana)</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-[#0D3B2E] text-[#FAF6EE] font-semibold">
                    Popup Clinical Guide
                  </span>
                </button>
              </div>
            )}

            {/* 1. AYURVEDIC SECTION (Hidden when Allopathy-only is selected) */}
            {showAyurvedaSection && (
            <div className="w-full min-w-0 p-4 sm:p-5 rounded-2xl border border-[#1B6650]/35 bg-[#FDFBF6] shadow-sm space-y-4">
              {/* Header with Acharya Reference Dropdown */}
              <div className="flex flex-col md:flex-row md:items-center md:justify-between border-b border-[#E4D9BE] pb-3 gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <span className="text-[10px] font-bold text-[#1B6650] uppercase tracking-widest block">
                    1. Classical Ayurvedic Diagnosis &amp; Chikitsa (Priority)
                  </span>
                  <h3 className="font-display text-xl sm:text-2xl font-semibold text-[#0D3B2E] leading-tight break-words">
                    {formatShortDiagnosis(
                      diseaseInput.trim() ||
                        medicsResult.diagnosisSubtype?.primaryType ||
                        medicsResult.ayurvedicAnalysis.vyadhiVinischaya,
                      medicsResult.ayurvedicAnalysis.vyadhiVinischaya,
                      durationInput
                    )}
                  </h3>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full md:w-auto shrink-0">
                  <div className="flex items-center gap-2 bg-[#FDF4DF] px-3 py-2.5 rounded-xl border-2 border-[#C49A3B] shadow-sm ring-2 ring-[#C49A3B]/20 w-full sm:w-auto min-w-0">
                    <BookOpen className="w-4 h-4 text-[#9E7420] shrink-0" />
                    <label className="text-[10.5px] font-extrabold text-[#0D3B2E] uppercase tracking-wider hidden sm:inline shrink-0">
                      Acharya Ref:
                    </label>
                    <select
                      value={selectedAcharya}
                      onChange={(e) => {
                        const nextAcharya = e.target.value;
                        setSelectedAcharya(nextAcharya);
                        setActiveShlokaIndex(0);
                        setActiveDiseaseShlokaIndex(0);
                        if (nextAcharya !== 'all') {
                          const currentQuery =
                            aiShlokaQuery.trim() ||
                            diseaseInput.trim() ||
                            medicsResult.ayurvedicAnalysis.vyadhiVinischaya;
                          void handleSearchShlokaWithAI(currentQuery, nextAcharya);
                        }
                      }}
                      className="w-full min-w-0 text-xs font-extrabold text-[#0D3B2E] bg-transparent border-0 cursor-pointer focus:outline-none pr-1"
                    >
                      <option value="all" className="text-[#102A22] bg-white">
                        All Acharya Ref (Combined · No Duplicates)
                      </option>
                      <option value="charaka" className="text-[#102A22] bg-white">
                        Charak Samhita (Acharya Charaka)
                      </option>
                      <option value="sushruta" className="text-[#102A22] bg-white">
                        Sushruta Samhita (Acharya Sushruta)
                      </option>
                      <option value="vagbhata" className="text-[#102A22] bg-white">
                        Ashtang Hridaya / Sangrah (Acharya Vagbhata)
                      </option>
                      <option value="chakradatta" className="text-[#102A22] bg-white">
                        Chakradatta (Acharya Chakrapani Datta)
                      </option>
                      <option value="sharangadhara" className="text-[#102A22] bg-white">
                        Sharangadhara Samhita (Acharya Sharangadhara)
                      </option>
                      <option value="kashyapa" className="text-[#102A22] bg-white">
                        Kashyapa Samhita (Kaumarabhritya · ≤18 yrs){isAdultForKashyapa ? ' — Adult Blurred' : ''}
                      </option>
                    </select>
                    <span className="hidden md:inline-flex px-1.5 py-0.5 rounded bg-[#0D3B2E] text-[#D8B45F] text-[9px] font-bold uppercase tracking-wider shrink-0">
                      6 Samhitas
                    </span>
                  </div>

                  <span className="self-start sm:self-center px-2.5 py-1 rounded-md text-[10px] font-bold bg-[#0D3B2E] text-[#FAF6EE] shrink-0">
                    Ayurveda Primary
                  </span>
                </div>
              </div>

              {/* Kashyapa Samhita Pediatric Highlight or Adult Combined Exclusion Notice */}
              {isKashyapaSelected && isPediatricForKashyapa && (
                <div className="p-3 rounded-xl bg-[#E3EFEA] border-2 border-[#1B6650]/50 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-[#0D3B2E] font-bold">
                    <ShieldCheck className="w-4 h-4 text-[#1B6650] shrink-0" />
                    <span>Recommended Pediatric Ref (Age ≤ 18 yrs) — Kashyapa Samhita (Vriddhajivakiya Tantra)</span>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-[#0D3B2E] text-[#D8B45F] text-[10px] font-bold">
                    Age: {numericPatientAge} yrs
                  </span>
                </div>
              )}

              {isAllAcharyaView && isAdultForKashyapa && !revealKashyapaForAdult && (
                <div className="p-3 rounded-xl bg-[#FDF4DF] border border-[#C49A3B]/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-[11.5px]">
                  <div className="flex items-center gap-2 text-[#0D3B2E]">
                    <Lock className="w-4 h-4 text-[#9E7420] shrink-0" />
                    <span>
                      <strong>Kashyapa Samhita</strong> (Kaumarabhritya, ≤18 yrs) is blurred &amp; excluded from adult combined references (Patient Age: {numericPatientAge} yrs).
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRevealKashyapaForAdult(true)}
                    className="self-start sm:self-auto px-3 py-1.5 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Eye className="w-3.5 h-3.5 text-[#D8B45F]" />
                    <span>Include for Reference</span>
                  </button>
                </div>
              )}

              {/* Confirmed Diagnosis & Quick Clinical Disease Preset moved to Intake/Manual Diagnosis step */}

              {/* Age-Gated Wrapper for Kashyapa Samhita (Blurred by default for age >= 19 yrs) */}
              <div className="relative space-y-4">
                {shouldBlurKashyapa && (
                  <div className="absolute inset-0 z-20 flex items-start justify-center pt-16 px-4 bg-[#FDFBF6]/45 rounded-2xl">
                    <div className="sticky top-24 max-w-md w-full p-5 rounded-2xl bg-[#0D3B2E] text-[#FAF6EE] border-2 border-[#C49A3B] shadow-xl text-center space-y-3">
                      <div className="w-10 h-10 rounded-full bg-[#134E3C] border border-[#D8B45F]/50 flex items-center justify-center mx-auto">
                        <Lock className="w-5 h-5 text-[#D8B45F]" />
                      </div>
                      <h4 className="font-display text-lg font-semibold text-[#FAF6EE]">
                        Kashyapa Samhita Blurred for Adults
                      </h4>
                      <p className="text-xs text-[#C8DBD3] leading-relaxed">
                        Kashyapa Samhita (Kaumarabhritya / Vriddhajivakiya Tantra) applies primarily to patients up to <strong className="text-[#D8B45F]">18 years old</strong> (Current patient age: <strong className="text-white">{numericPatientAge} yrs</strong>).
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setRevealKashyapaForAdult(true)}
                          className="px-4 py-2 rounded-xl bg-[#C49A3B] hover:bg-[#D8B45F] text-[#09261E] font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Reveal for Reference</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedAcharya('charaka')}
                          className="px-4 py-2 rounded-xl bg-[#134E3C] hover:bg-[#1B6650] text-[#FAF6EE] font-semibold text-xs border border-[#FAF6EE]/20 cursor-pointer"
                        >
                          Switch to Charaka
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className={shouldBlurKashyapa ? 'blur-md select-none pointer-events-none space-y-4' : 'space-y-4'}>

              {/* Active Acharya Disease Reference & Chikitsa Reference Summary Box (Collapsible) */}
              {activeAcharyaProto && (
                <div className="rounded-xl bg-[#FAF6EE] border border-[#E4D9BE] text-xs overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowSelectedAuthority((v) => !v)}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[#F2EBD9]/60"
                  >
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="text-[11px] uppercase font-bold text-[#0D3B2E] tracking-wider">
                        Selected Authority: {activeAcharyaProto.acharyaName}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          isDiseaseMentionedByAcharya
                            ? 'bg-[#E3EFEA] text-[#0D3B2E] border border-[#1B6650]/30'
                            : 'bg-rose-50 text-rose-800 border border-rose-200'
                        }`}
                      >
                        {isDiseaseMentionedByAcharya
                          ? '✓ Directly Mentioned'
                          : 'NA'}
                      </span>
                    </div>
                    {showSelectedAuthority ? (
                      <ChevronUp className="w-4 h-4 text-[#0D3B2E] shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#0D3B2E] shrink-0" />
                    )}
                  </button>
                  {showSelectedAuthority && (
                    <div className="px-3.5 pb-3.5 pt-2 border-t border-[#E4D9BE] space-y-2.5">

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <div className="p-3 rounded-xl bg-white border border-[#E4D9BE] min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#4A645B] block">
                        Disease Reference ({activeAcharyaProto.acharyaName}):
                      </span>
                      <span className="text-xs font-bold text-[#102A22] font-mono mt-0.5 block break-words">
                        {isDiseaseMentionedByAcharya ? currentDiseaseRef : 'NA'}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-white border border-[#E4D9BE] min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#4A645B] block">
                        Chikitsa Reference ({activeAcharyaProto.acharyaName}):
                      </span>
                      <span className="text-xs font-bold text-[#1B6650] font-mono mt-0.5 block break-words">
                        {isDiseaseMentionedByAcharya && currentChikitsaSutraRef !== 'NA'
                          ? currentChikitsaSutraRef
                          : 'NA'}
                      </span>
                    </div>
                  </div>

                  {!isDiseaseMentionedByAcharya && (
                    <div className="p-3 rounded-xl bg-[#FDF4DF] border border-[#C49A3B]/50 text-[11px] text-[#102A22] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <span>
                        <strong>Note:</strong> {activeAcharyaProto.acharyaName} did not codify this disease or its Chikitsa Sutra as a separate chapter (hence shown as <strong>NA</strong>). Switch to an Acharya who directly codified it:
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {Object.entries(medicsResult.ayurvedicAnalysis.acharyaProtocols || {})
                          .filter(([, p]) => p.isDirectlyMentioned)
                          .map(([k, p]) => (
                            <button
                              key={k}
                              type="button"
                              onClick={() => {
                                setSelectedAcharya(k);
                                setActiveShlokaIndex(0);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-[10px] font-bold cursor-pointer"
                            >
                              View {p.acharyaName}
                            </button>
                          ))}
                      </div>
                    </div>
                  )}
                    </div>
                  )}
                </div>
              )}

              {/* AI Samhita Shloka Search Bar */}
              <div className="p-3.5 rounded-xl bg-[#FAF6EE] border border-[#C49A3B]/50 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Sparkles className="w-4 h-4 text-[#9E7420] shrink-0" />
                    <span className="text-[11px] font-bold text-[#0D3B2E] uppercase tracking-wider">
                      AI Samhita Shloka Search
                    </span>
                  </div>
                  <span
                    className={`self-start sm:self-center px-2.5 py-0.5 rounded-md text-[10px] font-semibold ${
                      isSearchingShlokaAI
                        ? 'bg-[#FDF4DF] text-[#9E7420] border border-[#C49A3B]/40'
                        : isShlokaAISourced
                          ? 'bg-[#E3EFEA] text-[#0D3B2E] border border-[#1B6650]/30'
                          : 'bg-[#F2EBD9] text-[#355248] border border-[#E4D9BE]'
                    }`}
                  >
                    {isSearchingShlokaAI
                      ? 'Searching Samhitas via AI...'
                      : isShlokaAISourced
                        ? 'Live AI-Searched Shlokas Active'
                        : 'AI Shloka Search Ready'}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={aiShlokaQuery}
                    onChange={(e) => setAiShlokaQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSearchShlokaWithAI(
                          aiShlokaQuery,
                          selectedAcharya === 'all' ? 'charaka' : selectedAcharya
                        );
                      }
                    }}
                    placeholder="Type any disease, symptom, yoga or topic (e.g. Amavata Langhana, Pandu Roga, Gridhrasi Agnikarma)..."
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white border border-[#E4D9BE] text-xs font-medium text-[#102A22] placeholder-[#4A645B]/60 focus:outline-none focus:ring-2 focus:ring-[#C49A3B]/30 focus:border-[#C49A3B]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void handleSearchShlokaWithAI(
                        aiShlokaQuery,
                        selectedAcharya === 'all' ? 'charaka' : selectedAcharya
                      )
                    }
                    disabled={isSearchingShlokaAI}
                    className="px-4 py-2 rounded-xl bg-[#C49A3B] hover:bg-[#D8B45F] text-[#09261E] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 shrink-0"
                  >
                    {isSearchingShlokaAI ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>AI Searching...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Search Shloka with AI</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Classical Disease Shloka Box (Collapsible) */}
              <div className="rounded-xl bg-[#FDF4DF]/60 border border-[#C49A3B]/50 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowDiseaseShloka((v) => !v)}
                  className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[#F6ECD1]/60"
                >
                  <span className="text-[10.5px] font-bold text-[#9E7420] uppercase tracking-wider flex items-center gap-1.5 min-w-0">
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      Classical Samhita Disease Shloka (
                      {isAllAcharyaView
                        ? (diseaseShlokasList[safeDiseaseShlokaIdx]?.acharyaLabel || 'All Acharyas')
                        : activeAuthorityLabel}
                      )
                    </span>
                  </span>
                  {showDiseaseShloka ? (
                    <ChevronUp className="w-4 h-4 text-[#9E7420] shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#9E7420] shrink-0" />
                  )}
                </button>
                {showDiseaseShloka && (
                  <div className="px-4 pb-4 pt-2 border-t border-[#C49A3B]/30 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <span className="text-[10px] font-semibold text-[#9E7420]">
                    Reference Verse
                  </span>
                  <div className="flex items-center gap-2 flex-wrap">
                    {diseaseShlokasList.length > 1 && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setActiveDiseaseShlokaIndex((prev) =>
                              prev > 0 ? prev - 1 : diseaseShlokasList.length - 1
                            )
                          }
                          className="inline-flex items-center px-2 py-1 rounded-lg bg-white hover:bg-[#F2EBD9] border border-[#E4D9BE] text-[#0D3B2E] font-bold text-[10px] cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-2 py-1 rounded-lg bg-[#0D3B2E] text-white font-mono font-bold text-[10px]">
                          {safeDiseaseShlokaIdx + 1}/{diseaseShlokasList.length}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveDiseaseShlokaIndex((prev) =>
                              prev < diseaseShlokasList.length - 1 ? prev + 1 : 0
                            )
                          }
                          className="inline-flex items-center px-2 py-1 rounded-lg bg-white hover:bg-[#F2EBD9] border border-[#E4D9BE] text-[#0D3B2E] font-bold text-[10px] cursor-pointer"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                    <span className="text-[10.5px] font-bold font-mono text-[#0D3B2E] break-words">
                      {!isDiseaseMentionedByAcharya ||
                      !currentShloka ||
                      currentShloka.shlokaSanskrit === 'NA'
                        ? 'NA'
                        : `${currentShloka.sourceBook} (${currentShloka.chapterAndVerse})`}
                    </span>
                  </div>
                </div>

                {!isDiseaseMentionedByAcharya ||
                !currentShloka ||
                currentShloka.shlokaSanskrit === 'NA' ? (
                  <div className="py-3 text-center">
                    <span className="inline-block px-4 py-1.5 rounded-xl bg-[#F6ECD1] text-[#0D3B2E] font-bold text-sm tracking-widest border border-[#C49A3B]/40">
                      NA
                    </span>
                    <p className="text-[11px] text-[#4A645B] mt-1.5">
                      Disease not mentioned in {activeAuthorityLabel}’s Samhita.
                    </p>
                  </div>
                ) : (
                  <>
                    <p className="text-base font-bold text-[#0D3B2E] font-devanagari leading-relaxed text-center py-1 break-words">
                      {currentShloka.shlokaSanskrit}
                    </p>
                    <p className="italic text-[#4A645B] text-center font-mono text-[11px] break-words">
                      &ldquo;{currentShloka.shlokaTransliteration}&rdquo;
                    </p>
                    <div className="pt-2 border-t border-[#C49A3B]/30 text-xs text-[#102A22] leading-relaxed break-words">
                      <strong className="text-[#0D3B2E]">Samhita Meaning:</strong> {currentShloka.meaning}
                    </div>
                  </>
                )}
                  </div>
                )}
              </div>

              {/* Chikitsa Sutra & Multiple Treatment Shlokas Carousel (Collapsible) */}
              <div className="rounded-2xl bg-[#E3EFEA]/65 border border-[#1B6650]/35 text-xs min-w-0 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowChikitsaShlokas((v) => !v)}
                  className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[#D5E6DE]/60"
                >
                  <span className="font-bold text-[#0D3B2E] uppercase tracking-wider text-[10.5px] flex items-center gap-1.5 break-words min-w-0">
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      Chikitsa Sutra &amp; Treatment Shlokas ({activeAuthorityLabel})
                    </span>
                  </span>
                  {showChikitsaShlokas ? (
                    <ChevronUp className="w-4 h-4 text-[#0D3B2E] shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#0D3B2E] shrink-0" />
                  )}
                </button>
                {showChikitsaShlokas && (
                  <div className="px-4 pb-4 pt-2 border-t border-[#1B6650]/25 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <span className="text-[10px] font-semibold text-[#1B6650]">
                    Chikitsa References
                  </span>

                  {isDiseaseMentionedByAcharya && chikitsaShlokasList.length > 1 ? (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() =>
                          setActiveShlokaIndex((prev) =>
                            prev > 0 ? prev - 1 : chikitsaShlokasList.length - 1
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-[#F2EBD9] border border-[#E4D9BE] text-[#0D3B2E] font-bold text-[10.5px] cursor-pointer transition-colors"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>Prev</span>
                      </button>
                      <span className="px-2.5 py-1 rounded-lg bg-[#0D3B2E] text-white font-mono font-bold text-[10.5px]">
                        Shloka {safeShlokaIdx + 1} / {chikitsaShlokasList.length}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveShlokaIndex((prev) =>
                            prev < chikitsaShlokasList.length - 1 ? prev + 1 : 0
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-[#F2EBD9] border border-[#E4D9BE] text-[#0D3B2E] font-bold text-[10.5px] cursor-pointer transition-colors"
                      >
                        <span>Next</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAllChikitsaShlokas(!showAllChikitsaShlokas)}
                        className="px-2.5 py-1 rounded-lg bg-[#F6ECD1] border border-[#C49A3B]/40 text-[#0D3B2E] font-bold text-[10px] cursor-pointer hover:bg-[#EFE2BE]"
                      >
                        {showAllChikitsaShlokas
                          ? 'Single Carousel View'
                          : `Show All (${chikitsaShlokasList.length})`}
                      </button>
                    </div>
                  ) : (
                    <span className="px-2 py-0.5 rounded-md bg-white border border-[#E4D9BE] text-[#0D3B2E] font-mono font-bold text-[10px] self-start sm:self-auto break-words">
                      Ref:{' '}
                      {!isDiseaseMentionedByAcharya || currentChikitsaSutra === 'NA'
                        ? 'NA'
                        : currentChikitsaSutraRef}
                    </span>
                  )}
                </div>

                {!isDiseaseMentionedByAcharya || currentChikitsaSutra === 'NA' ? (
                  <div className="py-3 text-center">
                    <span className="inline-block px-4 py-1.5 rounded-xl bg-white border border-[#E4D9BE] text-[#0D3B2E] font-bold text-sm tracking-widest">
                      NA
                    </span>
                    <p className="text-[11px] text-[#4A645B] mt-1.5">
                      Chikitsa Sutra not mentioned for this disease by{' '}
                      {activeAcharyaProto?.acharyaName || 'this Acharya'}.
                    </p>
                  </div>
                ) : chikitsaShlokasList.length > 0 ? (
                  showAllChikitsaShlokas ? (
                    <div className="space-y-2.5 pt-1">
                      {chikitsaShlokasList.map((item, idx) => (
                        <div
                          key={idx}
                          className="p-3 rounded-xl bg-white border border-[#E4D9BE] space-y-1.5 min-w-0"
                        >
                          <div className="flex items-center justify-between flex-wrap gap-1">
                            <span className="text-[10.5px] font-bold text-[#0D3B2E] break-words">
                              {item.title}
                            </span>
                            <span className="text-[10px] font-mono font-bold text-[#9E7420] bg-[#FDF4DF] border border-[#C49A3B]/40 px-2 py-0.5 rounded break-words">
                              {item.reference}
                            </span>
                          </div>
                          <p className="text-sm font-bold text-[#0D3B2E] font-devanagari text-center py-0.5 break-words">
                            {item.shlokaSanskrit}
                          </p>
                          <p className="text-[10.5px] italic font-mono text-[#4A645B] text-center break-words">
                            &ldquo;{item.shlokaTransliteration}&rdquo;
                          </p>
                          <p className="text-[11px] text-[#102A22] pt-1 border-t border-[#E4D9BE]/70 break-words">
                            <strong className="text-[#0D3B2E]">Chikitsa Meaning:</strong> {item.meaning}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    activeChikitsaShlokaItem && (
                      <div className="p-3.5 rounded-xl bg-white border border-[#E4D9BE] space-y-2 transition-all min-w-0">
                        <div className="flex items-center justify-between flex-wrap gap-1">
                          <span className="text-[11px] font-bold text-[#0D3B2E] break-words">
                            {activeChikitsaShlokaItem.title}
                          </span>
                          <span className="text-[10px] font-mono font-bold text-[#9E7420] bg-[#FDF4DF] border border-[#C49A3B]/40 px-2 py-0.5 rounded break-words">
                            Ref: {activeChikitsaShlokaItem.reference}
                          </span>
                        </div>
                        <p className="text-sm sm:text-base font-bold text-[#0D3B2E] font-devanagari text-center py-1 break-words">
                          {activeChikitsaShlokaItem.shlokaSanskrit}
                        </p>
                        <p className="text-[11px] italic font-mono text-[#4A645B] text-center break-words">
                          &ldquo;{activeChikitsaShlokaItem.shlokaTransliteration}&rdquo;
                        </p>
                        <div className="pt-1.5 border-t border-[#E4D9BE]/70 text-[11.5px] text-[#102A22] leading-relaxed break-words">
                          <strong className="text-[#0D3B2E]">Chikitsa Meaning:</strong> {activeChikitsaShlokaItem.meaning}
                        </div>
                        <div className="flex items-center justify-center gap-1.5 pt-1 flex-wrap">
                          {chikitsaShlokasList.map((s, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setActiveShlokaIndex(idx)}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer transition-colors ${
                                idx === safeShlokaIdx
                                  ? 'bg-[#0D3B2E] text-white'
                                  : 'bg-[#F2EBD9] text-[#0D3B2E] hover:bg-[#E4D9BE]'
                              }`}
                              title={s.title}
                            >
                              Shloka {idx + 1}
                            </button>
                          ))}
                        </div>
                      </div>
                    )
                  )
                ) : (
                  <p className="text-[12px] text-[#102A22] font-semibold leading-relaxed break-words">
                    {currentChikitsaSutra}
                  </p>
                )}
                  </div>
                )}
              </div>

              {/* Shamana Chikitsa */}
              <div className="space-y-2.5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#0D3B2E] break-words">
                      Shamana Aushadha — Complete Textbook Formulations ({activeAuthorityLabel})
                    </h4>
                    <button
                      type="button"
                      onClick={() => setShowAddShamana((v) => !v)}
                      title="Add custom Ayurvedic medicine"
                      aria-label="Add custom Ayurvedic medicine"
                      className="w-6 h-6 rounded-full bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] inline-flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <span className="text-[10.5px] text-[#4A645B] font-medium">
                    {currentShamana.length > 0
                      ? `${currentShamana.length} ${isAllAcharyaView ? 'Unique Combined Yogas' : 'Textbook Yogas'} • Click text to edit`
                      : 'NA for this Acharya'}
                  </span>
                </div>

                {showAddShamana && (
                  <div className="p-3 rounded-xl bg-white border border-[#1B6650]/45 space-y-2 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                      <input
                        type="text"
                        value={newShamana.medicineName}
                        onChange={(e) => setNewShamana((p) => ({ ...p, medicineName: e.target.value }))}
                        placeholder="Medicine name *"
                        className="px-2.5 py-1.5 rounded-lg border border-[#E4D9BE] text-xs text-[#102A22]"
                      />
                      <input
                        type="text"
                        value={newShamana.dosage}
                        onChange={(e) => setNewShamana((p) => ({ ...p, dosage: e.target.value }))}
                        placeholder="Dose (e.g. 2 tab / 5g)"
                        className="px-2.5 py-1.5 rounded-lg border border-[#E4D9BE] text-xs text-[#102A22]"
                      />
                      <input
                        type="text"
                        value={newShamana.anupana}
                        onChange={(e) => setNewShamana((p) => ({ ...p, anupana: e.target.value }))}
                        placeholder="Anupana (optional)"
                        className="px-2.5 py-1.5 rounded-lg border border-[#E4D9BE] text-xs text-[#102A22]"
                      />
                      <input
                        type="text"
                        value={newShamana.timing}
                        onChange={(e) => setNewShamana((p) => ({ ...p, timing: e.target.value }))}
                        placeholder="Timing (e.g. BD after food)"
                        className="px-2.5 py-1.5 rounded-lg border border-[#E4D9BE] text-xs text-[#102A22]"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAddShamana(false)}
                        className="px-3 py-1 rounded-lg border border-[#E4D9BE] text-[11px] font-semibold text-[#355248] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleAddCustomShamana}
                        className="px-3 py-1 rounded-lg bg-[#0D3B2E] text-[#FAF6EE] text-[11px] font-bold cursor-pointer"
                      >
                        Add Medicine
                      </button>
                    </div>
                  </div>
                )}

                {currentShamana.length === 0 ? (
                  <div className="p-4 rounded-2xl bg-[#FAF6EE] border border-[#E4D9BE] text-center space-y-1">
                    <span className="inline-block px-4 py-1 rounded-xl bg-[#F2EBD9] text-[#0D3B2E] font-bold text-sm tracking-widest">
                      NA
                    </span>
                    <p className="text-[11px] text-[#4A645B]">
                      No separate Shamana Aushadhi for this disease in{' '}
                      {activeAcharyaProto?.acharyaName}’s Samhita.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                    {currentShamana.map((med, idx) => {
                      const medRef =
                        (med as { reference?: string }).reference ||
                        (activeAcharyaProto
                          ? `${activeAcharyaProto.sourceTextbook} (${activeAcharyaProto.acharyaName})`
                          : currentShloka
                            ? `${currentShloka.sourceBook} (${currentShloka.chapterAndVerse})`
                            : 'Classical Samhita');
                      const isChecked = confirmedMedicines[med.medicineName] !== false;
                      const isEditingField = (field: 'medicineName' | 'dosage' | 'anupana' | 'timing') =>
                        editingShamana?.idx === idx &&
                        editingShamana?.origName === med.medicineName &&
                        editingShamana?.field === field;
                      const startEdit = (
                        e: React.MouseEvent,
                        field: 'medicineName' | 'dosage' | 'anupana' | 'timing',
                        value: string
                      ) => {
                        e.stopPropagation();
                        setEditingShamana({ idx, origName: med.medicineName, field, value });
                      };

                      return (
                        <div
                          key={idx}
                          onClick={() =>
                            setConfirmedMedicines({
                              ...confirmedMedicines,
                              [med.medicineName]: !isChecked,
                            })
                          }
                          className={`p-3 rounded-2xl border transition-all cursor-pointer min-w-0 ${
                            isChecked
                              ? 'bg-[#E3EFEA]/60 border-[#1B6650]/45'
                              : 'opacity-55 bg-[#FAF6EE] border-[#E4D9BE]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[9px] font-bold uppercase text-[#1B6650]">
                                  {med.category}
                                </span>
                                <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-[#FDF4DF] text-[#9E7420] border border-[#C49A3B]/40 break-words">
                                  {medRef}
                                </span>
                              </div>
                              {isEditingField('medicineName') ? (
                                <input
                                  type="text"
                                  autoFocus
                                  value={editingShamana!.value}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    setEditingShamana((p) => (p ? { ...p, value: e.target.value } : null))
                                  }
                                  onBlur={commitShamanaEdit}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') commitShamanaEdit();
                                    if (e.key === 'Escape') setEditingShamana(null);
                                  }}
                                  className="mt-1 w-full px-2 py-1 rounded-lg bg-white border border-[#1B6650] text-xs font-bold text-[#102A22] focus:outline-none"
                                />
                              ) : (
                                <h5
                                  onClick={(e) => startEdit(e, 'medicineName', med.medicineName)}
                                  title="Click to edit medicine name"
                                  className="text-xs font-bold text-[#102A22] mt-1 break-words hover:underline decoration-dashed decoration-[#1B6650]/60 cursor-text"
                                >
                                  {med.medicineName}
                                </h5>
                              )}
                            </div>
                            <span
                              className={`w-4 h-4 rounded-md flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5 ${
                                isChecked
                                  ? 'bg-[#0D3B2E] text-white'
                                  : 'border border-[#4A645B]/50 text-transparent'
                              }`}
                            >
                              ✓
                            </span>
                          </div>

                          <div className="mt-2 space-y-0.5 text-[11px] text-[#355248] break-words">
                            <p>
                              <strong className="text-[#102A22]">Dose:</strong>{' '}
                              {isEditingField('dosage') ? (
                                <input
                                  type="text"
                                  autoFocus
                                  value={editingShamana!.value}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    setEditingShamana((p) => (p ? { ...p, value: e.target.value } : null))
                                  }
                                  onBlur={commitShamanaEdit}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') commitShamanaEdit();
                                    if (e.key === 'Escape') setEditingShamana(null);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-white border border-[#1B6650] text-[11px] text-[#102A22] w-40 focus:outline-none"
                                />
                              ) : (
                                <span
                                  onClick={(e) => startEdit(e, 'dosage', med.dosage)}
                                  title="Click to edit dose"
                                  className="hover:underline decoration-dashed cursor-text"
                                >
                                  {med.dosage}
                                </span>
                              )}
                            </p>
                            <p>
                              <strong className="text-[#102A22]">Anupana:</strong>{' '}
                              {isEditingField('anupana') ? (
                                <input
                                  type="text"
                                  autoFocus
                                  value={editingShamana!.value}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    setEditingShamana((p) => (p ? { ...p, value: e.target.value } : null))
                                  }
                                  onBlur={commitShamanaEdit}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') commitShamanaEdit();
                                    if (e.key === 'Escape') setEditingShamana(null);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-white border border-[#1B6650] text-[11px] text-[#102A22] w-40 focus:outline-none"
                                />
                              ) : (
                                <span
                                  onClick={(e) => startEdit(e, 'anupana', med.anupana)}
                                  title="Click to edit anupana"
                                  className="hover:underline decoration-dashed cursor-text"
                                >
                                  {med.anupana}
                                </span>
                              )}
                            </p>
                            <p>
                              <strong className="text-[#102A22]">Timing:</strong>{' '}
                              {isEditingField('timing') ? (
                                <input
                                  type="text"
                                  autoFocus
                                  value={editingShamana!.value}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    setEditingShamana((p) => (p ? { ...p, value: e.target.value } : null))
                                  }
                                  onBlur={commitShamanaEdit}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') commitShamanaEdit();
                                    if (e.key === 'Escape') setEditingShamana(null);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-white border border-[#1B6650] text-[11px] text-[#102A22] w-40 focus:outline-none"
                                />
                              ) : (
                                <span
                                  onClick={(e) => startEdit(e, 'timing', med.timing)}
                                  title="Click to edit timing"
                                  className="hover:underline decoration-dashed cursor-text"
                                >
                                  {med.timing}
                                </span>
                              )}
                            </p>
                            <p className="text-[10.5px] text-[#4A645B] italic pt-0.5">
                              {med.indications}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Shodhana (Panchakarma) & Para-Surgical */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs min-w-0">
                <div className="p-3.5 rounded-2xl bg-[#FAF6EE] border border-[#E4D9BE] space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-[#E4D9BE]">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold text-[#1B6650] uppercase tracking-wider block">
                        Shodhana Chikitsa (Panchakarma Protocols)
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAddShodhana((v) => !v)}
                        title="Add custom Panchakarma procedure"
                        aria-label="Add custom Panchakarma procedure"
                        className="w-5 h-5 rounded-full bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] inline-flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-[10.5px] font-bold text-[#0D3B2E] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={
                          currentShodhana.length > 0 &&
                          currentShodhana.some((s) => confirmedShodhana[s.procedure] !== false)
                        }
                        onChange={(e) => {
                          const includeAll = e.target.checked;
                          const next: Record<string, boolean> = { ...confirmedShodhana };
                          currentShodhana.forEach((s) => {
                            next[s.procedure] = includeAll;
                          });
                          setConfirmedShodhana(next);
                        }}
                        className="w-3.5 h-3.5 accent-[#0D3B2E] cursor-pointer"
                      />
                      <span>Prescribe Panchakarma</span>
                    </label>
                  </div>

                  {showAddShodhana && (
                    <div className="p-2.5 rounded-xl bg-white border border-[#1B6650]/45 space-y-2 text-xs">
                      <input
                        type="text"
                        value={newShodhana.procedure}
                        onChange={(e) => setNewShodhana((p) => ({ ...p, procedure: e.target.value }))}
                        placeholder="Panchakarma procedure name *"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#E4D9BE] text-xs text-[#102A22]"
                      />
                      <input
                        type="text"
                        value={newShodhana.details}
                        onChange={(e) => setNewShodhana((p) => ({ ...p, details: e.target.value }))}
                        placeholder="Protocol / duration / notes (optional)"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#E4D9BE] text-xs text-[#102A22]"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowAddShodhana(false)}
                          className="px-2.5 py-1 rounded-lg border border-[#E4D9BE] text-[10.5px] font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleAddCustomShodhana}
                          className="px-2.5 py-1 rounded-lg bg-[#0D3B2E] text-[#FAF6EE] text-[10.5px] font-bold cursor-pointer"
                        >
                          Add Procedure
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    {currentShodhana.map((shodh, idx) => {
                      const isChecked = confirmedShodhana[shodh.procedure] !== false;
                      return (
                        <label
                          key={idx}
                          className={`block p-2.5 rounded-xl border transition-all cursor-pointer min-w-0 ${
                            isChecked
                              ? 'bg-[#E3EFEA]/70 border-[#1B6650]/40'
                              : 'opacity-55 bg-white border-[#E4D9BE]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1 space-y-1">
                              <strong className="text-[#102A22] text-xs block break-words">
                                {shodh.procedure}
                              </strong>
                              <p className="text-[11px] text-[#355248] leading-snug break-words">
                                {shodh.details}
                              </p>
                              {(shodh as { reference?: string }).reference && (
                                <span className="inline-block text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-[#FDF4DF] text-[#9E7420] border border-[#C49A3B]/45 break-words">
                                  Ref: {(shodh as { reference?: string }).reference}
                                </span>
                              )}
                            </div>
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() =>
                                setConfirmedShodhana({
                                  ...confirmedShodhana,
                                  [shodh.procedure]: !isChecked,
                                })
                              }
                              className="w-4 h-4 mt-0.5 accent-[#0D3B2E] cursor-pointer shrink-0"
                            />
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {currentParaSurgical && (
                  <div className="p-3.5 rounded-2xl bg-[#FDF4DF]/65 border border-[#C49A3B]/45 space-y-2 min-w-0">
                    <span className="text-[10px] font-bold text-[#9E7420] uppercase tracking-wider block break-words">
                      Para-Surgical: {currentParaSurgical.therapyName}
                    </span>
                    <p className="text-[11px] text-[#102A22] leading-snug break-words">
                      {currentParaSurgical.procedureNotes}
                    </p>
                    <p className="text-[10.5px] font-mono text-[#355248] break-words">
                      <strong className="text-[#0D3B2E]">Technique:</strong> {currentParaSurgical.siteAndInstruments}
                    </p>
                  </div>
                )}
              </div>

                </div>
              </div>

              {/* Pathya - Apathya Diet & Vihara */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs min-w-0">
                <div className="p-3 rounded-xl bg-[#E3EFEA]/60 border border-[#1B6650]/30 min-w-0">
                  <span className="text-[10px] font-bold text-[#0D3B2E] uppercase block mb-1">
                    ✓ Pathya Ahara (Beneficial)
                  </span>
                  <ul className="text-[11px] space-y-0.5 text-[#102A22] list-disc pl-4 break-words">
                    {medicsResult.ayurvedicAnalysis.pathyaApathya.pathyaAhara.map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                </div>

                <div className="p-3 rounded-xl bg-[#FDF2F0] border border-[#E7C2BD] min-w-0">
                  <span className="text-[10px] font-bold text-[#9E2A2B] uppercase block mb-1">
                    ✕ Apathya Ahara (Avoid)
                  </span>
                  <ul className="text-[11px] space-y-0.5 text-[#102A22] list-disc pl-4 break-words">
                    {medicsResult.ayurvedicAnalysis.pathyaApathya.apathyaAhara.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>

                <div className="p-3 rounded-xl bg-[#FAF6EE] border border-[#E4D9BE] min-w-0">
                  <span className="text-[10px] font-bold text-[#355248] uppercase block mb-1">
                    Vihara (Lifestyle Rules)
                  </span>
                  <ul className="text-[11px] space-y-0.5 text-[#102A22] list-disc pl-4 break-words">
                    {medicsResult.ayurvedicAnalysis.pathyaApathya.viharaRules.map((v, i) => (
                      <li key={i}>{v}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
            )}

            {/* 2. INVESTIGATIONS & MODERN MEDICINE (In Ayurveda-only mode: shows ONLY Investigations, hides Allopathy meds) */}
            <div className="p-4 sm:p-5 rounded-3xl border border-[#E4D9BE] bg-[#FDFBF6] transition-all shadow-xs space-y-4 min-w-0">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-[#E4D9BE] pb-3 gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-bold text-[#1B6650] uppercase tracking-widest block">
                    {showModernDrugsSection
                      ? '2. Modern Medicine Clinical Correlation & Standard of Care'
                      : 'Diagnostic Investigations Prescribed for This Disease'}
                  </span>
                  <h4 className="text-sm font-bold text-[#0D3B2E] mt-0.5 break-words">
                    {showModernDrugsSection
                      ? 'Harrison’s & Robbins Pathological Differential'
                      : 'Recommended Lab Tests & Clinical Red Flags'}
                  </h4>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#E3EFEA] text-[#0D3B2E] border border-[#1B6650]/25 self-start sm:self-auto shrink-0">
                  {showModernDrugsSection ? 'Modern Evidence' : 'Investigations'}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs min-w-0">
                <div className="p-3.5 rounded-2xl bg-[#FAF6EE] border border-[#E4D9BE] space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold text-[#0D3B2E] uppercase tracking-wider block">
                        Essential Diagnostic Investigations:
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAddInvestigation((v) => !v)}
                        title="Add custom investigation test"
                        aria-label="Add custom investigation test"
                        className="w-5 h-5 rounded-full bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] inline-flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                    <span className="text-[10px] text-[#4A645B] font-medium">Tick to include in Rx</span>
                  </div>

                  {showAddInvestigation && (
                    <div className="p-2.5 rounded-xl bg-white border border-[#1B6650]/45 space-y-2 text-xs">
                      <input
                        type="text"
                        value={newInvestigation.testName}
                        onChange={(e) => setNewInvestigation((p) => ({ ...p, testName: e.target.value }))}
                        placeholder="Investigation / lab test name *"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#E4D9BE] text-xs text-[#102A22]"
                      />
                      <input
                        type="text"
                        value={newInvestigation.diagnosticPurpose}
                        onChange={(e) =>
                          setNewInvestigation((p) => ({ ...p, diagnosticPurpose: e.target.value }))
                        }
                        placeholder="Purpose / why ordered (optional)"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#E4D9BE] text-xs text-[#102A22]"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowAddInvestigation(false)}
                          className="px-2.5 py-1 rounded-lg border border-[#E4D9BE] text-[10.5px] font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleAddCustomInvestigation}
                          className="px-2.5 py-1 rounded-lg bg-[#0D3B2E] text-[#FAF6EE] text-[10.5px] font-bold cursor-pointer"
                        >
                          Add Test
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    {medicsResult.modernMedicineAnalysis.recommendedInvestigations.map(
                      (inv, idx) => {
                        const invKey = typeof inv === 'string' ? inv : inv.testName;
                        const invPurpose = typeof inv === 'string' ? '' : inv.diagnosticPurpose;
                        const invRef = typeof inv === 'string' ? '' : inv.reference || '';
                        const isMandatory =
                          typeof inv === 'string' ? inv.includes('★') : Boolean(inv.isMandatory);
                        const isChecked = confirmedInvestigations[invKey] !== false;

                        return (
                          <div
                            key={idx}
                            onClick={() =>
                              setConfirmedInvestigations({
                                ...confirmedInvestigations,
                                [invKey]: !isChecked,
                              })
                            }
                            className={`p-2.5 rounded-xl border cursor-pointer transition-all space-y-1 ${
                              isChecked
                                ? isMandatory
                                  ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-400 dark:border-amber-700 text-slate-900 dark:text-slate-100'
                                  : 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-300 dark:border-blue-700 text-blue-950 dark:text-blue-200'
                                : 'opacity-50 bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {isMandatory && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[9px] font-black uppercase tracking-wider shrink-0">
                                      ★ Mandatory / Must Perform
                                    </span>
                                  )}
                                  {invRef && (
                                    <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-amber-300/70 dark:border-amber-800">
                                      Ref: {invRef}
                                    </span>
                                  )}
                                  <span className="text-[11px] font-bold">{invKey}</span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActiveInvestigationInfo(
                                        getInvestigationReferenceDetails(invKey, invPurpose)
                                      );
                                    }}
                                    className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-black shadow-2xs cursor-pointer transition-transform hover:scale-110 shrink-0"
                                    title="View Normal Reference Value & What Abnormal Values Indicate (i)"
                                  >
                                    i
                                  </button>
                                </div>
                                {invPurpose && (
                                  <p className="text-[10.5px] text-slate-600 dark:text-slate-300 leading-snug font-normal">
                                    <strong className="text-blue-700 dark:text-blue-300">
                                      Why Done &amp; What It Detects:
                                    </strong>{' '}
                                    {invPurpose}
                                  </p>
                                )}
                              </div>
                              <span
                                className={`w-4 h-4 rounded-md flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5 ${
                                  isChecked
                                    ? 'bg-blue-600 text-white'
                                    : 'border border-slate-400 text-transparent'
                                }`}
                              >
                                ✓
                              </span>
                            </div>
                          </div>
                        );
                      }
                    )}
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-rose-50/50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800/50 space-y-2">
                  <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Clinical Red Flags &amp; Referral Triggers:
                  </span>
                  <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300 list-disc pl-4">
                    {medicsResult.modernMedicineAnalysis.redFlagsAndEmergency.map((flag, idx) => (
                      <li key={idx}>{flag}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {showModernDrugsSection && (
                <>
              <div className="space-y-2 text-xs min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[10px] font-bold text-[#0D3B2E] uppercase tracking-wider break-words">
                      Modern Pharmacotherapy — All Medicines with Textbook References (Harrison’s / KD Tripathi / Katzung):
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAddModern((v) => !v)}
                      title="Add custom modern medicine"
                      aria-label="Add custom modern medicine"
                      className="w-6 h-6 rounded-full bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] inline-flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <span className="text-[10px] text-[#4A645B] font-medium shrink-0">
                    {medicsResult.modernMedicineAnalysis.pharmacotherapyStandard.length} Regimens • Click text to edit
                  </span>
                </div>

                {showAddModern && (
                  <div className="p-3 rounded-xl bg-white border border-[#1B6650]/45 space-y-2 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={newModern.genericName}
                        onChange={(e) => setNewModern((p) => ({ ...p, genericName: e.target.value }))}
                        placeholder="Medicine / generic name *"
                        className="px-2.5 py-1.5 rounded-lg border border-[#E4D9BE] text-xs text-[#102A22]"
                      />
                      <input
                        type="text"
                        value={newModern.dosage}
                        onChange={(e) => setNewModern((p) => ({ ...p, dosage: e.target.value }))}
                        placeholder="Dose (e.g. 500mg)"
                        className="px-2.5 py-1.5 rounded-lg border border-[#E4D9BE] text-xs text-[#102A22]"
                      />
                      <input
                        type="text"
                        value={newModern.timing}
                        onChange={(e) => setNewModern((p) => ({ ...p, timing: e.target.value }))}
                        placeholder="Timing (e.g. BD after food)"
                        className="px-2.5 py-1.5 rounded-lg border border-[#E4D9BE] text-xs text-[#102A22]"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAddModern(false)}
                        className="px-3 py-1 rounded-lg border border-[#E4D9BE] text-[11px] font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleAddCustomModern}
                        className="px-3 py-1 rounded-lg bg-[#0D3B2E] text-[#FAF6EE] text-[11px] font-bold cursor-pointer"
                      >
                        Add Medicine
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {medicsResult.modernMedicineAnalysis.pharmacotherapyStandard.map((pharm, idx) => {
                    const pharmRef =
                      pharm.reference ||
                      medicsResult.modernMedicineAnalysis.textbookReferences?.[
                        idx % (medicsResult.modernMedicineAnalysis.textbookReferences.length || 1)
                      ] ||
                      "Harrison's Principles of Internal Medicine 21st Ed / KD Tripathi 8th Ed";
                    const isChecked = confirmedModernMedicines[pharm.genericName] !== false;
                    const isEditingModField = (field: 'genericName' | 'standardRegimen') =>
                      editingModern?.idx === idx &&
                      editingModern?.origName === pharm.genericName &&
                      editingModern?.field === field;

                    return (
                      <div
                        key={idx}
                        onClick={() =>
                          setConfirmedModernMedicines({
                            ...confirmedModernMedicines,
                            [pharm.genericName]: !isChecked,
                          })
                        }
                        className={`p-3 rounded-xl border space-y-1.5 cursor-pointer transition-all ${
                          isChecked
                            ? 'bg-blue-50/50 dark:bg-blue-950/20 border-blue-300 dark:border-blue-700'
                            : 'opacity-50 bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-0.5 min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[9px] uppercase px-1.5 py-0.5 bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 rounded font-bold">
                                {pharm.drugClass}
                              </span>
                              <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-amber-300/70 dark:border-amber-800">
                                Ref: {pharmRef}
                              </span>
                            </div>
                            {isEditingModField('genericName') ? (
                              <input
                                type="text"
                                autoFocus
                                value={editingModern!.value}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) =>
                                  setEditingModern((p) => (p ? { ...p, value: e.target.value } : null))
                                }
                                onBlur={commitModernEdit}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') commitModernEdit();
                                  if (e.key === 'Escape') setEditingModern(null);
                                }}
                                className="mt-0.5 w-full px-2 py-1 rounded-lg bg-white border border-blue-600 text-xs font-bold text-[#102A22] focus:outline-none"
                              />
                            ) : (
                              <strong
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingModern({
                                    idx,
                                    origName: pharm.genericName,
                                    field: 'genericName',
                                    value: pharm.genericName,
                                  });
                                }}
                                title="Click to edit medicine name"
                                className="text-slate-900 dark:text-white text-xs block pt-0.5 hover:underline decoration-dashed cursor-text"
                              >
                                {pharm.genericName}
                              </strong>
                            )}
                          </div>
                          <span
                            className={`w-4 h-4 rounded-md flex items-center justify-center text-[10px] font-bold shrink-0 ${
                              isChecked
                                ? 'bg-blue-600 text-white'
                                : 'border border-slate-400 text-transparent'
                            }`}
                          >
                            ✓
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          <strong>Regimen:</strong>{' '}
                          {isEditingModField('standardRegimen') ? (
                            <input
                              type="text"
                              autoFocus
                              value={editingModern!.value}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                setEditingModern((p) => (p ? { ...p, value: e.target.value } : null))
                              }
                              onBlur={commitModernEdit}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitModernEdit();
                                if (e.key === 'Escape') setEditingModern(null);
                              }}
                              className="px-1.5 py-0.5 rounded bg-white border border-blue-600 text-[11px] text-[#102A22] w-48 focus:outline-none"
                            />
                          ) : (
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingModern({
                                  idx,
                                  origName: pharm.genericName,
                                  field: 'standardRegimen',
                                  value: pharm.standardRegimen,
                                });
                              }}
                              title="Click to edit dose / timing"
                              className="hover:underline decoration-dashed cursor-text"
                            >
                              {pharm.standardRegimen}
                            </span>
                          )}
                        </p>
                        <p className="text-[10px] text-rose-600 dark:text-rose-400">
                          <strong>Caution:</strong> {pharm.cautionOrMonitoring}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 text-[10px] text-slate-500 flex-wrap">
                <span className="font-bold">Textbook Citations:</span>
                {medicsResult.modernMedicineAnalysis.textbookReferences.map((ref, idx) => (
                  <span
                    key={idx}
                    className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[9.5px]"
                  >
                    {ref}
                  </span>
                ))}
              </div>
                </>
              )}
            </div>

            {/* 3. DIFFERENTIAL DIAGNOSIS & CLINICAL INQUIRY (Collapsible, hidden in Allopathy-only mode) */}
            {showAyurvedaSection && medicsResult.differentialDiagnosis && (
              <div className="rounded-3xl border border-[#E4D9BE] bg-[#FDFBF6] transition-all shadow-xs min-w-0 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowSection3DDx((v) => !v)}
                  className="w-full p-4 sm:p-5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#FAF6EE]"
                >
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold text-[#9E7420] uppercase tracking-widest block">
                      3. Differential Diagnosis &amp; Clinical Inquiry (Vyavacchedaka Nidana)
                    </span>
                    <h4 className="text-sm font-bold text-[#0D3B2E] mt-0.5 break-words">
                      Competing Conditions, Hallmark Differentiation &amp; Prashna Pariksha
                    </h4>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="hidden sm:inline-block px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#FDF4DF] border border-[#C49A3B]/40 text-[#9E7420]">
                      Doctor Decision Support
                    </span>
                    {showSection3DDx ? (
                      <ChevronUp className="w-4 h-4 text-[#0D3B2E]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#0D3B2E]" />
                    )}
                  </div>
                </button>
                {showSection3DDx && (
                  <div className="px-4 sm:px-5 pb-5 pt-2 border-t border-[#E4D9BE] space-y-4">

                {medicsResult.differentialDiagnosis.confirmationProtocol && (
                  <div className="p-4 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-300 dark:border-emerald-800/60 space-y-3 text-xs">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <span className="text-[10px] font-extrabold text-emerald-800 dark:text-emerald-300 uppercase tracking-wider">
                        ✓ Confirmed Primary Diagnosis Protocol:{' '}
                        {medicsResult.differentialDiagnosis.confirmationProtocol.targetDisease}
                      </span>
                      <span className="text-[9.5px] font-bold px-2 py-0.5 rounded bg-emerald-600 text-white">
                        Definitive Confirmation &amp; Rule-Out
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/60 space-y-1">
                        <span className="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-400 uppercase block">
                          Ayurvedic Confirmation (Pratyatma Lakshana &amp; Upashaya)
                        </span>
                        <p className="text-[11px] text-slate-800 dark:text-slate-200 font-semibold">
                          {
                            medicsResult.differentialDiagnosis.confirmationProtocol
                              .ayurvedicConfirmation.pratyatmaLakshana
                          }
                        </p>
                        <p className="text-[10.5px] text-slate-600 dark:text-slate-300">
                          <strong>Therapeutic Trial (Upashaya):</strong>{' '}
                          {
                            medicsResult.differentialDiagnosis.confirmationProtocol
                              .ayurvedicConfirmation.therapeuticTrialConfirmation
                          }
                        </p>
                      </div>

                      <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800/60 space-y-1">
                        <span className="text-[10px] font-extrabold text-blue-700 dark:text-blue-400 uppercase block">
                          Modern Gold-Standard Confirmation
                        </span>
                        <p className="text-[11px] text-slate-800 dark:text-slate-200 font-semibold">
                          {
                            medicsResult.differentialDiagnosis.confirmationProtocol
                              .modernConfirmation.goldStandardCriteria
                          }
                        </p>
                        <ul className="text-[10px] text-slate-600 dark:text-slate-300 list-disc pl-4 space-y-0.5">
                          {medicsResult.differentialDiagnosis.confirmationProtocol.modernConfirmation.confirmatoryBiomarkers
                            .slice(0, 3)
                            .map((b, i) => (
                              <li key={i}>{b}</li>
                            ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                )}

                {medicsResult.differentialDiagnosis.competingConditions?.length > 0 && (
                  <div className="space-y-2 min-w-0">
                    <span className="text-[10px] font-bold text-[#355248] uppercase tracking-wider block">
                      Differentiating Hallmark Features &amp; Why Competing Conditions Are Ruled Out:
                    </span>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                      {medicsResult.differentialDiagnosis.competingConditions.map((diff, idx) => (
                        <div
                          key={idx}
                          className="p-3.5 rounded-2xl border border-[#E4D9BE] bg-[#FAF6EE] transition-all space-y-1.5 min-w-0"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h5 className="font-bold text-xs text-[#0D3B2E] break-words">
                              {diff.condition}
                            </h5>
                            <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold">
                              {diff.category}
                            </span>
                          </div>
                          {diff.correlatedSymptoms && (
                            <p className="text-[10.5px] text-amber-700 dark:text-amber-300">
                              <strong>Overlapping / Correlated Symptoms:</strong>{' '}
                              {diff.correlatedSymptoms}
                            </p>
                          )}
                          {diff.whyNotThisCondition && (
                            <p className="text-[10.5px] text-rose-700 dark:text-rose-300 font-medium">
                              <strong>Why Not This Condition:</strong> {diff.whyNotThisCondition}
                            </p>
                          )}
                          <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed font-medium">
                            <strong>Distinguishing Feature:</strong> {diff.pratyatmaLakshana}
                          </p>
                          <div className="pt-1 border-t border-slate-200 dark:border-slate-700 text-[10.5px] space-y-0.5 text-slate-600 dark:text-slate-400">
                            <p className="text-emerald-600 dark:text-emerald-400">
                              <strong>Rule In:</strong> {diff.ruleInPoints}
                            </p>
                            <p className="text-rose-600 dark:text-rose-400">
                              <strong>Rule Out:</strong> {diff.ruleOutPoints}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Prakriti, Agni & Kostha Pariksha Modal */}
      <PrakritiAssessmentModal
        isOpen={isPrakritiModalOpen}
        onClose={() => setIsPrakritiModalOpen(false)}
        onSave={handleSavePrakritiAssessment}
        existingPrakriti={patientPrakriti}
        existingAgni={patientAgni}
        existingKostha={patientKostha}
        isDark={isDark}
      />

      {/* Differential Diagnosis (Vyavacchedaka Nidana) Modal */}
      <DifferentialDiagnosisModal
        isOpen={isDDxModalOpen}
        onClose={() => setIsDDxModalOpen(false)}
        result={medicsResult}
        activeDiseaseName={diseaseInput || medicsResult?.ayurvedicAnalysis.vyadhiVinischaya || ''}
        prashnaAnswers={prashnaAnswers}
        onUpdatePrashnaAnswer={(idx, val) =>
          setPrashnaAnswers((prev) => ({ ...prev, [idx]: val }))
        }
        onSubmitPrashnaAnswers={() => {
          const modalItems: DiagnosticQAHistoryItem[] = [];
          const qs = medicsResult?.differentialDiagnosis?.suggestedClinicalQuestions || [];
          qs.forEach((q, idx) => {
            const ans = (prashnaAnswers[idx] || '').trim();
            if (ans) modalItems.push({ question: q, answer: ans, pathy: pathyMode });
          });
          const merged = [...interviewHistory, ...modalItems];
          if (modalItems.length > 0) setInterviewHistory(merged);
          setIsDDxModalOpen(false);
          void finalizeDiagnosisToPage(merged);
        }}
        isRefreshingPrashna={isRefreshingPrashna}
        isDark={isDark}
      />

      {/* Investigation Normal Value & Clinical Interpretation Modal (i) */}
      {activeInvestigationInfo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/65 backdrop-blur-xs"
          onClick={() => setActiveInvestigationInfo(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl rounded-3xl border border-[#E4D9BE] bg-[#FDFBF6] text-[#102A22] shadow-2xl overflow-hidden transition-all"
          >
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-blue-50/70 dark:bg-blue-950/40">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black text-sm shrink-0">
                  i
                </div>
                <div>
                  <span className="text-[9.5px] font-extrabold uppercase tracking-wider text-blue-600 dark:text-blue-400 block">
                    Diagnostic Investigation • Normal Value &amp; Interpretation Guide
                  </span>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {activeInvestigationInfo.testName}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveInvestigationInfo(null)}
                className="p-1.5 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs max-h-[80vh] overflow-y-auto">
              <div className="p-3.5 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/30 border-2 border-emerald-300 dark:border-emerald-700/70 space-y-1">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 block">
                  ✓ Standard Normal Reference Value
                </span>
                <p className="text-xs sm:text-sm font-black text-slate-900 dark:text-white font-mono">
                  {activeInvestigationInfo.normalRange}
                </p>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700 dark:text-blue-300 block">
                  Clinical Diagnostic Purpose
                </span>
                <p className="text-[11.5px] text-slate-700 dark:text-slate-300 leading-relaxed">
                  {activeInvestigationInfo.clinicalPurpose}
                </p>
              </div>

              <div className="space-y-2">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                  What Different Values Indicate (Clinical &amp; Ayurvedic Interpretation):
                </span>
                <div className="space-y-2">
                  {activeInvestigationInfo.interpretations.map((interp, i) => (
                    <div
                      key={i}
                      className={`p-3 rounded-2xl border space-y-1 ${
                        interp.severity === 'normal'
                          ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/60'
                          : interp.severity === 'borderline'
                            ? 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/60'
                            : 'bg-rose-50/60 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] font-extrabold text-slate-900 dark:text-white font-mono">
                          • {interp.valueRange}
                        </span>
                        <span
                          className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${
                            interp.severity === 'normal'
                              ? 'bg-emerald-600 text-white'
                              : interp.severity === 'borderline'
                                ? 'bg-amber-500 text-white'
                                : 'bg-rose-600 text-white'
                          }`}
                        >
                          {interp.severity}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-snug">
                        {interp.indication}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800 flex justify-end bg-slate-50/70 dark:bg-slate-800/50">
              <button
                type="button"
                onClick={() => setActiveInvestigationInfo(null)}
                className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs cursor-pointer"
              >
                Close Reference Info
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
