import { CLINICAL_DISEASE_PRESETS } from '../data/clinicalDiseasePresets';
import { getAcharyaProtocols, type AcharyaClinicalProtocol } from '../data/acharyaProtocols';
import { getModernPharmacologyForDisease } from '../data/modernPharmacotherapyData';
import { auth } from '../lib/firebase';
import {
  loadDiagnosticFlow,
  pickNextCachedQuestion,
  saveDiagnosticFlowUpdate,
} from '../lib/diagnosticFlowCache';
import {
  lookupSymptomDiagnosisMemory,
  saveSymptomDiagnosisMemory,
} from '../lib/symptomMemory';
import { findSeedSymptomDiagnosis } from '../data/trainedDiagnosticDb';

const getAuthHeaders = async (forceRefresh = false): Promise<Record<string, string>> => {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const user = auth.currentUser;
    if (user) {
      let token = '';
      if (forceRefresh) {
        token = await user.getIdToken(true);
      } else {
        const res = await user.getIdTokenResult();
        token =
          res.claims?.email_verified === true
            ? res.token
            : await user.getIdToken(true);
      }
      if (token) {
        headers.Authorization = `Bearer ${token}`;
        headers['X-Firebase-Id-Token'] = token;
      }
    }
  } catch {
    // Allow fallback handling below if token retrieval fails
  }
  return headers;
};

async function fetchGeminiWithAuthRetry(url: string, payload: unknown): Promise<Response> {
  const body = JSON.stringify(payload);
  let headers = await getAuthHeaders(false);
  let res = await fetch(url, { method: 'POST', headers, body });
  if (res.status === 401 && auth.currentUser) {
    headers = await getAuthHeaders(true);
    res = await fetch(url, { method: 'POST', headers, body });
  }
  return res;
}

export type PathyMode = 'ayurveda' | 'allopathy' | 'both';

export interface DiagnosticQuestionItem {
  id: string;
  question: string;
  pathy: 'ayurveda' | 'allopathy' | 'both';
  purpose: string;
  options: string[];
}

export interface DiagnosticQAHistoryItem {
  round?: number;
  question: string;
  answer: string;
  pathy?: 'ayurveda' | 'allopathy' | 'both';
  purpose?: string;
}

export interface DiagnosticCandidate {
  name: string;
  typeOrSubtype: string;
  acuity?: 'Acute' | 'Subacute' | 'Chronic' | 'Undetermined';
  ayurvedicType?: string;
  modernType?: string;
  reasoning: string;
}

export type DiagnosticLanguage = 'en' | 'hi';

export interface DiagnosticInterviewRequest {
  patientAge?: number | string;
  patientGender?: string;
  prakriti?: string;
  agni?: string;
  kostha?: string;
  symptoms?: string;
  diseaseHint?: string;
  duration?: string;
  notes?: string;
  pathyMode: PathyMode;
  language?: DiagnosticLanguage;
  qaHistory: DiagnosticQAHistoryItem[];
  round: number;
  oneByOne?: boolean;
  forceFreshAI?: boolean;
}

export interface DiagnosticInterviewResponse {
  round: number;
  pathyMode: PathyMode;
  workingHypothesis: string;
  confidencePercent: number;
  readyForDiagnosis: boolean;
  exhausted?: boolean;
  totalEstimatedQuestions?: number;
  primaryDiagnosisCandidate: DiagnosticCandidate;
  nextQuestions: DiagnosticQuestionItem[];
  isLiveAI: boolean;
  source?: 'live_ai' | 'cached_flow' | 'offline';
  errorMessage?: string;
}

export interface MedicalCaseQuery {
  patientAge?: number | string;
  patientGender?: 'Male' | 'Female' | 'Other' | string;
  prakriti?: string;
  agni?: string;
  kostha?: string;
  symptoms?: string;
  diseaseName?: string;
  duration?: string;
  notes?: string;
  prashnaAnswers?: { question: string; answer: string }[];
  pathyMode?: PathyMode;
  qaHistory?: DiagnosticQAHistoryItem[];
}

export interface InvestigationReferenceGuide {
  testName: string;
  clinicalPurpose: string;
  normalRange: string;
  interpretations: {
    valueRange: string;
    indication: string;
    severity: 'normal' | 'borderline' | 'high' | 'low';
  }[];
}

export const getInvestigationReferenceDetails = (
  rawTestName: string,
  existingPurpose?: string
): InvestigationReferenceGuide => {
  const t = rawTestName.toLowerCase();

  if (t.includes('anti-ccp') || t.includes('rheumatoid factor') || t.includes('rf')) {
    return {
      testName: rawTestName,
      clinicalPurpose:
        existingPurpose ||
        'Confirms autoimmune seropositive Rheumatoid Arthritis (Amavata) and predicts erosive synovial joint progression.',
      normalRange: 'Anti-CCP: < 20 U/mL (Negative) • Rheumatoid Factor (RF): < 14 IU/mL (Negative)',
      interpretations: [
        {
          valueRange: 'Anti-CCP < 20 U/mL & RF < 14 IU/mL',
          indication: 'Normal / Seronegative: Rules out classic seropositive RA; evaluate for seronegative Amavata, Sandhivata, or Vatarakta.',
          severity: 'normal',
        },
        {
          valueRange: 'Anti-CCP 20 – 59 U/mL or RF 15 – 40 IU/mL',
          indication: 'Weakly / Moderately Positive: Suggests early or moderate autoimmune synovitis (Sama-Vata stage); start Deepana-Pachana & Simhanada Guggulu early.',
          severity: 'borderline',
        },
        {
          valueRange: 'Anti-CCP ≥ 60 U/mL or RF > 40–60 IU/mL',
          indication: 'Strongly Positive (High Titer): Indicates aggressive erosive Rheumatoid Arthritis (Pravriddha Amavata) with high risk of joint deformity; requires intensive Vaitarana Basti + DMARD monitoring.',
          severity: 'high',
        },
      ],
    };
  }

  if (t.includes('esr') || t.includes('crp') || t.includes('c-reactive')) {
    return {
      testName: rawTestName,
      clinicalPurpose:
        existingPurpose ||
        'Quantifies active systemic inflammation and correlates directly with the acute Sama Avastha (endotoxin/inflammatory activity).',
      normalRange: 'ESR (Westergren): Men 0–15 mm/hr, Women 0–20 mm/hr • hs-CRP / CRP: < 3.0 mg/L (< 0.3 mg/dL)',
      interpretations: [
        {
          valueRange: 'ESR < 20 mm/hr & CRP < 3.0 mg/L',
          indication: 'Normal (Nirama Avastha): Minimal systemic inflammation; safe to transition from Rukshana to Snehana/Brimhana therapy.',
          severity: 'normal',
        },
        {
          valueRange: 'ESR 21 – 50 mm/hr or CRP 3.0 – 10.0 mg/L',
          indication: 'Moderate Elevation (Madhyama Sama Stage): Active subacute tissue inflammation; continue Langhana, Pachana Kwathas, and Ruksha Sweda.',
          severity: 'borderline',
        },
        {
          valueRange: 'ESR > 50–100 mm/hr or CRP > 10.0 mg/L',
          indication: 'Marked Elevation (Teevra Sama / Pitta-Rakta Prakopa): Severe acute inflammatory flare, infection, or active autoimmune synovitis; Snehapana strictly contraindicated.',
          severity: 'high',
        },
      ],
    };
  }

  if (t.includes('uric acid') || t.includes('urate')) {
    return {
      testName: rawTestName,
      clinicalPurpose:
        existingPurpose ||
        'Differentiates Vatarakta (Gouty Hyperuricemia) from Amavata (RA) and Sandhivata (OA).',
      normalRange: 'Adult Male: 3.4 – 7.0 mg/dL • Adult Female: 2.4 – 6.0 mg/dL',
      interpretations: [
        {
          valueRange: '2.4 – 6.0 mg/dL (Female) / 3.4 – 7.0 mg/dL (Male)',
          indication: 'Normal Uric Acid: Rules out hyperuricemic gout; focus on primary Vata/Ama joint pathology.',
          severity: 'normal',
        },
        {
          valueRange: '6.1 – 7.9 mg/dL',
          indication: 'Borderline Hyperuricemia (Uttana Vatarakta risk): Supersaturation threshold for monosodium urate crystals; initiate Guduchi/Kokilaksha Kwatha and purine restriction.',
          severity: 'borderline',
        },
        {
          valueRange: '≥ 8.0 mg/dL',
          indication: 'Significant Hyperuricemia (Gambhira Vatarakta / Gout): High risk of acute crystal synovitis (podagra), tophi, and urate nephrolithiasis; Kaishora Guggulu + Raktamokshana indicated.',
          severity: 'high',
        },
      ],
    };
  }

  if (t.includes('hba1c') || t.includes('glucose') || t.includes('fbs') || t.includes('ppbs') || t.includes('blood sugar')) {
    return {
      testName: rawTestName,
      clinicalPurpose:
        existingPurpose ||
        'Evaluates 3-month average glycemic control and fasting/post-meal glucose metabolism in Prameha / Madhumeha.',
      normalRange: 'HbA1c: 4.0% – 5.6% • Fasting Glucose (FBS): 70 – 99 mg/dL • Post-Prandial (2h PPBS): < 140 mg/dL',
      interpretations: [
        {
          valueRange: 'HbA1c < 5.7% | FBS 70–99 mg/dL | PPBS < 140 mg/dL',
          indication: 'Normal Euglycemia: Normal Kleda-Medas metabolism and pancreatic Agni.',
          severity: 'normal',
        },
        {
          valueRange: 'HbA1c 5.7% – 6.4% | FBS 100–125 mg/dL | PPBS 140–199 mg/dL',
          indication: 'Pre-Diabetes (Purvarupa / Kaphaja Prameha): Reversible stage with Nisha-Amalaki, Yava (barley) diet, and Vyayama.',
          severity: 'borderline',
        },
        {
          valueRange: 'HbA1c ≥ 6.5% | FBS ≥ 126 mg/dL | PPBS ≥ 200 mg/dL',
          indication: 'Confirmed Diabetes Mellitus (Madhumeha): Chronic hyperglycemia with risk of microvascular Srotodushti; requires Chandraprabha Vati, Shilajatu Rasayana, and strict glycemic monitoring.',
          severity: 'high',
        },
        {
          valueRange: 'FBS < 70 mg/dL',
          indication: 'Hypoglycemia Alert: Excessive glucose lowering or Ojakshaya; immediately administer fast-acting carbohydrates.',
          severity: 'low',
        },
      ],
    };
  }

  if (t.includes('cbc') || t.includes('complete blood count') || t.includes('hemoglobin') || t.includes('ferritin')) {
    return {
      testName: rawTestName,
      clinicalPurpose:
        existingPurpose ||
        'Evaluates Rakta Dhatu status (Hemoglobin/RBC), immune response (WBC/Differential), and platelet hemostasis.',
      normalRange: 'Hb: Male 13.5–17.5 g/dL, Female 12.0–15.5 g/dL • TLC (WBC): 4,000–11,000 /µL • Platelets: 1.5–4.5 Lakh/µL • Ferritin: 30–300 ng/mL',
      interpretations: [
        {
          valueRange: 'Hb 12–17 g/dL & WBC 4,000–11,000 /µL',
          indication: 'Normal Hematological Profile: Balanced Rakta Dhatu and normal leukocyte immunity.',
          severity: 'normal',
        },
        {
          valueRange: 'Hb < 11.5 g/dL (or Ferritin < 30 ng/mL)',
          indication: 'Anemia (Pandu Roga / Rakta Kshaya): Microcytic if MCV < 80 fL (Iron deficiency — Punarnavadi Mandura / Dhatri Lauha indicated); Macrocytic if MCV > 100 fL (B12/Folate deficiency).',
          severity: 'low',
        },
        {
          valueRange: 'WBC > 11,000 /µL (or Eosinophils > 6% / AEC > 500)',
          indication: 'Leukocytosis / Eosinophilia: Neutrophilia indicates acute bacterial infection or inflammation; Eosinophilia indicates allergic/atopic Rakta-Pitta or parasitic Krimiroga.',
          severity: 'high',
        },
      ],
    };
  }

  if (t.includes('lft') || t.includes('liver') || t.includes('bilirubin') || t.includes('sgpt') || t.includes('sgot')) {
    return {
      testName: rawTestName,
      clinicalPurpose:
        existingPurpose ||
        'Assesses Yakrit (hepatobiliary) function, Ranjaka Pitta metabolism, and drug/herb clearance safety.',
      normalRange: 'Total Bilirubin: 0.2–1.2 mg/dL • SGPT (ALT): 7–56 U/L • SGOT (AST): 8–48 U/L • ALP: 44–147 U/L • Albumin: 3.5–5.0 g/dL',
      interpretations: [
        {
          valueRange: 'Bilirubin ≤ 1.2 mg/dL & SGPT/SGOT < 45 U/L',
          indication: 'Normal Hepatic Function: Unimpaired Yakrit & Ranjaka Pitta; safe for all classical formulations.',
          severity: 'normal',
        },
        {
          valueRange: 'Bilirubin 1.3–3.0 mg/dL or SGPT/SGOT 1.5x–3x ULN (60–150 U/L)',
          indication: 'Mild-to-Moderate Hepatic Stress (Yakrit Dushti / Early Kamala): Fatty liver, mild hepatitis, or Pitta Dushti; administer Phalatrikadi Kwatha, Bhumyamalaki, and Katuki.',
          severity: 'borderline',
        },
        {
          valueRange: 'Bilirubin > 3.0 mg/dL or SGPT/SGOT > 3x ULN (> 150 U/L)',
          indication: 'Significant Hepatocellular / Cholestatic Injury (Koshthashrita / Shakhashrita Kamala): Avoid heavy metallic Rasa-Aushadhis; prioritize Nitya Virechana and hepatoprotective Tikta Kwathas.',
          severity: 'high',
        },
      ],
    };
  }

  if (t.includes('creatinine') || t.includes('renal') || t.includes('rft') || t.includes('kft') || t.includes('egfr') || t.includes('urea')) {
    return {
      testName: rawTestName,
      clinicalPurpose:
        existingPurpose ||
        'Measures Vrikka (glomerular filtration) function and Mutravaha Srotas clearance.',
      normalRange: 'Serum Creatinine: Male 0.7–1.3 mg/dL, Female 0.6–1.1 mg/dL • Blood Urea: 15–40 mg/dL • eGFR: > 90 mL/min/1.73m²',
      interpretations: [
        {
          valueRange: 'Creatinine 0.6–1.2 mg/dL & eGFR > 90',
          indication: 'Normal Renal Filtration: Healthy Mutravaha Srotas and Vrikka function.',
          severity: 'normal',
        },
        {
          valueRange: 'Creatinine 1.3–1.9 mg/dL or eGFR 60–89',
          indication: 'Mild Renal Impairment: Dehydration, NSAID exposure, or early nephropathy; avoid nephrotoxic drugs and use Punarnavashtaka / Gokshuradi.',
          severity: 'borderline',
        },
        {
          valueRange: 'Creatinine ≥ 2.0 mg/dL or eGFR < 60',
          indication: 'Moderate-to-Severe Renal Dysfunction (CKD / Mutukasada): Strictly avoid heavy metal Bhasmas and NSAIDs; monitor electrolytes closely.',
          severity: 'high',
        },
      ],
    };
  }

  if (t.includes('urine') || t.includes('microalbumin')) {
    return {
      testName: rawTestName,
      clinicalPurpose:
        existingPurpose ||
        'Evaluates Mutra Pariksha parameters including glycosuria, proteinuria, pyuria, hematuria, and crystals.',
      normalRange: 'pH: 4.5–8.0 • Specific Gravity: 1.005–1.025 • Glucose/Protein/Ketones: Nil • Pus Cells: 0–4 /hpf • RBC: 0–2 /hpf • ACR: < 30 mg/g',
      interpretations: [
        {
          valueRange: 'Glucose Nil, Protein Nil, Pus Cells < 4/hpf',
          indication: 'Normal Urinalysis: Clear Mutravaha Srotas without infection or glomerular leak.',
          severity: 'normal',
        },
        {
          valueRange: 'Pus Cells > 5–10 /hpf or Nitrite Positive',
          indication: 'Urinary Tract Infection (Pittaja Mutrakrichra): Bacterial cystitis/pyelonephritis; Chandraprabha Vati + Gokshura-Punarnava Kwatha indicated.',
          severity: 'high',
        },
        {
          valueRange: 'RBCs > 3/hpf or Calcium Oxalate / Uric Acid Crystals',
          indication: 'Microscopic Hematuria / Crystalluria (Mutrashmari): Suggests renal/ureteric calculus; Varunadi Kwatha & Pashanabheda indicated.',
          severity: 'borderline',
        },
      ],
    };
  }

  if (t.includes('x-ray') || t.includes('mri') || t.includes('usg') || t.includes('ultrasound') || t.includes('ct') || t.includes('endoscopy')) {
    return {
      testName: rawTestName,
      clinicalPurpose:
        existingPurpose ||
        'Direct anatomical and structural visualization of Srotodushti (Sanga, Granthi, Asthi-kshaya, or mucosal erosion).',
      normalRange: 'Normal anatomical contour, preserved joint/disc space, normal parenchymal echotexture, and absence of effusion/calculi/erosion.',
      interpretations: [
        {
          valueRange: 'Normal Joint Space / Disc Height / Organ Contour',
          indication: 'No structural deformity (functional or early Kriyakala stage); high reversibility with Shamana therapy.',
          severity: 'normal',
        },
        {
          valueRange: 'Periarticular Osteopenia / Mild Disc Bulge / Grade 1 Fatty Liver / Mucosal Erythema',
          indication: 'Early Structural Sthana-Samshraya: Reversible with targeted Basti, Tikta Ghrita, or Pathya-Apathya.',
          severity: 'borderline',
        },
        {
          valueRange: 'Marginal Bone Erosions / Osteophytes & Joint Space Loss / Nerve Root Compression / Calculus > 5mm',
          indication: 'Established Vyakti/Bheda Stage: Requires combined Shodhana (Basti/Virechana), Para-surgical (Agnikarma/Viddhakarma), and surgical/specialist co-management if obstructed.',
          severity: 'high',
        },
      ],
    };
  }

  return {
    testName: rawTestName,
    clinicalPurpose:
      existingPurpose ||
      'Evaluates underlying biochemical, inflammatory, or organ-specific parameters to confirm diagnosis and guide therapy.',
    normalRange: 'Within standard age- and gender-matched laboratory reference intervals.',
    interpretations: [
      {
        valueRange: 'Within Reference Interval (Normal)',
        indication: 'Indicates physiological Dhatu-Samya for this parameter; rules out severe organ/systemic derangement.',
        severity: 'normal',
      },
      {
        valueRange: 'Mild-to-Moderate Deviation (1x – 2x Reference Limit)',
        indication: 'Indicates active Dosha-Dushya Sammurchhana (Sama or subacute stage); guides targeted Shamana and Pathya modification.',
        severity: 'borderline',
      },
      {
        valueRange: 'Markedly Abnormal (> 2x–3x Limit or Positive Biomarker)',
        indication: 'Confirms primary pathology or red-flag severity; warrants intensive Shodhana/Shamana and serial monitoring.',
        severity: 'high',
      },
    ],
  };
};

export interface DifferentialItem {
  condition: string;
  category: 'Ayurvedic (Vyadhi)' | 'Modern (Disease)' | string;
  correlatedSymptoms?: string;
  whyNotThisCondition?: string;
  pratyatmaLakshana: string;
  ruleInPoints: string;
  ruleOutPoints: string;
  questionsToAsk: string[];
}

export interface DiseaseConfirmationProtocol {
  targetDisease: string;
  ayurvedicConfirmation: {
    pratyatmaLakshana: string;
    confirmatorySigns: string[];
    therapeuticTrialConfirmation: string; // Upashaya-Anupashaya
  };
  modernConfirmation: {
    goldStandardCriteria: string;
    confirmatoryBiomarkers: string[];
  };
  eliminationOfOtherConditions: {
    competingDisease: string;
    correlatedSymptoms: string;
    whyRuledOut: string;
    distinguishingSignOrTest: string;
  }[];
}

export interface DifferentialDiagnosisData {
  confirmationProtocol?: DiseaseConfirmationProtocol;
  competingConditions: DifferentialItem[];
  suggestedClinicalQuestions: string[];
}

export interface ClinicalInvestigationItem {
  testName: string;
  diagnosticPurpose: string; // Why this specific investigation is done / what it finds
  isMandatory: boolean; // Marked with star only when necessary/mandatory
  reference?: string; // Textbook or clinical guideline citation (e.g., ACR 2021, WHO 2024, Nelson 22e)
}

export interface MedicalAnalysisResult {
  ayurvedicAnalysis: {
    vyadhiVinischaya: string;
    doshaDushya: {
      dosha: string;
      dushya: string;
      agni: string;
      srotas: string;
    };
    shlokaReference: {
      shlokaSanskrit: string;
      shlokaTransliteration: string;
      meaning: string;
      sourceBook: string;
      chapterAndVerse: string;
    };
    chikitsaSutra: string;
    chikitsaShlokas?: {
      title: string;
      reference: string;
      shlokaSanskrit: string;
      shlokaTransliteration: string;
      meaning: string;
    }[];
    shamanaChikitsa: {
      category: string;
      medicineName: string;
      dosage: string;
      anupana: string;
      timing: string;
      indications: string;
      reference?: string;
    }[];
    shodhanaChikitsa: {
      procedure: string;
      indication: string;
      details: string;
      reference?: string;
    }[];
    paraSurgicalTherapy?: {
      therapyName: 'Agnikarma' | 'Viddhakarma' | 'Jalaukavacharana' | 'Marma Chikitsa' | 'Other';
      procedureNotes: string;
      siteAndInstruments: string;
    };
    pathyaApathya: {
      pathyaAhara: string[];
      apathyaAhara: string[];
      viharaRules: string[];
    };
    acharyaProtocols?: Record<string, AcharyaClinicalProtocol>;
  };
  modernMedicineAnalysis: {
    diagnosisDifferential: string[];
    pathophysiologySummary: string;
    recommendedInvestigations: (string | ClinicalInvestigationItem)[];
    pharmacotherapyStandard: {
      drugClass: string;
      genericName: string;
      standardRegimen: string;
      cautionOrMonitoring: string;
      reference?: string;
    }[];
    redFlagsAndEmergency: string[];
    dietAndNutritionGuidelines: string[];
    textbookReferences: string[];
  };
  differentialDiagnosis?: DifferentialDiagnosisData;
  diagnosisSubtype?: {
    primaryType: string;
    ayurvedicType?: string;
    modernType?: string;
    reasoning: string;
    pathyMode?: PathyMode;
  };
  doctorVerificationSummary: string;
  isLiveAI?: boolean;
}

// Fallback comprehensive knowledge base for instant zero-latency responses & offline reliability
export const CLASSICAL_MEDICAL_DATABASE: Record<string, MedicalAnalysisResult> = {
  amavata: {
    ayurvedicAnalysis: {
      vyadhiVinischaya: 'Amavata (Rheumatoid Arthritis / Systemic Inflammatory Polyarthritis)',
      doshaDushya: {
        dosha: 'Vata Pradhana (Vyana & Apana Vayu) with Kapha Anubandha; sthithi of virulent Ama (metabolic endotoxins)',
        dushya: 'Rasa, Asthi, Sandhi, Snayu, Kandara',
        agni: 'Mandaagni & Dhatvagni-mandya leading to Amotpatti',
        srotas: 'Rasavaha, Asthivaha, and Purishavaha Srotas (Srotorodha & Sanga)',
      },
      shlokaReference: {
        shlokaSanskrit: 'युगपत् कुपितावन्तस्त्रिकसन्धिप्रवेशकौ । स्तब्धं च कुरुतो गात्रमामवातः स उच्यते ॥',
        shlokaTransliteration: 'Yugapat kupitāv antas trika-sandhi-praveśakau | Stabdhaṁ ca kuruto gātram āmavātaḥ sa ucyate ||',
        meaning: 'When virulent Ama and aggravated Vata simultaneously enter the Trika (lumbosacral region) and peripheral joints, producing stiffness, excruciating pain, and body rigidity, that severe disease is termed Amavata.',
        sourceBook: 'Madhava Nidana',
        chapterAndVerse: 'Amavata Nidanam, Shloka 6-7 (also ref: Chakradatta Amavata Chikitsa 1)',
      },
      chikitsaSutra: 'लङ्घनं स्वेदनं तिक्तं दीपनानि कटूनि च । विरेचनं स्नेहपानं बस्तयश्चाममारुते ॥ (Langhanam, Swedanam, Tikta-Deepana-Katuni cha, Virechanam, Snehapanam, Bastayashcha Amamarute)',
      shamanaChikitsa: [
        {
          category: 'Kashaya / Kwatha',
          medicineName: 'Rasnadi Saptaka Kwatha / Amavatari Kashayam',
          dosage: '40 ml BD before meals',
          anupana: 'Warm water with 1 pinch of Sunthi churna',
          timing: 'Morning (Pratah) & Evening (Sayam) on empty stomach',
          indications: 'Pacifies Vata, digests Ama, relieves joint swelling & morning stiffness',
        },
        {
          category: 'Guggulu Yoga',
          medicineName: 'Simhanada Guggulu / Yogaraja Guggulu',
          dosage: '2 tablets (500mg each) BD',
          anupana: 'Warm water or Dashamoola kwatha',
          timing: 'After meals (Adhashcha)',
          indications: 'Classical Shodhana-shamana compound containing Triphala, Gandhaka, and Eranda taila; purges Ama through gut',
        },
        {
          category: 'Rasa Aushadhi',
          medicineName: 'Amavatari Vati / Vata Vidhwamsana Ras',
          dosage: '1 tablet (250mg) BD',
          anupana: 'Warm water with ginger juice',
          timing: 'After meals',
          indications: 'Alleviates severe joint stabbing pain and blocks inflammatory cascade',
        },
        {
          category: 'Eranda Taila Prayoga',
          medicineName: 'Nitya Virechana with Eranda Sneha (Castor Oil)',
          dosage: '15-20 ml at bedtime',
          anupana: 'Warm ginger tea / Sunthi jala',
          timing: 'At bedtime (Ratri)',
          indications: 'Eranda is Param Vata-Amavatahara; flushes morbid Ama through colon',
        },
      ],
      shodhanaChikitsa: [
        {
          procedure: 'Valuka Sweda (Dry Sand / Bolus Fomentation)',
          indication: 'Ruksha Swedana is strictly mandatory in Amavata (Snigdha Sweda is contraindicated due to Ama).',
          details: 'Heated clean sand tied in cloth boluses applied over swollen joints twice daily to digest local Ama and remove stiffness.',
        },
        {
          procedure: 'Vaitarana Basti / Kshara Basti',
          indication: 'The gold-standard Ayurvedic Panchakarma treatment for Amavata.',
          details: 'Formulated with Chincha (tamarind), Guda (jaggery), Saindhava, Gomutra, and Eranda taila. Flushes deep-seated Ama and pacifies Apana Vayu.',
        },
      ],
      paraSurgicalTherapy: {
        therapyName: 'Agnikarma',
        procedureNotes: 'Indicated in chronic, refractory joint pain with severe Vata stiffness once acute Ama has been digested (Nirama avastha). Bindu-vedha Agnikarma over affected periarticular tender points.',
        siteAndInstruments: 'Panchadhatu Shalaka heated to red-hot; applied with micro-cautery dots on periarticular points.',
      },
      pathyaApathya: {
        pathyaAhara: [
          'Purana Yava (old barley)',
          'Shashtika Shali (aged red rice)',
          'Kulatha (horsegram soup)',
          'Sunthi (dry ginger)',
          'Lashuna (garlic)',
          'Shigru (drumstick)',
          'Karavellaka (bitter gourd)',
          'Warm boiled water (Ushnodaka) exclusively',
        ],
        apathyaAhara: [
          'Dahi (curd / yogurt)',
          'Matsya (fish)',
          'Masha (black gram / urad dal)',
          'Sheetala Jala (cold / iced water)',
          'Heavy, oily, deep-fried fast food (Guru, Snigdha, Abhishyandi ahara)',
          'Bakery items & refined flour (Maida)',
        ],
        viharaRules: [
          'Strictly avoid Diwaswapna (daytime sleep)',
          'Avoid exposure to cold winds and air conditioning directly on joints (Purva vata)',
          'Gentle Sukshma Vyayama; avoid strenuous mechanical impact during acute flares',
        ],
      },
    },
    modernMedicineAnalysis: {
      diagnosisDifferential: [
        'Rheumatoid Arthritis (ACR/EULAR Criteria score >= 6/10)',
        'Ankylosing Spondylitis / HLA-B27 Spondyloarthropathy',
        'Psoriatic Arthritis',
        'Systemic Lupus Erythematosus (SLE)',
        'Post-viral Reactive Arthritis (Chikungunya / Dengue arthropathy)',
      ],
      pathophysiologySummary:
        'Autoimmune inflammatory synoviopathy mediated by CD4+ T-cells, TNF-alpha, IL-1, and IL-6 cytokines leading to synovial hypertrophy (pannus formation), cartilage degradation, and subchondral bone erosions.',
      recommendedInvestigations: [
        {
          testName: 'Anti-Cyclic Citrullinated Peptide (Anti-CCP / ACPA) & Quantitative RF IgM',
          diagnosticPurpose: 'Detects autoimmune citrullinated antibodies (96% specificity) and Rheumatoid Factor to definitively confirm Rheumatoid Arthritis (Amavata) and predict erosive joint risk.',
          isMandatory: true,
        },
        {
          testName: 'ESR & High-Sensitivity C-Reactive Protein (hs-CRP)',
          diagnosticPurpose: 'Quantifies acute systemic inflammatory load (Sama stage severity) and serves as the baseline marker to track response to Ama-Pachana therapy.',
          isMandatory: true,
        },
        {
          testName: 'Complete Blood Count (CBC) with Peripheral Smear',
          diagnosticPurpose: 'Evaluates for normocytic normochromic anemia of chronic inflammation (Pandu anubandha) and reactive thrombocytosis.',
          isMandatory: false,
        },
        {
          testName: 'X-Ray Bilateral Hands & Wrists (AP/Oblique)',
          diagnosticPurpose: 'Detects periarticular osteopenia, uniform joint space narrowing, and marginal subchondral bone erosions in chronic cases.',
          isMandatory: false,
        },
        {
          testName: 'Baseline Liver & Renal Function Tests (LFT, Serum Creatinine, Uric Acid)',
          diagnosticPurpose: 'Excludes Vatarakta (Gout via Serum Uric Acid) and ensures hepatic/renal safety prior to initiating Rasa-Aushadhi or DMARDs.',
          isMandatory: false,
        },
      ],
      pharmacotherapyStandard: [
        {
          drugClass: 'Conventional DMARD',
          genericName: 'Methotrexate (MTX)',
          standardRegimen: '7.5mg to 15mg orally once weekly with mandatory Folic Acid 5mg supplement on off-days',
          cautionOrMonitoring: 'Monitor LFT & CBC baseline and every 8-12 weeks; strict pregnancy contraindication',
        },
        {
          drugClass: 'Short-term Bridge Therapy',
          genericName: 'Prednisolone / Methylprednisolone',
          standardRegimen: '5mg - 10mg daily morning tapering dose during acute flare only',
          cautionOrMonitoring: 'Taper off rapidly; monitor blood glucose, bone density, and BP',
        },
      ],
      redFlagsAndEmergency: [
        'High spiking fevers with monoarticular red, hot effusion (rule out Septic Arthritis)',
        'Sudden motor weakness or paresthesias in extremities (Atlantoaxial subluxation with cervical cord compression)',
        'Severe eye redness with scleritis or visual changes',
      ],
      dietAndNutritionGuidelines: [
        'Anti-inflammatory Mediterranean diet high in Omega-3 fatty acids (flaxseeds, walnuts)',
        'Curcumin (Turmeric) extract 500mg BD for synergistic COX-2 inhibition',
        'Vitamin D3 (60,000 IU weekly for 8 weeks if deficient) and Calcium 500mg daily',
      ],
      textbookReferences: [
        "Harrison's Principles of Internal Medicine 21st Edition - Chapter 351: Rheumatoid Arthritis",
        "Robbins & Cotran Pathologic Basis of Disease 10th Ed - Musculoskeletal Pathology",
        "Katzung's Basic & Clinical Pharmacology 15th Ed - NSAIDs and DMARDs",
      ],
    },
    differentialDiagnosis: {
      confirmationProtocol: {
        targetDisease: 'Amavata (Rheumatoid Arthritis)',
        ayurvedicConfirmation: {
          pratyatmaLakshana: 'Vrishchika-damsha-vat vedana (scorpion-sting like severe pain), Trika-Sandhi-Pravesha (simultaneous involvement of axial & peripheral joints), and Stabdha-gatrata (prolonged morning stiffness >60 mins) with Sama tongue & pulse.',
          confirmatorySigns: [
            'Sama Lakshanas: Angamarda (body ache), Aruchi (anorexia), Trishna, Alasya, Gaurava (heaviness), Jwara, and Apaka (indigestion).',
            'Symmetrical polyarticular swelling of small joints (MCP, PIP, wrists) sparing DIP joints.',
            'Jihwa Pariksha shows thick white/yellowish Sama coating; Nadi is Guru, Stabdha, and Mandukagati.',
          ],
          therapeuticTrialConfirmation:
            'Upashaya-Anupashaya Test: Dry sand fomentation (Ruksha Valuka Sweda) and Langhana bring marked relief, whereas oil massage (Snigdha Abhyanga) immediately worsens pain and stiffness — confirming Amavata over pure Vata.',
        },
        modernConfirmation: {
          goldStandardCriteria: '2010 ACR/EULAR Classification Criteria for Rheumatoid Arthritis (Confirmed when total score ≥ 6/10 across joint distribution, serology, acute-phase reactants, and duration ≥ 6 weeks).',
          confirmatoryBiomarkers: [
            'Positive Anti-CCP (ACPA) with 95–98% specificity + Elevated RF IgM titer',
            'Markedly elevated ESR (>30 mm/hr) and hs-CRP (>10 mg/L) during active synovitis',
            'Ultrasound/MRI power Doppler showing active synovial pannus and periarticular erosions',
          ],
        },
        eliminationOfOtherConditions: [
          {
            competingDisease: 'Sandhigata Vata (Osteoarthritis)',
            correlatedSymptoms: 'Joint pain, swelling, and restricted movement on flexion/extension.',
            whyRuledOut: 'Sandhivata has short morning stiffness (<30m), worsens with physical activity/walking, has no systemic Ama/fever/anorexia, and responds to warm oil Abhyanga.',
            distinguishingSignOrTest: 'Negative Anti-CCP/RF, normal ESR/CRP, and weight-bearing X-ray showing osteophytes rather than marginal erosions.',
          },
          {
            competingDisease: 'Vatarakta (Gouty Arthritis)',
            correlatedSymptoms: 'Acute severe joint pain, swelling, tenderness, and burning.',
            whyRuledOut: 'Vatarakta begins abruptly at midnight in the 1st MTP joint (big toe) with fiery red/coppery discoloration (Tamra-twak) and Rakta-Pitta dominance rather than symmetrical hand stiffness.',
            distinguishingSignOrTest: 'Serum Uric Acid >7.0 mg/dL and monosodium urate needle-shaped crystals in synovial fluid.',
          },
          {
            competingDisease: 'Systemic Lupus Erythematosus (SLE) / Connective Tissue Arthropathy',
            correlatedSymptoms: 'Symmetrical small-joint polyarthralgia, fatigue, and low-grade fever.',
            whyRuledOut: 'SLE causes non-erosive Jaccoud arthropathy accompanied by malar butterfly rash, photosensitivity, oral ulcers, or proteinuria.',
            distinguishingSignOrTest: 'Positive ANA (Immunofluorescence) and Anti-dsDNA with low complement C3/C4.',
          },
        ],
      },
      competingConditions: [
        {
          condition: 'Sandhigata Vata (Osteoarthritis of Weight-Bearing Joints)',
          category: 'Ayurvedic (Vyadhi)',
          correlatedSymptoms: 'Joint pain, swelling (Shotha), and painful flexion/extension (Prasarana-akunchanayo sapravritti vedana).',
          whyNotThisCondition: 'Ruled out because Sandhivata is Dhatukshayajanya (degenerative without Ama), stiffness lasts <30 mins, pain worsens on exertion, and Snigdha Taila Abhyanga relieves it (whereas oil worsens Amavata).',
          pratyatmaLakshana: 'Vatapurna-driti sparsha (bellows-like crepitus), pain worsens with walking/stairs and improves with rest. No systemic Ama, no anorexia, no feverish malaise.',
          ruleInPoints: 'Bony crepitus on passive knee motion, age >50, osteophytes on X-ray.',
          ruleOutPoints: 'Lack of prolonged >1h morning stiffness, normal ESR/CRP, lack of bilateral small MCP/PIP involvement.',
          questionsToAsk: [
            'Does your joint pain worsen progressively after walking or climbing stairs, rather than feeling stiffest upon first waking up in the morning?',
            'Do you feel crackling or grating sounds (crepitus) inside the knees while sitting down or standing up?',
          ],
        },
        {
          condition: 'Vatarakta (Gouty Arthritis / Hyperuricemic Crystal Arthropathy)',
          category: 'Ayurvedic (Vyadhi)',
          correlatedSymptoms: 'Excruciating joint pain (Akhu-visha / Vrishchika damsha vedana), acute joint swelling, and local warmth.',
          whyNotThisCondition: 'Ruled out because Vatarakta typically initiates asymmetrically in the big toe (Padangushtha / 1st MTP) at midnight with intense Rakta-Pitta burning, relieved by Raktamokshana and Tikta Ghrita.',
          pratyatmaLakshana: 'Sudden midnight excruciating pain and intense erythema in the big toe (Padangushtha) with hyperuricemia.',
          ruleInPoints: 'First MTP joint involvement, acute nocturnal onset, serum uric acid >7.0 mg/dL.',
          ruleOutPoints: 'Lack of symmetrical polyarticular morning stiffness in hands/wrists.',
          questionsToAsk: [
            'Did this severe joint inflammation begin abruptly in the middle of the night in the big toe or ankle with fiery red burning skin?',
            'Has high alcohol, seafood, or red meat intake preceded the acute painful joint flares?',
          ],
        },
        {
          condition: 'Seronegative Spondyloarthropathy / Psoriatic or Reactive Arthritis',
          category: 'Modern (Disease)',
          correlatedSymptoms: 'Inflammatory morning stiffness, joint effusion, and elevated ESR/CRP.',
          whyNotThisCondition: 'Ruled out when there is no dactylitis (sausage digit), no DIP nail pitting/psoriatic plaques, no sacroiliitis (alternating buttock pain), and positive Anti-CCP/RF confirms true RA.',
          pratyatmaLakshana: 'Asymmetrical oligoarthritis, dactylitis, enthesitis (Achilles tendon tenderness), or axial HLA-B27 sacroiliitis.',
          ruleInPoints: 'DIP joint involvement, psoriatic skin/nail lesions, HLA-B27 positivity, or recent GI/GU infection.',
          ruleOutPoints: 'Symmetrical MCP/PIP polyarthritis with high-titer Anti-CCP and Rheumatoid Factor.',
          questionsToAsk: [
            'Are the very tip joints of your fingers (DIP joints) swollen with nail pitting or scaly skin patches?',
            'Did the joint swelling follow an episode of acute diarrhea or urinary tract infection 2–4 weeks ago?',
          ],
        },
      ],
      suggestedClinicalQuestions: [
        'How long does joint stiffness persist after waking in the morning (is it strictly greater than 60 minutes)?',
        'Do you feel persistent heaviness (Gaurava), loss of appetite (Aruchi), or unrefreshing sleep indicative of systemic Ama?',
        'Does dry sand heat (Valuka Sweda) provide relief, whereas warm oil massage (Abhyanga) aggravates the pain and swelling?',
        'Are the small joints of both hands (MCP & PIP joints) equally affected on both sides?',
        'Have you noticed any subcutaneous nodules over pressure points such as the elbows?',
      ],
    },
    doctorVerificationSummary:
      'Amavata presents with classical Ama-Vata lakshanas. Initiate Deepana-Pachana and Langhana with Rasnadi Saptaka Kwatha & Simhanada Guggulu. Schedule Valuka Sweda for instant analgesic relief. Advise Anti-CCP and inflammatory markers for baseline confirmation. Confirm prescription upon clinical pulse (Nadi) and tongue (Jihwa) review.',
  },
  sandhivata: {
    ayurvedicAnalysis: {
      vyadhiVinischaya: 'Sandhivata (Osteoarthritis / Dhatukshayajanya Vata Vyadhi)',
      doshaDushya: {
        dosha: 'Vata Pradhana (Vyana Vayu & Shleshaka Kapha Kshaya)',
        dushya: 'Asthi, Majja, Sandhi Snayu, and Sandhikara Srotas',
        agni: 'Vishama Agni with Dhatukshaya',
        srotas: 'Asthivaha and Majjavaha Srotas (Rukshata, Parushata, and Kshaya)',
      },
      shlokaReference: {
        shlokaSanskrit: 'वातपूर्णदृतिस्पर्शः शोथः सन्धिगतेऽनिले । प्रसारणाकुञ्चनयोः प्रवृत्तिश्च सवेदना ॥',
        shlokaTransliteration: 'Vātapūrṇa-dṛti-sparśaḥ śothaḥ sandhi-gate’nile | Prasāraṇākuñcanayoḥ pravṛttiś ca savedanā ||',
        meaning: 'When aggravated Vata lodges into the joints (Sandhi), the joint feels like an air-filled leather bellows on palpation, accompanied by swelling, crepitus, and painful restriction during flexion and extension.',
        sourceBook: 'Charaka Samhita',
        chapterAndVerse: 'Chikitsa Sthana, Chapter 28 (Vatavyadhi Chikitsitam), Shloka 37',
      },
      chikitsaSutra: 'स्नेहस्वेदोपपन्नं तु वातव्याधिमुपाचरेत् । बस्तिभिर्मधुरप्रायैः सर्पिस्तैलसमन्वितैः ॥ (Snehana, Swedana, Tikta Ghrita Pana, and Basti are param for Sandhigata Vata)',
      shamanaChikitsa: [
        {
          category: 'Kashaya',
          medicineName: 'Maharasnadi Kwatha / Sahacharadi Kashayam',
          dosage: '40 ml BD before meals',
          anupana: 'Warm water with 5ml Castor oil or Dhanwantaram taila drops',
          timing: 'Morning and evening before food',
          indications: 'Deep nourishing Vata-pacifier; regenerates Shleshaka kapha and reduces joint stiffness',
        },
        {
          category: 'Guggulu Yoga',
          medicineName: 'Lakshadi Guggulu / Yogaraja Guggulu',
          dosage: '2 tablets (500mg) BD',
          anupana: 'Warm milk with pinch of Ashwagandha or warm water',
          timing: 'After meals',
          indications: 'Asthi-poshaka formula; restores subchondral bone integrity and joint lubrication',
        },
        {
          category: 'Ghrita / Sneha',
          medicineName: 'Tikta Guggulu Ghrita / Ashwagandhadi Lehya',
          dosage: '10g once daily in morning',
          anupana: 'Warm cow milk',
          timing: 'Early morning empty stomach',
          indications: 'Reverses Dhatukshaya and prevents joint degeneration (Sandhi-shaithilya)',
        },
        {
          category: 'Taila Abhyanga',
          medicineName: 'Mahanarayana Taila / Murivenna Taila',
          dosage: 'Local application followed by warm fomentation',
          anupana: 'External only',
          timing: 'Twice daily',
          indications: 'Relieves joint stiffness, strengthens collateral ligaments and quadriceps',
        },
      ],
      shodhanaChikitsa: [
        {
          procedure: 'Janu Basti / Kati Basti (Warm Medicated Oil Pooling)',
          indication: 'First-line local Panchakarma upakarma for knee/spine Sandhivata.',
          details: 'Retaining warm Ksheerabala 101 / Mahanarayana taila inside a black gram dough ring for 30–40 minutes followed by Nadi sweda.',
        },
        {
          procedure: 'Tikta Ksheera Basti',
          indication: 'Asthi-Dhatu replenishment per Charaka Sutra.',
          details: 'Decoction of Tikta Dravyas boiled in milk (Ksheerapaka) with Ghritha and honey administered as non-irritant enema.',
        },
      ],
      paraSurgicalTherapy: {
        therapyName: 'Agnikarma',
        procedureNotes: 'Highly effective instant pain relief for medial joint line tenderness and periarticular trigger points in Sandhivata. Instant Vata and pain neutralization.',
        siteAndInstruments: 'Panchadhatu Shalaka heated to red-hot; Bindu Agnikarma 0.5cm apart along joint line.',
      },
      pathyaApathya: {
        pathyaAhara: [
          'Godugdha (pure cow milk with turmeric)',
          'Ghrita (A2 cow ghee 1–2 tsp daily)',
          'Tila (sesame seeds) and Badam (almonds)',
          'Rasona (Garlic boiled in milk)',
          'Wheat, aged rice, and warm vegetable soups',
        ],
        apathyaAhara: [
          'Chanaka (chickpeas / chana)',
          'Dry, light, cold foods (Ruksha, Sheeta, Laghu ahara)',
          'Excessive fasting and erratic meal timings',
          'Astringent and bitter food in excess without sneha',
        ],
        viharaRules: [
          'Avoid continuous stair-climbing and deep squats',
          'Maintain ideal body weight to reduce mechanical axial loading',
          'Daily isometric quadriceps strengthening exercises',
        ],
      },
    },
    modernMedicineAnalysis: {
      diagnosisDifferential: [
        'Osteoarthritis of the Knee / Hip (Kellgren-Lawrence Grade I - IV)',
        'Anserine Bursitis',
        'Meniscal tear / Medial collateral ligament sprain',
        'Pseudogout / Calcium Pyrophosphate Dihydrate (CPPD) deposition',
      ],
      pathophysiologySummary:
        'Biomechanical and biochemical degeneration of articular hyaline cartilage, subchondral bone sclerosis, osteophyte formation, and mild secondary synovial inflammation.',
      recommendedInvestigations: [
        {
          testName: 'Weight-Bearing AP & Lateral X-Ray of Affected Joints (Knees/Hips)',
          diagnosticPurpose: 'Directly visualizes asymmetrical medial joint space narrowing, subchondral bone sclerosis, marginal osteophytes, and subchondral cysts (Kellgren-Lawrence staging).',
          isMandatory: true,
        },
        {
          testName: 'Serum Calcium, 25-OH Vitamin D3 & Alkaline Phosphatase',
          diagnosticPurpose: 'Evaluates underlying Asthi-Dhatu nutritional deficiency (osteomalacia/osteopenia) contributing to accelerated subchondral bone wear.',
          isMandatory: false,
        },
        {
          testName: 'ESR, CRP & Serum Uric Acid',
          diagnosticPurpose: 'Ordered when mild effusion is present to confirm non-inflammatory mechanical status (normal ESR/CRP) and rule out Amavata or Vatarakta.',
          isMandatory: false,
        },
        {
          testName: 'MRI of Affected Joint',
          diagnosticPurpose: 'Indicated only if mechanical locking, bucket-handle meniscal tear, or cruciate ligament rupture is clinically suspected.',
          isMandatory: false,
        },
      ],
      pharmacotherapyStandard: [
        {
          drugClass: 'Chondroprotective agent',
          genericName: 'Glucosamine Sulfate + Chondroitin',
          standardRegimen: '1500mg Glucosamine + 1200mg Chondroitin once daily for minimum 3 months',
          cautionOrMonitoring: 'Safe long-term profile; caution in shellfish allergy',
        },
        {
          drugClass: 'Topical Analgesic',
          genericName: 'Diclofenac Diethylamine Gel + Linseed Oil',
          standardRegimen: 'Apply topically TDS over affected joint; avoids systemic GI risks',
          cautionOrMonitoring: 'Preferred over oral NSAIDs for geriatric patients',
        },
      ],
      redFlagsAndEmergency: [
        'Complete inability to bear weight / joint locking',
        'Rapidly expanding knee joint effusion with erythema',
      ],
      dietAndNutritionGuidelines: [
        'Target 5–10% weight loss if BMI > 25 (reduces joint force 4-fold per step)',
        'Collagen peptide supplementation 10g daily',
        'Low-impact non-weight bearing cardio: swimming and stationary cycling',
      ],
      textbookReferences: [
        "Harrison's Principles of Internal Medicine 21st Ed - Chapter 364: Osteoarthritis",
        "Davidson's Principles and Practice of Medicine 24th Ed - Rheumatology & Bone Diseases",
      ],
    },
    differentialDiagnosis: {
      confirmationProtocol: {
        targetDisease: 'Sandhivata (Osteoarthritis)',
        ayurvedicConfirmation: {
          pratyatmaLakshana: 'Vatapurna-driti sparsha (palpable crepitus feeling like an air-filled leather bag) and Prasarana-akunchanayo pravritti savedana (sharp mechanical pain on flexion and extension) without systemic Ama.',
          confirmatorySigns: [
            'Nirama Vata Lakshanas: Clean Nirama tongue, Vataja (Sarpagati) pulse, normal appetite, and absence of systemic fever.',
            'Predominant involvement of large weight-bearing joints (Janu/Knee, Kati/Spine, Vankshana/Hip) with bony enlargement.',
            'Stiffness after rest (gelling phenomenon) resolves within 15–20 minutes of gentle movement.',
          ],
          therapeuticTrialConfirmation:
            'Upashaya-Anupashaya Test: Warm medicated oil application (Mahanarayana / Ksheerabala Taila Abhyanga) and Janu Basti provide marked soothing relief, whereas dry fomentation (Ruksha Sweda) or fasting aggravates Vata.',
        },
        modernConfirmation: {
          goldStandardCriteria: 'ACR Clinical & Radiographic Criteria for Osteoarthritis (Age >45, activity-related joint pain, morning stiffness <30 mins, palpable crepitus, and bony enlargement).',
          confirmatoryBiomarkers: [
            'Weight-bearing radiograph showing Kellgren-Lawrence Grade I–IV osteophytes and joint space narrowing',
            'Normal ESR (<20 mm/hr) and negative RF / Anti-CCP excluding inflammatory synovitis',
          ],
        },
        eliminationOfOtherConditions: [
          {
            competingDisease: 'Amavata (Rheumatoid Arthritis)',
            correlatedSymptoms: 'Joint pain, swelling, and restricted mobility.',
            whyRuledOut: 'Amavata presents with prolonged morning stiffness (>1 hour), symmetrical small hand joint synovitis, systemic Mandagni/Ama, and worsens with oil application.',
            distinguishingSignOrTest: 'Negative Anti-CCP & RF, normal CRP/ESR, and absence of marginal bone erosions.',
          },
          {
            competingDisease: 'Internal Derangement / Meniscal or Ligament Tear',
            correlatedSymptoms: 'Localized knee pain aggravated by twisting or stair descent.',
            whyRuledOut: 'Meniscal tear has acute traumatic/twisting onset with true mechanical locking (inability to fully extend knee) and positive McMurray test.',
            distinguishingSignOrTest: 'Joint MRI demonstrating meniscal horn tear vs diffuse cartilage loss.',
          },
        ],
      },
      competingConditions: [
        {
          condition: 'Amavata (Rheumatoid Arthritis)',
          category: 'Ayurvedic (Vyadhi)',
          correlatedSymptoms: 'Joint pain, restricted joint movement, and mild periarticular swelling.',
          whyNotThisCondition: 'Ruled out because there is no systemic Ama (no fever, anorexia, or coated tongue), morning stiffness is brief (<30 mins), and small joints of hands are spared.',
          pratyatmaLakshana: 'Inflammatory polyarthritis with morning stiffness >1 hour, bilateral MCP/PIP involvement, systemic Ama, and anorexia.',
          ruleInPoints: 'Bilateral symmetrical small hand joint swelling, elevated ESR/CRP, positive RF/Anti-CCP.',
          ruleOutPoints: 'Pure knee/hip mechanical crepitus with asymmetric wear and absence of systemic Ama.',
          questionsToAsk: [
            'Do your knuckles and hand joints swell symmetrically on both sides with morning stiffness lasting over an hour?',
            'Do you experience low appetite, general body heaviness, or sluggish digestion alongside the joint pains?',
          ],
        },
        {
          condition: 'Asthi-Majja Kshaya (Primary Osteoporosis) / Meniscal Tear',
          category: 'Modern (Disease)',
          correlatedSymptoms: 'Weight-bearing bone and knee discomfort with age-related weakness.',
          whyNotThisCondition: 'Osteoporosis is clinically silent until fragility fracture occurs and lacks intra-articular crepitus (Vatapurna-driti sparsha); meniscal tear causes acute mechanical locking.',
          pratyatmaLakshana: 'Diffuse bone aching, brittle nails/teeth, loss of height, fragility fractures, or acute mechanical locking.',
          ruleInPoints: 'Low DEXA T-score (<-2.5) or positive McMurray test on knee rotation.',
          ruleOutPoints: 'Gradual progressive joint crepitus with focal osteophytes on X-ray.',
          questionsToAsk: [
            'Does the knee ever suddenly lock in place so you cannot straighten it at all?',
            'Have you suffered any bone fracture from a minor slip or trivial fall?',
          ],
        },
      ],
      suggestedClinicalQuestions: [
        'Does the knee pain worsen significantly when descending stairs or walking long distances?',
        'Is morning stiffness short-lived (resolving in less than 30 minutes after taking a few steps)?',
        'Can you feel an audible or tactile crunching sound (crepitus) inside the knee joint while flexing?',
        'Does the joint feel better after applying warm medicated oil (Taila Abhyanga) or Janu Basti?',
      ],
    },
    doctorVerificationSummary:
      'Sandhivata diagnosed with classic crepitus (Vatapurna-driti sparsha) and Dhatukshaya. Formulate Maharasnadi Kwatha with Lakshadi Guggulu and recommend 7-day course of Janu Basti. Weight-bearing radiograph recommended for staging.',
  },
  amlapitta: {
    ayurvedicAnalysis: {
      vyadhiVinischaya: 'Amlapitta / Urdhwaga Amlapitta (Hyperacidity, Non-ulcer Dyspepsia, GERD)',
      doshaDushya: {
        dosha: 'Pitta Pradhana (Pachaka Pitta with Vidagdha state) with Kapha Anubandha (Kledaka Kapha)',
        dushya: 'Rasa Dhatu, Annavaha Srotas, and Pureeshvaha Srotas',
        agni: 'Tikshnagni or Mandagni accompanied by Vidagdhajirna',
        srotas: 'Annavaha and Udakavaha Srotas (Dushti & Atipravritti)',
      },
      shlokaReference: {
        shlokaSanskrit: 'अविपाको क्लमोत्क्लेशस्तिक्ताम्लोद्गारगौरवम् । हृत्कण्ठदाहश्चारुचिश्चाम्लपित्तस्य लक्षणम् ॥',
        shlokaTransliteration: 'Avipāko klamotkleśas tiktāmlodgāra-gauravam | Hṛt-kaṇṭha-dāhaś cāruciś cāmlapittasya lakṣaṇam ||',
        meaning: 'Indigestion, unprovoked fatigue, nausea, sour and bitter eructations, heaviness in chest and abdomen, retrosternal and throat burning (heartburn), and loss of appetite are cardinal symptoms of Amlapitta.',
        sourceBook: 'Kashyapa Samhita / Madhava Nidana',
        chapterAndVerse: 'Madhava Nidana, Amlapitta Nidanam, Shloka 3-4',
      },
      chikitsaSutra: 'वमनं विरेचनं चैव प्रागेव परिकल्पयेत् । पश्चाच्छमनामाचरेत् ॥ (Shodhana through Vamana in Kapha-pradhana or Virechana in Pitta-pradhana, followed by Sheetala Shamana)',
      shamanaChikitsa: [
        {
          category: 'Kashaya',
          medicineName: 'Patoladi Kwatha / Phalatrikadi Kashayam',
          dosage: '40 ml BD before food',
          anupana: 'Warm water with half spoon honey',
          timing: 'Empty stomach morning and evening',
          indications: 'Pitta-rechaka, Deepana-Pachana, pacifies Vidagdha Pitta and cleanses mucosal lining',
        },
        {
          category: 'Churna / Rasayana',
          medicineName: 'Avipattikar Churna',
          dosage: '3g - 5g before meals or at bedtime',
          anupana: 'Warm water or coconut water',
          timing: 'Before meals for acid neutralization; bedtime for gentle Mrudu Virechana',
          indications: 'Classical formulation of Trivrit, Clove, Cardamom; neutralizes gastric acid and cleanses colon',
        },
        {
          category: 'Rasaushadhi',
          medicineName: 'Sutshekhar Ras / Kamadudha Ras (Moti-yukta)',
          dosage: '1 tablet (250mg) BD',
          anupana: 'Cold milk or butter or water',
          timing: 'After meals',
          indications: 'Potent Pitta-shamaka; stops Hrit-Kanthadaha and esophageal acid irritation',
        },
        {
          category: 'Avaleha / Ghritha',
          medicineName: 'Shatavari Ghritha / Dadimavaleha',
          dosage: '10g twice daily',
          anupana: 'Cow milk',
          timing: 'After meals',
          indications: 'Soothes eroded gastric mucosa and strengthens mucosal cytoprotective barrier',
        },
      ],
      shodhanaChikitsa: [
        {
          procedure: 'Sadyovirechana (Mild Therapeutic Purgation)',
          indication: 'Gold standard for Urdhwaga and Adhoga Amlapitta to eliminate morbid Pitta from its root seat (Amashaya & Grahani).',
          details: 'Administer Avipattikar Churna 10g or Trivrit Lehyam 15g with warm milk at bedtime.',
        },
      ],
      pathyaApathya: {
        pathyaAhara: [
          'Mudga Yusha (green gram soup)',
          'Draksha (raisins)',
          'Dadima (sweet pomegranate)',
          'Amalaki (Indian gooseberry) in honey or morabba',
          'Godugdha (cold boiled cow milk)',
          'Shita Toya (coconut water, coriander seed infused water)',
        ],
        apathyaAhara: [
          'Katu, Amla, Lavana rasa (excess pungent chilies, vinegar, sour curd, salty snacks)',
          'Fermented batters (Idli/Dosa), tea, coffee, carbonated sodas, alcohol, smoking',
          'Deep fried, reheated stale foods (Puti/Paryushita ahara)',
        ],
        viharaRules: [
          'Strictly avoid lying down immediately after meals (maintain 2-hour upright gap)',
          'Elevate head of bed by 6 inches',
          'Avoid anger, anxiety, stress (Krodha, Chinta triggers Pitta surge)',
        ],
      },
    },
    modernMedicineAnalysis: {
      diagnosisDifferential: [
        'Gastroesophageal Reflux Disease (GERD / Erosive Esophagitis)',
        'Peptic Ulcer Disease (Gastric vs Duodenal Ulcer / H. pylori associated)',
        'Functional Dyspepsia (Rome IV criteria)',
        'Biliary colic / Cholelithiasis',
      ],
      pathophysiologySummary:
        'Lower esophageal sphincter (LES) transient relaxations, impaired gastric clearance, and acid-peptic hypersecretion resulting in mucosal erosions.',
      recommendedInvestigations: [
        {
          testName: 'Helicobacter pylori Stool Antigen Test / 13C-Urea Breath Test',
          diagnosticPurpose: 'Identifies active H. pylori gastric mucosal colonization as the root trigger for chronic recurrent acid-peptic inflammation and gastritis.',
          isMandatory: false,
        },
        {
          testName: 'Upper GI Endoscopy (UGIE / Esophagogastroduodenoscopy)',
          diagnosticPurpose: 'Directly visualizes esophageal mucosal erosions (LA classification), peptic ulceration, or Barrett metaplasia. Mandatory ONLY if alarm features (dysphagia, melena, weight loss, age >50) are present.',
          isMandatory: false,
        },
        {
          testName: 'Resting 12-Lead ECG (in patients >40 yrs with retrosternal burning)',
          diagnosticPurpose: 'Excludes inferior wall myocardial ischemia / atypical angina mimicking acute Hrit-daha (heartburn).',
          isMandatory: false,
        },
        {
          testName: 'Ultrasonography (USG) Upper Abdomen',
          diagnosticPurpose: 'Rules out biliary colic / gallstones (Cholelithiasis) and fatty liver presenting with post-prandial epigastric heaviness.',
          isMandatory: false,
        },
      ],
      pharmacotherapyStandard: [
        {
          drugClass: 'Proton Pump Inhibitor (PPI)',
          genericName: 'Rabeprazole / Pantoprazole',
          standardRegimen: '20mg - 40mg once daily 30 minutes before breakfast for 4–8 weeks',
          cautionOrMonitoring: 'Avoid unindicated indefinite use; long-term risk of hypomagnesemia and B12 deficiency',
        },
        {
          drugClass: 'Mucosal Barrier Gel',
          genericName: 'Sucralfate + Oxetacaine suspension',
          standardRegimen: '10ml TDS 1 hour before food or at bedtime for acute burning',
          cautionOrMonitoring: 'Separate from other oral drugs by 2 hours due to binding',
        },
      ],
      redFlagsAndEmergency: [
        'Hematemesis (coffee-ground vomiting) or Melena (black tarry stools)',
        'Progressive dysphagia (difficulty swallowing) or odynophagia',
        'Unexplained rapid weight loss',
      ],
      dietAndNutritionGuidelines: [
        'Small, frequent meals instead of 2 heavy feasts',
        'Avoid high-fat meals, mint, chocolate, and citrus juices which relax LES',
      ],
      textbookReferences: [
        "Harrison's Principles of Internal Medicine 21st Ed - Chapter 316: Peptic Ulcer Disease & Related Disorders",
        "Goodman & Gilman's Pharmacological Basis of Therapeutics 14th Ed - Gastrointestinal Agents",
      ],
    },
    differentialDiagnosis: {
      confirmationProtocol: {
        targetDisease: 'Amlapitta (Hyperacidity / GERD)',
        ayurvedicConfirmation: {
          pratyatmaLakshana: 'Tiktamla-udgara (sour and bitter acid regurgitation into throat/mouth) and Hrit-Kantha-Daha (retrosternal & pharyngeal burning) with Avipaka (indigestion) and Klama (fatigue without exertion).',
          confirmatorySigns: [
            'Aggravation by Vidahi, Amla, Katu, Guru, and fermented foods or lying supine after meals.',
            'Urdhwaga Amlapitta shows upward acid reflux, nausea, and burning palms/soles; Adhoga shows loose sour bilious stools.',
          ],
          therapeuticTrialConfirmation:
            'Upashaya-Anupashaya Test: Immediate relief of burning upon taking Sheetala-Madhura-Tikta Dravyas (cold milk, tender coconut water, Sutshekhar Ras, or Avipattikar Churna), while spicy/sour food triggers instant flare.',
        },
        modernConfirmation: {
          goldStandardCriteria: 'Lyon Consensus & Montreal Definition for GERD (Classical heartburn and acid regurgitation ≥2 days/week with symptomatic response to PPI/alkaline therapy).',
          confirmatoryBiomarkers: [
            'Upper GI Endoscopy showing mucosal breaks (Los Angeles Grade A–D esophagitis) or erythematous antral gastritis',
            '24-hour ambulatory esophageal pH-impedance monitoring showing acid exposure time >6% (in refractory cases)',
          ],
        },
        eliminationOfOtherConditions: [
          {
            competingDisease: 'Parinamashoola (Duodenal Ulcer) & Annadravashoola (Gastric Ulcer)',
            correlatedSymptoms: 'Epigastric burning and acid dyspepsia.',
            whyRuledOut: 'Parinamashoola causes deep gnawing pain strictly 2–3 hours after meals (during Pitta-digestion phase) or at 2 AM, relieved by eating food; Amlapitta causes immediate post-prandial sour reflux and heartburn.',
            distinguishingSignOrTest: 'Endoscopy showing discrete duodenal/gastric ulcer crater vs non-ulcer reflux gastritis.',
          },
          {
            competingDisease: 'Hridroga / Acute Coronary Syndrome (Angina Pectoris)',
            correlatedSymptoms: 'Retrosternal chest burning/heaviness (Hrit-daha) and epigastric discomfort.',
            whyRuledOut: 'Cardiac ischemia is provoked by physical exertion (walking/stairs), radiates to left shoulder/jaw with diaphoresis, and is not relieved by antacids or belching.',
            distinguishingSignOrTest: '12-lead ECG ST-T changes and Serial Troponin-I.',
          },
        ],
      },
      competingConditions: [
        {
          condition: 'Parinamashoola (Duodenal / Peptic Ulcer)',
          category: 'Ayurvedic (Vyadhi)',
          correlatedSymptoms: 'Epigastric burning pain, sour belching, and digestive distress.',
          whyNotThisCondition: 'Ruled out when pain does not follow the strict hunger-pain cycle (waking patient at 2 AM, relieved by eating food) characteristic of Parinamashoola.',
          pratyatmaLakshana: 'Gnawing burning pain strictly 2-3 hours after food or waking up at 2 AM, relieved immediately by food or milk.',
          ruleInPoints: 'Nocturnal hunger pain relieved by biscuits/milk, epigastric focal tenderness.',
          ruleOutPoints: 'Postprandial sour regurgitation immediately after heavy spices without midnight ulcer awakening.',
          questionsToAsk: [
            'Does your burning abdominal pain wake you up from deep sleep at 2 AM and disappear after having a snack or milk?',
            'Has there been any episode of passing pitch-black sticky stools (melena)?',
          ],
        },
        {
          condition: 'Hridroga (Angina Pectoris / Coronary Ischemia)',
          category: 'Modern (Disease)',
          correlatedSymptoms: 'Retrosternal chest burning, heaviness, and belching.',
          whyNotThisCondition: 'Ruled out when burning is strictly positional (worse on lying down/bending forward after meals) and never triggered by brisk walking or climbing stairs.',
          pratyatmaLakshana: 'Crushing retrosternal tightness provoked by exertion/stairs, radiating to left shoulder or jaw, relieved by rest.',
          ruleInPoints: 'Age >45, cardiovascular risk factors, exertional onset, ECG ST-T wave changes.',
          ruleOutPoints: 'Burning worsened by lying flat post-meal and relieved by alkaline cold drinks.',
          questionsToAsk: [
            'Does this chest burning or heaviness come on when walking uphill or climbing stairs and stop within 5 minutes of rest?',
            'Does the tightness spread down your left arm, throat, or jaw with cold sweating?',
          ],
        },
      ],
      suggestedClinicalQuestions: [
        'Do sour or bitter acidic liquids rise up into your throat (Tiktamla udgara) when you bend over or lie down after dinner?',
        'Is there burning in the retrosternal chest and throat (Hrit-kanthadaha) accompanied by nausea or sour belching?',
        'Do you feel persistent heaviness or fullness in the upper abdomen even after eating a very small meal (Avipaka / Guruta)?',
        'Has there been any difficulty swallowing solid foods or painful swallowing (Dysphagia/Odynophagia)?',
      ],
    },
    doctorVerificationSummary:
      'Amlapitta with classical Hrit-Kanthadaha and Avipaka. Initiate Sutshekhar Ras + Kamadudha Ras and Avipattikar Churna with coconut water. Implement strict Pathya ahara. Confirm therapy and rule out H. pylori.',
  },
};

/**
 * Live AI Generation via @google/genai with fallback to classical Ayurvedic & Modern Medical knowledge engine
 */
export const queryMedicalAssistant = async (
  query: MedicalCaseQuery
): Promise<MedicalAnalysisResult> => {
  const queryText = (query.diseaseName || query.symptoms || '').toLowerCase();

  // Try live server-side Gemini API call first
  try {
    const selectedPathy = query.pathyMode || 'both';
    const qaList =
      query.qaHistory && query.qaHistory.length > 0
        ? query.qaHistory
        : (query.prashnaAnswers || []).map((pa) => ({
            question: pa.question,
            answer: pa.answer,
            pathy: undefined,
          }));
    const prashnaBlock =
      qaList.length > 0
        ? `\nPatient's Answers to Diagnostic Interview (Pathy Mode: ${selectedPathy.toUpperCase()}):\n${qaList
            .map(
              (pa, i) =>
                `${i + 1}. ${pa.pathy ? `[${pa.pathy.toUpperCase()}] ` : ''}Q: ${pa.question}\n   Patient Answer: ${pa.answer}`
            )
            .join('\n')}\nCRITICAL: Use these patient answers to determine the ACCURATE final disease, its EXACT TYPE / SUBTYPE (e.g., if fever -> which Jwara subtype such as Vatika/Paittika/Kaphaja/Sannipatika/Vishama Jwara AND which modern subtype such as Viral/Dengue/Malaria/Enteric/Bacterial), and explain clearly WHY based on the collected answers!`
        : '';

    const prompt = `You are a clinical AI consultant for Dr. Ravi Shankar (BAMS Doctor).
Evaluate the following clinical presentation:
Patient Details: Age: ${query.patientAge || 'Adult'}, Gender: ${query.patientGender || 'Unspecified'}, Prakriti: ${query.prakriti || 'Tridoshic evaluation'}
Agni: ${query.agni || 'Not assessed'}, Kostha: ${query.kostha || 'Not assessed'}
Diagnostic Pathy Focus: ${selectedPathy.toUpperCase()}
Symptoms & Chief Complaints: ${query.symptoms}
Disease / Vyadhi: ${query.diseaseName || 'Diagnostic differentiation'}
Duration & Notes: ${query.duration || 'Not specified'}, ${query.notes || 'None'}${prashnaBlock}

Provide an authoritative, medical-grade analysis following this exact JSON structure:
{
  "diagnosisSubtype": {
    "primaryType": "Exact disease AND specific type/subtype determined from symptoms & answers",
    "ayurvedicType": "Exact classical Ayurvedic vyadhi subtype (Dosha, Sama/Nirama, or stage)",
    "modernType": "Exact modern medical diagnosis & subtype/etiology",
    "reasoning": "3-4 crisp sentences explaining WHY this exact diagnosis and subtype best match the patient's symptoms and answers, and why the closest competing subtypes were ruled out."
  },
  "ayurvedicAnalysis": {
    "vyadhiVinischaya": "Name of disease with Samprapti Ghatakas",
    "doshaDushya": { "dosha": "...", "dushya": "...", "agni": "...", "srotas": "..." },
    "shlokaReference": {
      "shlokaSanskrit": "Authentic Sanskrit verse in Devanagari from Charaka, Sushruta, Vagbhata or Madhava Nidana",
      "shlokaTransliteration": "Roman script transliteration",
      "meaning": "English translation and clinical significance",
      "sourceBook": "e.g. Charaka Samhita / Sushruta Samhita / Ashtanga Hridaya",
      "chapterAndVerse": "Specific Chapter and Shloka number"
    },
    "chikitsaSutra": "Classical treatment formula shloka or phrase",
    "chikitsaShlokas": [
      {
        "title": "1. Primary Chikitsa Sutra / Line of Treatment",
        "reference": "Exact Samhita, Sthana, Chapter & Verse number",
        "shlokaSanskrit": "Authentic Sanskrit verse in Devanagari script",
        "shlokaTransliteration": "Roman script transliteration",
        "meaning": "Complete English translation and clinical application"
      },
      {
        "title": "2. Classical Shamana Yoga / Kwatha / Vati Shloka",
        "reference": "Exact Samhita, Sthana, Chapter & Verse number",
        "shlokaSanskrit": "Authentic Sanskrit verse in Devanagari script",
        "shlokaTransliteration": "Roman script transliteration",
        "meaning": "Complete English translation and clinical indication"
      },
      {
        "title": "3. Shodhana / Panchakarma Protocol Shloka",
        "reference": "Exact Samhita, Sthana, Chapter & Verse number",
        "shlokaSanskrit": "Authentic Sanskrit verse in Devanagari script",
        "shlokaTransliteration": "Roman script transliteration",
        "meaning": "Complete English translation and procedural indication"
      }
    ],
    "shamanaChikitsa": [
      { "category": "Kwatha/Vati/Guggulu/Churna/Asava", "medicineName": "...", "dosage": "...", "anupana": "...", "timing": "...", "indications": "..." }
    ],
    "shodhanaChikitsa": [
      { "procedure": "Panchakarma name", "indication": "...", "details": "...", "reference": "Exact Samhita, Sthana, Chapter & Verse" }
    ],
    "paraSurgicalTherapy": {
      "therapyName": "Agnikarma / Viddhakarma / Jalaukavacharana / Marma",
      "procedureNotes": "Clinical application",
      "siteAndInstruments": "Exact Shalaka/Needle site"
    },
    "pathyaApathya": {
      "pathyaAhara": ["..."],
      "apathyaAhara": ["..."],
      "viharaRules": ["..."]
    }
  },
  "modernMedicineAnalysis": {
    "diagnosisDifferential": ["..."],
    "pathophysiologySummary": "...",
    "recommendedInvestigations": [
      {
        "testName": "Specific Lab or Imaging Test Name",
        "diagnosticPurpose": "Clear clinical explanation of WHY this specific investigation is done and WHAT pathological finding or biomarker it detects",
        "isMandatory": true,
        "reference": "Authoritative clinical guideline/textbook (e.g. ACR 2021, ACG 2022, WHO 2024, GINA 2024, AAP/IDSA, Harrison's 21e, Nelson's 22e)"
      }
    ],
    "pharmacotherapyStandard": [
      { "drugClass": "...", "genericName": "...", "standardRegimen": "Accurate current guideline regimen (age-adjusted if patient ≤18 yrs)", "cautionOrMonitoring": "...", "reference": "Authoritative guideline/textbook citation (e.g. ACR 2021, ACG 2022, GINA 2024, WHO 2024, KD Tripathi 8e, Harrison's 21e, Nelson's 22e)" }
    ],
    "redFlagsAndEmergency": ["..."],
    "dietAndNutritionGuidelines": ["..."],
    "textbookReferences": ["Harrison's 21st Ed...", "WHO / ACR / ACG / GINA / IDSA Guideline...", "Nelson Textbook of Pediatrics 22nd Ed (if ≤18 yrs)"]
  },
  "differentialDiagnosis": {
    "confirmationProtocol": {
      "targetDisease": "Confirmed Primary Disease Name",
      "ayurvedicConfirmation": {
        "pratyatmaLakshana": "Hallmark pathognomonic Ayurvedic sign confirming this disease",
        "confirmatorySigns": ["Symptom correlation 1", "Nadi/Jihwa/Samprapti correlation 2"],
        "therapeuticTrialConfirmation": "Upashaya-Anupashaya therapeutic test that confirms this disease"
      },
      "modernConfirmation": {
        "goldStandardCriteria": "Gold standard clinical diagnostic criteria",
        "confirmatoryBiomarkers": ["Specific confirmatory lab test or imaging finding"]
      },
      "eliminationOfOtherConditions": [
        {
          "competingDisease": "Rival Disease Name (Ayurvedic or Modern)",
          "correlatedSymptoms": "Overlapping symptoms that mimic the patient's presentation",
          "whyRuledOut": "Why this rival condition is ruled out in favor of the primary diagnosis",
          "distinguishingSignOrTest": "Definitive differentiating clinical sign or diagnostic test"
        }
      ]
    },
    "competingConditions": [
      {
        "condition": "Rival Disease (Ayurvedic & Modern)",
        "category": "Ayurvedic (Vyadhi) or Modern (Disease)",
        "correlatedSymptoms": "Symptoms overlapping with user input",
        "whyNotThisCondition": "Clinical reason why this condition is excluded",
        "pratyatmaLakshana": "Differentiating hallmark sign",
        "ruleInPoints": "Criteria that would rule it in",
        "ruleOutPoints": "Criteria that rule it out",
        "questionsToAsk": ["Targeted clinical question"]
      }
    ],
    "suggestedClinicalQuestions": ["..."]
  },
  "doctorVerificationSummary": "Concise summary for Dr. Ravi Shankar to review and confirm."
}
IMPORTANT:
1. Give FIRST PRIORITY to Ayurveda with authentic Sanskrit shlokas related strictly to that disease.
2. In recommendedInvestigations, set "isMandatory": true ONLY when an investigation is strictly necessary/mandatory to confirm diagnosis or rule out danger (do NOT mark all tests as mandatory). Always explain WHY each investigation is done in diagnosticPurpose.
Return ONLY raw valid JSON.`;

    const apiRes = await fetchGeminiWithAuthRetry('/api/gemini/medical', { prompt });

    if (apiRes.ok) {
      const data = await apiRes.json();
      if (data && data.text) {
        const parsed = JSON.parse(data.text);
        if (parsed.ayurvedicAnalysis && parsed.modernMedicineAnalysis) {
          const baseline = getInstantClinicalAnalysis(query);
          const dName = query.diseaseName || parsed.ayurvedicAnalysis.vyadhiVinischaya;
          const acharyaMap = getAcharyaProtocols(dName, parsed.ayurvedicAnalysis);

          // Ensure AI-generated shlokas take priority over static prefixed protocols
          if (parsed.ayurvedicAnalysis.shlokaReference?.shlokaSanskrit) {
            const aiShlokaRef = parsed.ayurvedicAnalysis.shlokaReference;
            const aiChikitsaSutra = parsed.ayurvedicAnalysis.chikitsaSutra;
            const aiChikitsaShlokas =
              Array.isArray(parsed.ayurvedicAnalysis.chikitsaShlokas) &&
              parsed.ayurvedicAnalysis.chikitsaShlokas.length > 0
                ? parsed.ayurvedicAnalysis.chikitsaShlokas
                : undefined;

            Object.keys(acharyaMap).forEach((key) => {
              const proto = acharyaMap[key];
              if (!proto) return;
              // Update primary Charaka or matching Acharya entry with live AI-searched shlokas
              const srcLower = (aiShlokaRef.sourceBook || '').toLowerCase();
              const matchesThisAcharya =
                (key === 'charaka' && (srcLower.includes('charak') || !srcLower)) ||
                (key === 'sushruta' && srcLower.includes('sushrut')) ||
                (key === 'vagbhata' && (srcLower.includes('ashtang') || srcLower.includes('vagbhat'))) ||
                (key === 'chakradatta' && srcLower.includes('chakra')) ||
                (key === 'sharangadhara' && srcLower.includes('sharang')) ||
                (key === 'kashyapa' && srcLower.includes('kashyap'));

              if (matchesThisAcharya || key === 'charaka') {
                proto.isDirectlyMentioned = true;
                proto.shlokaReference = aiShlokaRef;
                proto.diseaseReference = `${aiShlokaRef.sourceBook} (${aiShlokaRef.chapterAndVerse})`;
                if (aiChikitsaSutra) {
                  proto.chikitsaSutra = aiChikitsaSutra;
                }
                if (aiChikitsaShlokas) {
                  proto.chikitsaShlokas = aiChikitsaShlokas;
                  proto.chikitsaSutraReference =
                    aiChikitsaShlokas[0]?.reference ||
                    `${aiShlokaRef.sourceBook} (${aiShlokaRef.chapterAndVerse})`;
                }
              }
            });
          }

          parsed.ayurvedicAnalysis.acharyaProtocols = acharyaMap;

          // Only use preset fallbacks if AI returned empty arrays/fields
          if (!parsed.ayurvedicAnalysis.shamanaChikitsa?.length) {
            parsed.ayurvedicAnalysis.shamanaChikitsa = baseline.ayurvedicAnalysis.shamanaChikitsa;
          }
          if (!parsed.ayurvedicAnalysis.shodhanaChikitsa?.length) {
            parsed.ayurvedicAnalysis.shodhanaChikitsa = baseline.ayurvedicAnalysis.shodhanaChikitsa;
          }
          if (!parsed.modernMedicineAnalysis.pharmacotherapyStandard?.length) {
            parsed.modernMedicineAnalysis.pharmacotherapyStandard =
              baseline.modernMedicineAnalysis.pharmacotherapyStandard;
          }
          if (!parsed.differentialDiagnosis || !parsed.differentialDiagnosis.competingConditions?.length) {
            parsed.differentialDiagnosis = baseline.differentialDiagnosis;
          }
          parsed.diagnosisSubtype = {
            primaryType:
              parsed.diagnosisSubtype?.primaryType ||
              parsed.ayurvedicAnalysis.vyadhiVinischaya ||
              dName,
            ayurvedicType:
              parsed.diagnosisSubtype?.ayurvedicType ||
              parsed.ayurvedicAnalysis.vyadhiVinischaya,
            modernType:
              parsed.diagnosisSubtype?.modernType ||
              parsed.modernMedicineAnalysis.diagnosisDifferential?.[0] ||
              dName,
            reasoning:
              parsed.diagnosisSubtype?.reasoning ||
              parsed.doctorVerificationSummary ||
              `Diagnosis determined from presenting complaints${query.qaHistory?.length ? ` and ${query.qaHistory.length} interview response(s)` : ''}.`,
            pathyMode: query.pathyMode || 'both',
          };
          parsed.isLiveAI = true;
          return parsed;
        }
      }
    }
  } catch (err) {
    console.warn('Live Gemini API call note (using comprehensive clinical database fallback):', err);
  }

  return getInstantClinicalAnalysis(query);
};

export const getInstantClinicalAnalysis = (query: MedicalCaseQuery): MedicalAnalysisResult => {
  const queryText = (query.diseaseName || query.symptoms || '').toLowerCase();

  const attachProtocols = (res: MedicalAnalysisResult): MedicalAnalysisResult => {
    const clone: MedicalAnalysisResult = JSON.parse(JSON.stringify(res));

    // If the doctor entered patient answers in Prashna Pariksha, dynamically refine Diagnosis & Treatments!
    if (query.prashnaAnswers && query.prashnaAnswers.length > 0) {
      const combinedAnswers = query.prashnaAnswers
        .map((pa) => `${pa.question} -> ${pa.answer}`)
        .join(' | ');
      const ansLower = query.prashnaAnswers.map((pa) => pa.answer.toLowerCase()).join(' ');

      // Check if patient answers point toward a specific competing condition or stage
      let stageNote = 'Refined via Prashna Pariksha';
      if (ansLower.includes('crepitus') || ansLower.includes('stairs') || ansLower.includes('< 30') || ansLower.includes('15 min') || ansLower.includes('warm oil')) {
        stageNote = 'Nirama / Dhatukshayaja Vata Predominance Confirmed on Prashna Pariksha';
      } else if (ansLower.includes('morning stiffness') || ansLower.includes('> 1 hour') || ansLower.includes('> 60') || ansLower.includes('fever') || ansLower.includes('heaviness') || ansLower.includes('oil worsens') || ansLower.includes('yes')) {
        stageNote = 'Active Sama Stage & Pratyatma Lakshana Confirmed on Prashna Pariksha';
      } else if (ansLower.includes('burning') || ansLower.includes('sour') || ansLower.includes('acid') || ansLower.includes('night')) {
        stageNote = 'Pitta-Anubandha / Vidagdha Stage Confirmed on Prashna Pariksha';
      }

      clone.ayurvedicAnalysis.vyadhiVinischaya = `${clone.ayurvedicAnalysis.vyadhiVinischaya} [${stageNote}]`;
      clone.ayurvedicAnalysis.doshaDushya.agni = `${clone.ayurvedicAnalysis.doshaDushya.agni} • Prashna Pariksha Findings: ${combinedAnswers.slice(0, 140)}`;
      clone.doctorVerificationSummary = `UPDATED AFTER PRASHNA PARIKSHA (${query.prashnaAnswers.length} Patient Answers Integrated): ${stageNote}. ${clone.doctorVerificationSummary}`;

      if (clone.differentialDiagnosis?.confirmationProtocol) {
        clone.differentialDiagnosis.confirmationProtocol.ayurvedicConfirmation.confirmatorySigns = [
          `Prashna Pariksha Patient Responses Confirmed: ${combinedAnswers}`,
          ...clone.differentialDiagnosis.confirmationProtocol.ayurvedicConfirmation.confirmatorySigns,
        ];
      }
    }

    const dName = query.diseaseName || clone.ayurvedicAnalysis.vyadhiVinischaya;
    const acharyaMap = getAcharyaProtocols(dName, clone.ayurvedicAnalysis);
    clone.ayurvedicAnalysis.acharyaProtocols = acharyaMap;

    const primaryProto = acharyaMap.charaka?.isDirectlyMentioned
      ? acharyaMap.charaka
      : acharyaMap.chakradatta || acharyaMap.charaka;
    if (primaryProto && primaryProto.shlokaReference?.shlokaSanskrit && primaryProto.shlokaReference.shlokaSanskrit !== 'NA') {
      clone.ayurvedicAnalysis.shlokaReference = primaryProto.shlokaReference;
      clone.ayurvedicAnalysis.chikitsaSutra = primaryProto.chikitsaSutra;
      if (primaryProto.shamanaChikitsa?.length > 0) {
        clone.ayurvedicAnalysis.shamanaChikitsa = primaryProto.shamanaChikitsa;
      }
      if (primaryProto.shodhanaChikitsa?.length > 0) {
        clone.ayurvedicAnalysis.shodhanaChikitsa = primaryProto.shodhanaChikitsa;
      }
    }

    const modernPharm = getModernPharmacologyForDisease(dName, query.symptoms || '');
    clone.modernMedicineAnalysis.pharmacotherapyStandard = modernPharm.pharmacotherapyStandard;
    clone.modernMedicineAnalysis.pathophysiologySummary = modernPharm.pathophysiologySummary;
    clone.modernMedicineAnalysis.textbookReferences = modernPharm.textbookReferences;

    return clone;
  };

  // Fallback pattern matching on classical database
  if (queryText.includes('amavata') || queryText.includes('rheumatoid') || queryText.includes('joint swelling') || queryText.includes('morning stiffness')) {
    return attachProtocols(CLASSICAL_MEDICAL_DATABASE.amavata);
  }
  if (queryText.includes('sandhi') || queryText.includes('osteo') || queryText.includes('crepitus')) {
    return attachProtocols(CLASSICAL_MEDICAL_DATABASE.sandhivata);
  }
  if (queryText.includes('amla') || queryText.includes('acidity') || queryText.includes('gerd') || queryText.includes('heartburn') || queryText.includes('reflux')) {
    return attachProtocols(CLASSICAL_MEDICAL_DATABASE.amlapitta);
  }

  // Generate dynamic clinical response customized for the query
  return attachProtocols(generateCustomClinicalResponse(query));
};

function generateCustomClinicalResponse(query: MedicalCaseQuery): MedicalAnalysisResult {
  const match = CLINICAL_DISEASE_PRESETS.find(
    (p) =>
      (query.diseaseName &&
        (query.diseaseName.toLowerCase().includes(p.ayurvedicName.toLowerCase()) ||
          query.diseaseName.toLowerCase().includes(p.modernName.toLowerCase()) ||
          p.name.toLowerCase().includes(query.diseaseName.toLowerCase()) ||
          (p.id && query.diseaseName.toLowerCase().includes(p.id)))) ||
      (query.symptoms && p.symptoms && query.symptoms.toLowerCase().slice(0, 25) === p.symptoms.toLowerCase().slice(0, 25))
  );

  const disease = query.diseaseName || match?.name || 'Clinical Condition';
  const sym = query.symptoms || match?.symptoms || 'Presenting clinical symptoms';
  const dLower = disease.toLowerCase();

  // Build disease-specific investigations with clear "Why Done / What It Finds" and selective mandatory star marking
  const buildSpecificInvestigations = (): ClinicalInvestigationItem[] => {
    if (dLower.includes('prameha') || dLower.includes('madhumeha') || dLower.includes('diabet')) {
      return [
        {
          testName: 'HbA1c (Glycated Hemoglobin) & Fasting / Post-Prandial Blood Glucose (FBS/PPBS)',
          diagnosticPurpose: 'Confirms chronic hyperglycemia over the preceding 8–12 weeks (HbA1c ≥ 6.5%) and quantifies post-meal insulin resistance.',
          isMandatory: true,
          reference: 'ADA Standards of Care in Diabetes 2024 (Section 2: Diagnosis)',
        },
        {
          testName: 'Complete Urine Examination (Routine & Microalbuminuria / ACR)',
          diagnosticPurpose: 'Detects glycosuria, turbid urine (Prabhuta-Avila Mutrata), and early diabetic nephropathy.',
          isMandatory: true,
          reference: 'ADA 2024 / KDIGO 2024 CKD Screening Guideline',
        },
        {
          testName: 'Fasting Lipid Profile & Serum Creatinine (eGFR)',
          diagnosticPurpose: 'Assesses associated Medodushti (dyslipidemia) and baseline renal filtration capacity.',
          isMandatory: false,
          reference: 'ADA 2024 Cardiovascular & Renal Risk Assessment',
        },
      ];
    }
    if (dLower.includes('kushtha') || dLower.includes('psoriasis') || dLower.includes('eczema') || dLower.includes('vicharchika') || dLower.includes('dadru') || dLower.includes('skin')) {
      return [
        {
          testName: '10% KOH Skin Scraping Mount / Dermoscopy Examination',
          diagnosticPurpose: 'Differentiates fungal dermatophytosis (Dadru - branching hyphae) from non-infectious autoimmune psoriasis (Ekakushtha - Auspitz sign).',
          isMandatory: true,
          reference: 'AAD / IADVL Clinical Dermatology Guidelines',
        },
        {
          testName: 'Complete Blood Count (CBC) with Absolute Eosinophil Count (AEC) & Total Serum IgE',
          diagnosticPurpose: 'Identifies allergic/atopic Rakta-Pitta hypersensitivity and systemic eosinophilia in weeping dermatitis.',
          isMandatory: false,
          reference: 'Rook’s Textbook of Dermatology 9th Ed / AAD Eczema Guideline',
        },
        {
          testName: 'Skin Punch Biopsy (Histopathology)',
          diagnosticPurpose: 'Reserved only for atypical, recalcitrant plaques to confirm epidermal hyperkeratosis or rule out cutaneous malignancy.',
          isMandatory: false,
          reference: 'AAD / NPF Psoriasis Care Guideline',
        },
      ];
    }
    if (dLower.includes('shwasa') || dLower.includes('kasa') || dLower.includes('asthma') || dLower.includes('copd') || dLower.includes('bronch')) {
      return [
        {
          testName: 'Spirometry with Post-Bronchodilator Reversibility (PFT)',
          diagnosticPurpose: 'Measures FEV1/FVC ratio and confirms reversible airway obstruction (>12% & 200mL FEV1 increase in Tamaka Shwasa / Asthma vs fixed COPD).',
          isMandatory: true,
          reference: 'GINA 2024 Global Strategy for Asthma Management & Prevention',
        },
        {
          testName: 'Chest X-Ray (PA View)',
          diagnosticPurpose: 'Rules out parenchymal consolidation (pneumonia), pleural effusion, pulmonary tuberculosis (Rajayakshma), or pneumothorax.',
          isMandatory: true,
          reference: "Harrison's Principles of Internal Medicine 21st Ed — Respiratory Disease",
        },
        {
          testName: 'CBC with Differential Eosinophil Count & Sputum AFB / GeneXpert',
          diagnosticPurpose: 'Evaluates allergic eosinophilic airway inflammation and rules out mycobacterial infection if cough >2 weeks.',
          isMandatory: false,
          reference: 'WHO Tuberculosis Consolidated Guidelines / GINA 2024',
        },
      ];
    }
    if (dLower.includes('pandu') || dLower.includes('kamala') || dLower.includes('yakrit') || dLower.includes('anemia') || dLower.includes('jaundice') || dLower.includes('liver')) {
      return [
        {
          testName: 'Complete Blood Count (CBC), Reticulocyte Count & Peripheral Blood Smear',
          diagnosticPurpose: 'Quantifies hemoglobin deficit, RBC indices (MCV/MCH for microcytic vs macrocytic Pandu), and cellular morphology.',
          isMandatory: true,
          reference: "Harrison's 21st Ed (Ch. 97 Anemia) / Nelson's 22nd Ed (if ≤18 yrs)",
        },
        {
          testName: 'Liver Function Test (Total/Direct Bilirubin, SGOT, SGPT, ALP, Albumin)',
          diagnosticPurpose: 'Differentiates pre-hepatic (hemolytic), hepatic (Koshthukashrita Kamala), and obstructive (Shakhashrita Kamala) jaundice.',
          isMandatory: true,
          reference: "ACG Clinical Guideline / Harrison's 21st Ed (Ch. 49 Jaundice)",
        },
        {
          testName: 'Serum Ferritin, Total Iron Binding Capacity (TIBC) & Vitamin B12',
          diagnosticPurpose: 'Pinpoints depleted iron stores or megaloblastic nutritional deficiency to guide Lauha Kalpana therapy.',
          isMandatory: false,
          reference: 'WHO Guideline on Use of Ferritin Concentrations / ASH',
        },
        {
          testName: 'USG Abdomen & Pelvis (Hepatobiliary Screening)',
          diagnosticPurpose: 'Evaluates liver parenchymal echotexture, hepatosplenomegaly (Yakrit-Pleehodara), and biliary tract patency.',
          isMandatory: false,
          reference: "Davidson's Principles & Practice of Medicine 24th Ed",
        },
      ];
    }
    if (dLower.includes('ashmari') || dLower.includes('mutra') || dLower.includes('stone') || dLower.includes('calculi') || dLower.includes('uti') || dLower.includes('renal')) {
      return [
        {
          testName: 'Urine Routine & Microscopy (Pus Cells, RBCs, Crystals) + Urine Culture',
          diagnosticPurpose: 'Detects microscopic hematuria, crystalluria (oxalate/urate), and causative uropathogens in Mutrakrichra / Ashmari.',
          isMandatory: true,
          reference: 'AAP / ISPN UTI Clinical Guideline (≤18 yrs) & IDSA UTI Guideline (Adults)',
        },
        {
          testName: 'USG KUB (Kidney, Ureter, Bladder) / Non-Contrast CT KUB',
          diagnosticPurpose: 'Directly localizes calculus size, site (renal pelvis/ureteric junction), and rules out obstructive hydronephrosis.',
          isMandatory: true,
          reference: 'AUA / EAU Urolithiasis Guideline 2024',
        },
        {
          testName: 'Renal Function Panel (Serum Creatinine, BUN, Uric Acid, Electrolytes)',
          diagnosticPurpose: 'Assesses glomerular filtration integrity and metabolic hyperuricemia.',
          isMandatory: false,
          reference: 'KDIGO 2024 CKD Evaluation & Management Guideline',
        },
      ];
    }
    if (dLower.includes('gridhrasi') || dLower.includes('sciatica') || dLower.includes('kati') || dLower.includes('disc') || dLower.includes('spondyl')) {
      return [
        {
          testName: 'Lumbosacral / Cervical Spine X-Ray (AP & Lateral Views)',
          diagnosticPurpose: 'Evaluates vertebral alignment, loss of lordosis, intervertebral disc space narrowing, and spondylolisthesis.',
          isMandatory: false,
          reference: 'ACP / APS Low Back Pain Guideline & Apley’s Orthopaedics 10th Ed',
        },
        {
          testName: 'MRI Lumbosacral Spine (if radiculopathy or neurological deficit present)',
          diagnosticPurpose: 'Gold standard to visualize L4-L5 / L5-S1 disc herniation and nerve root compression in Gridhrasi. Mandatory only if red-flag motor weakness or bowel/bladder symptoms exist.',
          isMandatory: false,
          reference: "ACR Appropriateness Criteria — Low Back Pain / Harrison's 21st Ed Ch. 19",
        },
        {
          testName: 'ESR, CRP & HLA-B27 (if young patient with morning back stiffness)',
          diagnosticPurpose: 'Rules out inflammatory axial spondyloarthropathy (Ankylosing Spondylitis) vs mechanical disc prolapse.',
          isMandatory: false,
          reference: 'ASAS / ACR Spondyloarthritis Classification Criteria',
        },
      ];
    }

    // Default selective investigations with clear purpose
    return [
      {
        testName: 'Complete Blood Count (CBC) with Differential & ESR',
        diagnosticPurpose: 'Establishes baseline hematological status, detects occult infection, anemia (Pandu), or systemic inflammatory activity (Sama stage).',
        isMandatory: true,
        reference: "Harrison's Principles of Internal Medicine 21st Ed",
      },
      {
        testName: 'C-Reactive Protein (hs-CRP) & Fasting Blood Glucose',
        diagnosticPurpose: 'Quantifies acute tissue inflammation and rules out underlying metabolic comorbidity affecting tissue healing.',
        isMandatory: false,
        reference: "Harrison's 21st Ed / ACR Inflammation Monitoring Standards",
      },
      {
        testName: 'Baseline Hepatic & Renal Safety Profile (LFT & Serum Creatinine)',
        diagnosticPurpose: 'Ensures normal hepatorenal clearance prior to initiating classical Rasa-Aushadhi or long-term pharmacotherapy.',
        isMandatory: false,
        reference: 'KDIGO 2024 / ACG Drug Safety Monitoring Guideline',
      },
      {
        testName: 'Targeted Organ Ultrasonography / Radiographic Imaging',
        diagnosticPurpose: 'Ordered selectively to confirm structural Srotodushti (organ enlargement, effusion, or mechanical obstruction) when clinically indicated.',
        isMandatory: false,
        reference: "ACR Appropriateness Criteria / Davidson's 24th Ed",
      },
    ];
  };

  return {
    ayurvedicAnalysis: {
      vyadhiVinischaya: disease,
      doshaDushya: {
        dosha: 'Tridoshic assessment: Vata-Pitta / Vata-Kapha Prakopa based on clinical Rogi Pariksha',
        dushya: 'Rasa, Rakta, Mamsa, and localized Srotas',
        agni: 'Deepana-Pachana indicated to alleviate Amadosha and restore Jatharagni',
        srotas: 'Annavaha and Roga-specific Srotas Sanga',
      },
      shlokaReference: {
        shlokaSanskrit: 'दोषाणां समवेतानां विकल्प्यांशांशकल्पनाम् । व्याधेः स्वलक्षणं बुद्ध्वा ततो भैषज्यमाचरेत् ॥',
        shlokaTransliteration: 'Doṣāṇāṁ samavetānāṁ vikalpyāṁśāṁśa-kalpanām | Vyādheḥ svalakṣaṇaṁ buddhvā tato bhaiṣajyam ācaret ||',
        meaning: `By analyzing the specific fractional involvement (Amshamsha Kalpana) of Doshas and Dushyas and confirming the pathognomonic signs (Svalakshana) of ${disease}, the physician institutes targeted Chikitsa.`,
        sourceBook: 'Charaka Samhita / Ashtanga Hridaya',
        chapterAndVerse: 'Chikitsa Sthana (Vyadhi-Vishesha Adhyaya)',
      },
      chikitsaSutra: 'हेतुविपरीतं व्याधिविपरीतं च औषधमाहारं विहारं च प्रयोजयेत् ॥ (Hetu-Viparita, Vyadhi-Viparita Aushadha, Ahara & Vihara)',
      shamanaChikitsa: [
        {
          category: 'Kashaya / Decoction',
          medicineName: 'Amruthotharam Kashayam / Dashamoola Kwatha',
          dosage: '40ml BD before food',
          anupana: 'Warm water with Sunthi churna',
          timing: 'Morning and evening before meals',
          indications: 'Deepana, Pachana, and systemic Srotoshodhana',
        },
        {
          category: 'Churna / Rasayana',
          medicineName: 'Triphala Churna with Yashthimadhu',
          dosage: '3g - 5g at bedtime',
          anupana: 'Lukewarm water or honey',
          timing: 'Bedtime (Ratri)',
          indications: 'Anulomana, Rasayana, and cell cytoprotection',
        },
        {
          category: 'Rasa Aushadhi',
          medicineName: 'Arogyavardhini Vati / Sanjivani Vati',
          dosage: '1 tablet (250mg) BD',
          anupana: 'Warm water or Punarnavadi Kwatha',
          timing: 'After meals',
          indications: 'Yakrit-Pleeha stimulation, digestive fire enhancement, and Ama clearance',
        },
      ],
      shodhanaChikitsa: [
        {
          procedure: 'Mrudu Virechana / Nitya Anulomana',
          indication: 'Safe elimination of localized morbid Doshas.',
          details: 'Haritaki or Eranda Sneha at bedtime with warm water.',
        },
      ],
      paraSurgicalTherapy: {
        therapyName: 'Marma Chikitsa',
        procedureNotes: 'Gentle digital stimulation of corresponding Marma points with medicated herbal oils to release stagnant Prana and relieve localized spasms.',
        siteAndInstruments: 'Padadhara or Kurpara Marma gentle thumb pressure for 18 breaths.',
      },
      pathyaApathya: {
        pathyaAhara: [
          'Warm freshly prepared Laghu Ahara (light food)',
          'Shali (aged rice), Mudga (green gram)',
          'Warm boiled water (Ushnodaka)',
          'Sunthi, Maricha, Pippali in culinary doses',
        ],
        apathyaAhara: [
          'Stale, cold, refrigerated food (Paryushita)',
          'Heavy deep-fried snacks, excessive sweets, and curd at night',
          'Incompatible food combinations (Viruddha Ahara)',
        ],
        viharaRules: [
          'Regular sleep schedule (Nidra before 10:30 PM)',
          'Avoid suppression of natural urges (Vega-Dharana)',
          'Daily 15m Pranayama (Anuloma Viloma)',
        ],
      },
    },
    modernMedicineAnalysis: {
      diagnosisDifferential: match
        ? [
            `${match.modernName} (Primary Confirmed Diagnosis)`,
            ...match.differentials.map((d) => d.condition),
          ]
        : [
            `${disease} (Primary working clinical assessment)`,
            'Secondary inflammatory or metabolic mimic',
            'Functional or neuro-humoral disorder',
          ],
      pathophysiologySummary: getModernPharmacologyForDisease(disease, sym).pathophysiologySummary,
      recommendedInvestigations: buildSpecificInvestigations(),
      pharmacotherapyStandard: getModernPharmacologyForDisease(disease, sym).pharmacotherapyStandard,
      redFlagsAndEmergency: [
        'Sudden severe unremitting pain or high-grade fever with rigors',
        'Altered mental status, syncope, or hemodynamic instability',
        'Shortness of breath or persistent hemoptysis/hematemesis',
      ],
      dietAndNutritionGuidelines: [
        'Balanced macronutrient distribution with anti-inflammatory foods',
        'Adequate hydration (2.5 - 3 Liters daily)',
        'Micronutrient replenishment (Vitamins D3, B12, and Minerals)',
      ],
      textbookReferences: getModernPharmacologyForDisease(disease, sym).textbookReferences,
    },
    differentialDiagnosis: (() => {
      if (match) {
        return {
          confirmationProtocol: {
            targetDisease: `${match.ayurvedicName} (${match.modernName})`,
            ayurvedicConfirmation: {
              pratyatmaLakshana: `Hallmark Rupa correlation: ${sym}`,
              confirmatorySigns: [
                `Direct correlation with patient's presenting symptoms: ${sym}`,
                `Classical Nidana Panchaka alignment in ${match.category} srotas with ${query.prakriti || 'Dosha-Dushya'} involvement.`,
                `Confirmation through Dashavidha & Ashtavidha Pariksha (Nadi, Jihwa, Mala, Mutra, Sparsha).`,
              ],
              therapeuticTrialConfirmation:
                `Upashaya-Anupashaya (Therapeutic Test): Positive symptomatic relief with ${match.ayurvedicName}-specific Shamana/Shodhana confirms the diagnosis and excludes mimic disorders.`,
            },
            modernConfirmation: {
              goldStandardCriteria: `Standard clinical diagnostic criteria for ${match.modernName} correlated with physical examination and symptom duration (${query.duration || match.typicalDuration}).`,
              confirmatoryBiomarkers: buildSpecificInvestigations().map((i) => `${i.testName}: ${i.diagnosticPurpose}`),
            },
            eliminationOfOtherConditions: match.differentials.map((diff) => ({
              competingDisease: diff.condition,
              correlatedSymptoms: `Overlaps with ${match.ayurvedicName} presentation (${sym.slice(0, 75)}...)`,
              whyRuledOut: `Excluded because ${diff.condition} specifically requires: ${diff.differentiatingPoint}`,
              distinguishingSignOrTest: diff.differentiatingPoint,
            })),
          },
          competingConditions: match.differentials.map((diff, idx) => ({
            condition: diff.condition,
            category: idx % 2 === 0 ? 'Ayurvedic (Vyadhi)' : 'Modern (Disease)',
            correlatedSymptoms: `Mimics presenting complaints (${sym.slice(0, 80)}...)`,
            whyNotThisCondition: `Ruled out in favor of ${match.ayurvedicName} because the patient lacks the hallmark feature of ${diff.condition}: ${diff.differentiatingPoint}`,
            pratyatmaLakshana: diff.differentiatingPoint,
            ruleInPoints: `Presence of ${diff.differentiatingPoint}`,
            ruleOutPoints: `Confirmation of ${match.ayurvedicName} (${sym.slice(0, 60)}...) without features of ${diff.condition}`,
            questionsToAsk: match.differentialQuestions,
          })),
          suggestedClinicalQuestions: match.differentialQuestions,
        };
      }

      return {
        confirmationProtocol: {
          targetDisease: disease,
          ayurvedicConfirmation: {
            pratyatmaLakshana: `Pathognomonic clinical correlation with presenting symptoms: ${sym}`,
            confirmatorySigns: [
              `Direct symptom match: ${sym}`,
              `Dosha-Dushya Samprapti localization in the target Srotas with corresponding Agni (${query.agni || 'Mandagni/Vishamagni'}) and Kostha (${query.kostha || 'Kostha'}) pattern.`,
            ],
            therapeuticTrialConfirmation:
              `Upashaya-Anupashaya: Symptomatic improvement upon administering Hetu-Viparita and Vyadhi-Viparita Chikitsa confirms ${disease}.`,
          },
          modernConfirmation: {
            goldStandardCriteria: `Clinical history, physical examination, and targeted biomarker/imaging correlation for ${disease}.`,
            confirmatoryBiomarkers: buildSpecificInvestigations().map((i) => `${i.testName} (${i.diagnosticPurpose})`),
          },
          eliminationOfOtherConditions: [
            {
              competingDisease: 'Sama vs Nirama Avastha Mimic (Ayurvedic Differential)',
              correlatedSymptoms: sym,
              whyRuledOut: 'Differentiated by tongue coating (Sama Jihwa), pulse quality, anorexia, and response to Langhana-Pachana vs Snehana.',
              distinguishingSignOrTest: 'Jihwa Pariksha, Nadi Pariksha & Upashaya therapeutic test',
            },
            {
              competingDisease: 'Secondary Structural / Metabolic Mimic (Modern Differential)',
              correlatedSymptoms: sym,
              whyRuledOut: 'Ruled out via targeted baseline hematological, biochemical, and radiological evaluation.',
              distinguishingSignOrTest: 'CBC, ESR/CRP, Organ Function Panel & Ultrasound/X-Ray',
            },
          ],
        },
        competingConditions: [
          {
            condition: 'Secondary Dhatugata Vata / Pitta-Kapha Avarana',
            category: 'Ayurvedic (Vyadhi)',
            correlatedSymptoms: `Shares presenting complaints: ${sym}`,
            whyNotThisCondition: `Ruled out by evaluating whether pathology is Dhatukshayajanya (degenerative) vs Margavarodhajanya (obstructive) through Upashaya-Anupashaya.`,
            pratyatmaLakshana: 'Deep-seated tissue depletion (Kshaya) or Avarana signs rather than primary Srotas pathology.',
            ruleInPoints: 'Chronicity >6 months, progressive tissue wasting, or classical Avarana Lakshanas.',
            ruleOutPoints: `Direct Pratyatma Lakshana confirmation of ${disease}.`,
            questionsToAsk: [
              'Is there progressive loss of body weight, muscle strength, or skin luster over the past few months?',
              'Does the digestive fire feel erratic (Vishamagni) or sluggish (Mandagni)?',
            ],
          },
          {
            condition: 'Systemic Metabolic or Structural Mimic',
            category: 'Modern (Disease)',
            correlatedSymptoms: `Overlapping clinical symptoms: ${sym}`,
            whyNotThisCondition: `Ruled out when specific laboratory biomarkers and imaging confirm ${disease} and exclude secondary organ pathology.`,
            pratyatmaLakshana: 'Systemic endocrine, infectious, or structural imaging abnormalities outside the primary presentation.',
            ruleInPoints: 'Abnormal organ-specific imaging or acute systemic red flags.',
            ruleOutPoints: `Typical clinical trajectory and confirmatory tests for ${disease}.`,
            questionsToAsk: [
              'Did the onset of complaints coincide with high fever, trauma, or medication changes?',
              'Do symptoms ease significantly with rest or specific posture adjustments?',
            ],
          },
        ],
        suggestedClinicalQuestions: [
          'What was the exact temporal sequence and circumstances surrounding the very first onset of symptoms?',
          'Do the complaints worsen during specific hours of the day (e.g. Vata kala: 2-6 PM/AM, Pitta kala: 10-2 PM/AM, Kapha kala: 6-10 AM/PM)?',
          'Does heat or cold application alleviate the discomfort, or does it aggravate symptoms?',
          'What is the state of Jatharagni (appetite), Kostha (bowel regularity), and sleep quality?',
          'Are there any red-flag signs such as unintended weight loss, nocturnal sweats, or severe unremitting localized pain?',
        ],
      };
    })(),
    doctorVerificationSummary: `Clinical appraisal completed for ${disease}. Ayurvedic treatment protocol prioritizes Deepana-Pachana and Shamana with Amruthotharam Kashayam & Arogyavardhini Vati. Modern investigations suggested with clinical rationale. Confirm prescription upon physical patient examination.`,
  };
}


export interface AIShlokaSearchResult {
  queryTitle: string;
  acharyaAuthority: string;
  diseaseShloka: {
    shlokaSanskrit: string;
    shlokaTransliteration: string;
    meaning: string;
    sourceBook: string;
    chapterAndVerse: string;
  };
  chikitsaSutra: string;
  chikitsaSutraReference: string;
  chikitsaShlokas: {
    title: string;
    reference: string;
    shlokaSanskrit: string;
    shlokaTransliteration: string;
    meaning: string;
  }[];
  isLiveAI?: boolean;
  providerUsed?: string;
  fromCache?: boolean;
}

const SHLOKA_CACHE_KEY = 'ayurveez_shloka_cache_v1';
const SHLOKA_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SHLOKA_CACHE_MAX = 60;

const DIAGNOSIS_CACHE_KEY = 'ayurveez_diag_cache_v1';
const DIAGNOSIS_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DIAGNOSIS_CACHE_MAX = 80;

interface CacheEnvelope<T> {
  v: T;
  ts: number;
}

function readLocalCache<T>(storageKey: string, entryKey: string, ttlMs: number): T | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, CacheEnvelope<T>>;
    const hit = map?.[entryKey];
    if (!hit || !hit.ts || Date.now() - hit.ts > ttlMs) return null;
    return hit.v;
  } catch {
    return null;
  }
}

function writeLocalCache<T>(
  storageKey: string,
  entryKey: string,
  value: T,
  maxEntries: number
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const raw = window.localStorage.getItem(storageKey);
    const map: Record<string, CacheEnvelope<T>> = raw ? JSON.parse(raw) : {};
    map[entryKey] = { v: value, ts: Date.now() };
    const entries = Object.entries(map);
    if (entries.length > maxEntries) {
      entries
        .sort((a, b) => (a[1]?.ts || 0) - (b[1]?.ts || 0))
        .slice(0, entries.length - maxEntries)
        .forEach(([k]) => {
          delete map[k];
        });
    }
    window.localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export const searchShlokasWithAI = async (
  query: string,
  acharya: string = 'all',
  forceRefresh = false
): Promise<AIShlokaSearchResult> => {
  const cleanQuery = query.trim() || 'Jwara / General Vyadhi';
  const cacheEntryKey = `${cleanQuery.toLowerCase().replace(/\s+/g, ' ')}|${acharya.toLowerCase()}`;
  if (!forceRefresh) {
    const cached = readLocalCache<AIShlokaSearchResult>(
      SHLOKA_CACHE_KEY,
      cacheEntryKey,
      SHLOKA_CACHE_TTL_MS
    );
    if (cached && cached.diseaseShloka?.shlokaSanskrit) {
      return { ...cached, fromCache: true };
    }
  }

  try {
    const res = await fetchGeminiWithAuthRetry('/api/gemini/shloka-search', {
      query: cleanQuery,
      acharya,
      forceRefresh,
    });

    if (res.ok) {
      const data = await res.json();
      if (data && data.text) {
        const parsed = JSON.parse(data.text) as AIShlokaSearchResult;
        if (parsed && parsed.diseaseShloka?.shlokaSanskrit) {
          const resultObj: AIShlokaSearchResult = {
            ...parsed,
            isLiveAI: true,
            providerUsed: typeof data.providerUsed === 'string' ? data.providerUsed : undefined,
            fromCache: Boolean(data.fromCache),
          };
          writeLocalCache(SHLOKA_CACHE_KEY, cacheEntryKey, resultObj, SHLOKA_CACHE_MAX);
          return resultObj;
        }
      }
    }
  } catch (err) {
    console.warn('AI Shloka Search API fallback triggered:', err);
  }

  // Fallback to local clinical analysis if offline or API key unavailable
  const fallbackCase = getInstantClinicalAnalysis({ diseaseName: cleanQuery, symptoms: cleanQuery });
  const acharyaKey = acharya === 'all' ? 'charaka' : acharya;
  const proto = fallbackCase.ayurvedicAnalysis.acharyaProtocols?.[acharyaKey];
  const shlokaRef = proto?.shlokaReference || fallbackCase.ayurvedicAnalysis.shlokaReference;

  return {
    queryTitle: fallbackCase.ayurvedicAnalysis.vyadhiVinischaya,
    acharyaAuthority: proto?.acharyaName || 'Classical Samhita',
    diseaseShloka: shlokaRef,
    chikitsaSutra: proto?.chikitsaSutra || fallbackCase.ayurvedicAnalysis.chikitsaSutra,
    chikitsaSutraReference:
      proto?.chikitsaSutraReference || `${shlokaRef.sourceBook} (${shlokaRef.chapterAndVerse})`,
    chikitsaShlokas:
      proto?.chikitsaShlokas && proto.chikitsaShlokas.length > 0
        ? proto.chikitsaShlokas
        : [
            {
              title: '1. Classical Chikitsa Sutra',
              reference: `${shlokaRef.sourceBook} (${shlokaRef.chapterAndVerse})`,
              shlokaSanskrit: shlokaRef.shlokaSanskrit,
              shlokaTransliteration: shlokaRef.shlokaTransliteration,
              meaning: shlokaRef.meaning,
            },
          ],
    isLiveAI: false,
  };
};

// Local clinical interview bank used ONLY when live Gemini backend is unavailable/offline.
// Each question carries its own distinct, medically specific answer options.
function buildOfflineDiagnosticBank(text: string): {
  domain: string;
  baseCandidate: DiagnosticCandidate;
  questions: DiagnosticQuestionItem[];
} {
  const t = text.toLowerCase();

  if (
    t.includes('fever') ||
    t.includes('jwara') ||
    t.includes('pyrexia') ||
    t.includes('chills') ||
    t.includes('rigor') ||
    t.includes('temp')
  ) {
    return {
      domain: 'Fever / Jwara',
      baseCandidate: {
        name: 'Jwara / Acute Febrile Illness',
        typeOrSubtype: 'Type pending pattern confirmation (Sama/Vishama/Paittika vs Viral/Malaria/Enteric/Dengue)',
        ayurvedicType: 'Jwara (differentiating Vatika, Paittika, Kaphaja, Sannipatika & Vishama Jwara)',
        modernType: 'Acute Febrile Illness (differentiating Viral URI, Dengue, Malaria, Enteric Fever, Bacterial/UTI)',
        reasoning:
          'Fever requires confirming the diurnal temperature pattern, chills/rigors, tongue/GI signs, and focal localization to pinpoint the exact Ayurvedic Jwara subtype and modern etiology.',
      },
      questions: [
        {
          id: 'jw_all_1',
          question: 'What is the exact pattern and timing of the fever spikes over 24–72 hours?',
          pathy: 'allopathy',
          purpose: 'Differentiates Enteric, Malaria (Vishama), TB, Dengue & Viral fever',
          options: [
            'Continuous high fever with minimal drop',
            'Step-ladder gradual rise getting higher each day',
            'Alternate-day or every-3rd-day spikes with rigors & heavy sweating',
            'Evening rise with night sweats',
            'Drops after 3 days then returns (saddleback)',
          ],
        },
        {
          id: 'jw_ayu_1',
          question: 'What does the patient feel during the peak of fever (body temperature & sensation)?',
          pathy: 'ayurveda',
          purpose: 'Differentiates Vatika, Paittika, Kaphaja & Sannipatika Jwara',
          options: [
            'Severe bone/joint ache, shivering, dryness & irregular fever (Vatika)',
            'Intense burning, excessive thirst, bitter mouth & red eyes (Paittika)',
            'Heaviness, cold sweats, lethargy, nasal congestion & mild warmth (Kaphaja)',
            'Alternating chills and intense heat with delirium or weakness (Sannipatika)',
          ],
        },
        {
          id: 'jw_ayu_2',
          question: 'How is the tongue coating, appetite (Agni), and taste in the mouth right now?',
          pathy: 'ayurveda',
          purpose: 'Confirms Sama Jwara (acute Ama stage) vs Nirama / Jeerna Jwara',
          options: [
            'Thick white/yellow coated tongue, zero appetite & heaviness (Sama)',
            'Sour or bitter taste, burning stomach & strong thirst (Pitta-Sama)',
            'Clean tongue, mild appetite returning, dryness (Nirama)',
            'Sweetish sticky mouth with excessive salivation (Kapha-Sama)',
          ],
        },
        {
          id: 'jw_all_2',
          question: 'Which localized or associated symptoms accompany this fever?',
          pathy: 'allopathy',
          purpose: 'Localizes Dengue, UTI, Respiratory, Enteric, or Meningeal source',
          options: [
            'Pain behind eyes, severe muscle ache, skin rash or low platelets',
            'Burning urination, foul urine or flank pain',
            'Sore throat, runny nose or productive cough',
            'Abdominal pain, loose stools or coated tongue with relative slow pulse',
            'No localizing signs — only generalized fever and fatigue',
          ],
        },
        {
          id: 'jw_all_3',
          question: 'Are there any mosquito exposure, contaminated water/food, travel, or sick contacts in the past 2 weeks?',
          pathy: 'allopathy',
          purpose: 'Identifies vector-borne (Malaria/Dengue) vs waterborne (Typhoid) vs viral exposure',
          options: [
            'Heavy mosquito exposure or stagnant water nearby',
            'Ate outside food / untreated water recently',
            'Close household contact with viral fever / cough',
            'Recent travel to endemic/forested region',
            'None known',
          ],
        },
        {
          id: 'jw_ayu_3',
          question: 'How many days has the fever lasted and what happens after meals or cold/warm drinks?',
          pathy: 'ayurveda',
          purpose: 'Distinguishes Taruna Jwara (<7 days) vs Madhyama/Jeerna Jwara (>7–12 days)',
          options: [
            'Less than 3 days, worsens with heavy/cold food (Taruna Sama)',
            '4–7 days, thirst relieved by warm boiled water',
            '8–14 days, fluctuating weakness & loss of appetite (Madhyama)',
            'More than 2–3 weeks, emaciation & evening heat (Jeerna / Dhatugata)',
          ],
        },
      ],
    };
  }

  if (
    t.includes('joint') ||
    t.includes('arthritis') ||
    t.includes('amavata') ||
    t.includes('sandhi') ||
    t.includes('knee') ||
    t.includes('gout') ||
    t.includes('vatarakta') ||
    t.includes('stiff')
  ) {
    return {
      domain: 'Joint Pain / Sandhi-Vyadhi',
      baseCandidate: {
        name: 'Joint Arthropathy (Amavata / Sandhivata / Vatarakta)',
        typeOrSubtype: 'Type pending stiffness duration & joint pattern',
        ayurvedicType: 'Differentiating Amavata, Sandhivata, and Vatarakta',
        modernType: 'Differentiating Rheumatoid Arthritis, Osteoarthritis, and Gout',
        reasoning:
          'Morning stiffness duration, small vs weight-bearing joint distribution, and response to oil vs dry heat distinguish Amavata/RA from Sandhivata/OA and Vatarakta/Gout.',
      },
      questions: [
        {
          id: 'jt_all_1',
          question: 'Which joints are affected and how symmetrical is the involvement?',
          pathy: 'allopathy',
          purpose: 'Distinguishes RA (Amavata) vs OA (Sandhivata) vs Gout (Vatarakta)',
          options: [
            'Small joints of both hands & wrists symmetrically',
            'Single great toe, ankle or instep with sudden red swelling',
            'Weight-bearing knees/hips, one or both sides',
            'Lower back/sacroiliac joints radiating to buttock',
            'Migratory pain jumping between different large joints',
          ],
        },
        {
          id: 'jt_all_2',
          question: 'How long does morning joint stiffness last after waking up?',
          pathy: 'allopathy',
          purpose: 'Inflammatory (>60 min) vs Mechanical (<30 min) arthropathy',
          options: [
            'More than 1 hour (improves with gentle movement)',
            '30 to 60 minutes',
            'Less than 15–30 minutes (worsens on walking/stairs)',
            'Worse in the middle of the night waking patient up',
          ],
        },
        {
          id: 'jt_ayu_1',
          question: 'How does the joint pain respond to warm oil massage (Abhyanga) versus dry heat fomentation (Valuka Sweda)?',
          pathy: 'ayurveda',
          purpose: 'Confirms Sama Amavata (oil worsens) vs Nirama Sandhivata (oil relieves)',
          options: [
            'Oil massage WORSENS pain/heaviness; dry heat relieves (Amavata)',
            'Warm sesame/herbal oil massage clearly relieves pain & cracking (Sandhivata)',
            'Cold compress/coolness relieves burning redness (Vatarakta / Pitta)',
            'Both oil and heat worsen throbbing pain',
          ],
        },
        {
          id: 'jt_ayu_2',
          question: 'What digestive and systemic signs occur alongside the joint pain?',
          pathy: 'ayurveda',
          purpose: 'Detects Ama toxicity & systemic Doshic involvement',
          options: [
            'Poor appetite, sluggishness, coated tongue & mild low-grade fever (Sama)',
            'Dry constipation, gas & joint cracking sound (Crepitus / Vata)',
            'Acidity, sour belching & burning sensation in extremities (Pitta-Rakta)',
            'No digestive complaints — only mechanical joint wear',
          ],
        },
      ],
    };
  }

  if (
    t.includes('acid') ||
    t.includes('gastric') ||
    t.includes('amlapitta') ||
    t.includes('burn') ||
    t.includes('reflux') ||
    t.includes('gerd') ||
    t.includes('stomach') ||
    t.includes('ulcer')
  ) {
    return {
      domain: 'Acidity / Amlapitta',
      baseCandidate: {
        name: 'Amlapitta / Acid Peptic Disorder',
        typeOrSubtype: 'Differentiating Urdhwaga vs Adhoga Amlapitta / GERD vs Peptic Ulcer',
        ayurvedicType: 'Amlapitta (Urdhwaga / Adhoga) vs Parinamashoola / Annadrava Shoola',
        modernType: 'GERD vs Functional Dyspepsia vs Gastric/Duodenal Ulcer',
        reasoning:
          'Relation of burning pain to meal timing and upward reflux vs downward bowel symptoms distinguishes Urdhwaga Amlapitta, gastric ulcer, and duodenal ulcer.',
      },
      questions: [
        {
          id: 'gi_all_1',
          question: 'When does the upper abdominal pain or burning reach its peak in relation to meals?',
          pathy: 'allopathy',
          purpose: 'Differentiates Gastric Ulcer, Duodenal Ulcer & GERD',
          options: [
            'Immediately after eating (15–30 min), food worsens it',
            '2–3 hours after meals or at night; eating temporarily relieves it',
            'On lying flat or bending forward after dinner',
            'Constant sour heaviness all day unrelated to meal timing',
          ],
        },
        {
          id: 'gi_ayu_1',
          question: 'In which direction do the acidic symptoms mainly express?',
          pathy: 'ayurveda',
          purpose: 'Distinguishes Urdhwaga (upward) vs Adhoga (downward) Amlapitta',
          options: [
            'Sour/bitter liquid rising to throat, chest burning & nausea (Urdhwaga)',
            'Frequent loose burning stools, thirst & anal burning (Adhoga)',
            'Heavy bloated stomach with foul burps (Kapha-Anubandha)',
            'Dryness, gas & irregular cramping pain (Vata-Anubandha)',
          ],
        },
        {
          id: 'gi_all_2',
          question: 'Are there any alarm features or frequent painkiller / NSAID use?',
          pathy: 'allopathy',
          purpose: 'Rules out GI bleed, H. pylori ulceration & esophageal stricture',
          options: [
            'Takes regular painkillers / NSAIDs / aspirin',
            'Black tarry stools or blood in vomit',
            'Difficulty swallowing solid foods or unexplained weight loss',
            'None of these alarm signs',
          ],
        },
        {
          id: 'gi_ayu_2',
          question: 'Which food or habit most reliably triggers an attack?',
          pathy: 'ayurveda',
          purpose: 'Identifies Nidana (causative factors) for targeted Pathya',
          options: [
            'Spicy, fried, fermented foods & late-night dinners',
            'Excess tea, coffee, or skipping meals / fasting too long',
            'Curd at night, sour pickles & chilled drinks',
            'High stress, anger & irregular sleep',
          ],
        },
      ],
    };
  }

  if (
    t.includes('bleed') ||
    t.includes('epistaxis') ||
    t.includes('raktapitta') ||
    t.includes('nosebleed') ||
    t.includes('purpura')
  ) {
    return {
      domain: 'Bleeding Disorder / Raktapitta',
      baseCandidate: {
        name: 'Raktapitta / Hemorrhagic Presentation',
        typeOrSubtype: 'Differentiating Urdhwaga, Adhoga & Tiryaga Raktapitta vs Local/Systemic Bleeding',
        ayurvedicType: 'Raktapitta (Urdhwaga / Adhoga / Tiryaga)',
        modernType: 'Epistaxis / Bleeding Disorder (evaluating hypertension, coagulopathy, local mucosal fragility)',
        reasoning:
          'Determining bleeding site(s), BP/anticoagulant status, and heat/Pitta triggers pins down Urdhwaga vs systemic Raktapitta and urgent red flags.',
      },
      questions: [
        {
          id: 'rp_all_1',
          question: 'From which site(s) is bleeding occurring and how heavy is it?',
          pathy: 'allopathy',
          purpose: 'Distinguishes local epistaxis vs systemic bleeding diathesis',
          options: [
            'One nostril only, stops within 5–10 minutes with pinching',
            'Both nostrils heavily or recurring multiple times daily',
            'Nosebleeds plus easy bruising, bleeding gums or tiny red skin spots',
            'Coughing or vomiting blood-streaked fluid',
          ],
        },
        {
          id: 'rp_all_2',
          question: 'Does the patient have high blood pressure or take blood-thinning medications?',
          pathy: 'allopathy',
          purpose: 'Rules in hypertensive epistaxis or anticoagulant/NSAID bleeding',
          options: [
            'Known uncontrolled high BP (Hypertension)',
            'Takes Aspirin, Clopidogrel, Warfarin, or DOACs',
            'Recent nasal picking, dry AC air, or trauma',
            'No BP issues and no blood-thinning medicines',
          ],
        },
        {
          id: 'rp_ayu_1',
          question: 'What is the color, odor, and consistency of the blood?',
          pathy: 'ayurveda',
          purpose: 'Identifies Dosha predominance in Raktapitta (Kapha vs Pitta vs Vata)',
          options: [
            'Bright red, warm & flows rapidly (Pitta-Rakta dominant)',
            'Dark blackish/brownish, frothy & thin (Vata-Anubandha)',
            'Thick, sticky, pale red or mixed with mucus (Kapha-Anubandha)',
            'Bluish-purple patches under skin without active flow (Tiryaga)',
          ],
        },
        {
          id: 'rp_ayu_2',
          question: 'What Pitta-aggravating exposures preceded the bleeding?',
          pathy: 'ayurveda',
          purpose: 'Identifies classical Raktapitta Nidana (heat/Pitta etiology)',
          options: [
            'Prolonged direct sun exposure, hot weather or steam',
            'Excessive spicy, salty, sour foods or alcohol',
            'High mental stress, anger, or sleep deprivation',
            'Preceding febrile illness (post-Jwara Raktapitta)',
          ],
        },
      ],
    };
  }

  return {
    domain: 'General Clinical Differentiation',
    baseCandidate: {
      name: text.trim().slice(0, 60) || 'Undifferentiated Clinical Presentation',
      typeOrSubtype: 'Gathering symptom pattern & Dosha subtype to confirm exact diagnosis',
      ayurvedicType: 'Differentiating Dosha predominance & Sama vs Nirama stage',
      modernType: 'Targeted differential diagnosis narrowing based on timeline & associated signs',
      reasoning:
        'Additional clarifying questions on onset/progression, diurnal timing, aggravating/relieving factors, and associated systemic symptoms are required to establish the exact disease subtype.',
    },
    questions: [
      {
        id: 'gn_all_1',
        question: 'How did the primary complaint begin and how has it evolved since onset?',
        pathy: 'allopathy',
        purpose: 'Differentiates acute infectious/vascular vs subacute vs chronic degenerative cause',
        options: [
          'Sudden onset within minutes to hours (acute)',
          'Developed gradually over a few days',
          'Progressive worsening over weeks to months',
          'Comes and goes in repeated episodes (episodic/paroxysmal)',
        ],
      },
      {
        id: 'gn_ayu_1',
        question: 'At what time of day or weather do the symptoms become noticeably worse?',
        pathy: 'ayurveda',
        purpose: 'Pinpoints dominant Dosha (Vata vs Pitta vs Kapha Kala)',
        options: [
          'Afternoon/early morning (2–6 PM/AM) or cold windy weather (Vata)',
          'Midday/midnight (10–2 PM/AM) or hot sunny weather (Pitta)',
          'Morning/evening (6–10 AM/PM) or damp cloudy weather (Kapha)',
          'Immediately after eating heavy meals (Sama/Annavaha)',
        ],
      },
      {
        id: 'gn_ayu_2',
        question: 'How is the patient’s current appetite (Agni), digestion, and bowel pattern (Kostha)?',
        pathy: 'ayurveda',
        purpose: 'Assesses Sama vs Nirama state and Agni status',
        options: [
          'Poor appetite, bloated feeling & coated tongue (Mandagni / Sama)',
          'Sharp hunger, heartburn & loose/frequent stools (Tikshnagni / Pitta)',
          'Irregular appetite, gas & hard constipated stools (Vishamagni / Vata)',
          'Steady normal appetite & well-formed daily stool (Samagni)',
        ],
      },
      {
        id: 'gn_all_2',
        question: 'Are there any systemic warning signs accompanying the main complaint?',
        pathy: 'allopathy',
        purpose: 'Screens for red-flag infectious, inflammatory, or systemic etiology',
        options: [
          'Unexplained fever, chills or night sweats',
          'Unintended weight loss or marked loss of appetite',
          'Breathlessness, chest discomfort or dizziness',
          'Severe localized swelling, numbness or weakness',
          'No systemic warning signs — localized complaint only',
        ],
      },
    ],
  };
}

function refineOfflineCandidateFromHistory(
  base: DiagnosticCandidate,
  qaHistory: DiagnosticQAHistoryItem[]
): DiagnosticCandidate {
  const ansText = qaHistory.map((h) => h.answer.toLowerCase()).join(' | ');
  if (!ansText) return base;

  // Fever / Jwara dynamic subtype inference
  if (base.name.toLowerCase().includes('jwara') || base.name.toLowerCase().includes('febrile')) {
    if (ansText.includes('alternate-day') || ansText.includes('every-3rd-day') || ansText.includes('rigors')) {
      return {
        name: 'Vishama Jwara (Malaria Suspect)',
        typeOrSubtype: 'Vishama Jwara — Tritiyaka / Chaturthaka (P. vivax / P. malariae suspect)',
        ayurvedicType: 'Vishama Jwara (Tritiyaka / Satata — Vata-Kapha predominant paroxysmal fever)',
        modernType: 'Intermittent Febrile Illness — Malaria suspect (confirm via Peripheral Smear / RDT per WHO 2024)',
        reasoning:
          'Periodic alternate-day or every-3rd-day fever spikes with rigors and heavy sweating classically indicate Vishama Jwara (Tritiyaka) and strongly raise suspicion for Malaria.',
      };
    }
    if (ansText.includes('step-ladder') || ansText.includes('outside food') || ansText.includes('relative slow pulse')) {
      return {
        name: 'Enteric Fever / Santata-Sama Jwara',
        typeOrSubtype: 'Typhoid / Enteric Fever suspect (Sama / Santata Jwara)',
        ayurvedicType: 'Santata / Sama Pitta-Vata Jwara (prolonged Agnimandya & Jihwa-liptata)',
        modernType: 'Enteric Fever (Salmonella Typhi) — confirm via Blood Culture (WHO / IDSA)',
        reasoning:
          'Gradual step-ladder fever progression with contaminated food/water exposure or GI coating strongly points toward Enteric Fever and Sama-stage Jwara.',
      };
    }
    if (ansText.includes('behind eyes') || ansText.includes('saddleback') || ansText.includes('platelets') || ansText.includes('skin rash')) {
      return {
        name: 'Dengue / Paittika-Rakta Jwara',
        typeOrSubtype: 'Dengue Fever suspect (Dandaka / Paittika-Raktaja Jwara)',
        ayurvedicType: 'Paittika-Raktaja Jwara with Vatika severe myalgia/bone pain',
        modernType: 'Dengue Viral Fever (confirm via NS1 / IgM ELISA & daily platelet/Hct per WHO 2024)',
        reasoning:
          'Retro-orbital pain, severe muscle/bone ache, biphasic saddleback pattern, or rash/low platelets strongly favor Dengue over routine viral URI.',
      };
    }
    if (ansText.includes('evening rise') || ansText.includes('night sweats') || ansText.includes('more than 2')) {
      return {
        name: 'Jeerna Jwara / Subacute-Chronic Fever',
        typeOrSubtype: 'Jeerna / Dhatugata Jwara (evaluate TB / chronic occult infection)',
        ayurvedicType: 'Jeerna / Dhatugata Jwara (chronic low-grade Vata-Pitta depletion)',
        modernType: 'Subacute Fever (Rule out Pulmonary/Extrapulmonary TB via GeneXpert/AFB & CXR)',
        reasoning:
          'Evening temperature rise with night sweats or duration exceeding 2 weeks requires ruling out Tuberculosis (Rajayakshma) and Jeerna Jwara.',
      };
    }
    if (ansText.includes('burning urination') || ansText.includes('flank pain')) {
      return {
        name: 'Febrile UTI / Pittaja Mutrakrichra-Jwara',
        typeOrSubtype: 'Acute Pyelonephritis / Febrile UTI suspect',
        ayurvedicType: 'Pittaja Mutrakrichra associated with Pitta-Jwara',
        modernType: 'Febrile Urinary Tract Infection (confirm via Urine R/M + Culture per AAP/IDSA)',
        reasoning:
          'Fever accompanied by dysuria or flank tenderness localizes the infection to the Mutravaha Srotas / urinary tract.',
      };
    }
  }

  // Joint Pain dynamic subtype inference
  if (base.name.toLowerCase().includes('arthropathy') || base.name.toLowerCase().includes('joint')) {
    if (ansText.includes('more than 1 hour') || ansText.includes('small joints') || ansText.includes('oil massage worsens')) {
      return {
        name: 'Amavata (Rheumatoid Arthritis)',
        typeOrSubtype: 'Inflammatory Seropositive/Seronegative Polyarthritis — Sama Amavata',
        ayurvedicType: 'Sama Amavata (Vata-Kapha + virulent Ama lodged in Sandhi)',
        modernType: 'Rheumatoid Arthritis suspect (ACR 2021 — test RF, Anti-CCP, ESR, CRP)',
        reasoning:
          'Symmetrical small-joint involvement, morning stiffness >1 hour, and worsening with oil massage are hallmark discriminators of Amavata / RA over mechanical Osteoarthritis.',
      };
    }
    if (ansText.includes('great toe') || ansText.includes('cold compress')) {
      return {
        name: 'Vatarakta (Gouty Arthritis)',
        typeOrSubtype: 'Acute Crystal Synovitis — Uttana/Gambhira Vatarakta (Podagra)',
        ayurvedicType: 'Pitta-Rakta Pradhana Vatarakta',
        modernType: 'Gout / Hyperuricemic Arthritis (ACR/EULAR — Serum Uric Acid & joint aspiration)',
        reasoning:
          'Acute red swelling of the great toe/instep relieved by cooling strongly indicates monosodium urate crystal synovitis (Vatarakta / Gout).',
      };
    }
    if (ansText.includes('cracking sound') || ansText.includes('less than 15') || ansText.includes('oil massage clearly relieves')) {
      return {
        name: 'Sandhivata (Osteoarthritis)',
        typeOrSubtype: 'Degenerative Joint Disease — Nirama Sandhivata (Knee/Hip OA)',
        ayurvedicType: 'Nirama / Dhatukshayaja Sandhivata',
        modernType: 'Osteoarthritis (ACR 2019 — weight-bearing X-Ray AP/Lat)',
        reasoning:
          'Short morning stiffness (<30 min), crepitus, and relief with warm oil massage confirm degenerative Sandhivata (OA) rather than inflammatory Amavata.',
      };
    }
  }

  // Acidity dynamic subtype inference
  if (base.name.toLowerCase().includes('amlapitta') || base.name.toLowerCase().includes('acid')) {
    if (ansText.includes('upward') || ansText.includes('rising to throat') || ansText.includes('lying flat')) {
      return {
        name: 'Urdhwaga Amlapitta (GERD)',
        typeOrSubtype: 'Urdhwaga Amlapitta / Gastroesophageal Reflux Disease',
        ayurvedicType: 'Urdhwaga Amlapitta (Pitta-Kapha upward reflux)',
        modernType: 'GERD (ACG 2022 Guideline — 8-week empiric PPI trial if no alarm signs)',
        reasoning:
          'Positional sour regurgitation worsening on lying flat or bending forward defines Urdhwaga Amlapitta / GERD.',
      };
    }
    if (ansText.includes('2–3 hours after meals') || ansText.includes('eating temporarily relieves')) {
      return {
        name: 'Parinamashoola (Duodenal Ulcer suspect)',
        typeOrSubtype: 'Duodenal Acid Peptic Ulcer / Parinamashoola',
        ayurvedicType: 'Parinamashoola (Pitta-Vata post-digestive mucosal pain)',
        modernType: 'Duodenal Ulcer / H. pylori suspect (ACG Guideline — test H. pylori / endoscopy)',
        reasoning:
          'Epigastric pain peaking 2–3 hours post-meal and eased by eating is the classic signature of Parinamashoola / Duodenal Ulcer.',
      };
    }
  }

  return base;
}

function buildOfflineDiagnosticBankExpanded(text: string): {
  domain: string;
  baseCandidate: DiagnosticCandidate;
  questions: DiagnosticQuestionItem[];
} {
  const t = text.toLowerCase();
  if (t.includes('kasa') || t.includes('shwasa') || t.includes('asthma') || t.includes('cough') || t.includes('wheez') || t.includes('breath')) {
    return {
      domain: 'Respiratory / Kasa-Shwasa',
      baseCandidate: {
        name: 'Kasa / Shwasa (Airway Disorder)',
        typeOrSubtype: 'Differentiating Tamaka Shwasa (Asthma) vs Kaphaja Kasa/Bronchitis vs COPD vs TB',
        ayurvedicType: 'Differentiating Vataja, Pittaja, Kaphaja Kasa & Tamaka Shwasa',
        modernType: 'Differentiating Asthma (GINA 2024), COPD, Acute Bronchitis & Pneumonia/TB',
        reasoning:
          'Sputum character, diurnal timing, wheeze reversibility, and fever/duration distinguish Tamaka Shwasa (Asthma) from infection or chronic airway disease.',
      },
      questions: [
        {
          id: 'rs_all_1',
          question: 'What is the character of the cough and sputum (if any)?',
          pathy: 'allopathy',
          purpose: 'Differentiates dry allergic/asthma cough vs productive bacterial/bronchitis vs TB',
          options: [
            'Dry spasmodic cough worse at night / early morning',
            'Thick white or clear sticky mucus',
            'Yellow/green purulent sputum (bacterial suspicion)',
            'Blood-streaked sputum (hemoptysis — urgent eval)',
          ],
        },
        {
          id: 'rs_ayu_1',
          question: 'At what time of day or season does breathing difficulty or coughing flare most?',
          pathy: 'ayurveda',
          purpose: 'Confirms Tamaka Shwasa (Meghambudaya / Kapha-Vata Kala)',
          options: [
            'Cloudy/damp weather, cold breeze & early morning 2–6 AM (Tamaka)',
            'Immediately after cold drinks, curd, or lying flat at night (Kaphaja)',
            'Midday heat with burning chest sensation (Pittaja)',
            'Constant exertional breathlessness throughout the day',
          ],
        },
        {
          id: 'rs_all_2',
          question: 'Is there audible wheezing or chest tightness that improves on sitting upright or using an inhaler?',
          pathy: 'allopathy',
          purpose: 'Confirms reversible bronchospasm (GINA Asthma hallmark)',
          options: [
            'Clear whistling wheeze relieved by sitting upright / bronchodilator',
            'Mild chest congestion without audible wheezing',
            'Shortness of breath mostly when climbing stairs/walking',
            'No wheeze — throat irritation/post-nasal drip sensation',
          ],
        },
        {
          id: 'rs_ayu_2',
          question: 'Does warm water/spitting out thick phlegm immediately relieve the breathlessness?',
          pathy: 'ayurveda',
          purpose: 'Classical Pratyatma Lakshana of Tamaka Shwasa (Shteevanat Sukham)',
          options: [
            'Yes — immediate relief after expectorating phlegm (Tamaka Shwasa)',
            'No — dry painful coughing leaves chest sore and exhausted (Vataja)',
            'Accompanied by sour taste, burning throat or thirst (Pittaja)',
            'Minimal sputum; mainly nasal block and sneezing',
          ],
        },
        {
          id: 'rs_all_3',
          question: 'How long has the cough lasted and is there fever, night sweats, or smoking/dust exposure?',
          pathy: 'allopathy',
          purpose: 'Screens for Pneumonia, COPD & Tuberculosis (Rajayakshma)',
          options: [
            'Under 7 days with cold/sore throat (likely viral URI)',
            'More than 2–3 weeks with evening fever/weight loss (rule out TB)',
            'Recurring every winter/spring with allergy history (Asthma)',
            'Long-term smoker / heavy occupational dust exposure (COPD)',
          ],
        },
        {
          id: 'rs_ayu_3',
          question: 'How is the patient’s digestion, appetite, and bowel habit during these episodes?',
          pathy: 'ayurveda',
          purpose: 'Checks Udavarta / Amadosha originating from Pittasthana (Tamaka Nidana)',
          options: [
            'Bloating, gas pushing upward & sluggish appetite (Vata-Kapha/Sama)',
            'Good appetite but worsens after heavy oily dinners',
            'Heartburn/acid reflux waking patient at night with cough',
            'Normal digestion with no GI complaints',
          ],
        },
      ],
    };
  }

  return buildOfflineDiagnosticBank(text);
}

function buildHindiOfflineDiagnosticBank(text: string): {
  domain: string;
  baseCandidate: DiagnosticCandidate;
  questions: DiagnosticQuestionItem[];
} {
  const t = text.toLowerCase();
  if (t.includes('jwara') || t.includes('fever') || t.includes('bukhar') || t.includes('dengue') || t.includes('malaria') || t.includes('typhoid')) {
    return {
      domain: 'ज्वर / Fever Differentiation (Hindi)',
      baseCandidate: {
        name: text.trim().slice(0, 60) || 'ज्वर (Fever)',
        typeOrSubtype: 'ज्वर का सटीक प्रकार व उपप्रकार (विषम / संतत / पित्तज / डेंगू / मलेरिया / टायफॉइड) निर्धारित किया जा रहा है',
        ayurvedicType: 'वातज / पित्तज / कफज / विषम ज्वर एवं साम-निराम भेद',
        modernType: 'वायरल, डेंगू, मलेरिया, टायफॉइड या बैक्टीरियल बुखार भेद',
        reasoning: 'बुखार आने का समय, ठंड/कंपकंपी, शरीर दर्द और अवधि के आधार पर सटीक प्रकार और कारण निश्चित होता है।',
      },
      questions: [
        {
          id: 'hi_jw_all_1',
          question: 'बुखार किस पैटर्न या समय पर आता-जाता है?',
          pathy: 'allopathy',
          purpose: 'मलेरिया (विषम ज्वर), टायफॉइड (संतत), और वायरल/डेंगू में अंतर करता है',
          options: [
            'लगातार तेज बुखार (दिनभर बना रहता है)',
            'एक दिन छोड़कर या हर तीसरे दिन तेज ठंड/कंपकंपी के साथ आता है (मलेरिया संदेह)',
            'धीरे-धीरे हर दिन बढ़ता है (टायफॉइड / संतत ज्वर संदेह)',
            'शाम या रात के समय हल्का बुखार और पसीना आता है (जीर्ण ज्वर / टीबी जांच)',
          ],
        },
        {
          id: 'hi_jw_ayu_1',
          question: 'बुखार के साथ कौन से मुख्य लक्षण सबसे अधिक महसूस होते हैं?',
          pathy: 'ayurveda',
          purpose: 'दोष प्रधानता (वात / पित्त / कफ) और साम अवस्था की पहचान',
          options: [
            'तेज सिरदर्द, जोड़ों/हड्डियों में टूटन और सूखा मुंह (वातज / डेंगू संदेह)',
            'आंखों के पीछे दर्द, जलन, प्यास और लाल दाने (पित्तज / रक्तज ज्वर)',
            'जीभ पर सफेद परत, भूख न लगना, भारीपन व जुकाम (कफज / साम ज्वर)',
            'पेशाब में जलन या पेट खराब होना (मूत्रकृच्छ्र / उदर संबद्ध ज्वर)',
          ],
        },
        {
          id: 'hi_jw_all_2',
          question: 'बुखार शुरू होने से पहले कोई विशेष संपर्क, खाना-पानी या यात्रा का इतिहास है?',
          pathy: 'allopathy',
          purpose: 'संक्रमण के सटीक कारण (मच्छर, दूषित पानी, वायरल) का पता लगाता है',
          options: [
            'मच्छरों का अधिक प्रकोप / आस-पास डेंगू या मलेरिया के केस',
            'बाहर का खाना या दूषित पानी पीने के बाद शुरू हुआ',
            'घर या कार्यस्थल में अन्य लोगों को भी सर्दी-खांसी या बुखार है',
            'कोई विशेष बाहरी संपर्क नहीं — अचानक शुरू हुआ',
          ],
        },
        {
          id: 'hi_jw_ayu_2',
          question: 'वर्तमान में रोगी की भूख (अग्नि), प्यास और मल-प्रवृत्ति (कोष्ठ) कैसी है?',
          pathy: 'ayurveda',
          purpose: 'साम बनाम निराम ज्वर और अग्निबल का निर्धारण',
          options: [
            'बिल्कुल भूख नहीं, जी मिचलाना व जीभ पर मोटी परत (मंदाग्नि / साम ज्वर)',
            'अधिक प्यास, कड़वा स्वाद व ढीले दस्त (तीक्ष्णाग्नि / पित्तज)',
            'पेट में गैस, कब्ज व अनियमित भूख (विषमाग्नि / वातज)',
            'सामान्य भूख व साफ मल (समाग्नि / निराम ज्वर)',
          ],
        },
      ],
    };
  }

  if (t.includes('amavata') || t.includes('sandhi') || t.includes('joint') || t.includes('arthritis') || t.includes('gout') || t.includes('pain') || t.includes('dard')) {
    return {
      domain: 'संधि रोग / Joint Pain Differentiation (Hindi)',
      baseCandidate: {
        name: text.trim().slice(0, 60) || 'संधि विकार (Joint Disorder)',
        typeOrSubtype: 'आमवात (RA), संधिवात (OA), या वातरक्त (Gout) के बीच सटीक अंतर',
        ayurvedicType: 'साम आमवात बनाम निराम संधिवात बनाम वातरक्त',
        modernType: 'रूमेटॉइड आर्थराइटिस, ऑस्टियोआर्थराइटिस या गाउट',
        reasoning: 'सुबह की जकड़न की अवधि, प्रभावित जोड़ों की संख्या और तेल मालिश से राहत/वृद्धि प्रमुख निर्धारक हैं।',
      },
      questions: [
        {
          id: 'hi_jp_all_1',
          question: 'सुबह उठने के बाद जोड़ों में जकड़न कितनी देर तक रहती है?',
          pathy: 'allopathy',
          purpose: 'आमवात/RA (>1 घंटा) और संधिवात/OA (<30 मिनट) में अंतर',
          options: [
            '1 घंटे से अधिक समय तक (आमवात / RA संदेह)',
            '15 से 30 मिनट से कम समय तक (संधिवात / OA संदेह)',
            'अचानक रात को पैर के अंगूठे में तेज लाल सूजन व दर्द (वातरक्त / गाउट)',
            'लगातार दर्द बिना किसी सुबह की जकड़न के',
          ],
        },
        {
          id: 'hi_jp_ayu_1',
          question: 'दर्द वाले जोड़ों पर गुनगुने तेल की मालिश (अभ्यंग) या सिंकाई से क्या असर होता है?',
          pathy: 'ayurveda',
          purpose: 'आमवात (तेल से दर्द बढ़ना) बनाम संधिवात (तेल से आराम) की मुख्य परीक्षा',
          options: [
            'तेल मालिश से दर्द और सूजन बढ़ जाती है, सूखी सिंकाई से आराम (साम आमवात)',
            'गर्म तेल मालिश व सिंकाई से तुरंत आराम मिलता है (निराम संधिवात)',
            'ठंडी पट्टी या ठंडे पानी से जलन व दर्द कम होता है (पित्तज वातरक्त)',
            'किसी भी सिंकाई से खास फर्क नहीं पड़ता',
          ],
        },
        {
          id: 'hi_jp_all_2',
          question: 'कौन-कौन से जोड़ प्रभावित हैं और क्या जोड़ों में कट-कट की आवाज (Crepitus) आती है?',
          pathy: 'allopathy',
          purpose: 'प्रभावित जोड़ पैटर्न से रोग का सटीक उपप्रकार पहचानना',
          options: [
            'हाथ-पैर की छोटी उंगलियों के जोड़ दोनों तरफ बराबर (Symmetrical RA)',
            'घुटने या कूल्हे जैसे भार वाले जोड़ों में कट-कट की आवाज (Osteoarthritis)',
            'एक बड़ा जोड़ लाल, गर्म और छूने मात्र से असहनीय दर्द (Gout)',
            'दर्द एक जोड़ से दूसरे जोड़ में घूमता रहता है (Migratory)',
          ],
        },
        {
          id: 'hi_jp_ayu_2',
          question: 'जोड़ों के दर्द के साथ क्या हल्का बुखार, भारीपन या अपच रहता है?',
          pathy: 'ayurveda',
          purpose: 'आम दोष (Agnimandya / Ama) की पुष्टि',
          options: [
            'हाँ — शरीर में भारीपन, आलस्य, अपच और हल्का बुखार (साम आमवात)',
            'केवल जोड़ों में दर्द व सूखापन, पाचन सामान्य है (निराम वात)',
            'त्वचा में जलन, लालिमा व खट्टी डकारें (रक्त-पित्त संबद्ध)',
            'केवल ठंड या बादल वाले मौसम में दर्द बढ़ता है',
          ],
        },
      ],
    };
  }

  return {
    domain: 'सामान्य नैदानिक परीक्षण (Hindi)',
    baseCandidate: {
      name: text.trim().slice(0, 60) || 'रोग परीक्षण',
      typeOrSubtype: 'लक्षणों और दोषानुसार सटीक रोग प्रकार (तीव्र/जीर्ण) की पहचान जारी है',
      ayurvedicType: 'दोष प्रधानता (वात/पित्त/कफ) एवं साम-निराम भेद',
      modernType: 'लक्षित आधुनिक नैदानिक अंतर (Differential Diagnosis)',
      reasoning: 'रोग की शुरुआत, बढ़ने का समय, अग्नि/कोष्ठ स्थिति और सहवर्ती लक्षणों से सटीक निदान व उपप्रकार तय होता है।',
    },
    questions: [
      {
        id: 'hi_gn_all_1',
        question: 'यह मुख्य शिकायत कैसे शुरू हुई और अब तक कैसे बढ़ी है?',
        pathy: 'allopathy',
        purpose: 'तीव्र (Acute) बनाम जीर्ण (Chronic) एवं कारण का निर्धारण',
        options: [
          'अचानक कुछ घंटों के भीतर शुरू हुई (तीव्र / Acute)',
          'पिछले कुछ दिनों में धीरे-धीरे बढ़ी है',
          'कई हफ्तों या महीनों से धीरे-धीरे बढ़ रही है (जीर्ण / Chronic)',
          'बार-बार ठीक होकर फिर से हो जाती है (Episodic)',
        ],
      },
      {
        id: 'hi_gn_ayu_1',
        question: 'दिन के किस समय या मौसम में यह तकलीफ सबसे अधिक बढ़ती है?',
        pathy: 'ayurveda',
        purpose: 'प्रधान दोष (वात / पित्त / कफ काल) की सटीक पहचान',
        options: [
          'दोपहर/सुबह तड़के (2–6 बजे) या ठंडी हवा में (वात प्रधान)',
          'दोपहर/आधी रात (10–2 बजे) या गर्मी/धूप में (पित्त प्रधान)',
          'सुबह/शाम (6–10 बजे) या सीलन/बादल में (कफ प्रधान)',
          'भारी भोजन करने के तुरंत बाद (साम / अन्नवह स्रोतस)',
        ],
      },
      {
        id: 'hi_gn_ayu_2',
        question: 'रोगी की भूख (अग्नि), पाचन और मल-प्रवृत्ति (कोष्ठ) अभी कैसी है?',
        pathy: 'ayurveda',
        purpose: 'साम-निराम अवस्था और अग्नि का आकलन',
        options: [
          'भूख कम, पेट भारी/अफारा व जीभ पर परत (मंदाग्नि / साम)',
          'तेज भूख, सीने में जलन व पतला/बार-बार मल (तीक्ष्णाग्नि / पित्त)',
          'अनियमित भूख, गैस व कठोर कब्ज (विषमाग्नि / वात)',
          'सामान्य भूख व साफ दैनिक मल (समाग्नि)',
        ],
      },
      {
        id: 'hi_gn_all_2',
        question: 'क्या इस मुख्य शिकायत के साथ कोई अन्य गंभीर लक्षण (Red Flags) भी हैं?',
        pathy: 'allopathy',
        purpose: 'संक्रमण, सूजन या किसी गंभीर रोग के संकेतों की जांच',
        options: [
          'बिना कारण बुखार, ठंड या रात में पसीना आना',
          'वजन कम होना या भूख बिल्कुल समाप्त होना',
          'सांस फूलना, सीने में दबाव या चक्कर आना',
          'कोई गंभीर सहवर्ती लक्षण नहीं — केवल स्थानीय समस्या',
        ],
      },
    ],
  };
}

export const runAdaptiveDiagnosticInterview = async (
  req: DiagnosticInterviewRequest
): Promise<DiagnosticInterviewResponse> => {
  const language: DiagnosticLanguage = req.language === 'hi' ? 'hi' : 'en';
  const askedSet = new Set(req.qaHistory.map((h) => h.question.trim().toLowerCase()));
  const bank =
    language === 'hi'
      ? buildHindiOfflineDiagnosticBank(`${req.diseaseHint || ''} ${req.symptoms || ''}`)
      : buildOfflineDiagnosticBankExpanded(`${req.diseaseHint || ''} ${req.symptoms || ''}`);
  const filteredOffline = bank.questions.filter((q) => {
    if (askedSet.has(q.question.trim().toLowerCase())) return false;
    if (req.pathyMode === 'ayurveda') return q.pathy === 'ayurveda' || q.pathy === 'both';
    if (req.pathyMode === 'allopathy') return q.pathy === 'allopathy' || q.pathy === 'both';
    return true;
  });
  const totalForPathy = bank.questions.filter((q) => {
    if (req.pathyMode === 'ayurveda') return q.pathy === 'ayurveda' || q.pathy === 'both';
    if (req.pathyMode === 'allopathy') return q.pathy === 'allopathy' || q.pathy === 'both';
    return true;
  }).length;
  const refinedCandidate =
    language === 'hi'
      ? bank.baseCandidate
      : refineOfflineCandidateFromHistory(bank.baseCandidate, req.qaHistory);

  const isOneByOne = req.oneByOne ?? true;

  // 1. Instant Shared Diagnostic Flow Cache / Code DB Lookup (skips AI latency for repeat diseases)
  const cacheQueryKey = (req.diseaseHint && req.diseaseHint.trim().length >= 3)
    ? req.diseaseHint
    : (req.symptoms && req.symptoms.trim().length >= 3 ? req.symptoms : '');
  if (!req.forceFreshAI && cacheQueryKey) {
    const cachedFlow = await loadDiagnosticFlow(cacheQueryKey, req.pathyMode, language);
    if (cachedFlow && cachedFlow.questions.length > 0) {
      const picked = pickNextCachedQuestion(cachedFlow, req.qaHistory, req.pathyMode);
      const unaskedCached = cachedFlow.questions.filter((q) => {
        if (!q?.question || askedSet.has(q.question.trim().toLowerCase())) return false;
        if (req.pathyMode === 'ayurveda') return q.pathy === 'ayurveda' || q.pathy === 'both';
        if (req.pathyMode === 'allopathy') return q.pathy === 'allopathy' || q.pathy === 'both';
        return true;
      });
      const totalCached = Math.max(cachedFlow.questions.length, req.qaHistory.length + unaskedCached.length);
      const matchedSubtype = picked?.matchedSubtype || cachedFlow.confirmedSubtypes?.[0];
      const cachedConf = picked
        ? Math.min(80, 35 + Math.round((req.qaHistory.length / Math.max(1, totalCached)) * 55))
        : 92;

      if (unaskedCached.length > 0 && cachedConf < 82) {
        const cachedBatch = isOneByOne
          ? [picked?.question || unaskedCached[0]]
          : unaskedCached.slice(0, 2);
        return {
          round: req.round,
          pathyMode: req.pathyMode,
          workingHypothesis:
            picked?.branchHint?.subtypeHint ||
            matchedSubtype?.typeOrSubtype ||
            cachedFlow.diseaseLabel,
          confidencePercent: cachedConf,
          readyForDiagnosis: false,
          exhausted: false,
          totalEstimatedQuestions: Math.min(6, Math.max(2, totalCached)),
          primaryDiagnosisCandidate: {
            name: cachedFlow.diseaseLabel,
            typeOrSubtype:
              picked?.branchHint?.subtypeHint ||
              matchedSubtype?.typeOrSubtype ||
              refinedCandidate.typeOrSubtype,
            ayurvedicType: matchedSubtype?.ayurvedicType || refinedCandidate.ayurvedicType,
            modernType: matchedSubtype?.modernType || refinedCandidate.modernType,
            reasoning:
              picked?.branchHint?.reasoningHint ||
              matchedSubtype?.reasoning ||
              `Reusing saved follow-up decision tree for ${cachedFlow.diseaseLabel} (previously used ${cachedFlow.hitCount || 1}x).`,
          },
          nextQuestions: cachedBatch.length > 0 ? cachedBatch : picked ? [picked.question] : unaskedCached.slice(0, 1),
          isLiveAI: true,
          source: 'cached_flow',
        };
      }

      // Stored flow finished all distinguishing questions -> confirm immediately!
      if (!picked && req.qaHistory.length > 0) {
        return {
          round: req.round,
          pathyMode: req.pathyMode,
          workingHypothesis: matchedSubtype?.typeOrSubtype || cachedFlow.diseaseLabel,
          confidencePercent: 92,
          readyForDiagnosis: true,
          exhausted: true,
          totalEstimatedQuestions: totalCached,
          primaryDiagnosisCandidate: {
            name: cachedFlow.diseaseLabel,
            typeOrSubtype: matchedSubtype?.typeOrSubtype || refinedCandidate.typeOrSubtype,
            ayurvedicType: matchedSubtype?.ayurvedicType || refinedCandidate.ayurvedicType,
            modernType: matchedSubtype?.modernType || refinedCandidate.modernType,
            reasoning:
              matchedSubtype?.reasoning ||
              `All saved distinguishing questions for ${cachedFlow.diseaseLabel} are complete.`,
          },
          nextQuestions: [],
          isLiveAI: true,
          source: 'cached_flow',
        };
      }
    }
  }

  try {
    const res = await fetchGeminiWithAuthRetry('/api/gemini/diagnostic-interview', {
      ...req,
      language,
      oneByOne: isOneByOne,
    });

    if (res.ok) {
      const data = await res.json();
      if (data?.text) {
        const parsed = JSON.parse(data.text) as Partial<DiagnosticInterviewResponse>;
        const rawQuestions = Array.isArray(parsed.nextQuestions) ? parsed.nextQuestions : [];
        const normalizedQuestions: DiagnosticQuestionItem[] = rawQuestions
          .filter((q) => q && typeof q.question === 'string' && q.question.trim())
          .filter((q) => !askedSet.has(q.question.trim().toLowerCase()))
          .map((q, idx) => ({
            id: q.id || `ai_r${req.round}_${idx + 1}`,
            question: q.question.trim(),
            pathy:
              q.pathy === 'ayurveda' || q.pathy === 'allopathy' || q.pathy === 'both'
                ? q.pathy
                : req.pathyMode === 'allopathy'
                  ? 'allopathy'
                  : 'ayurveda',
            purpose: q.purpose || 'Narrows differential diagnosis & exact subtype',
            options:
              Array.isArray(q.options) && q.options.length > 0
                ? q.options.map((o) => String(o).trim()).filter(Boolean)
                : [
                    'Describe exact onset and pattern',
                    'Worsens with activity / triggers',
                    'Present at rest / continuous',
                    'Not currently noticed',
                  ],
          }));

        const conf =
          typeof parsed.confidencePercent === 'number'
            ? Math.max(0, Math.min(100, Math.round(parsed.confidencePercent)))
            : Math.min(92, 28 + req.qaHistory.length * 16);
        const confirmedByAI =
          Boolean(parsed.readyForDiagnosis) ||
          conf >= 82 ||
          req.round >= 6 ||
          normalizedQuestions.length === 0;
        const rawAcuity = parsed.primaryDiagnosisCandidate?.acuity;
        const acuity =
          rawAcuity === 'Acute' || rawAcuity === 'Subacute' || rawAcuity === 'Chronic'
            ? rawAcuity
            : undefined;
        const candidate: DiagnosticCandidate = {
          name: parsed.primaryDiagnosisCandidate?.name || req.diseaseHint || 'Working Diagnosis',
          typeOrSubtype:
            parsed.primaryDiagnosisCandidate?.typeOrSubtype || 'Refining exact subtype',
          acuity,
          ayurvedicType: parsed.primaryDiagnosisCandidate?.ayurvedicType,
          modernType: parsed.primaryDiagnosisCandidate?.modernType,
          reasoning:
            parsed.primaryDiagnosisCandidate?.reasoning ||
            'Working impression updated based on symptoms and collected answers.',
        };

        // Persist de-identified AI questions & branches so future patients reuse them instantly
        const nextBatch = confirmedByAI
          ? []
          : isOneByOne
            ? normalizedQuestions.slice(0, 1)
            : normalizedQuestions.slice(0, 2);
        void saveDiagnosticFlowUpdate({
          diseaseHint: req.diseaseHint || candidate.name,
          diseaseLabel: candidate.name,
          pathyMode: req.pathyMode,
          language,
          askedQuestions: nextBatch,
          qaHistory: req.qaHistory,
          confirmedCandidate: confirmedByAI ? candidate : null,
          persistRemote: true,
        });

        return {
          round: typeof parsed.round === 'number' ? parsed.round : req.round,
          pathyMode: req.pathyMode,
          workingHypothesis:
            parsed.workingHypothesis ||
            candidate.typeOrSubtype ||
            'Evaluating presenting complaints and subtype',
          confidencePercent: confirmedByAI ? Math.max(conf, 84) : conf,
          readyForDiagnosis: confirmedByAI,
          exhausted: confirmedByAI,
          totalEstimatedQuestions: confirmedByAI
            ? Math.max(1, req.qaHistory.length)
            : Math.max(6, req.qaHistory.length + 1),
          primaryDiagnosisCandidate: candidate,
          nextQuestions: nextBatch,
          isLiveAI: true,
          source: 'live_ai',
        };
      }
      return {
        round: req.round,
        pathyMode: req.pathyMode,
        workingHypothesis: refinedCandidate.typeOrSubtype,
        confidencePercent: 86,
        readyForDiagnosis: true,
        exhausted: true,
        totalEstimatedQuestions: Math.max(1, req.qaHistory.length),
        primaryDiagnosisCandidate: refinedCandidate,
        nextQuestions: [],
        isLiveAI: false,
        source: 'offline',
        errorMessage: 'AI returned an empty response. Ready to confirm diagnosis.',
      };
    }

    const errJson = await res.json().catch(() => null);
    const errMsg =
      errJson?.error || `Live AI diagnostic service unavailable (HTTP ${res.status}).`;

    // Strictly return UNASKED next question(s); stop once subtype confidence >= 82 or bank finished
    const offlineConf =
      filteredOffline.length === 0
        ? 92
        : Math.min(90, 28 + Math.round((req.qaHistory.length / Math.max(1, totalForPathy)) * 62));
    const offlineConfirmed = filteredOffline.length === 0 || offlineConf >= 82;
    const nextBatch = offlineConfirmed
      ? []
      : isOneByOne
        ? filteredOffline.slice(0, 1)
        : filteredOffline.slice(0, 2);

    return {
      round: req.round,
      pathyMode: req.pathyMode,
      workingHypothesis: refinedCandidate.typeOrSubtype,
      confidencePercent: offlineConfirmed ? Math.max(offlineConf, 84) : offlineConf,
      readyForDiagnosis: offlineConfirmed,
      exhausted: offlineConfirmed,
      totalEstimatedQuestions: Math.max(1, totalForPathy),
      primaryDiagnosisCandidate: refinedCandidate,
      nextQuestions: nextBatch,
      isLiveAI: false,
      source: 'offline',
      errorMessage: `${errMsg} Using offline step-by-step subtype questions.`,
    };
  } catch (err) {
    const offlineConf =
      filteredOffline.length === 0
        ? 92
        : Math.min(90, 28 + Math.round((req.qaHistory.length / Math.max(1, totalForPathy)) * 62));
    const offlineConfirmed = filteredOffline.length === 0 || offlineConf >= 82;
    const nextBatch = offlineConfirmed
      ? []
      : isOneByOne
        ? filteredOffline.slice(0, 1)
        : filteredOffline.slice(0, 2);
    const errText = err instanceof Error ? err.message : 'Network error';
    return {
      round: req.round,
      pathyMode: req.pathyMode,
      workingHypothesis: refinedCandidate.typeOrSubtype,
      confidencePercent: offlineConfirmed ? Math.max(offlineConf, 84) : offlineConf,
      readyForDiagnosis: offlineConfirmed,
      exhausted: offlineConfirmed,
      totalEstimatedQuestions: Math.max(1, totalForPathy),
      primaryDiagnosisCandidate: refinedCandidate,
      nextQuestions: nextBatch,
      isLiveAI: false,
      source: 'offline',
      errorMessage: `Live AI unreachable (${errText}). Using offline step-by-step subtype questions.`,
    };
  }
};

export interface ClinicalImageAnalysisResult {
  imageQuality: 'good' | 'limited' | 'unclear';
  imageQualityNote: string;
  visualFindings: string[];
  symptomCorrelation: string;
  primaryImpression: {
    conditionName: string;
    ayurvedicName: string;
    modernName: string;
    confidencePercent: number;
    reasoning: string;
  };
  differentials: Array<{
    conditionName: string;
    ayurvedicName: string;
    modernName: string;
    confidencePercent: number;
    whyConsider: string;
  }>;
  questionsToConfirm: string[];
  recommendedInvestigations: string[];
  redFlags: string[];
  suggestedSummaryForSymptoms: string;
  clinicalDisclaimer: string;
}

export interface ClinicalImageAnalysisRequest {
  imageDataUrl: string;
  symptoms?: string;
  duration?: string;
  diseaseHint?: string;
  patientAge?: number | string;
  patientGender?: string;
  prakriti?: string;
  agni?: string;
  kostha?: string;
  notes?: string;
}

export async function analyzeClinicalImage(
  req: ClinicalImageAnalysisRequest
): Promise<ClinicalImageAnalysisResult> {
  const res = await fetchGeminiWithAuthRetry('/api/gemini/analyze-image', req);

  const rawText = await res.text().catch(() => '');
  let data: { error?: string; analysis?: Record<string, unknown>; text?: string } | null = null;
  if (rawText.trim()) {
    try {
      data = JSON.parse(rawText) as {
        error?: string;
        analysis?: Record<string, unknown>;
        text?: string;
      };
    } catch {
      const compact = rawText
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 180);
      if (!res.ok) {
        throw new Error(
          `Could not analyze clinical image (HTTP ${res.status}): ${
            compact || 'Unexpected non-JSON response from server.'
          }`
        );
      }
    }
  }
  if (!res.ok) {
    throw new Error(
      data?.error || `Could not analyze clinical image (HTTP ${res.status}).`
    );
  }

  const analysis = data?.analysis ?? (typeof data?.text === 'string' ? JSON.parse(data.text) : null);
  if (!analysis || typeof analysis !== 'object') {
    throw new Error('Image analysis returned an unexpected response.');
  }

  const primary = (analysis.primaryImpression || {}) as Record<string, unknown>;
  return {
    imageQuality:
      analysis.imageQuality === 'good' ||
      analysis.imageQuality === 'limited' ||
      analysis.imageQuality === 'unclear'
        ? analysis.imageQuality
        : 'limited',
    imageQualityNote: String(analysis.imageQualityNote || '').trim(),
    visualFindings: Array.isArray(analysis.visualFindings)
      ? analysis.visualFindings.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [],
    symptomCorrelation: String(analysis.symptomCorrelation || '').trim(),
    primaryImpression: {
      conditionName: String(primary.conditionName || 'Undetermined pattern').trim(),
      ayurvedicName: String(primary.ayurvedicName || '').trim(),
      modernName: String(primary.modernName || '').trim(),
      confidencePercent: Math.max(0, Math.min(100, Math.round(Number(primary.confidencePercent) || 0))),
      reasoning: String(primary.reasoning || '').trim(),
    },
    differentials: Array.isArray(analysis.differentials)
      ? analysis.differentials
          .filter((d: unknown) => d && typeof d === 'object')
          .map((d: Record<string, unknown>) => ({
            conditionName: String(d.conditionName || '').trim(),
            ayurvedicName: String(d.ayurvedicName || '').trim(),
            modernName: String(d.modernName || '').trim(),
            confidencePercent: Math.max(0, Math.min(100, Math.round(Number(d.confidencePercent) || 0))),
            whyConsider: String(d.whyConsider || '').trim(),
          }))
          .filter((d: { conditionName: string }) => Boolean(d.conditionName))
      : [],
    questionsToConfirm: Array.isArray(analysis.questionsToConfirm)
      ? analysis.questionsToConfirm.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [],
    recommendedInvestigations: Array.isArray(analysis.recommendedInvestigations)
      ? analysis.recommendedInvestigations.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [],
    redFlags: Array.isArray(analysis.redFlags)
      ? analysis.redFlags.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [],
    suggestedSummaryForSymptoms: String(analysis.suggestedSummaryForSymptoms || '').trim(),
    clinicalDisclaimer: String(
      analysis.clinicalDisclaimer ||
        'AI visual decision support only. Confirm by direct clinical examination and appropriate tests before prescribing.'
    ).trim(),
  };
}

export interface SuspectedDiagnosisSuggestion {
  diseaseName: string;
  ayurvedicName: string;
  modernName: string;
  acuity: 'Acute' | 'Subacute' | 'Chronic' | 'Undetermined';
  confidencePercent: number;
  reasoning: string;
  providerUsed?: string;
  fromCache?: boolean;
}

export interface AiProviderStatusItem {
  id: 'gemini' | 'groq' | 'openrouter' | 'anthropic' | 'openai';
  label: string;
  envVar: string;
  configured: boolean;
  freeTier: boolean;
  model: string;
  note: string;
}

export async function fetchAiProvidersStatus(): Promise<{
  providers: AiProviderStatusItem[];
  routing?: {
    aiMultiProviderEnabled: boolean;
    aiPrimaryProvider: AiProviderStatusItem['id'];
    aiEnabledProviders: AiProviderStatusItem['id'][];
  };
}> {
  const headers = await getAuthHeaders(false);
  let res = await fetch('/api/ai/status', { method: 'GET', headers });
  if (res.status === 401 && auth.currentUser) {
    const freshHeaders = await getAuthHeaders(true);
    res = await fetch('/api/ai/status', { method: 'GET', headers: freshHeaders });
  }
  const data = (await res.json().catch(() => ({}))) as {
    providers?: AiProviderStatusItem[];
    routing?: {
      aiMultiProviderEnabled: boolean;
      aiPrimaryProvider: AiProviderStatusItem['id'];
      aiEnabledProviders: AiProviderStatusItem['id'][];
    };
    error?: string;
  };
  if (!res.ok || !Array.isArray(data.providers)) {
    throw new Error(data.error || `Could not check AI status (HTTP ${res.status}).`);
  }
  return { providers: data.providers, routing: data.routing };
}

function buildDiagnosisCacheKey(req: {
  appointmentId?: string;
  symptoms: string;
  duration?: string;
  notes?: string;
  patientAge?: number | string;
  patientGender?: string;
  prakriti?: string;
  agni?: string;
  kostha?: string;
}): { aptKey: string | null; symptomKey: string } {
  const clean = (v?: string | number) =>
    String(v ?? '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
  const symptomKey = `sx:${[
    clean(req.symptoms),
    clean(req.duration),
    clean(req.patientAge),
    clean(req.patientGender),
    clean(req.prakriti),
    clean(req.agni),
    clean(req.kostha),
    clean(req.notes),
  ]
    .join('|')
    .slice(0, 500)}`;
  const aptId = clean(req.appointmentId);
  return { aptKey: aptId ? `apt:${aptId}|${symptomKey.slice(0, 120)}` : null, symptomKey };
}

export async function suggestSuspectedDiagnosis(req: {
  appointmentId?: string;
  forceRefresh?: boolean;
  symptoms: string;
  duration?: string;
  notes?: string;
  patientAge?: number | string;
  patientGender?: string;
  prakriti?: string;
  agni?: string;
  kostha?: string;
}): Promise<SuspectedDiagnosisSuggestion> {
  const { aptKey, symptomKey } = buildDiagnosisCacheKey(req);
  if (!req.forceRefresh) {
    // 1. Appointment / exact local cache
    const hitByApt = aptKey
      ? readLocalCache<SuspectedDiagnosisSuggestion>(
          DIAGNOSIS_CACHE_KEY,
          aptKey,
          DIAGNOSIS_CACHE_TTL_MS
        )
      : null;
    if (hitByApt?.diseaseName) {
      return { ...hitByApt, fromCache: true };
    }
    const hitBySymptoms = readLocalCache<SuspectedDiagnosisSuggestion>(
      DIAGNOSIS_CACHE_KEY,
      symptomKey,
      DIAGNOSIS_CACHE_TTL_MS
    );
    if (hitBySymptoms?.diseaseName) {
      return { ...hitBySymptoms, fromCache: true };
    }

    // 2. Bundled static code memory (instant, 0 DB/AI cost)
    const seedHit = findSeedSymptomDiagnosis(req.symptoms);
    if (seedHit?.diseaseName) {
      const seedRes: SuspectedDiagnosisSuggestion = {
        diseaseName: seedHit.diseaseName,
        ayurvedicName: seedHit.ayurvedicName || '',
        modernName: seedHit.modernName || '',
        acuity: seedHit.acuity || 'Undetermined',
        confidencePercent: 85,
        reasoning: seedHit.reasoning || 'Matched from built-in diagnostic memory.',
        providerUsed: 'Code Memory',
        fromCache: true,
      };
      if (aptKey) writeLocalCache(DIAGNOSIS_CACHE_KEY, aptKey, seedRes, DIAGNOSIS_CACHE_MAX);
      writeLocalCache(DIAGNOSIS_CACHE_KEY, symptomKey, seedRes, DIAGNOSIS_CACHE_MAX);
      return seedRes;
    }

    // 3. Shared de-identified Firestore symptom memory (reuses verified/learned cases across doctors)
    const memHit = await lookupSymptomDiagnosisMemory(req.symptoms);
    if (memHit?.diseaseName) {
      const memRes: SuspectedDiagnosisSuggestion = {
        diseaseName: memHit.diseaseName,
        ayurvedicName: memHit.ayurvedicName || '',
        modernName: memHit.modernName || '',
        acuity: memHit.acuity || 'Undetermined',
        confidencePercent: memHit.verified ? 88 : 74,
        reasoning:
          memHit.reasoning ||
          (memHit.verified
            ? 'Matched from verified clinic diagnostic memory.'
            : 'Matched from previously learned diagnostic memory.'),
        providerUsed: memHit.verified ? 'Verified Memory' : 'Memory',
        fromCache: true,
      };
      if (aptKey) writeLocalCache(DIAGNOSIS_CACHE_KEY, aptKey, memRes, DIAGNOSIS_CACHE_MAX);
      writeLocalCache(DIAGNOSIS_CACHE_KEY, symptomKey, memRes, DIAGNOSIS_CACHE_MAX);
      return memRes;
    }
  }

  const res = await fetchGeminiWithAuthRetry('/api/gemini/suggest-diagnosis', req);
  const data = (await res.json().catch(() => ({}))) as Partial<SuspectedDiagnosisSuggestion> & {
    error?: string;
  };
  if (!res.ok || !data?.diseaseName) {
    throw new Error(data?.error || `Could not suggest suspected diagnosis (HTTP ${res.status}).`);
  }
  const result: SuspectedDiagnosisSuggestion = {
    diseaseName: String(data.diseaseName).trim(),
    ayurvedicName: String(data.ayurvedicName || '').trim(),
    modernName: String(data.modernName || '').trim(),
    acuity:
      data.acuity === 'Acute' || data.acuity === 'Subacute' || data.acuity === 'Chronic'
        ? data.acuity
        : 'Undetermined',
    confidencePercent:
      typeof data.confidencePercent === 'number'
        ? Math.max(0, Math.min(100, Math.round(data.confidencePercent)))
        : 55,
    reasoning: String(data.reasoning || '').trim(),
    providerUsed: typeof data.providerUsed === 'string' ? data.providerUsed : undefined,
    fromCache: Boolean(data.fromCache),
  };

  if (aptKey) {
    writeLocalCache(DIAGNOSIS_CACHE_KEY, aptKey, result, DIAGNOSIS_CACHE_MAX);
  }
  writeLocalCache(DIAGNOSIS_CACHE_KEY, symptomKey, result, DIAGNOSIS_CACHE_MAX);

  // Learn this de-identified pattern into shared Firestore memory for future instant reuse
  void saveSymptomDiagnosisMemory({
    symptoms: req.symptoms,
    diseaseName: result.diseaseName,
    ayurvedicName: result.ayurvedicName,
    modernName: result.modernName,
    acuity: result.acuity,
    reasoning: result.reasoning,
    source: 'ai',
  });

  return result;
}
