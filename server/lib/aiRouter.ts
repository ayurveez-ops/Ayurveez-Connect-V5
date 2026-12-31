import { GoogleGenAI } from '@google/genai';
import { fetchPublicFirestoreDoc } from './firebaseAuth.ts';

export type AiProviderId = 'gemini' | 'groq' | 'openrouter' | 'anthropic' | 'openai';

const GEMINI_MODEL = 'gemini-helium';
const ALL_PROVIDER_IDS: AiProviderId[] = ['gemini', 'groq', 'openrouter', 'anthropic', 'openai'];

export interface AiRoutingSettings {
  aiMultiProviderEnabled: boolean;
  aiPrimaryProvider: AiProviderId;
  aiEnabledProviders: AiProviderId[];
}

export interface AiProviderStatusInfo {
  id: AiProviderId;
  label: string;
  envVar: string;
  configured: boolean;
  freeTier: boolean;
  model: string;
  note: string;
}

export interface AiJsonResult {
  text: string;
  providerUsed: AiProviderId;
  attemptedProviders: AiProviderId[];
}

let cachedGeminiClient: GoogleGenAI | null = null;
let cachedGeminiKey = '';

function getGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
}

export function getGeminiClientSingleton(): GoogleGenAI | null {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  if (cachedGeminiClient && cachedGeminiKey === apiKey) {
    return cachedGeminiClient;
  }
  cachedGeminiKey = apiKey;
  cachedGeminiClient = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  return cachedGeminiClient;
}

function getProviderApiKey(id: AiProviderId): string {
  switch (id) {
    case 'gemini':
      return getGeminiApiKey();
    case 'groq':
      return (process.env.GROQ_API_KEY || '').trim();
    case 'openrouter':
      return (process.env.OPENROUTER_API_KEY || '').trim();
    case 'anthropic':
      return (process.env.ANTHROPIC_API_KEY || '').trim();
    case 'openai':
      return (process.env.OPENAI_API_KEY || '').trim();
  }
}

function getProviderModel(id: AiProviderId): string {
  switch (id) {
    case 'gemini':
      return GEMINI_MODEL;
    case 'groq':
      return (process.env.GROQ_MODEL || '').trim() || 'llama-3.3-70b-versatile';
    case 'openrouter':
      return (
        (process.env.OPENROUTER_MODEL || '').trim() || 'meta-llama/llama-3.3-70b-instruct:free'
      );
    case 'anthropic':
      return (process.env.ANTHROPIC_MODEL || '').trim() || 'claude-3-5-haiku-latest';
    case 'openai':
      return (process.env.OPENAI_MODEL || '').trim() || 'gpt-4o-mini';
  }
}

export function getAiProvidersStatusList(): AiProviderStatusInfo[] {
  return [
    {
      id: 'gemini',
      label: 'Google Gemini',
      envVar: 'GEMINI_API_KEY',
      configured: Boolean(getProviderApiKey('gemini')),
      freeTier: true,
      model: getProviderModel('gemini'),
      note: 'Default engine · Supports text, shlokas & clinical image analysis',
    },
    {
      id: 'groq',
      label: 'Groq (Llama 3.3 70B)',
      envVar: 'GROQ_API_KEY',
      configured: Boolean(getProviderApiKey('groq')),
      freeTier: true,
      model: getProviderModel('groq'),
      note: 'Ultra-fast responses · Free API key at console.groq.com',
    },
    {
      id: 'openrouter',
      label: 'OpenRouter (Free Models)',
      envVar: 'OPENROUTER_API_KEY',
      configured: Boolean(getProviderApiKey('openrouter')),
      freeTier: true,
      model: getProviderModel('openrouter'),
      note: 'Free models available · API key at openrouter.ai',
    },
    {
      id: 'anthropic',
      label: 'Anthropic Claude (Haiku)',
      envVar: 'ANTHROPIC_API_KEY',
      configured: Boolean(getProviderApiKey('anthropic')),
      freeTier: false,
      model: getProviderModel('anthropic'),
      note: 'Paid API · High quality clinical reasoning fallback',
    },
    {
      id: 'openai',
      label: 'OpenAI (GPT-4o mini)',
      envVar: 'OPENAI_API_KEY',
      configured: Boolean(getProviderApiKey('openai')),
      freeTier: false,
      model: getProviderModel('openai'),
      note: 'Paid API · Fast structured JSON fallback',
    },
  ];
}

export function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace > 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1).trim();
  }
  return trimmed;
}

// -----------------------------------------------------------------------------
// Bounded Admin Routing Settings Cache (30s TTL — respects admin toggle quickly)
// -----------------------------------------------------------------------------
const ROUTING_CACHE_TTL_MS = 30_000;
let cachedRouting: { settings: AiRoutingSettings; expiresAtMs: number } | null = null;

function isValidProviderId(val: unknown): val is AiProviderId {
  return typeof val === 'string' && (ALL_PROVIDER_IDS as string[]).includes(val);
}

export async function getAdminAiRoutingSettings(forceRefresh = false): Promise<AiRoutingSettings> {
  const now = Date.now();
  if (!forceRefresh && cachedRouting && cachedRouting.expiresAtMs > now) {
    return cachedRouting.settings;
  }

  const defaults: AiRoutingSettings = {
    aiMultiProviderEnabled: false,
    aiPrimaryProvider: 'gemini',
    aiEnabledProviders: ['gemini'],
  };

  try {
    const fields = await fetchPublicFirestoreDoc('settings/platform');
    if (fields) {
      const enabledBool =
        (fields.aiMultiProviderEnabled as { booleanValue?: boolean } | undefined)?.booleanValue ===
        true;
      const rawPrimary = (fields.aiPrimaryProvider as { stringValue?: string } | undefined)
        ?.stringValue;
      const primary: AiProviderId = isValidProviderId(rawPrimary) ? rawPrimary : 'gemini';
      const arrValues = (
        fields.aiEnabledProviders as { arrayValue?: { values?: Array<{ stringValue?: string }> } }
      )?.arrayValue?.values;
      const parsedList: AiProviderId[] = Array.isArray(arrValues)
        ? Array.from(
            new Set(
              arrValues
                .map((v) => v?.stringValue)
                .filter((v): v is AiProviderId => isValidProviderId(v))
            )
          )
        : ['gemini'];
      if (parsedList.length === 0) parsedList.push('gemini');
      const settings: AiRoutingSettings = {
        aiMultiProviderEnabled: enabledBool,
        aiPrimaryProvider: primary,
        aiEnabledProviders: parsedList,
      };
      cachedRouting = { settings, expiresAtMs: now + ROUTING_CACHE_TTL_MS };
      return settings;
    }
  } catch (err) {
    console.warn('[aiRouter] Could not read settings/platform; defaulting to Gemini only.', err);
  }

  cachedRouting = { settings: defaults, expiresAtMs: now + ROUTING_CACHE_TTL_MS };
  return defaults;
}

function resolveProviderChain(settings: AiRoutingSettings): AiProviderId[] {
  // Strict gating: when Admin toggle is OFF, ONLY Gemini is ever used.
  if (!settings.aiMultiProviderEnabled) {
    return getProviderApiKey('gemini') ? ['gemini'] : [];
  }

  const allowed = new Set<AiProviderId>(settings.aiEnabledProviders);
  const ordered: AiProviderId[] = [];
  const pushIfReady = (id: AiProviderId) => {
    if (!ordered.includes(id) && getProviderApiKey(id)) {
      ordered.push(id);
    }
  };

  if (allowed.has(settings.aiPrimaryProvider)) {
    pushIfReady(settings.aiPrimaryProvider);
  }
  for (const id of settings.aiEnabledProviders) {
    pushIfReady(id);
  }
  // Always allow Gemini as final safety net if configured
  pushIfReady('gemini');

  return ordered;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function invokeGeminiJson(prompt: string, timeoutMs: number): Promise<string> {
  const ai = getGeminiClientSingleton();
  if (!ai) throw new Error('GEMINI_API_KEY is not configured on the server.');
  const interaction = await withTimeout(
    ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
      },
    }),
    timeoutMs,
    'Gemini'
  );
  return stripJsonCodeFences(interaction.output_text || '');
}

async function invokeOpenAiCompatibleJson(
  url: string,
  apiKey: string,
  model: string,
  prompt: string,
  timeoutMs: number,
  extraHeaders?: Record<string, string>,
  label = 'AI'
): Promise<string> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      ...(extraHeaders || {}),
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'system',
          content: 'Respond strictly with a single valid raw JSON object matching the user schema. No markdown fences or prose.',
        },
        { role: 'user', content: prompt },
      ],
      temperature: 0.2,
      response_format: { type: 'json_object' },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`${label} HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data?.choices?.[0]?.message?.content || '';
  return stripJsonCodeFences(content);
}

async function invokeAnthropicJson(prompt: string, timeoutMs: number): Promise<string> {
  const apiKey = getProviderApiKey('anthropic');
  const model = getProviderModel('anthropic');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 2048,
      system: 'Respond strictly with a single valid raw JSON object matching the user schema. Do not include markdown fences or extra text.',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.2,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Claude HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }
  const data = (await res.json()) as {
    content?: Array<{ type?: string; text?: string }>;
  };
  const text = (data?.content || [])
    .filter((c) => c?.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text)
    .join('');
  return stripJsonCodeFences(text);
}

async function invokeProviderById(
  id: AiProviderId,
  prompt: string,
  timeoutMs: number
): Promise<string> {
  switch (id) {
    case 'gemini':
      return invokeGeminiJson(prompt, timeoutMs);
    case 'groq':
      return invokeOpenAiCompatibleJson(
        'https://api.groq.com/openai/v1/chat/completions',
        getProviderApiKey('groq'),
        getProviderModel('groq'),
        prompt,
        timeoutMs,
        undefined,
        'Groq'
      );
    case 'openrouter':
      return invokeOpenAiCompatibleJson(
        'https://openrouter.ai/api/v1/chat/completions',
        getProviderApiKey('openrouter'),
        getProviderModel('openrouter'),
        prompt,
        timeoutMs,
        {
          'HTTP-Referer': process.env.PUBLIC_SITE_URL || 'https://ayurveezconnect.com',
          'X-Title': 'Ayurveez Connect',
        },
        'OpenRouter'
      );
    case 'openai':
      return invokeOpenAiCompatibleJson(
        'https://api.openai.com/v1/chat/completions',
        getProviderApiKey('openai'),
        getProviderModel('openai'),
        prompt,
        timeoutMs,
        undefined,
        'OpenAI'
      );
    case 'anthropic':
      return invokeAnthropicJson(prompt, timeoutMs);
  }
}

export async function callAiJsonWithRouting(
  prompt: string,
  opts?: { timeoutMs?: number }
): Promise<AiJsonResult> {
  const settings = await getAdminAiRoutingSettings();
  const chain = resolveProviderChain(settings);
  if (chain.length === 0) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const attempted: AiProviderId[] = [];
  let lastError: unknown = null;

  for (let i = 0; i < chain.length; i++) {
    const providerId = chain[i];
    attempted.push(providerId);
    const hasBackup = i < chain.length - 1;
    const perCallTimeout = opts?.timeoutMs ?? (hasBackup ? 25000 : 60000);
    try {
      const rawText = await invokeProviderById(providerId, prompt, perCallTimeout);
      if (!rawText) {
        throw new Error(`Empty response from ${providerId}.`);
      }
      // Validate strict JSON before accepting
      JSON.parse(rawText);
      return { text: rawText, providerUsed: providerId, attemptedProviders: attempted };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(
        `[aiRouter] Provider "${providerId}" failed (${msg})${hasBackup ? ' — trying next backup.' : '.'}`
      );
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('All configured AI providers failed to respond.');
}

export async function callGeminiVisionJson(
  base64Data: string,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
  prompt: string,
  timeoutMs = 22000
): Promise<string> {
  const ai = getGeminiClientSingleton();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  const interaction = await withTimeout(
    ai.interactions.create({
      model: GEMINI_MODEL,
      input: [
        {
          type: 'image',
          mime_type: mimeType,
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
    }),
    timeoutMs,
    'Gemini Vision'
  );
  return stripJsonCodeFences(interaction.output_text || '');
}

// -----------------------------------------------------------------------------
// Bounded Server-Side TTL Cache for Instant Repeat Diagnosis / Shloka Lookups
// -----------------------------------------------------------------------------
export class BoundedTtlCache<V> {
  private readonly store = new Map<string, { value: V; expiresAtMs: number }>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(maxEntries: number, ttlMs: number) {
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
  }

  get(key: string): V | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAtMs <= Date.now()) {
      this.store.delete(key);
      return null;
    }
    // Refresh recency
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V): void {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    this.store.set(key, { value, expiresAtMs: Date.now() + this.ttlMs });
  }
}
