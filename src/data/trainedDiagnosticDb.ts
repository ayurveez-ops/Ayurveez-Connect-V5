import type { DiagnosticFlowDoc } from '../lib/diagnosticFlowCache';
import {
  matchSymptomMemoryList,
  type SymptomMemoryEntry,
} from '../lib/symptomMemory';

/**
 * Bundled code-level trained diagnostic database.
 * Serves instant, zero-latency staged questionnaires (2 Qs -> 2 Qs -> optional)
 * and subtype rules for common clinical conditions without calling AI every time.
 * Newly confirmed doctor questionnaires are saved into localStorage + Firestore
 * and override/extend these seed flows automatically.
 */

const BASE_FLOWS: DiagnosticFlowDoc[] = [
  {
    flowId: 'jwara__both',
    diseaseKey: 'jwara',
    diseaseLabel: 'Jwara / Fever',
    pathyMode: 'both',
    hitCount: 1,
    updatedByUid: 'system_seed',
    questions: [
      {
        id: 'jw_1',
        question: 'What is the fever pattern and timing of spikes?',
        pathy: 'both',
        purpose: 'Differentiates Vishama Jwara (Malaria/Intermittent) vs Santata (Continuous/Enteric/Viral)',
        options: [
          'Continuous high fever all day (Santata / Enteric-Viral)',
          'Comes at fixed time daily with chills/rigors (Anyedyushka / Malaria)',
          'Alternate day or every 3rd day spikes (Tritiyaka / Chaturthaka)',
          'Low-grade evening rise with sweating/fatigue',
        ],
      },
      {
        id: 'jw_2',
        question: 'Which associated dominant symptoms are present?',
        pathy: 'both',
        purpose: 'Distinguishes Dosha predominance & modern infection etiology (Dengue vs URI vs UTI)',
        options: [
          'Severe retro-orbital pain, body ache, skin rash (Pitta / Dengue)',
          'Chills, dry cough, headache, restless insomnia (Vata / Viral URI)',
          'Heavy chest congestion, cold sweat, nausea, coated tongue (Kapha / Sama)',
          'Burning urination or flank pain (Mutravaha / UTI)',
        ],
      },
      {
        id: 'jw_3',
        question: 'How is appetite, tongue coating, and digestion right now?',
        pathy: 'ayurveda',
        purpose: 'Confirms Sama Jwara (acute Ama) vs Nirama Jwara (mature stage)',
        options: [
          'Loss of appetite, thick white coated tongue, body heaviness (Sama)',
          'Bitter taste, intense thirst, burning sensation (Paittika)',
          'Appetite returning, light body, clearer tongue (Nirama)',
          'Vomiting, loose motions, or abdominal cramps (Enteric/Gastro)',
        ],
      },
      {
        id: 'jw_4',
        question: 'Any red-flag signs, travel/mosquito exposure, or duration beyond 5 days?',
        pathy: 'allopathy',
        purpose: 'Screens for complicated Dengue, Typhoid, Malaria, or sepsis requiring urgent labs',
        options: [
          'Less than 3 days, no bleeding or breathlessness',
          'Fever > 5 days (check Widal/Typhoid & Blood Culture)',
          'Recent mosquito bite / stagnant water exposure (NS1, MP test)',
          'Bleeding gums, petechiae, persistent vomiting, or dizziness',
        ],
      },
    ],
    branches: [],
    confirmedSubtypes: [
      {
        typeOrSubtype: 'Sama Paittika Jwara / Acute Viral or Dengue Suspect',
        ayurvedicType: 'Sama Paittika Jwara (Rakta-Pitta Dushya)',
        modernType: 'Acute Febrile Illness (Viral URI / Dengue / Enteric rule-out)',
        reasoning: 'Continuous or sharp fever with body ache, thirst, and coated tongue points to Sama/Paittika involvement requiring Langhana/Pachana and CBC/NS1/MP screening if persistent.',
        pathyMode: 'both',
        hitCount: 1,
      },
    ],
  },
  {
    flowId: 'raktapitta__both',
    diseaseKey: 'raktapitta',
    diseaseLabel: 'Raktapitta (Bleeding Disorder)',
    pathyMode: 'both',
    hitCount: 1,
    updatedByUid: 'system_seed',
    questions: [
      {
        id: 'rp_1',
        question: 'From which site/direction is bleeding occurring (Marga)?',
        pathy: 'ayurveda',
        purpose: 'Differentiates Urdhwaga (upper), Adhoga (lower), or Tiryaga Raktapitta',
        options: [
          'Upper channels — nosebleed, gums, mouth, coughing blood (Urdhwaga)',
          'Lower channels — stool, urine, heavy uterine bleeding (Adhoga)',
          'Skin bruising, petechiae, or subcutaneous bleeding (Tiryaga)',
          'Both upper and lower bleeding sites (Mixed / Serious)',
        ],
      },
      {
        id: 'rp_2',
        question: 'What is the color, consistency, and volume of blood?',
        pathy: 'both',
        purpose: 'Identifies Vata/Pitta/Kapha subtype and hemodynamic urgency',
        options: [
          'Bright red, warm, thin, profuse flow (Pitta-predominant)',
          'Darkish, frothy, scanty, painful onset (Vata-predominant)',
          'Thick, slimy, pale, clotted blood (Kapha-predominant)',
          'Persistent spotting with dizziness or weakness (Anemia check)',
        ],
      },
      {
        id: 'rp_3',
        question: 'Any recent blood thinners, NSAIDs, platelet drop, or trauma history?',
        pathy: 'allopathy',
        purpose: 'Rules out thrombocytopenia, coagulopathy, or drug-induced bleeding',
        options: [
          'No blood thinners or recent fever',
          'Taking Aspirin / Warfarin / NSAIDs / steroids',
          'Recent fever with low platelets or body rash',
          'Known liver disease, ulcer, or heavy menstrual history',
        ],
      },
      {
        id: 'rp_4',
        question: 'Dietary triggers (Ushna/Tikshna) and heat intolerance present?',
        pathy: 'ayurveda',
        purpose: 'Confirms Pitta-aggravating Nidana and prognosis (Sadhya/Asadhya)',
        options: [
          'Frequent spicy, sour, salty, fried food or sun exposure',
          'Alcohol, excess tea/coffee, or hot climate',
          'Emotional anger/stress with burning sensation',
          'No clear heat trigger; sudden spontaneous onset',
        ],
      },
    ],
    branches: [],
    confirmedSubtypes: [
      {
        typeOrSubtype: 'Urdhwaga Raktapitta (Pitta-Kapha Anubandha)',
        ayurvedicType: 'Urdhwaga Raktapitta',
        modernType: 'Upper Tract / Mucosal Bleeding — Coagulopathy & CBC Screen',
        reasoning: 'Bleeding site direction (Urdhwaga vs Adhoga) plus blood color/clots directly determines classical Ayurvedic prognosis and emergency platelet/coagulation evaluation.',
        pathyMode: 'both',
        hitCount: 1,
      },
    ],
  },
  {
    flowId: 'amavata__both',
    diseaseKey: 'amavata',
    diseaseLabel: 'Amavata / Rheumatoid Arthritis',
    pathyMode: 'both',
    hitCount: 1,
    updatedByUid: 'system_seed',
    questions: [
      {
        id: 'av_1',
        question: 'Which joints are affected and how long does morning stiffness last?',
        pathy: 'both',
        purpose: 'Differentiates Amavata/RA (>45 min symmetrical small joints) vs Sandhivata/OA (<30 min weight-bearing)',
        options: [
          'Symmetrical fingers/wrists/ankles with morning stiffness > 45 min',
          'One knee/hip with stiffness < 30 min, worse on stairs',
          'Migrating swelling with feverish warmth in joints',
          'Sudden severe pain & redness in single big toe (Vatarakta/Gout)',
        ],
      },
      {
        id: 'av_2',
        question: 'How do joints react to warmth/fomentation vs cold/oily application?',
        pathy: 'ayurveda',
        purpose: 'Confirms Sama Amavata (worse with oil, relieved by dry heat/Ruksha Sweda)',
        options: [
          'Pain worsens with oil massage; relieved by dry heat (Ruksha Sweda)',
          'Pain relieved by warm oil massage (Abhyanga) — Nirama / Vata',
          'Warm swollen red joints relieved by cool compress (Pitta / Vatarakta)',
          'Stiffness worse in damp/cloudy weather & late night',
        ],
      },
      {
        id: 'av_3',
        question: 'Are digestive symptoms (loss of appetite, heaviness, constipation) present?',
        pathy: 'ayurveda',
        purpose: 'Verifies Mandagni and systemic Ama production',
        options: [
          'Poor appetite, sluggish digestion, coated tongue, body heaviness',
          'Alternating loose stools and gas/bloating',
          'Normal digestion and good appetite',
          'Acid reflux / burning after meals',
        ],
      },
      {
        id: 'av_4',
        question: 'Previous lab reports (RA factor, Anti-CCP, CRP, ESR, Uric Acid)?',
        pathy: 'allopathy',
        purpose: 'Confirms seropositive vs seronegative inflammatory arthritis',
        options: [
          'No labs done yet',
          'Elevated ESR / CRP or positive RA Factor / Anti-CCP',
          'Elevated Serum Uric Acid (>7 mg/dL)',
          'Normal inflammatory markers; X-ray shows joint space narrowing',
        ],
      },
    ],
    branches: [],
    confirmedSubtypes: [
      {
        typeOrSubtype: 'Sama Amavata / Inflammatory Polyarthritis (RA)',
        ayurvedicType: 'Sama Amavata (Vata-Kapha + Ama)',
        modernType: 'Suspected Rheumatoid Arthritis / Inflammatory Polyarthritis',
        reasoning: 'Symmetrical small-joint involvement with prolonged morning stiffness (>45 min), poor appetite, and aggravation by oil points classically to Amavata requiring Langhana, Deepana-Pachana, and RA/Anti-CCP/CRP confirmation.',
        pathyMode: 'both',
        hitCount: 1,
      },
    ],
  },
  {
    flowId: 'amlapitta__both',
    diseaseKey: 'amlapitta',
    diseaseLabel: 'Amlapitta / GERD & Gastritis',
    pathyMode: 'both',
    hitCount: 1,
    updatedByUid: 'system_seed',
    questions: [
      {
        id: 'ap_1',
        question: 'Which primary direction/pattern of symptoms predominates?',
        pathy: 'ayurveda',
        purpose: 'Classifies Urdhwaga vs Adhoga Amlapitta',
        options: [
          'Sour/bitter belching, chest/throat burning, nausea (Urdhwaga)',
          'Downward burning, loose acidic stools, excess thirst (Adhoga)',
          'Epigastric pain on empty stomach relieved by food (Parinama Shoola)',
          'Bloating, early fullness, slow digestion after light meals',
        ],
      },
      {
        id: 'ap_2',
        question: 'Any alarm features or regular NSAID / painkiller / spicy triggers?',
        pathy: 'allopathy',
        purpose: 'Screens for peptic ulcer, H. pylori, or GERD esophagitis alarm signs',
        options: [
          'Triggered by spicy/sour food, tea, coffee, or late dinners',
          'Taking frequent painkillers (NSAIDs) or steroids',
          'Difficulty swallowing, weight loss, or black stools (Alarm sign)',
          'Worse lying flat at night with sour regurgitation (GERD)',
        ],
      },
      {
        id: 'ap_3',
        question: 'Does cold milk/sweet taste relieve the burning or does it worsen heaviness?',
        pathy: 'ayurveda',
        purpose: 'Determines Pitta-dominant vs Kapha-associated Amlapitta',
        options: [
          'Relieved quickly by cold milk/water or sweet food (Pitta)',
          'Worsened by sweets/milk with thick mucus & nausea (Kapha-Pitta)',
          'Severe gas, dry mouth, erratic appetite (Vata-Pitta)',
          'Only temporary relief even with antacids',
        ],
      },
    ],
    branches: [],
    confirmedSubtypes: [
      {
        typeOrSubtype: 'Urdhwaga Amlapitta (Pitta-dominant) / GERD',
        ayurvedicType: 'Urdhwaga Amlapitta',
        modernType: 'Gastroesophageal Reflux Disease (GERD) / Acid Peptic Disease',
        reasoning: 'Sour regurgitation, retrosternal burning, and dietary/nocturnal triggers classify Urdhwaga Amlapitta / GERD; alarm signs trigger prompt H. pylori/endoscopy referral.',
        pathyMode: 'both',
        hitCount: 1,
      },
    ],
  },
  {
    flowId: 'sandhivata__both',
    diseaseKey: 'sandhivata',
    diseaseLabel: 'Sandhivata / Osteoarthritis',
    pathyMode: 'both',
    hitCount: 1,
    updatedByUid: 'system_seed',
    questions: [
      {
        id: 'sv_1',
        question: 'Where is the pain localized and is there crackling (crepitus) or swelling?',
        pathy: 'both',
        purpose: 'Confirms Sandhivata (Vatapurna Druti Sparsha / OA) vs inflammatory arthritis',
        options: [
          'Knees/hips with crackling sound & pain climbing stairs',
          'Soft puffy swelling with stiffness < 30 min in morning',
          'Warm red tender joints with morning stiffness > 45 min (Amavata rule-out)',
          'Pain radiating down leg from lower back (Gridhrasi rule-out)',
        ],
      },
      {
        id: 'sv_2',
        question: 'How does oil massage (Abhyanga) and warm compress affect the joint?',
        pathy: 'ayurveda',
        purpose: 'Confirms Nirama Vata (relieved by Snehana-Swedana) vs Sama Amavata',
        options: [
          'Clear relief with warm oil massage and hot fomentation (Nirama)',
          'Worsens with oil massage; prefers dry heat (Sama / Ama)',
          'Pain worse after long standing/walking, relieved by rest',
          'Night pain at rest waking patient from sleep',
        ],
      },
      {
        id: 'sv_3',
        question: 'Any prior knee X-ray, Vitamin D/B12 status, or injury history?',
        pathy: 'allopathy',
        purpose: 'Grades OA severity and guides supportive modern imaging/supplements',
        options: [
          'No X-ray or Vitamin D test done yet',
          'X-ray shows reduced joint space / osteophytes',
          'Low Vitamin D3 / Calcium / postmenopausal onset',
          'Prior sports injury, fall, or locking of knee joint',
        ],
      },
    ],
    branches: [],
    confirmedSubtypes: [
      {
        typeOrSubtype: 'Nirama Sandhivata / Degenerative Knee Osteoarthritis',
        ayurvedicType: 'Sandhivata (Kevala Vata / Asthi-Majja Kshaya)',
        modernType: 'Primary Osteoarthritis (Degenerative Joint Disease)',
        reasoning: 'Weight-bearing crepitus, brief morning stiffness (<30 min), and relief with Snehana-Swedana point to Sandhivata/OA rather than inflammatory Amavata.',
        pathyMode: 'both',
        hitCount: 1,
      },
    ],
  },
];

// ---------------------------------------------------------------------------
// Paste items exported from Admin -> Diagnostic Memory -> Questionnaires here:
// ---------------------------------------------------------------------------
export const EXPORTED_DIAGNOSTIC_FLOWS: DiagnosticFlowDoc[] = [];

const ALL_SEED_FLOWS: DiagnosticFlowDoc[] = [...EXPORTED_DIAGNOSTIC_FLOWS, ...BASE_FLOWS];

// ---------------------------------------------------------------------------
// Bundled symptom-pattern -> suspected diagnosis memory (zero latency, no AI).
// Paste items exported from Admin -> Diagnostic Memory -> Symptom Memory here:
// ---------------------------------------------------------------------------
export const EXPORTED_SYMPTOM_MEMORY: SymptomMemoryEntry[] = [];

const BASE_SYMPTOM_MEMORY: SymptomMemoryEntry[] = [
  {
    memoryId: 'ache_body_fever_joint_morning_stiffness_swelling',
    symptomSignature: 'ache_body_fever_joint_morning_stiffness_swelling',
    symptomKeywords: ['joint', 'swelling', 'morning', 'stiffness', 'fever', 'body', 'ache'],
    symptomSummary: 'Multiple joint swelling, morning stiffness >1 hour, body ache, low-grade fever',
    diseaseName: 'Amavata (Rheumatoid Arthritis)',
    ayurvedicName: 'Amavata',
    modernName: 'Rheumatoid Arthritis',
    acuity: 'Chronic',
    reasoning: 'Symmetrical joint swelling with prolonged morning stiffness and systemic Ama features classically indicate Amavata.',
    hitCount: 1,
    verified: true,
    source: 'seed',
    updatedByUid: 'system_seed',
  },
  {
    memoryId: 'acidity_burning_chest_sour_throat',
    symptomSignature: 'acidity_burning_chest_sour_throat',
    symptomKeywords: ['burning', 'chest', 'sour', 'acidity', 'throat', 'belching'],
    symptomSummary: 'Burning sensation in chest and throat with sour belching after meals',
    diseaseName: 'Amlapitta (Acid Peptic / GERD)',
    ayurvedicName: 'Amlapitta',
    modernName: 'Gastroesophageal Reflux Disease (GERD) / Acid Peptic Disorder',
    acuity: 'Subacute',
    reasoning: 'Retrosternal burning and sour regurgitation (Amlodgara) point directly to Urdhwaga Amlapitta.',
    hitCount: 1,
    verified: true,
    source: 'seed',
    updatedByUid: 'system_seed',
  },
  {
    memoryId: 'back_leg_lower_pain_radiating_tingling',
    symptomSignature: 'back_leg_lower_pain_radiating_tingling',
    symptomKeywords: ['lower', 'back', 'pain', 'radiating', 'leg', 'tingling'],
    symptomSummary: 'Lower back pain radiating down one leg with tingling or stiffness',
    diseaseName: 'Gridhrasi (Sciatica)',
    ayurvedicName: 'Gridhrasi',
    modernName: 'Sciatica / Lumbar Radiculopathy',
    acuity: 'Subacute',
    reasoning: 'Pain radiating from lumbar region (Kati) along posterior thigh/leg matches classical Gridhrasi.',
    hitCount: 1,
    verified: true,
    source: 'seed',
    updatedByUid: 'system_seed',
  },
  {
    memoryId: 'clicking_crackling_knee_pain_stairs_stiffness',
    symptomSignature: 'clicking_crackling_knee_pain_stairs_stiffness',
    symptomKeywords: ['knee', 'pain', 'clicking', 'crackling', 'stairs', 'stiffness'],
    symptomSummary: 'Knee joint pain worsened by climbing stairs with crepitus/clicking',
    diseaseName: 'Sandhivata (Knee Osteoarthritis)',
    ayurvedicName: 'Sandhivata',
    modernName: 'Knee Osteoarthritis',
    acuity: 'Chronic',
    reasoning: 'Weight-bearing knee pain with crepitus and brief stiffness indicates degenerative Sandhivata.',
    hitCount: 1,
    verified: true,
    source: 'seed',
    updatedByUid: 'system_seed',
  },
];

const ALL_SEED_SYMPTOM_MEMORY: SymptomMemoryEntry[] = [
  ...EXPORTED_SYMPTOM_MEMORY,
  ...BASE_SYMPTOM_MEMORY,
];

export function findSeedSymptomDiagnosis(rawSymptoms: string): SymptomMemoryEntry | null {
  return matchSymptomMemoryList(rawSymptoms, ALL_SEED_SYMPTOM_MEMORY);
}

// Index flows by base diseaseKey so lookups for ayurveda/allopathy/both all benefit instantly
export function findSeedDiagnosticFlow(
  diseaseKey: string,
  pathyMode: 'ayurveda' | 'allopathy' | 'both',
  language: 'en' | 'hi' = 'en'
): DiagnosticFlowDoc | null {
  if (!diseaseKey || language === 'hi') return null;
  const exact = ALL_SEED_FLOWS.find((f) => f.diseaseKey === diseaseKey || diseaseKey.includes(f.diseaseKey));
  if (!exact) return null;

  const filteredQuestions = exact.questions.filter((q) => {
    if (pathyMode === 'ayurveda') return q.pathy === 'ayurveda' || q.pathy === 'both';
    if (pathyMode === 'allopathy') return q.pathy === 'allopathy' || q.pathy === 'both';
    return true;
  });

  if (filteredQuestions.length === 0) return null;

  return {
    ...exact,
    flowId: `${exact.diseaseKey}__${pathyMode}`,
    pathyMode,
    questions: filteredQuestions,
  };
}
