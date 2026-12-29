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
} from 'lucide-react';
import {
  AYURVEEZ_MEDICATIONS_STORE_URL,
  buildPatientMedicationWhatsAppUrl,
  formatConsultationModeLabel,
  type ConsultationMode,
} from '../lib/types';
import {
  queryMedicalAssistant,
  getInstantClinicalAnalysis,
  getInvestigationReferenceDetails,
  searchShlokasWithAI,
  runAdaptiveDiagnosticInterview,
  type AIShlokaSearchResult,
  type DiagnosticCandidate,
  type DiagnosticQAHistoryItem,
  type DiagnosticQuestionItem,
  type InvestigationReferenceGuide,
  type MedicalAnalysisResult,
  type PathyMode,
} from '../services/geminiMedical';
import { CLINICAL_DISEASE_PRESETS } from '../data/clinicalDiseasePresets';
import { PrakritiAssessmentModal, type PrakritiAssessmentResult } from './PrakritiAssessmentModal';
import { PrescriptionPadView, type PrescriptionDoctorInfo } from './PrescriptionPadView';
import { DifferentialDiagnosisModal } from './DifferentialDiagnosisModal';
import type { SavedPrescriptionRecord } from '../utils/prescriptionArchive';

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
  patientEmailNote?: string;
  patientPhoneForWhatsApp?: string;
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
  patientEmailNote,
  patientPhoneForWhatsApp,
}) => {
  const isCheckupMode = Boolean(initialPatient || initialSnapshot);

  const savedMedicsDraft = useMemo(
    () => {
      if (isCheckupMode) {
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
  const [interviewRound, setInterviewRound] = useState<number>(1);
  const [interviewQuestions, setInterviewQuestions] = useState<DiagnosticQuestionItem[]>([]);
  const [interviewHistory, setInterviewHistory] = useState<DiagnosticQAHistoryItem[]>([]);
  const [workingHypothesis, setWorkingHypothesis] = useState<string>('');
  const [confidencePercent, setConfidencePercent] = useState<number>(0);
  const [primaryCandidate, setPrimaryCandidate] = useState<DiagnosticCandidate | null>(null);
  const [readyForDiagnosis, setReadyForDiagnosis] = useState<boolean>(false);
  const [interviewLiveAI, setInterviewLiveAI] = useState<boolean>(true);
  const [interviewError, setInterviewError] = useState<string | null>(null);
  const [isLoadingNextRound, setIsLoadingNextRound] = useState<boolean>(false);
  const [selectedOptionsMap, setSelectedOptionsMap] = useState<Record<string, string[]>>({});
  const [customAnswerMap, setCustomAnswerMap] = useState<Record<string, string>>({});
  const [showAnsweredHistory, setShowAnsweredHistory] = useState<boolean>(false);
  const [askedQuestionTrail, setAskedQuestionTrail] = useState<DiagnosticQuestionItem[]>([]);
  const [questionStepIndex, setQuestionStepIndex] = useState<number>(0);
  const [estimatedTotalSteps, setEstimatedTotalSteps] = useState<number>(6);
  const [interviewExhausted, setInterviewExhausted] = useState<boolean>(false);
  const [revealKashyapaForAdult, setRevealKashyapaForAdult] = useState<boolean>(false);
  const [isDDxModalOpen, setIsDDxModalOpen] = useState(false);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    if (!presetId) return;
    const p = CLINICAL_DISEASE_PRESETS.find((d) => d.id === presetId);
    if (p) {
      setDiseaseInput(p.name);
      setAiShlokaQuery(p.name);
      setSymptomsInput('');
      setDurationInput('');
      setNotesInput('');
      setPatientAge('');
      setPrashnaAnswers({});
      setAdditionalPrashnaNote('');
      setPrashnaRefreshedBanner(null);
      setActiveShlokaIndex(0);
      setActiveDiseaseShlokaIndex(0);
      setShowPrescriptionPad(false);

      const instantRes = getInstantClinicalAnalysis({
        diseaseName: p.name,
        symptoms: p.symptoms,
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
    setPatientPrakriti(result.prakriti);
    setPatientAgni(result.agni);
    setPatientKostha(result.kostha);
    showNotice('success', `Updated constitution: ${result.prakriti} · ${result.agni} · ${result.kostha}.`);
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
    setSelectedOptionsMap((prev) => {
      const cur = prev[qId] || [];
      const exists = cur.includes(opt);
      return {
        ...prev,
        [qId]: exists ? cur.filter((x) => x !== opt) : [...cur, opt],
      };
    });
  };

  const startOrRefreshInterview = async (
    targetPathy: PathyMode,
    targetRound: number,
    historyToSend: DiagnosticQAHistoryItem[],
    resetTrail = false
  ) => {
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
      pathyMode: targetPathy,
      qaHistory: historyToSend,
      round: targetRound,
      oneByOne: true,
    });

    const freshQuestion = resp.nextQuestions[0] || null;
    const isExhausted = Boolean(resp.exhausted) || !freshQuestion;

    setInterviewRound(resp.round);
    setWorkingHypothesis(resp.workingHypothesis);
    setConfidencePercent(resp.confidencePercent);
    setPrimaryCandidate(resp.primaryDiagnosisCandidate);
    setReadyForDiagnosis(resp.readyForDiagnosis || isExhausted);
    setInterviewLiveAI(resp.isLiveAI);
    setInterviewError(resp.errorMessage || null);
    setInterviewExhausted(isExhausted);
    setEstimatedTotalSteps((prev) =>
      Math.max(
        resetTrail ? 1 : prev,
        resp.totalEstimatedQuestions || 6,
        historyToSend.length + (freshQuestion ? 1 : 0)
      )
    );

    if (resetTrail) {
      const nextTrail = freshQuestion ? [freshQuestion] : [];
      setAskedQuestionTrail(nextTrail);
      setInterviewQuestions(nextTrail);
      setQuestionStepIndex(0);
      setSelectedOptionsMap({});
      setCustomAnswerMap({});
    } else if (freshQuestion) {
      setAskedQuestionTrail((prev) => {
        const exists = prev.some(
          (q) => q.question.trim().toLowerCase() === freshQuestion.question.trim().toLowerCase()
        );
        if (exists) {
          setInterviewExhausted(true);
          return prev;
        }
        const updated = [...prev, freshQuestion];
        setQuestionStepIndex(updated.length - 1);
        setInterviewQuestions([freshQuestion]);
        return updated;
      });
    } else {
      setInterviewQuestions([]);
    }
  };

  const handleExecuteMedicsSearch = async () => {
    if (!diseaseInput.trim() && !symptomsInput.trim()) {
      showNotice('error', 'Enter symptoms or a suspected disease name before analyzing.');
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
      await startOrRefreshInterview(nextPathy, 1, [], true);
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
    const activeQ = askedQuestionTrail[questionStepIndex];
    if (!activeQ) return;
    const currentAns = buildAnswerForQuestion(activeQ, questionStepIndex + 1);
    if (!currentAns) {
      showNotice(
        'error',
        'Please choose an option or enter the patient’s reply before moving to the next question.'
      );
      return;
    }

    // If reviewing an earlier question and a next question is already loaded in the trail, step forward immediately
    if (questionStepIndex < askedQuestionTrail.length - 1) {
      const nextIdx = questionStepIndex + 1;
      const merged = buildFullHistoryFromTrail(askedQuestionTrail);
      setInterviewHistory(merged);
      setQuestionStepIndex(nextIdx);
      setInterviewQuestions([askedQuestionTrail[nextIdx]]);
      return;
    }

    const mergedHistory = buildFullHistoryFromTrail(askedQuestionTrail);
    setInterviewHistory(mergedHistory);
    setIsLoadingNextRound(true);
    setNotice(null);

    try {
      await startOrRefreshInterview(pathyMode, mergedHistory.length + 1, mergedHistory, false);
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'Unable to fetch the next question.';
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

    const combinedNotes = [
      notesInput.trim(),
      qaHistoryToUse.length > 0
        ? `Diagnostic Interview (${pathyMode.toUpperCase()}): ${qaHistoryToUse
            .map((a) => `[${a.pathy || pathyMode}] ${a.question} -> ${a.answer}`)
            .join(' | ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const candidateHint =
      diseaseInput.trim() ||
      (primaryCandidate?.name && primaryCandidate?.typeOrSubtype
        ? `${primaryCandidate.name} — ${primaryCandidate.typeOrSubtype}`
        : primaryCandidate?.name || '');

    try {
      const res = await queryMedicalAssistant({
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
        qaHistory: qaHistoryToUse,
        prashnaAnswers: qaHistoryToUse.map((x) => ({ question: x.question, answer: x.answer })),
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
      if (!diseaseInput.trim() && res.ayurvedicAnalysis.vyadhiVinischaya) {
        setDiseaseInput(res.ayurvedicAnalysis.vyadhiVinischaya);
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
        qaHistoryToUse.length > 0
          ? `Confirmed diagnosis from ${qaHistoryToUse.length} interview answer(s) (${
              pathyMode === 'both' ? 'Ayurveda + Allopathy' : pathyMode
            }): ${confirmedTitle}`
          : `Diagnosis generated directly from presenting complaints: ${confirmedTitle}`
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
    onSavePrescriptionToArchive({
      patientName,
      patientAddress,
      patientContact,
      patientAge,
      patientGender,
      patientPrakriti,
      patientAgni,
      patientKostha,
      diseaseInput,
      diagnosisTitle: medicsResult.ayurvedicAnalysis.vyadhiVinischaya || diseaseInput,
      selectedAcharya,
      confirmedMedicines,
      confirmedShodhana,
      confirmedInvestigations,
      confirmedModernMedicines,
      result: medicsResult,
    });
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
            ? () => onApprovePrescription(actionPayload)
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
  const effectiveDiagnosisTitle =
    diseaseInput.trim() || medicsResult?.ayurvedicAnalysis.vyadhiVinischaya || '';
  const patientWhatsAppUrl = buildPatientMedicationWhatsAppUrl({
    patientPhone: patientPhoneForWhatsApp || patientContact,
    patientName,
    doctorName: doctorInfo?.name,
    clinicName: doctorInfo?.clinicName,
    diagnosis: effectiveDiagnosisTitle,
    medicines: tickedWhatsAppMedicines,
    followUpDuration: followUpDurationLabel,
    note: patientEmailNote,
  });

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
            </div>
          )}

          {/* Patient Identity & Contact Row */}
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

          {/* Form Details Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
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

          {/* Disease Name & Symptoms */}
          <div className="space-y-3 text-xs">
            <div className="min-w-0">
              <label className="text-[11px] font-semibold text-[#355248] uppercase tracking-wider block mb-1">
                Disease / Vyadhi Name or Suspected Diagnosis
              </label>
              <input
                type="text"
                value={diseaseInput}
                onChange={(e) => setDiseaseInput(e.target.value)}
                placeholder="e.g. Amavata / Rheumatoid Arthritis, Sandhivata, Amlapitta, Gridhrasi"
                className="w-full min-w-0 px-3 py-2.5 rounded-xl bg-white border border-[#E4D9BE] text-xs sm:text-sm text-[#102A22] font-semibold placeholder-[#4A645B]/60 focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
              />
            </div>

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

            {/* Diagnostic Pathy Mode Selector */}
            <div className="p-3.5 rounded-xl bg-[#FAF6EE] border border-[#E4D9BE] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <label className="text-[11px] font-bold text-[#0D3B2E] uppercase tracking-wider">
                  AI Diagnostic Questioning Pathy
                </label>
                <span className="text-[10.5px] text-[#4A645B]">
                  Determines exact disease type/subtype &amp; reasoning
                </span>
              </div>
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

          {/* Submit Button */}
          <button
            type="button"
            onClick={() => void handleExecuteMedicsSearch()}
            disabled={isSearchingMedics}
            className="w-full py-3 px-4 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer disabled:opacity-60"
          >
            {isSearchingMedics ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin text-[#D8B45F]" />
                <span>AI Doctor Preparing Adaptive Questions...</span>
              </>
            ) : (
              <>
                <Search className="w-4 h-4 text-[#D8B45F]" />
                <span>Diagnosis &amp; Treatments</span>
              </>
            )}
          </button>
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
          const progressPct = interviewExhausted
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
                <span className="px-2.5 py-1 rounded-md bg-[#0D3B2E] text-[#FAF6EE] text-[10px] font-bold uppercase tracking-wider tabular-nums">
                  {interviewExhausted
                    ? `Completed (${answeredCount} Answered)`
                    : `Question ${questionStepIndex + 1} of ${totalDisplaySteps}`}
                </span>
                <span
                  className={`px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                    interviewLiveAI
                      ? 'bg-[#E3EFEA] border-[#1B6650]/40 text-[#0D3B2E]'
                      : 'bg-amber-50 border-amber-300 text-amber-800'
                  }`}
                >
                  {interviewLiveAI ? 'Live AI Doctor' : 'Offline Clinical Mode'}
                </span>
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
                    Answer one question at a time and click <strong>Next Question →</strong>. Switching
                    Ayurveda / Allopathy / Both immediately reloads tailored questions for that pathy.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 bg-[#FAF6EE] p-1 rounded-xl border border-[#E4D9BE] self-start shrink-0">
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

                <p className="text-[11.5px] text-[#FAF6EE]/90 leading-relaxed">
                  <strong className="text-[#D8B45F]">Leading Type / Subtype:</strong>{' '}
                  {primaryCandidate?.typeOrSubtype || workingHypothesis}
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

            {/* Single Active Question Card OR Interview Complete State */}
            {isLoadingNextRound ? (
              <div className="p-8 rounded-xl bg-white border border-[#E4D9BE] flex flex-col items-center justify-center gap-2 text-center">
                <RefreshCw className="w-6 h-6 animate-spin text-[#1B6650]" />
                <p className="text-xs font-semibold text-[#0D3B2E]">
                  Analyzing answer &amp; preparing the next unique follow-up question...
                </p>
              </div>
            ) : interviewExhausted || !activeQuestion ? (
              <div className="p-6 rounded-xl bg-[#E3EFEA]/70 border-2 border-[#1B6650]/40 text-center space-y-2.5">
                <CheckCircle2 className="w-8 h-8 text-[#0D3B2E] mx-auto" />
                <h5 className="font-display text-lg font-semibold text-[#0D3B2E]">
                  All Diagnostic Questions Completed
                </h5>
                <p className="text-xs text-[#355248] max-w-md mx-auto leading-relaxed">
                  You have answered <strong>{answeredCount}</strong> targeted question(s) for{' '}
                  <strong>{pathyMode === 'both' ? 'Ayurveda + Allopathy' : pathyMode}</strong>.
                  Confirm now to open the full diagnosis, subtype reasoning, shlokas, and treatment plan.
                </p>
              </div>
            ) : (
              <div
                className={`p-4 sm:p-5 rounded-xl border-2 space-y-3 transition-colors ${
                  isActiveAnswered
                    ? 'bg-[#E3EFEA]/55 border-[#1B6650]/50'
                    : 'bg-white border-[#C49A3B]/45'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="inline-flex items-center justify-center px-2 h-6 rounded-md bg-[#0D3B2E] text-[#FAF6EE] text-[10.5px] font-bold shrink-0">
                      Q{questionStepIndex + 1}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[9.5px] font-bold uppercase tracking-wider ${pathyBadgeClass}`}
                    >
                      {activeQuestion.pathy === 'allopathy'
                        ? 'Allopathy / Modern'
                        : activeQuestion.pathy === 'ayurveda'
                          ? 'Ayurveda'
                          : 'Integrated'}
                    </span>
                    {isActiveAnswered && (
                      <span className="text-[10px] font-bold text-[#1B6650] inline-flex items-center gap-0.5">
                        <Check className="w-3 h-3" /> Answered
                      </span>
                    )}
                  </div>
                  <p className="font-semibold text-[#102A22] text-sm sm:text-base leading-snug break-words">
                    {activeQuestion.question}
                  </p>
                  {activeQuestion.purpose && (
                    <p className="text-[11px] text-[#4A645B] italic">
                      Differentiates: {activeQuestion.purpose}
                    </p>
                  )}
                </div>

                {/* Unique Question-Specific Options */}
                <div className="space-y-1.5">
                  <span className="text-[10px] font-bold text-[#4A645B] uppercase tracking-wider block">
                    Select matching option(s):
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {activeQuestion.options.map((opt) => {
                      const active = activeSelectedList.includes(opt);
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => toggleOptionForQuestion(activeQuestion.id, opt)}
                          className={`px-3 py-2.5 rounded-xl border text-left text-xs font-medium cursor-pointer transition-colors ${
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
                </div>

                {/* Custom free-text reply */}
                <input
                  type="text"
                  value={activeCustomText}
                  onChange={(e) =>
                    setCustomAnswerMap((prev) => ({
                      ...prev,
                      [activeQuestion.id]: e.target.value,
                    }))
                  }
                  placeholder="Or type patient's exact reply / additional detail..."
                  className="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-[#E4D9BE] text-xs text-[#102A22] focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
                />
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
                {!interviewExhausted && activeQuestion && (
                  <button
                    type="button"
                    onClick={() => void handleNextQuestion()}
                    disabled={isLoadingNextRound || isRefreshingPrashna}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#C49A3B] hover:bg-[#D8B45F] text-[#09261E] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <span>Next Question</span>
                    <ChevronRight className="w-4 h-4" />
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
                        {interviewExhausted || readyForDiagnosis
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
            {/* Dedicated Page Navigation Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE]">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceStep('intake');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-[#FAF6EE] border border-[#E4D9BE] text-[#0D3B2E] text-xs font-semibold cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#E3EFEA] hover:bg-[#D5E6DE] border border-[#1B6650]/30 text-[#0D3B2E] text-xs font-semibold cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-[#1B6650]" />
                  <span>
                    {interviewQuestions.length > 0 ? 'Back to Questionnaire' : 'Re-run AI Questions'}
                  </span>
                </button>
              </div>
              <span
                className={`px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                  medicsResult.isLiveAI
                    ? 'bg-[#E3EFEA] border-[#1B6650]/40 text-[#0D3B2E]'
                    : 'bg-[#FAF6EE] border-[#E4D9BE] text-[#4A645B]'
                }`}
              >
                {medicsResult.isLiveAI ? 'AI Confirmed Report' : 'Clinical Database Report'}
              </span>
            </div>

            {/* Subtype & Diagnostic Reasoning Banner */}
            {(medicsResult.diagnosisSubtype || primaryCandidate) && (
              <div className="p-4 sm:p-5 rounded-2xl bg-[#0D3B2E] text-[#FAF6EE] border border-[#0D3B2E] space-y-2.5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-[#D8B45F]">
                    Confirmed Diagnosis, Type / Subtype &amp; Reasoning
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-[#134E3C] border border-[#D8B45F]/40 text-[10px] font-bold text-[#D8B45F] uppercase">
                    Pathy:{' '}
                    {(medicsResult.diagnosisSubtype?.pathyMode || pathyMode) === 'both'
                      ? 'Ayurveda + Allopathy'
                      : medicsResult.diagnosisSubtype?.pathyMode || pathyMode}
                  </span>
                </div>
                <h3 className="font-display text-2xl font-semibold text-[#FAF6EE] break-words">
                  {medicsResult.diagnosisSubtype?.primaryType ||
                    primaryCandidate?.typeOrSubtype ||
                    medicsResult.ayurvedicAnalysis.vyadhiVinischaya}
                </h3>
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
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-[#1B6650]/60 text-xs">
                    {(medicsResult.diagnosisSubtype?.ayurvedicType || primaryCandidate?.ayurvedicType) && (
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
                    {(medicsResult.diagnosisSubtype?.modernType || primaryCandidate?.modernType) && (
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
              <div className="flex items-start gap-2.5 min-w-0">
                <ShieldCheck className="w-4 h-4 text-[#9E7420] shrink-0 mt-0.5" />
                <span className="leading-relaxed break-words">
                  <strong className="text-[#0D3B2E]">
                    {doctorInfo?.name || 'Dr. Ravi Shankar (BAMS)'} Clinical Suggestion:
                  </strong>{' '}
                  Review the therapy below, tick desired medicines &amp; investigations, choose classical Acharya reference, and open the official clinic prescription pad.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {onSavePrescriptionToArchive && (
                  <button
                    type="button"
                    onClick={handleSaveCurrentToArchive}
                    className="px-3 py-2 rounded-xl border border-[#1B6650]/40 bg-white hover:bg-[#E3EFEA] text-[#0D3B2E] text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <BookmarkCheck className="w-3.5 h-3.5" />
                    <span>Archive</span>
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

            {/* Send Ticked Medications & Discounted Store Link on WhatsApp */}
            <div className="p-4 rounded-2xl bg-[#E3EFEA]/70 border border-[#1B6650]/35 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="text-xs font-bold text-[#0D3B2E] flex items-center gap-1.5">
                  <MessageCircle className="w-4 h-4 text-[#1B6650] shrink-0" />
                  <span>Share Prescribed Medications &amp; Discounted Store Link</span>
                </div>
                <p className="text-[11px] text-[#355248] break-words">
                  Sends <strong>{tickedWhatsAppMedicines.length}</strong> ticked medicine(s)
                  {followUpDurationLabel ? ` · Follow-up: ${followUpDurationLabel}` : ''} · Store:{' '}
                  <a
                    href={AYURVEEZ_MEDICATIONS_STORE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#1B6650] underline inline-flex items-center gap-0.5"
                  >
                    <span>ayurveez-healthcare.vercel.app/medications</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </p>
              </div>
              <a
                href={patientWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#1B6650] hover:bg-[#0D3B2E] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Send on WhatsApp</span>
              </a>
            </div>

            {/* Quick Actions Bar Directly Above Classical Ayurvedic Box */}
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

            {/* 1. AYURVEDIC SECTION (ALWAYS FIRST PRIORITY) */}
            <div className="w-full min-w-0 p-4 sm:p-5 rounded-2xl border border-[#1B6650]/35 bg-[#FDFBF6] shadow-sm space-y-4">
              {/* Header with Acharya Reference Dropdown */}
              <div className="flex flex-col md:flex-row md:items-center md:justify-between border-b border-[#E4D9BE] pb-3 gap-3">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <span className="text-[10px] font-bold text-[#1B6650] uppercase tracking-widest block">
                    1. Classical Ayurvedic Diagnosis &amp; Chikitsa (Priority)
                  </span>
                  <h3 className="font-display text-2xl sm:text-3xl font-semibold text-[#0D3B2E] mt-0.5 break-words">
                    {diseaseInput.trim() || medicsResult.ayurvedicAnalysis.vyadhiVinischaya}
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

              {/* Confirmed / Editable Diagnosis & Moved Quick Clinical Disease Preset (70 Diseases A-Z) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#FAF6EE] border border-[#E4D9BE] text-xs">
                <div className="space-y-1.5 min-w-0">
                  <label className="text-[10.5px] font-bold text-[#0D3B2E] uppercase tracking-wider block">
                    Confirmed Diagnosis (Edit or Enter Manually):
                  </label>
                  <input
                    type="text"
                    value={diseaseInput}
                    onChange={(e) => setDiseaseInput(e.target.value)}
                    placeholder={medicsResult.ayurvedicAnalysis.vyadhiVinischaya || 'Enter diagnosed disease...'}
                    className="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-[#E4D9BE] text-xs sm:text-sm font-semibold text-[#102A22] focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
                  />
                </div>
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[10.5px] font-bold text-[#0D3B2E] uppercase tracking-wider flex items-center gap-1.5">
                      <ListFilter className="w-3.5 h-3.5 text-[#9E7420] shrink-0" />
                      <span>Quick Clinical Disease Preset ({CLINICAL_DISEASE_PRESETS.length} Diseases A-Z):</span>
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
                    className="w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-[#E4D9BE] text-xs font-medium text-[#102A22] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#1B6650]/25 focus:border-[#1B6650]"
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
              </div>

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

              {/* Active Acharya Disease Reference & Chikitsa Reference Summary Box */}
              {activeAcharyaProto && (
                <div className="p-3.5 rounded-xl bg-[#FAF6EE] border border-[#E4D9BE] text-xs space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <span className="text-[11px] uppercase font-bold text-[#0D3B2E] tracking-wider">
                      Selected Authority: {activeAcharyaProto.acharyaName}
                    </span>
                    <span
                      className={`self-start sm:self-center px-2.5 py-0.5 rounded-md text-[10px] font-bold ${
                        isDiseaseMentionedByAcharya
                          ? 'bg-[#E3EFEA] text-[#0D3B2E] border border-[#1B6650]/30'
                          : 'bg-rose-50 text-rose-800 border border-rose-200'
                      }`}
                    >
                      {isDiseaseMentionedByAcharya
                        ? '✓ Directly Mentioned in This Samhita'
                        : 'NA — Not Mentioned as Separate Vyadhi by This Acharya'}
                    </span>
                  </div>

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

              {/* Classical Disease Shloka Box (Supports Left/Right Sliding Across All Acharyas) */}
              <div className="p-4 rounded-xl bg-[#FDF4DF]/60 border border-[#C49A3B]/50 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <span className="text-[10.5px] font-bold text-[#9E7420] uppercase tracking-wider flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Classical Samhita Disease Shloka (
                      {isAllAcharyaView
                        ? (diseaseShlokasList[safeDiseaseShlokaIdx]?.acharyaLabel || 'All Acharyas')
                        : activeAuthorityLabel}
                      ):
                    </span>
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

              {/* Chikitsa Sutra & Multiple Treatment Shlokas Carousel */}
              <div className="p-4 rounded-2xl bg-[#E3EFEA]/65 border border-[#1B6650]/35 text-xs space-y-2.5 min-w-0">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <span className="font-bold text-[#0D3B2E] uppercase tracking-wider text-[10.5px] flex items-center gap-1.5 break-words">
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Chikitsa Sutra &amp; Treatment Shlokas ({activeAuthorityLabel}):
                    </span>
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

              {/* Shamana Chikitsa */}
              <div className="space-y-2.5 min-w-0">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#0D3B2E] break-words">
                    Shamana Aushadha — Complete Textbook Formulations ({activeAuthorityLabel})
                  </h4>
                  <span className="text-[10.5px] text-[#4A645B] font-medium">
                    {currentShamana.length > 0
                      ? `${currentShamana.length} ${isAllAcharyaView ? 'Unique Combined Yogas' : 'Textbook Yogas'} • Tick to include in Rx`
                      : 'NA for this Acharya'}
                  </span>
                </div>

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
                              <h5 className="text-xs font-bold text-[#102A22] mt-1 break-words">
                                {med.medicineName}
                              </h5>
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
                              <strong className="text-[#102A22]">Dose:</strong> {med.dosage}
                            </p>
                            <p>
                              <strong className="text-[#102A22]">Anupana:</strong> {med.anupana}
                            </p>
                            <p>
                              <strong className="text-[#102A22]">Timing:</strong> {med.timing}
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
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="text-[10px] font-bold text-[#1B6650] uppercase tracking-wider block">
                      Shodhana Chikitsa (Panchakarma Protocols)
                    </span>
                    <span className="text-[10px] text-[#4A645B] font-medium">Tick to include in Rx</span>
                  </div>

                  <div className="space-y-1.5">
                    {currentShodhana.map((shodh, idx) => {
                      const isChecked = confirmedShodhana[shodh.procedure] !== false;
                      return (
                        <div
                          key={idx}
                          onClick={() =>
                            setConfirmedShodhana({
                              ...confirmedShodhana,
                              [shodh.procedure]: !isChecked,
                            })
                          }
                          className={`p-2.5 rounded-xl border transition-all cursor-pointer min-w-0 ${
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
                            <span
                              className={`w-4 h-4 rounded-md flex items-center justify-center text-[10px] font-bold shrink-0 ${
                                isChecked
                                  ? 'bg-[#0D3B2E] text-white'
                                  : 'border border-[#4A645B]/50 text-transparent'
                              }`}
                            >
                              ✓
                            </span>
                          </div>
                        </div>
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

            {/* 2. MODERN MEDICINE EVIDENCE & INVESTIGATIONS */}
            <div className="p-4 sm:p-5 rounded-3xl border border-[#E4D9BE] bg-[#FDFBF6] transition-all shadow-xs space-y-4 min-w-0">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-[#E4D9BE] pb-3 gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-bold text-[#1B6650] uppercase tracking-widest block">
                    2. Modern Medicine Clinical Correlation &amp; Standard of Care
                  </span>
                  <h4 className="text-sm font-bold text-[#0D3B2E] mt-0.5 break-words">
                    Harrison’s &amp; Robbins Pathological Differential
                  </h4>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#E3EFEA] text-[#0D3B2E] border border-[#1B6650]/25 self-start sm:self-auto shrink-0">
                  Supportive Evidence
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs min-w-0">
                <div className="p-3.5 rounded-2xl bg-[#FAF6EE] border border-[#E4D9BE] space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="text-[10px] font-bold text-[#0D3B2E] uppercase tracking-wider block">
                      Essential Diagnostic Investigations:
                    </span>
                    <span className="text-[10px] text-[#4A645B] font-medium">Tick to include in Rx</span>
                  </div>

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

              <div className="space-y-1.5 text-xs min-w-0">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                  <span className="text-[10px] font-bold text-[#0D3B2E] uppercase tracking-wider break-words">
                    Modern Pharmacotherapy — All Medicines with Textbook References (Harrison’s / KD Tripathi / Katzung):
                  </span>
                  <span className="text-[10px] text-[#4A645B] font-medium shrink-0">
                    {medicsResult.modernMedicineAnalysis.pharmacotherapyStandard.length} Evidence-Based Regimens • Tick to include in Rx
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {medicsResult.modernMedicineAnalysis.pharmacotherapyStandard.map((pharm, idx) => {
                    const pharmRef =
                      pharm.reference ||
                      medicsResult.modernMedicineAnalysis.textbookReferences?.[
                        idx % (medicsResult.modernMedicineAnalysis.textbookReferences.length || 1)
                      ] ||
                      "Harrison's Principles of Internal Medicine 21st Ed / KD Tripathi 8th Ed";
                    const isChecked = confirmedModernMedicines[pharm.genericName] !== false;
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
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[9px] uppercase px-1.5 py-0.5 bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 rounded font-bold">
                                {pharm.drugClass}
                              </span>
                              <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-amber-300/70 dark:border-amber-800">
                                Ref: {pharmRef}
                              </span>
                            </div>
                            <strong className="text-slate-900 dark:text-white text-xs block pt-0.5">
                              {pharm.genericName}
                            </strong>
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
                          <strong>Regimen:</strong> {pharm.standardRegimen}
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
            </div>

            {/* 3. DIFFERENTIAL DIAGNOSIS & CLINICAL INQUIRY */}
            {medicsResult.differentialDiagnosis && (
              <div className="p-4 sm:p-5 rounded-3xl border border-[#E4D9BE] bg-[#FDFBF6] transition-all shadow-xs space-y-4 min-w-0">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-[#E4D9BE] pb-3 gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold text-[#9E7420] uppercase tracking-widest block">
                      3. Differential Diagnosis &amp; Clinical Inquiry (Vyavacchedaka Nidana)
                    </span>
                    <h4 className="text-sm font-bold text-[#0D3B2E] mt-0.5 break-words">
                      Competing Conditions, Hallmark Differentiation &amp; Prashna Pariksha
                    </h4>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#FDF4DF] border border-[#C49A3B]/40 text-[#9E7420] self-start sm:self-auto shrink-0">
                    Doctor Clinical Decision Support
                  </span>
                </div>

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

      {/* Prakriti, Agni & Kostha Pariksha Modal */}
      <PrakritiAssessmentModal
        isOpen={isPrakritiModalOpen}
        onClose={() => setIsPrakritiModalOpen(false)}
        onSave={handleSavePrakritiAssessment}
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
