/**
 * Shared client-side clinical image compression & 90-day (3-month) auto-expiry utilities.
 */

export const CLINICAL_IMAGE_RETENTION_DAYS = 90;
export const CLINICAL_IMAGE_RETENTION_MS = CLINICAL_IMAGE_RETENTION_DAYS * 24 * 60 * 60 * 1000;
export const CLINICAL_IMAGE_MAX_DATA_URL_CHARS = 280000; // ~210 KB binary JPEG, safe in Firestore 1MB docs

export interface CompressedClinicalImage {
  dataUrl: string;
  mimeType: 'image/jpeg';
  fileName: string;
  sizeBytes: number;
  uploadedAtMs: number;
  expiresAtMs: number;
}

export function toEpochMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (value && typeof value === 'object') {
    const v = value as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof v.toMillis === 'function') {
      const ms = v.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    const sec = typeof v.seconds === 'number' ? v.seconds : v._seconds;
    if (typeof sec === 'number' && Number.isFinite(sec)) {
      return sec * 1000;
    }
  }
  return null;
}

export function isClinicalImageExpired(
  expiresAt: unknown,
  uploadedAt?: unknown,
  nowMs = Date.now()
): boolean {
  const expMs = toEpochMs(expiresAt);
  if (expMs !== null) {
    return nowMs >= expMs;
  }
  const upMs = toEpochMs(uploadedAt);
  if (upMs !== null) {
    return nowMs >= upMs + CLINICAL_IMAGE_RETENTION_MS;
  }
  return false;
}

export function formatImageExpiryDate(expiresAt: unknown, uploadedAt?: unknown): string {
  const expMs =
    toEpochMs(expiresAt) ??
    (() => {
      const up = toEpochMs(uploadedAt);
      return up !== null ? up + CLINICAL_IMAGE_RETENTION_MS : null;
    })();
  if (expMs === null) return '3 months from upload';
  try {
    return new Date(expMs).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '3 months from upload';
  }
}

export function splitDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const trimmed = String(dataUrl || '').trim();
  const match = trimmed.match(/^data:([^;]+);base64,(.+)$/i);
  if (!match) return null;
  return { mimeType: match[1].toLowerCase(), base64: match[2] };
}

export async function compressClinicalImageFile(
  file: File,
  maxDim = 960,
  maxChars = CLINICAL_IMAGE_MAX_DATA_URL_CHARS
): Promise<CompressedClinicalImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPG, PNG, or WEBP).');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Image is larger than 15 MB. Please select a smaller photo.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode this image. Please try a JPG or PNG photo.'));
    el.src = rawDataUrl;
  });

  let width = img.naturalWidth || img.width || 800;
  let height = img.naturalHeight || img.height || 600;
  if (width > maxDim || height > maxDim) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not prepare image processor in this browser.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const qualities = [0.78, 0.65, 0.52, 0.4];
  let outUrl = '';
  for (const q of qualities) {
    const candidate = canvas.toDataURL('image/jpeg', q);
    outUrl = candidate;
    if (candidate.length <= maxChars) break;
  }

  if (outUrl.length > maxChars) {
    const smallerCanvas = document.createElement('canvas');
    smallerCanvas.width = Math.max(1, Math.round(width * 0.68));
    smallerCanvas.height = Math.max(1, Math.round(height * 0.68));
    const sCtx = smallerCanvas.getContext('2d');
    if (sCtx) {
      sCtx.fillStyle = '#FFFFFF';
      sCtx.fillRect(0, 0, smallerCanvas.width, smallerCanvas.height);
      sCtx.drawImage(canvas, 0, 0, smallerCanvas.width, smallerCanvas.height);
      outUrl = smallerCanvas.toDataURL('image/jpeg', 0.55);
      if (outUrl.length > maxChars) {
        outUrl = smallerCanvas.toDataURL('image/jpeg', 0.38);
      }
    }
  }

  if (outUrl.length > maxChars) {
    throw new Error('Image is still too large after compression. Please crop it closer and retry.');
  }

  const nowMs = Date.now();
  const base64Part = outUrl.split(',')[1] || '';
  const sizeBytes = Math.round((base64Part.length * 3) / 4);
  return {
    dataUrl: outUrl,
    mimeType: 'image/jpeg',
    fileName: (file.name || 'clinical-photo.jpg').slice(0, 140),
    sizeBytes,
    uploadedAtMs: nowMs,
    expiresAtMs: nowMs + CLINICAL_IMAGE_RETENTION_MS,
  };
}
