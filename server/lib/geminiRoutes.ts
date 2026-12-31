import { verifyBearerTokenWithReason } from './firebaseAuth.ts';
import {
  enforceMethod,
  parseJsonBody,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from './http.ts';

const GEMINI_MODEL = 'gemini-helium';
const MAX_PROMPT_LENGTH = 24000;
const MAX_SHLOKA_QUERY_LENGTH = 240;
const MAX_IMAGE_BASE64_LENGTH = 4 * 1024 * 1024; // ~3 MB raw base64 max
const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

async function getGeminiClient() {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey) return null;
  const { GoogleGenAI } = await import('@google/genai');
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }
  return trimmed;
}

const ACHARYA_DISPLAY_MAP: Record<string, string> = {
  all: 'Any Classical Samhita (Charaka, Sushruta, Vagbhata, Chakradatta, Sharangadhara, or Kashyapa)',
  charaka: 'Acharya Charaka (Charaka Samhita)',
  sushruta: 'Acharya Sushruta (Sushruta Samhita)',
  vagbhata: 'Acharya Vagbhata (Ashtanga Hridaya)',
  chakradatta: 'Acharya Chakrapani Datta (Chakradatta)',
  sharangadhara: 'Acharya Sharangadhara (Sharangadhara Samhita)',
  kashyapa: 'Acharya Kashyapa (Kashyapa Samhita / Vriddhajivakiya Tantra — Kaumarabhritya)',
};

export async function handleGeminiMedical(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (!enforceMethod(req, res, ['POST'])) return;

  try {
    const { decoded, reason } = await verifyBearerTokenWithReason(req);
    if (!decoded) {
      sendJson(res, 401, {
        error: `Please sign in to run live clinical analysis (${reason}).`,
      });
      return;
    }

    const ai = await getGeminiClient();
    if (!ai) {
      sendJson(res, 503, { error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const body = await parseJsonBody(req);
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > MAX_PROMPT_LENGTH) {
      sendJson(res, 400, { error: 'Please provide a valid clinical analysis prompt.' });
      return;
    }

    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
      },
    });

    const rawText = stripJsonCodeFences(interaction.output_text || '');
    if (!rawText) {
      sendJson(res, 502, { error: 'Empty response received from Gemini.' });
      return;
    }

    // Verify valid JSON before forwarding to the client
    JSON.parse(rawText);
    sendJson(res, 200, { text: rawText });
  } catch (err) {
    console.error('[geminiRoutes] handleGeminiMedical failed:', err);
    const message = err instanceof Error ? err.message : 'Clinical AI request failed.';
    sendJson(res, 502, { error: message });
  }
}

export async function handleGeminiShlokaSearch(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (!enforceMethod(req, res, ['POST'])) return;

  try {
    const { decoded, reason } = await verifyBearerTokenWithReason(req);
    if (!decoded) {
      sendJson(res, 401, {
        error: `Please sign in to search classical shlokas (${reason}).`,
      });
      return;
    }

    const ai = await getGeminiClient();
    if (!ai) {
      sendJson(res, 503, { error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const body = await parseJsonBody(req);
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    const acharyaRaw = typeof body.acharya === 'string' ? body.acharya.trim().toLowerCase() : 'all';
    if (!query || query.length > MAX_SHLOKA_QUERY_LENGTH) {
      sendJson(res, 400, { error: 'Please provide a valid disease or shloka query.' });
      return;
    }

    const acharyaAuthority = ACHARYA_DISPLAY_MAP[acharyaRaw] || ACHARYA_DISPLAY_MAP.all;

    const prompt = `You are a classical Ayurveda scholar assisting a qualified BAMS physician.
Search your classical Samhita knowledge for the disease/concept: "${query}"
Preferred authority: ${acharyaAuthority}.

Return ONLY valid raw JSON matching this exact shape:
{
  "queryTitle": "Classical Ayurvedic name (Modern correlate)",
  "acharyaAuthority": "Authoritative Acharya & Samhita name",
  "diseaseShloka": {
    "shlokaSanskrit": "Authentic Devanagari Sanskrit shloka strictly for this condition (or 'NA' if not directly described)",
    "shlokaTransliteration": "IAST or readable Latin transliteration",
    "meaning": "Accurate clinical English meaning",
    "sourceBook": "Exact Samhita name",
    "chapterAndVerse": "Sthana, chapter and verse reference"
  },
  "chikitsaSutra": "Primary classical principle of treatment",
  "chikitsaSutraReference": "Exact Samhita chapter & verse reference",
  "chikitsaShlokas": [
    {
      "title": "Descriptive clinical heading",
      "reference": "Exact Samhita reference",
      "shlokaSanskrit": "Authentic Devanagari Sanskrit verse",
      "shlokaTransliteration": "Readable transliteration",
      "meaning": "Concise English clinical meaning"
    }
  ]
}
Include 1 to 3 relevant chikitsaShlokas.`;

    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
      },
    });

    const rawText = stripJsonCodeFences(interaction.output_text || '');
    if (!rawText) {
      sendJson(res, 502, { error: 'Empty response received from Gemini.' });
      return;
    }

    JSON.parse(rawText);
    sendJson(res, 200, { text: rawText });
  } catch (err) {
    console.error('[geminiRoutes] handleGeminiShlokaSearch failed:', err);
    const message = err instanceof Error ? err.message : 'Shloka search AI request failed.';
    sendJson(res, 502, { error: message });
  }
}

export async function handleGeminiDiagnosticInterview(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  if (!enforceMethod(req, res, ['POST'])) return;

  try {
    const { decoded, reason } = await verifyBearerTokenWithReason(req);
    if (!decoded) {
      sendJson(res, 401, {
        error: `Please sign in to run live AI diagnostic questioning (${reason}).`,
      });
      return;
    }

    const ai = await getGeminiClient();
    if (!ai) {
      sendJson(res, 503, { error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const body = await parseJsonBody(req);
    const symptoms = typeof body.symptoms === 'string' ? body.symptoms.trim().slice(0, 3000) : '';
    const diseaseHint = typeof body.diseaseHint === 'string' ? body.diseaseHint.trim().slice(0, 300) : '';
    if (!symptoms && !diseaseHint) {
      sendJson(res, 400, { error: 'Please enter presenting symptoms or a suspected condition.' });
      return;
    }

  const patientAge =
    typeof body.patientAge === 'number' || typeof body.patientAge === 'string'
      ? String(body.patientAge).trim().slice(0, 30)
      : 'Adult';
  const patientGender =
    typeof body.patientGender === 'string' && body.patientGender.trim()
      ? body.patientGender.trim().slice(0, 30)
      : 'Unspecified';
  const prakriti = typeof body.prakriti === 'string' ? body.prakriti.trim().slice(0, 120) : 'Not assessed';
  const agni = typeof body.agni === 'string' ? body.agni.trim().slice(0, 100) : 'Not assessed';
  const kostha = typeof body.kostha === 'string' ? body.kostha.trim().slice(0, 100) : 'Not assessed';
  const duration = typeof body.duration === 'string' ? body.duration.trim().slice(0, 120) : 'Not specified';
  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 1500) : '';

  const rawPathy = typeof body.pathyMode === 'string' ? body.pathyMode.trim().toLowerCase() : 'both';
  const pathyMode: 'ayurveda' | 'allopathy' | 'both' =
    rawPathy === 'ayurveda' || rawPathy === 'allopathy' ? rawPathy : 'both';

  const rawLang = typeof body.language === 'string' ? body.language.trim().toLowerCase() : 'en';
  const language: 'en' | 'hi' = rawLang === 'hi' ? 'hi' : 'en';
  const languageInstruction =
    language === 'hi'
      ? `IMPORTANT LANGUAGE RULE: Write EVERY question, EVERY answer option, "purpose", "workingHypothesis", and "reasoning" in clear, natural conversational HINDI (Devanagari script) that a doctor can read directly to a Hindi-speaking patient. Keep classical Ayurvedic/medical terms understandable by adding the standard term in parentheses where helpful (e.g. "क्या बुखार एक दिन छोड़कर आता है (विषम ज्वर / मलेरिया संदेह)?").`
      : `LANGUAGE RULE: Write all questions, options, purpose, workingHypothesis, and reasoning in clear clinical English.`;

  const rawRound = Number(body.round);
  const round = Number.isFinite(rawRound) && rawRound >= 1 ? Math.min(Math.floor(rawRound), 6) : 1;

  const qaHistoryRaw = Array.isArray(body.qaHistory) ? body.qaHistory : [];
  const qaHistory = qaHistoryRaw
    .slice(0, 30)
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const rec = item as Record<string, unknown>;
      const question = typeof rec.question === 'string' ? rec.question.trim().slice(0, 400) : '';
      const answer = typeof rec.answer === 'string' ? rec.answer.trim().slice(0, 400) : '';
      const pathy = typeof rec.pathy === 'string' ? rec.pathy.trim().slice(0, 20) : '';
      if (!question || !answer) return null;
      return { question, answer, pathy };
    })
    .filter((x): x is { question: string; answer: string; pathy: string } => x !== null);

  const isOneByOne = Boolean(body.oneByOne);
  const pathyInstruction =
    pathyMode === 'ayurveda'
      ? `Ask ONLY Ayurvedic clinical questions (Nidana Panchaka, Dosha-Dushya predominance, Sama vs Nirama, Agni/Kostha, Kala/diurnal aggravation, Upashaya-Anupashaya, Srotas signs${Number(patientAge) > 0 && Number(patientAge) <= 18 ? ', Kashyapa Samhita Kaumarabhritya signs/Vedanadhyaya' : ''}). Every question in "nextQuestions" MUST have "pathy": "ayurveda".`
      : pathyMode === 'allopathy'
        ? `Ask ONLY Modern Medicine / Allopathic clinical questions (exact symptom timeline/pattern, review of systems, associated signs, exposures, comorbidities, medication history, red flags, and diagnostic discriminators). Every question in "nextQuestions" MUST have "pathy": "allopathy".`
        : `Alternate between Ayurveda and Allopathy / Modern Medicine questions across turns so both perspectives narrow down the exact subtype (for round ${round}, prefer "${round % 2 === 1 ? 'allopathy' : 'ayurveda'}" if returning 1 question, or a balanced mix if returning multiple).`;

  const historyBlock =
    qaHistory.length > 0
      ? `\nANSWERS ALREADY COLLECTED FROM PATIENT (STRICTLY DO NOT REPEAT OR PARAPHRASE ANY OF THESE):\n${qaHistory
          .map(
            (qa, i) =>
              `${i + 1}. [${(qa.pathy || 'clinical').toUpperCase()}] Q: ${qa.question}\n   Patient Answer: ${qa.answer}`
          )
          .join('\n')}`
      : '\nANSWERS ALREADY COLLECTED: None yet (this is the very first question).';

  const countInstruction = isOneByOne
    ? `Return EXACTLY 1 brand-new, highest-yield NEXT question in "nextQuestions" adapted directly to the patient's previous answer to narrow down the exact disease AND subtype.`
    : `Generate EXACTLY 2 high-yield, non-overlapping diagnostic questions in "nextQuestions" ordered sequentially from broadest discriminator to exact subtype discriminator. If earlier answers are already provided (in ANSWERS ALREADY COLLECTED), adapt the 2 new questions strictly to those answers. If the disease AND its exact type/subtype can already be confirmed with confidence >= 82%, set "readyForDiagnosis": true and return "nextQuestions": [].`;

  const prompt = `You are a senior dual-trained physician (BAMS Ayurvedic Acharya & MBBS/MD Internal Medicine${Number(patientAge) > 0 && Number(patientAge) <= 18 ? ' + Pediatrics / Kaumarabhritya' : ''}) interviewing a patient through the attending doctor to reach an ACCURATE FINAL DIAGNOSIS including the EXACT TYPE / SUBTYPE and clear clinical reasoning WHY.

PATIENT PROFILE:
- Age: ${patientAge}, Gender: ${patientGender}
- Prakriti: ${prakriti} | Agni: ${agni} | Kostha: ${kostha}
- Duration: ${duration}
- Suspected Condition / Hint: ${diseaseHint || 'None — determine purely from symptoms & answers'}
- Chief Complaints / Symptoms: ${symptoms || diseaseHint}
- Past History / Notes: ${notes || 'None'}
- Question Step / Round: ${round}
- Selected Diagnostic Pathy: ${pathyMode.toUpperCase()}
- Output Language: ${language === 'hi' ? 'HINDI (Devanagari)' : 'ENGLISH'}
${historyBlock}

DIAGNOSTIC PATHY RULE:
${pathyInstruction}

${languageInstruction}

STRICT REQUIREMENTS:
1. Act as an experienced doctor trying to CONFIRM the suspected disease (${diseaseHint || 'to be determined from symptoms'}), pin down its EXACT TYPE/SUBTYPE (for example: if fever -> which Jwara subtype such as Vatika, Paittika, Kaphaja, Sannipatika, Vishama Jwara [Santata/Satata/Anyedyushka/Tritiyaka/Chaturthaka], Sama/Nirama AND which modern fever subtype such as Viral URI, Dengue, Malaria, Enteric/Typhoid, UTI/Bacterial, TB, Inflammatory), AND clearly determine whether it is **ACUTE, SUBACUTE, or CHRONIC** (Nava vs Jeerna Vyadhi) — and explain WHY based on the collected answers. Apply the same rigor to ANY complaint.
2. ${countInstruction}
3. CRITICAL: NEVER repeat, reword, or overlap any question already in "ANSWERS ALREADY COLLECTED".
4. CRITICAL: Each question MUST include 4 to 6 UNIQUE, CONCRETE, QUESTION-SPECIFIC answer "options" tailored strictly to THAT exact question. NEVER reuse generic options like Yes/No/Mild/Severe across questions.
5. Update "workingHypothesis", "confidencePercent" (0-100), and "primaryDiagnosisCandidate" (including "acuity": "Acute" | "Subacute" | "Chronic" | "Undetermined") reflecting all answers so far.
6. Set "readyForDiagnosis": true AND return "nextQuestions": [] when confidencePercent >= 82 or round >= 6 (or when the exact disease, subtype, and acute/chronic stage are clinically confirmed) so the questionnaire stops immediately.

Return ONLY raw valid JSON matching this exact shape:
{
  "round": ${round},
  "pathyMode": "${pathyMode}",
  "workingHypothesis": "Concise current clinical impression including leading subtype(s) and acute/chronic stage",
  "confidencePercent": 55,
  "readyForDiagnosis": false,
  "primaryDiagnosisCandidate": {
    "name": "Leading disease name",
    "typeOrSubtype": "Exact leading type / subtype (e.g. Vishama Jwara / Tritiyaka or Vivax Malaria suspect)",
    "acuity": "Acute",
    "ayurvedicType": "Classical Ayurvedic vyadhi, Nava/Jeerna stage & specific dosha/subtype",
    "modernType": "Modern medical diagnosis, acute/chronic course & specific subtype/etiology",
    "reasoning": "2-3 crisp sentences explaining WHY the current symptoms and answers point to this exact disease, subtype, and acute/chronic course and what still differentiates it from close mimics."
  },
  "nextQuestions": [
    {
      "id": "q_r${round}_1",
      "question": "Clear doctor-style question to ask the patient",
      "pathy": "${pathyMode === 'allopathy' ? 'allopathy' : 'ayurveda'}",
      "purpose": "Short phrase explaining which subtypes this differentiates",
      "options": [
        "Specific clinical option 1",
        "Specific clinical option 2",
        "Specific clinical option 3",
        "Specific clinical option 4"
      ]
    }
  ]
}`;

    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
      },
    });

    const rawText = stripJsonCodeFences(interaction.output_text || '');
    if (!rawText) {
      sendJson(res, 502, { error: 'Empty response received from Gemini.' });
      return;
    }

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const hasQuestions = Array.isArray(parsed.nextQuestions) && parsed.nextQuestions.length > 0;
    const isConfirmed =
      Boolean(parsed.readyForDiagnosis) ||
      (typeof parsed.confidencePercent === 'number' && parsed.confidencePercent >= 82);
    if (!hasQuestions && !isConfirmed) {
      sendJson(res, 502, { error: 'AI returned no follow-up questions.' });
      return;
    }

    sendJson(res, 200, { text: rawText });
  } catch (err) {
    console.error('[geminiRoutes] handleGeminiDiagnosticInterview failed:', err);
    const message = err instanceof Error ? err.message : 'Adaptive diagnostic interview request failed.';
    sendJson(res, 502, { error: message });
  }
}

export async function handleGeminiAnalyzeImage(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  if (!enforceMethod(req, res, ['POST'])) return;

  try {
    const { decoded, reason } = await verifyBearerTokenWithReason(req);
    if (!decoded) {
      sendJson(res, 401, {
        error: `Please sign in to analyze clinical images (${reason}).`,
      });
      return;
    }

    const ai = await getGeminiClient();
    if (!ai) {
      sendJson(res, 503, { error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const body = await parseJsonBody(req);
    const rawDataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl.trim() : '';
    let mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
    let base64Data = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';

    if (rawDataUrl && (!base64Data || !mimeType)) {
      const m = rawDataUrl.match(/^data:([^;]+);base64,(.+)$/i);
      if (m) {
        mimeType = m[1].toLowerCase();
        base64Data = m[2];
      }
    }

    if (!base64Data || !ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
      sendJson(res, 400, {
        error: 'Please upload a valid JPG, PNG, or WEBP clinical image.',
      });
      return;
    }
    if (base64Data.length > MAX_IMAGE_BASE64_LENGTH) {
      sendJson(res, 400, { error: 'Image payload is too large. Please upload a smaller photo.' });
      return;
    }

    const symptoms = typeof body.symptoms === 'string' ? body.symptoms.trim().slice(0, 2000) : '';
    const duration = typeof body.duration === 'string' ? body.duration.trim().slice(0, 120) : '';
    const diseaseHint = typeof body.diseaseHint === 'string' ? body.diseaseHint.trim().slice(0, 200) : '';
    const patientAge =
      typeof body.patientAge === 'number' || typeof body.patientAge === 'string'
        ? String(body.patientAge).trim().slice(0, 30)
        : 'Not specified';
    const patientGender =
      typeof body.patientGender === 'string' ? body.patientGender.trim().slice(0, 30) : 'Unspecified';
    const prakriti = typeof body.prakriti === 'string' ? body.prakriti.trim().slice(0, 120) : '';
    const agni = typeof body.agni === 'string' ? body.agni.trim().slice(0, 100) : '';
    const kostha = typeof body.kostha === 'string' ? body.kostha.trim().slice(0, 100) : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 1500) : '';

    const prompt = `You are a senior integrative clinician (Dermatology / Internal Medicine + BAMS Ayurvedic Acharya, Kushtha & Twak Roga specialist) assisting a qualified doctor.
Carefully inspect the attached clinical photograph together with the patient's symptoms, duration, and history. Correlate visible morphology (lesion type, border, color, scaling, distribution, discharge, lichenification, vesicles, pustules, pigment change, erythema, hair/nail/swelling cues) directly with the clinical history to produce a ranked differential assessment.

If the image is NOT a clear clinical photo (e.g., blurry, dark, unrelated object, or unreadable), honestly state that in "imageQualityNote" and lower confidence accordingly — never fabricate findings.

PATIENT CONTEXT:
- Age: ${patientAge} | Gender: ${patientGender}
- Prakriti / Agni / Kostha: ${prakriti || 'Not assessed'}${agni ? ` | ${agni}` : ''}${kostha ? ` | ${kostha}` : ''}
- Chief Complaints / Symptoms: ${symptoms || 'Not provided'}
- Duration of Symptoms: ${duration || 'Not provided'}
- Doctor's Suspected Condition / Hint: ${diseaseHint || 'None'}
- Past History / Notes: ${notes || 'None'}

Return ONLY valid raw JSON matching this exact shape:
{
  "imageQuality": "good" | "limited" | "unclear",
  "imageQualityNote": "Brief note on photo lighting, focus, or whether a closer photo is needed",
  "visualFindings": [
    "Objective visual finding 1 (morphology, color, margin, scaling, distribution, etc.)",
    "Objective visual finding 2"
  ],
  "symptomCorrelation": "2-3 crisp sentences explaining how the visual pattern matches or differs from the reported symptoms and duration",
  "primaryImpression": {
    "conditionName": "Most likely combined label, e.g. Tinea Corporis (Dadru Kushtha)",
    "ayurvedicName": "Specific classical Ayurvedic Vyadhi & dosha subtype (e.g. Dadru Kushtha — Kapha-Pitta Pradhana)",
    "modernName": "Specific Modern / dermatological diagnosis (e.g. Dermatophytosis / Tinea Corporis)",
    "confidencePercent": 72,
    "reasoning": "Why this tops the differential when combining visual findings + symptoms + duration"
  },
  "differentials": [
    {
      "conditionName": "Name",
      "ayurvedicName": "Ayurvedic correlate",
      "modernName": "Modern correlate",
      "confidencePercent": 60,
      "whyConsider": "Short differentiating clue"
    }
  ],
  "questionsToConfirm": [
    "High-yield question for the doctor to ask the patient to differentiate the top mimics"
  ],
  "recommendedInvestigations": [
    "e.g., KOH mount microscopy, Wood's lamp exam, CBC/IgE, skin scraping, blood sugar"
  ],
  "redFlags": [
    "Any urgent warning signs requiring immediate escalation or in-person dermatology review"
  ],
  "suggestedSummaryForSymptoms": "Concise 1-2 line clinical visual summary the doctor can optionally append to chief complaints",
  "clinicalDisclaimer": "AI visual decision support only. Confirm by direct clinical examination, history, and appropriate investigations before prescribing."
}
Provide 2 to 4 items in "differentials" (ordered highest to lowest likelihood), 2 to 4 in "questionsToConfirm", and 1 to 3 in "recommendedInvestigations".`;

    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: [
        {
          type: 'image',
          mime_type: mimeType as 'image/jpeg' | 'image/png' | 'image/webp',
          data: base64Data,
        },
        {
          type: 'text',
          text: prompt,
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
      },
    });

    const rawText = stripJsonCodeFences(interaction.output_text || '');
    if (!rawText) {
      sendJson(res, 502, { error: 'Empty response received from Gemini image analysis.' });
      return;
    }

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    sendJson(res, 200, { analysis: parsed, text: rawText });
  } catch (err) {
    console.error('[geminiRoutes] handleGeminiAnalyzeImage failed:', err);
    const message = err instanceof Error ? err.message : 'Clinical image analysis failed.';
    sendJson(res, 502, { error: message });
  }
}

export async function handleGeminiSuggestDiagnosis(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  if (!enforceMethod(req, res, ['POST'])) return;

  try {
    const { decoded, reason } = await verifyBearerTokenWithReason(req);
    if (!decoded) {
      sendJson(res, 401, {
        error: `Please sign in to get AI suspected diagnosis (${reason}).`,
      });
      return;
    }

    const ai = await getGeminiClient();
    if (!ai) {
      sendJson(res, 503, { error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const body = await parseJsonBody(req);
    const symptoms = typeof body.symptoms === 'string' ? body.symptoms.trim().slice(0, 3000) : '';
    if (!symptoms) {
      sendJson(res, 400, { error: 'Chief complaints / symptoms are required.' });
      return;
    }

    const duration = typeof body.duration === 'string' ? body.duration.trim().slice(0, 120) : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 1500) : '';
    const patientAge =
      typeof body.patientAge === 'number' || typeof body.patientAge === 'string'
        ? String(body.patientAge).trim().slice(0, 30)
        : 'Adult';
    const patientGender =
      typeof body.patientGender === 'string' && body.patientGender.trim()
        ? body.patientGender.trim().slice(0, 30)
        : 'Unspecified';
    const prakriti = typeof body.prakriti === 'string' ? body.prakriti.trim().slice(0, 120) : '';
    const agni = typeof body.agni === 'string' ? body.agni.trim().slice(0, 100) : '';
    const kostha = typeof body.kostha === 'string' ? body.kostha.trim().slice(0, 100) : '';

    const prompt = `You are a senior dual-trained physician (BAMS Ayurvedic Acharya & MBBS/MD Internal Medicine) reviewing a newly opened patient consultation before the doctor starts questioning.
Based ONLY on the patient's chief complaint and provided history, suggest the SINGLE most likely suspected disease name (Ayurvedic Vyadhi name with concise Modern correlate in parentheses) so it can pre-fill the doctor's "Suspected Diagnosis" box. The doctor can edit or replace it manually if they disagree, and can then run the follow-up AI questionnaire to confirm the exact disease, type/subtype, and acute vs chronic stage.

PATIENT DETAILS:
- Age: ${patientAge} | Gender: ${patientGender}
- Duration: ${duration || 'Not specified'}
- Prakriti / Agni / Kostha: ${prakriti || 'Not assessed'}${agni ? ` | ${agni}` : ''}${kostha ? ` | ${kostha}` : ''}
- Chief Complaints / Symptoms: ${symptoms}
- Past History / Notes: ${notes || 'None'}

Return ONLY raw valid JSON matching this exact shape:
{
  "diseaseName": "Concise combined name, e.g. Amlapitta (GERD / Acid Peptic Disease)",
  "ayurvedicName": "Classical Ayurvedic vyadhi name",
  "modernName": "Modern medical diagnosis name",
  "acuity": "Acute | Subacute | Chronic | Undetermined",
  "confidencePercent": 62,
  "reasoning": "1-2 crisp sentences explaining why this is the leading suspected diagnosis from the complaint and duration."
}`;

    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
      },
    });

    const rawText = stripJsonCodeFences(interaction.output_text || '');
    if (!rawText) {
      sendJson(res, 502, { error: 'Empty response received from Gemini.' });
      return;
    }

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (!parsed || typeof parsed.diseaseName !== 'string' || !parsed.diseaseName.trim()) {
      sendJson(res, 502, { error: 'AI did not return a suspected disease name.' });
      return;
    }

    sendJson(res, 200, {
      diseaseName: parsed.diseaseName.trim().slice(0, 160),
      ayurvedicName:
        typeof parsed.ayurvedicName === 'string' ? parsed.ayurvedicName.trim().slice(0, 120) : '',
      modernName:
        typeof parsed.modernName === 'string' ? parsed.modernName.trim().slice(0, 120) : '',
      acuity:
        parsed.acuity === 'Acute' ||
        parsed.acuity === 'Subacute' ||
        parsed.acuity === 'Chronic'
          ? parsed.acuity
          : 'Undetermined',
      confidencePercent:
        typeof parsed.confidencePercent === 'number'
          ? Math.max(0, Math.min(100, Math.round(parsed.confidencePercent)))
          : 55,
      reasoning:
        typeof parsed.reasoning === 'string' ? parsed.reasoning.trim().slice(0, 400) : '',
    });
  } catch (err) {
    console.error('[geminiRoutes] handleGeminiSuggestDiagnosis failed:', err);
    const message = err instanceof Error ? err.message : 'Unable to suggest suspected diagnosis.';
    sendJson(res, 502, { error: message });
  }
}
