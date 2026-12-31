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

  const parsed = readConfigFromDisk();
  const fileProjectId = String(parsed?.projectId || '').trim();
  const fileDbId = String(parsed?.firestoreDatabaseId || '').trim();
  const envProjectId = (process.env.FIREBASE_PROJECT_ID || '').trim();
  const envDbId = (process.env.FIREBASE_DATABASE_ID || '').trim();

  // Always prefer firebase-applet-config.json so backend verification matches the
  // compiled Vite frontend config; stale FIREBASE_PROJECT_ID env vars cause aud_mismatch.
  if (fileProjectId) {
    if (envProjectId && envProjectId !== fileProjectId) {
      console.warn(
        `[firebaseAuth] Ignoring stale FIREBASE_PROJECT_ID (${envProjectId}); using firebase-applet-config.json projectId (${fileProjectId}).`
      );
    }
    cachedCfg = {
      projectId: fileProjectId,
      firestoreDatabaseId: fileDbId || envDbId || '(default)',
    };
    return cachedCfg;
  }

  if (envProjectId) {
    cachedCfg = {
      projectId: envProjectId,
      firestoreDatabaseId: envDbId || '(default)',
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
async function verifyFirebaseIdTokenWithReason(
  token: string,
  projectId: string
): Promise<{ decoded: DecodedIdToken | null; reason: string }> {
  const parts = token.split('.');
  if (parts.length !== 3) return { decoded: null, reason: 'invalid_format' };
  const [headerB64, payloadB64, signatureB64] = parts;
  if (!headerB64 || !payloadB64 || !signatureB64) return { decoded: null, reason: 'invalid_format' };

  const header = decodeBase64UrlJson(headerB64);
  const payload = decodeBase64UrlJson(payloadB64);
  if (!header || !payload) return { decoded: null, reason: 'invalid_json' };

  if (header.alg !== 'RS256') return { decoded: null, reason: 'bad_alg' };
  const kid = typeof header.kid === 'string' ? header.kid.trim() : '';
  if (!kid) return { decoded: null, reason: 'missing_kid' };

  const nowSec = Math.floor(Date.now() / 1000);
  const exp = Number(payload.exp);
  const iat = Number(payload.iat);
  const authTime = payload.auth_time !== undefined ? Number(payload.auth_time) : undefined;
  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const aud = typeof payload.aud === 'string' ? payload.aud.trim() : '';
  const iss = typeof payload.iss === 'string' ? payload.iss.trim() : '';

  if (!Number.isFinite(exp) || exp <= nowSec) {
    console.warn('[firebaseAuth] Token expired or missing exp.');
    return { decoded: null, reason: 'expired' };
  }
  if (!Number.isFinite(iat) || iat > nowSec + 300) {
    console.warn('[firebaseAuth] Token iat is in the future beyond tolerance.');
    return { decoded: null, reason: 'future_iat' };
  }
  if (authTime !== undefined && (!Number.isFinite(authTime) || authTime > nowSec + 300)) {
    console.warn('[firebaseAuth] Token auth_time is in the future beyond tolerance.');
    return { decoded: null, reason: 'future_auth_time' };
  }
  if (!sub || sub.length > 128) {
    console.warn('[firebaseAuth] Token missing valid sub.');
    return { decoded: null, reason: 'missing_sub' };
  }
  if (aud !== projectId) {
    console.warn(`[firebaseAuth] Token audience mismatch (expected ${projectId}, got ${aud}).`);
    return { decoded: null, reason: `aud_mismatch: expected=${projectId}, got=${aud || 'empty'}` };
  }
  if (iss !== `https://securetoken.google.com/${projectId}`) {
    console.warn(`[firebaseAuth] Token issuer mismatch (expected https://securetoken.google.com/${projectId}, got ${iss}).`);
    return { decoded: null, reason: `iss_mismatch: expected=${projectId}` };
  }

  let certs: Record<string, string>;
  try {
    certs = await getGoogleSecureTokenCerts(false);
  } catch (err) {
    console.error('[firebaseAuth] Cert fetch failed:', err);
    return { decoded: null, reason: 'cert_fetch_failed' };
  }
  let certPem = certs[kid];
  if (!certPem) {
    try {
      certs = await getGoogleSecureTokenCerts(true);
      certPem = certs[kid];
    } catch (err) {
      console.error('[firebaseAuth] Cert refresh failed:', err);
      return { decoded: null, reason: 'cert_fetch_failed' };
    }
  }
  if (!certPem) {
    console.warn(`[firebaseAuth] No matching Google public cert for kid=${kid}.`);
    return { decoded: null, reason: 'missing_cert' };
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`, 'utf8');
  verifier.end();
  const signatureBuf = Buffer.from(signatureB64, 'base64url');
  const isValid = verifier.verify(certPem, signatureBuf);
  if (!isValid) {
    console.warn('[firebaseAuth] Token signature verification failed.');
    return { decoded: null, reason: 'bad_signature' };
  }

  return {
    reason: 'ok',
    decoded: {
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
    },
  };
}

function getBearerCandidates(req: ApiRequest): string[] {
  const out: string[] = [];
  const custom = getHeader(req, 'x-firebase-id-token');
  if (custom) out.push(custom);
  const authHeader = getHeader(req, 'authorization');
  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer && !out.includes(bearer)) out.push(bearer);
  }
  return out;
}

export function extractBearerToken(req: ApiRequest): string {
  return getBearerCandidates(req)[0] || '';
}

export async function verifyBearerTokenWithReason(
  req: ApiRequest
): Promise<{ decoded: DecodedIdToken | null; token: string; reason: string }> {
  try {
    const cfg = getFirebaseConfig();
    if (!cfg.projectId) return { decoded: null, token: '', reason: 'missing_project_id' };
    const candidates = getBearerCandidates(req);
    if (candidates.length === 0) return { decoded: null, token: '', reason: 'missing_token' };

    let lastReason = 'invalid_token';
    for (const token of candidates) {
      const res = await verifyFirebaseIdTokenWithReason(token, cfg.projectId);
      if (res.decoded) return { decoded: res.decoded, token, reason: 'ok' };
      lastReason = res.reason;
    }
    return { decoded: null, token: '', reason: lastReason };
  } catch (err) {
    console.error('[firebaseAuth] Token verification failed:', err);
    return { decoded: null, token: '', reason: 'verify_exception' };
  }
}

/**
 * Verifies a Firebase ID token via Google public keys only (no IAM / no Admin SDK).
 * Safe and ultra-fast on Firebase Starter Tier and Vercel Serverless Node.js runtime.
 */
export async function verifyBearerToken(req: ApiRequest): Promise<DecodedIdToken | null> {
  return (await verifyBearerTokenWithReason(req)).decoded;
}

export function isDecodedAdmin(decoded: DecodedIdToken | null): boolean {
  return Boolean(
    decoded &&
      decoded.email_verified === true &&
      typeof decoded.email === 'string' &&
      decoded.email.toLowerCase() === ADMIN_EMAIL
  );
}

async function fetchUserScopedFirestoreDoc(
  collectionPath: string,
  bearerToken: string
): Promise<Record<string, unknown> | null> {
  const cfg = getFirebaseConfig();
  if (!cfg.projectId || !cfg.firestoreDatabaseId || !bearerToken) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/${collectionPath}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${bearerToken}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { fields?: Record<string, unknown> };
  return json.fields || null;
}

function parseFirestoreBool(field: unknown): boolean {
  if (!field || typeof field !== 'object') return false;
  return (field as { booleanValue?: boolean }).booleanValue === true;
}

function parseFirestoreStringArray(field: unknown): string[] {
  if (!field || typeof field !== 'object') return [];
  const arr = (field as { arrayValue?: { values?: Array<{ stringValue?: string }> } }).arrayValue
    ?.values;
  if (!Array.isArray(arr)) return [];
  return arr
    .map((item) => (typeof item?.stringValue === 'string' ? item.stringValue : ''))
    .filter(Boolean);
}

/**
 * Matches firestore.rules: allows primary admin (ayurveez@gmail.com),
 * secondary /admins/{uid} documents, and active /admin_staff/{email} managers
 * with 'payment_gateway' access — verified with the caller's own ID token (no IAM needed).
 */
export async function isAuthorizedPaymentAdminOrStaff(
  decoded: DecodedIdToken | null,
  bearerToken: string
): Promise<boolean> {
  if (!decoded || decoded.email_verified !== true) return false;
  if (isDecodedAdmin(decoded)) return true;
  if (!bearerToken) return false;

  try {
    const adminDoc = await fetchUserScopedFirestoreDoc(
      `admins/${encodeURIComponent(decoded.uid)}`,
      bearerToken
    );
    if (adminDoc) return true;
  } catch {
    // continue to admin_staff check
  }

  const emailLower = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
  if (!emailLower) return false;

  try {
    const staffDoc = await fetchUserScopedFirestoreDoc(
      `admin_staff/${encodeURIComponent(emailLower)}`,
      bearerToken
    );
    if (!staffDoc) return false;
    const active = parseFirestoreBool(staffDoc.active);
    const role = parseFirestoreString(staffDoc.role);
    const allowedPages = parseFirestoreStringArray(staffDoc.allowedPages);
    return active && role === 'manager' && allowedPages.includes('payment_gateway');
  } catch {
    return false;
  }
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
