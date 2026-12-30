import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getHeader, type ApiRequest } from './http.js';

export const ADMIN_EMAIL = 'ayurveez@gmail.com';

export interface FirebaseClientConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

let cachedCfg: FirebaseClientConfig | null = null;

function readConfigFromDisk(): Partial<FirebaseClientConfig> | null {
  const candidates: string[] = [path.join(process.cwd(), 'firebase-applet-config.json')];
  try {
    const thisDir = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(
      path.resolve(thisDir, '../../firebase-applet-config.json'),
      path.resolve(thisDir, '../firebase-applet-config.json')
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

function getAdminAuthApp() {
  try {
    const cfg = getFirebaseConfig();
    if (!cfg.projectId) return null;
    return getApps().length ? getApp() : initializeApp({ projectId: cfg.projectId });
  } catch (err) {
    console.error('[firebaseAuth] Failed to initialize Firebase Admin app:', err);
    return null;
  }
}

/**
 * Verifies a Firebase ID token via public keys only (no IAM / no Admin Firestore).
 * Safe on Firebase Starter Tier and Vercel Serverless Node.js runtime.
 */
export async function verifyBearerToken(req: ApiRequest): Promise<DecodedIdToken | null> {
  try {
    const app = getAdminAuthApp();
    if (!app) return null;
    const authHeader = getHeader(req, 'authorization');
    if (!authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    if (!token) return null;
    return await getAuth(app).verifyIdToken(token);
  } catch {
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
