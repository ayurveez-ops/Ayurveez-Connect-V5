import { verifyBearerTokenWithReason } from './firebaseAuth.ts';
import {
  BoundedTtlCache,
  callAiJsonWithRouting,
  callGeminiVisionJson,
  getAdminAiRoutingSettings,
  getAiProvidersStatusList,
} from './aiRouter.ts';
import {
  enforceMethod,
  parseJsonBody,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from './http.ts';

const MAX_PROMPT_LENGTH = 24000;
const MAX_SHLOKA_QUERY_LENGTH = 240;
const MAX_IMAGE_BASE64_LENGTH = 4 * 1024 * 1024; // ~3 MB raw base64 max
const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Server-side TTL caches for instant repeat responses
const shlokaCache = new BoundedTtlCache<{ text: string; providerUsed: string }>(
  150,
  6 * 60 * 60 * 1000
);
const diagnosisCache = new BoundedTtlCache<Record<string, unknown>>(
  200,
  30 * 60 * 1000
);

function normalizeCacheKey(parts: string[]): string {
  return parts
    .map((p) => p.trim().toLowerCase().replace(/\s+/g, ' '))
    .join('|')
    .slice(0, 600);
}

const ACHARYA_DISPLAY_MAP: Record<string, string> = {
  all: 'Classical Samhita (Charaka, Sushruta, Vagbhata, Chakradatta, Sharangadhara, or Kashyapa)',
  charaka: 'Acharya Charaka (Charaka Samhita)',
  sushruta: 'Acharya Sushruta (Sushruta Samhita)',
  vagbhata: 'Acharya Vagbhata (Ashtanga Hridaya)',
  chakradatta: 'Acharya Chakrapani Datta (Chakradatta)',
  sharangadhara: 'Acharya Sharangadhara (Sharangadhara Samhita)',
  kashyapa: 'Acharya Kashyapa (Kashyapa Samhita — Kaumarabhritya)',
};

/**
 * Returns ONLY safe boolean availability info about configured server env vars
 * and the current admin routing flags. Never exposes API keys or secrets.
 */
export async function handleAiProvidersStatus(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  if (!enforceMethod(req, res, ['GET'])) return;
  try {
    const { decoded, reason } = await verifyBearerTokenWithReason(req);
    if (!decoded) {
      sendJson(res, 401, { error: `Sign-in required (${reason}).` });
      return;
    }
    const routing = await getAdminAiRoutingSettings(true);
    const providers = getAiProvidersStatusList();
    sendJson(res, 200, { providers, routing });
  } catch (err) {
    console.error('[geminiRoutes] handleAiProvidersStatus failed:', err);
    sendJson(res, 500, { error: 'Could not check AI provider status.' });
  }
}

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

    const body = await parseJsonBody(req);
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > MAX_PROMPT_LENGTH) {
      sendJson(res, 400, { error: 'Please provide a valid clinical analysis prompt.' });
      return;
    }

    const result = await callAiJsonWithRouting(prompt);
    sendJson(res, 200, { text: result.text, providerUsed: result.providerUsed });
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

    const body = await parseJsonBody(req);
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    const acharyaRaw = typeof body.acharya === 'string' ? body.acharya.trim().toLowerCase() : 'all';
    if (!query || query.length > MAX_SHLOKA_QUERY_LENGTH) {
      sendJson(res, 400, { error: 'Please provide a valid disease or shloka query.' });
      return;
    }

    const cacheKey = normalizeCacheKey([query, acharyaRaw]);
    if (!body.forceRefresh) {
      const cached = shlokaCache.get(cacheKey);
      if (cached) {
        sendJson(res, 200, { text: cached.text, providerUsed: cached.providerUsed, fromCache: true });
        return;
      }
    }

    const acharyaAuthority = ACHARYA_DISPLAY_MAP[acharyaRaw] || ACHARYA_DISPLAY_MAP.all;

    // Crisp prompt for faster response
    const prompt = `Ayurveda scholar for a BAMS doctor. Query: "${query}". Authority: ${acharyaAuthority}.
Return ONLY compact raw JSON (concise meanings, 1-2 chikitsaShlokas):
{
  "queryTitle": "Ayurvedic name (Modern correlate)",
  "acharyaAuthority": "Acharya & Samhita",
  "diseaseShloka": {
    "shlokaSanskrit": "Devanagari shloka or 'NA'",
    "shlokaTransliteration": "Transliteration",
    "meaning": "1 crisp clinical sentence",
    "sourceBook": "Samhita",
    "chapterAndVerse": "Chapter & verse"
  },
  "chikitsaSutra": "Primary treatment principle",
  "chikitsaSutraReference": "Reference",
  "chikitsaShlokas": [
    {
      "title": "Short heading",
      "reference": "Reference",
      "shlokaSanskrit": "Devanagari verse",
      "shlokaTransliteration": "Transliteration",
      "meaning": "1 crisp sentence"
    }
  ]
}`;

    const result = await callAiJsonWithRouting(prompt);
    shlokaCache.set(cacheKey, { text: result.text, providerUsed: result.providerUsed });
    sendJson(res, 200, { text: result.text, providerUsed: result.providerUsed });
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
        ? `Write all questions, options, purpose, workingHypothesis, and reasoning in natural conversational HINDI (Devanagari).`
        : `Write in crisp clinical English.`;

    const rawRound = Number(body.round);
    const round = Number.isFinite(rawRound) && rawRound >= 1 ? Math.min(Math.floor(rawRound), 6) : 1;

    const qaHistoryRaw = Array.isArray(body.qaHistory) ? body.qaHistory : [];
    const qaHistory = qaHistoryRaw
      .slice(0, 30)
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const rec = item as Record<string, unknown>;
        const question = typeof rec.question === 'string' ? rec.question.trim().slice(0, 300) : '';
        const answer = typeof rec.answer === 'string' ? rec.answer.trim().slice(0, 300) : '';
        const pathy = typeof rec.pathy === 'string' ? rec.pathy.trim().slice(0, 20) : '';
        if (!question || !answer) return null;
        return { question, answer, pathy };
      })
      .filter((x): x is { question: string; answer: string; pathy: string } => x !== null);

    const isOneByOne = Boolean(body.oneByOne);
    const pathyInstruction =
      pathyMode === 'ayurveda'
        ? `Ask ONLY Ayurvedic questions (Dosha-Dushya, Sama/Nirama, Agni/Kostha, Kala, Upashaya). pathy="ayurveda".`
        : pathyMode === 'allopathy'
          ? `Ask ONLY Modern Medicine questions (timeline, ROS, exposures, red flags, discriminators). pathy="allopathy".`
          : `Alternate Ayurveda & Allopathy across turns (prefer "${round % 2 === 1 ? 'allopathy' : 'ayurveda'}" for 1 question).`;

    const historyBlock =
      qaHistory.length > 0
        ? `\nASKED (DO NOT REPEAT):\n${qaHistory
            .map((qa, i) => `${i + 1}. Q: ${qa.question} -> A: ${qa.answer}`)
            .join('\n')}`
        : '';

    const countInstruction = isOneByOne
      ? `Return EXACTLY 1 highest-yield next question.`
      : `Return 2 non-overlapping questions (or [] if confidencePercent >= 82 or round >= 6).`;

    // Crisp prompt for lower latency & fewer output tokens
    const prompt = `Senior BAMS + MBBS physician confirming suspected disease, exact subtype, and Acute/Subacute/Chronic stage.
Age:${patientAge} | Gender:${patientGender} | Duration:${duration} | Prakriti:${prakriti} | Agni:${agni} | Kostha:${kostha}
Hint:${diseaseHint || 'None'} | Symptoms:${symptoms || diseaseHint} | Notes:${notes || 'None'} | Round:${round} | Pathy:${pathyMode}
${historyBlock}
Rules: ${pathyInstruction} ${languageInstruction} ${countInstruction} Never repeat asked Qs. Give 4-5 question-specific options (no generic Yes/No). Keep "reasoning" to 1-2 short sentences.

Return ONLY raw JSON:
{
  "round": ${round},
  "pathyMode": "${pathyMode}",
  "workingHypothesis": "Short impression with subtype & acute/chronic stage",
  "confidencePercent": 60,
  "readyForDiagnosis": false,
  "primaryDiagnosisCandidate": {
    "name": "Disease name",
    "typeOrSubtype": "Exact type/subtype",
    "acuity": "Acute",
    "ayurvedicType": "Ayurvedic vyadhi, Nava/Jeerna & dosha subtype",
    "modernType": "Modern diagnosis & subtype",
    "reasoning": "1-2 short sentences why."
  },
  "nextQuestions": [
    {
      "id": "q_r${round}_1",
      "question": "Short direct question",
      "pathy": "${pathyMode === 'allopathy' ? 'allopathy' : 'ayurveda'}",
      "purpose": "Subtype clue",
      "options": ["Option 1", "Option 2", "Option 3", "Option 4"]
    }
  ]
}`;

    const result = await callAiJsonWithRouting(prompt);
    const parsed = JSON.parse(result.text) as Record<string, unknown>;
    const hasQuestions = Array.isArray(parsed.nextQuestions) && parsed.nextQuestions.length > 0;
    const isConfirmed =
      Boolean(parsed.readyForDiagnosis) ||
      (typeof parsed.confidencePercent === 'number' && parsed.confidencePercent >= 82);
    if (!hasQuestions && !isConfirmed) {
      sendJson(res, 502, { error: 'AI returned no follow-up questions.' });
      return;
    }

    sendJson(res, 200, { text: result.text, providerUsed: result.providerUsed });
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

    const prompt = `Senior Dermatology/Internal Medicine + BAMS Acharya inspecting a clinical photo with history. Be honest if photo is unclear.
Age:${patientAge} | Gender:${patientGender} | Duration:${duration || 'NA'} | Prakriti/Agni/Kostha:${prakriti || 'NA'}/${agni || 'NA'}/${kostha || 'NA'}
Symptoms:${symptoms || 'NA'} | Hint:${diseaseHint || 'None'} | Notes:${notes || 'None'}

Return ONLY compact raw JSON (2-3 differentials, 2-3 questions, 1-2 short sentences for reasoning):
{
  "imageQuality": "good" | "limited" | "unclear",
  "imageQualityNote": "Short note",
  "visualFindings": ["Concise finding 1", "Concise finding 2"],
  "symptomCorrelation": "1-2 crisp sentences",
  "primaryImpression": {
    "conditionName": "Combined label",
    "ayurvedicName": "Ayurvedic vyadhi & subtype",
    "modernName": "Modern diagnosis",
    "confidencePercent": 72,
    "reasoning": "1-2 short sentences"
  },
  "differentials": [
    {"conditionName": "Name", "ayurvedicName": "Ayurvedic", "modernName": "Modern", "confidencePercent": 55, "whyConsider": "Short clue"}
  ],
  "questionsToConfirm": ["Short question"],
  "recommendedInvestigations": ["Short test"],
  "redFlags": ["Warning if any"],
  "suggestedSummaryForSymptoms": "1 concise visual summary line",
  "clinicalDisclaimer": "AI decision support only. Confirm clinically before prescribing."
}`;

    const rawText = await callGeminiVisionJson(
      base64Data,
      mimeType as 'image/jpeg' | 'image/png' | 'image/webp',
      prompt
    );
    if (!rawText) {
      sendJson(res, 502, { error: 'Empty response received from Gemini image analysis.' });
      return;
    }

    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    sendJson(res, 200, { analysis: parsed, text: rawText, providerUsed: 'gemini' });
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

    const cacheKey = normalizeCacheKey([
      symptoms,
      duration,
      String(patientAge),
      patientGender,
      prakriti,
      agni,
      kostha,
      notes,
    ]);
    if (!body.forceRefresh) {
      const cached = diagnosisCache.get(cacheKey);
      if (cached) {
        sendJson(res, 200, { ...cached, fromCache: true });
        return;
      }
    }

    // Ultra-crisp prompt for minimal output tokens & fast diagnosis pre-fill
    const prompt = `BAMS+MBBS doctor. Predict the SINGLE most likely suspected disease (Ayurvedic name + Modern in parentheses) and acuity. Keep reasoning strictly 1-2 short sentences.
Age:${patientAge} | Gender:${patientGender} | Duration:${duration || 'NA'} | Prakriti/Agni/Kostha:${prakriti || 'NA'}/${agni || 'NA'}/${kostha || 'NA'}
Symptoms:${symptoms} | Notes:${notes || 'None'}

Return ONLY raw JSON:
{"diseaseName":"Amlapitta (GERD)","ayurvedicName":"Amlapitta","modernName":"GERD","acuity":"Acute|Subacute|Chronic|Undetermined","confidencePercent":65,"reasoning":"1-2 short sentences."}`;

    const result = await callAiJsonWithRouting(prompt);
    const parsed = JSON.parse(result.text) as Record<string, unknown>;
    if (!parsed || typeof parsed.diseaseName !== 'string' || !parsed.diseaseName.trim()) {
      sendJson(res, 502, { error: 'AI did not return a suspected disease name.' });
      return;
    }

    const payload = {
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
        typeof parsed.reasoning === 'string' ? parsed.reasoning.trim().slice(0, 260) : '',
      providerUsed: result.providerUsed,
    };

    diagnosisCache.set(cacheKey, payload);
    sendJson(res, 200, payload);
  } catch (err) {
    console.error('[geminiRoutes] handleGeminiSuggestDiagnosis failed:', err);
    const message = err instanceof Error ? err.message : 'Unable to suggest suspected diagnosis.';
    sendJson(res, 502, { error: message });
  }
}
