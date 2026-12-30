import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getHeader, type ApiRequest } from './http.ts';

export const ADMIN_EMAIL = 'ayurveez@gmail.com';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

export interface FirebaseClientConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

export interface DecodedIdToken {
  uid: string;
  sub: string;
  aud: string;
  iss: string;
  exp: number;
  iat: number;
  auth_time?: number;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  [key: string]: unknown;
}

let cachedCfg: FirebaseClientConfig | null = null;
let cachedCerts: { keys: Record<string, string>; expiresAtMs: number } | null = null;

function readConfigFromDisk(): Partial<FirebaseClientConfig> | null {
  const candidates: string[] = [path.join(process.cwd(), 'firebase-applet-config.json')];
  try {
    const thisDir = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(
      path.resolve(thisDir, '../firebase-applet-config.json'),
      path.resolve(thisDir, '../../firebase-applet-config.json'),
      path.resolve(thisDir, '../../../firebase-applet-config.json')
    );
  } catch {
    // ignore if import.meta.url is unavailable
  }

  for (const cfgPath of candidates) {
    try {
      if (!fs.existsSync(cfgPath)) continue;
      const raw = fs.readFileSync(cfgPath, 'utf8');
      return JSON.parse(raw) as Partial<FirebaseClientConfig>;
    } catch {
      // try next candidate
    }
  }
  return null;
}

export function getFirebaseConfig(): FirebaseClientConfig {
  if (cachedCfg) return cachedCfg;

  const envProjectId = (process.env.FIREBASE_PROJECT_ID || '').trim();
  const envDbId = (process.env.FIREBASE_DATABASE_ID || '').trim();
  if (envProjectId) {
    cachedCfg = {
      projectId: envProjectId,
      firestoreDatabaseId: envDbId || '(default)',
    };
    return cachedCfg;
  }

  const parsed = readConfigFromDisk();
  if (parsed) {
    cachedCfg = {
      projectId: String(parsed.projectId || '').trim(),
      firestoreDatabaseId: String(parsed.firestoreDatabaseId || '(default)').trim(),
    };
    return cachedCfg;
  }

  cachedCfg = { projectId: '', firestoreDatabaseId: '(default)' };
  return cachedCfg;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const raw = Buffer.from(segment, 'base64url').toString('utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function getGoogleSecureTokenCerts(forceRefresh = false): Promise<Record<string, string>> {
  const nowMs = Date.now();
  if (!forceRefresh && cachedCerts && cachedCerts.expiresAtMs > nowMs) {
    return cachedCerts.keys;
  }

  const res = await fetch(GOOGLE_CERTS_URL, {
    method: 'GET',
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public keys (HTTP ${res.status}).`);
  }
  const keys = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(21600, Math.max(300, Number(maxAgeMatch[1]))) : 3600;
  cachedCerts = {
    keys,
    expiresAtMs: nowMs + maxAgeSec * 1000,
  };
  return keys;
}

/**
 * Verifies a Firebase Auth ID token using Google's official X.509 public keys
 * and Node.js built-in RS256 verification (zero native/firebase-admin runtime bloat).
 */
async function verifyFirebaseIdToken(
  token: string,
  projectId: string
): Promise<DecodedIdToken | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = parts;
  if (!headerB64 || !payloadB64 || !signatureB64) return null;

  const header = decodeBase64UrlJson(headerB64);
  const payload = decodeBase64UrlJson(payloadB64);
  if (!header || !payload) return null;

  if (header.alg !== 'RS256') return null;
  const kid = typeof header.kid === 'string' ? header.kid.trim() : '';
  if (!kid) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const exp = Number(payload.exp);
  const iat = Number(payload.iat);
  const authTime = payload.auth_time !== undefined ? Number(payload.auth_time) : undefined;
  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const aud = typeof payload.aud === 'string' ? payload.aud.trim() : '';
  const iss = typeof payload.iss === 'string' ? payload.iss.trim() : '';

  if (!Number.isFinite(exp) || exp <= nowSec) return null;
  if (!Number.isFinite(iat) || iat > nowSec + 60) return null;
  if (authTime !== undefined && (!Number.isFinite(authTime) || authTime > nowSec + 60)) {
    return null;
  }
  if (!sub || sub.length > 128) return null;
  if (aud !== projectId) return null;
  if (iss !== `https://securetoken.google.com/${projectId}`) return null;

  let certs = await getGoogleSecureTokenCerts(false);
  let certPem = certs[kid];
  if (!certPem) {
    // Handle key rotation once
    certs = await getGoogleSecureTokenCerts(true);
    certPem = certs[kid];
  }
  if (!certPem) return null;

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`, 'utf8');
  verifier.end();
  const signatureBuf = Buffer.from(signatureB64, 'base64url');
  const isValid = verifier.verify(certPem, signatureBuf);
  if (!isValid) return null;

  return {
    ...payload,
    uid: sub,
    sub,
    aud,
    iss,
    exp,
    iat,
    auth_time: authTime,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    email_verified: payload.email_verified === true,
  };
}

/**
 * Verifies a Firebase ID token via Google public keys only (no IAM / no Admin SDK).
 * Safe and ultra-fast on Firebase Starter Tier and Vercel Serverless Node.js runtime.
 */
export async function verifyBearerToken(req: ApiRequest): Promise<DecodedIdToken | null> {
  try {
    const cfg = getFirebaseConfig();
    if (!cfg.projectId) return null;
    const authHeader = getHeader(req, 'authorization');
    if (!authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    if (!token) return null;
    return await verifyFirebaseIdToken(token, cfg.projectId);
  } catch (err) {
    console.error('[firebaseAuth] Token verification failed:', err);
    return null;
  }
}

export function isDecodedAdmin(decoded: DecodedIdToken | null): boolean {
  return Boolean(
    decoded &&
      decoded.email_verified === true &&
      typeof decoded.email === 'string' &&
      decoded.email.toLowerCase() === ADMIN_EMAIL
  );
}

export function parseFirestoreNumber(field: unknown): number | null {
  if (!field || typeof field !== 'object') return null;
  const f = field as { integerValue?: string; doubleValue?: number | string };
  if (f.doubleValue !== undefined) {
    const n = Number(f.doubleValue);
    return Number.isFinite(n) ? n : null;
  }
  if (f.integerValue !== undefined) {
    const n = Number(f.integerValue);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function parseFirestoreString(field: unknown): string {
  if (!field || typeof field !== 'object') return '';
  const f = field as { stringValue?: string };
  return typeof f.stringValue === 'string' ? f.stringValue : '';
}

export async function fetchPublicFirestoreDoc(
  collectionPath: string
): Promise<Record<string, unknown> | null> {
  const cfg = getFirebaseConfig();
  if (!cfg.projectId || !cfg.firestoreDatabaseId) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/${collectionPath}`;
  const res = await fetch(url, {
    method: 'GET',
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Could not read public Firestore record (${res.status}).`);
  }
  const json = (await res.json()) as { fields?: Record<string, unknown> };
  return json.fields || null;
}
