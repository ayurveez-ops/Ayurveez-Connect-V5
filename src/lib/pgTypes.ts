import { AYURVEEZ_PAYMENT_DETAILS, AYURVEEZ_SUPPORT_WHATSAPP } from './types';

export type PgCategory = 'physical' | 'course' | 'subscription' | 'consultation' | 'service';
export type PgPayMethod = 'UPI_QR' | 'BANK_TRANSFER' | 'COD';
export type PgOrderStatus =
  | 'PAYMENT_PENDING'
  | 'PAYMENT_VERIFICATION_PENDING'
  | 'VERIFIED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'REFUNDED';
export type PgFulfillmentStatus =
  | 'PLACED'
  | 'CONFIRMED'
  | 'PACKED'
  | 'SHIPPED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface PgCharge {
  label: string;
  type: 'fixed' | 'percent';
  value: number;
  amountPaise: number;
}

export interface PgProduct {
  id: string;
  name: string;
  description: string;
  imageUrl?: string;
  category: PgCategory;
  baseAmountPaise: number;
  charges: PgCharge[];
  totalChargesPaise: number;
  originalAmountPaise: number;
  stockQuantity?: number;
  manufacturingDate?: string;
  expiryDate?: string;
  durationMonths?: number;
  allowUpi: boolean;
  allowBankTransfer: boolean;
  allowEmi: boolean;
  emiInstallments: 2 | 3;
  allowCod: boolean;
  active: boolean;
  updatedAt: string;
}

export interface PgOrder {
  id: string;
  orderNumber: string;
  productId?: string;
  bookingId?: string;
  productName: string;
  productCategory: PgCategory;
  paymentMethod: PgPayMethod;
  originalAmountPaise: number;
  discountPaise: number;
  payableAmountPaise: number;
  baseAmountPaise?: number;
  totalChargesPaise?: number;
  chargesSummary?: string;
  customerUid?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerUtr?: string;
  status: PgOrderStatus;
  rejectionReason?: string;
  bankCreditConfirmed?: boolean;
  verifiedAt?: string;
  expiresAtMs: number;
  isEmi?: boolean;
  emiInstallmentNumber?: number;
  emiTotalInstallments?: 2 | 3;
  emiDurationMonths?: number;
  emiAccessMonths?: number;
  shippingAddressLine?: string;
  shippingLandmark?: string;
  shippingPincode?: string;
  shippingCity?: string;
  shippingState?: string;
  expectedDelivery?: string;
  fulfillmentStatus?: PgFulfillmentStatus;
  courierName?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PgSettings {
  businessName: string;
  tagline: string;
  brandColor: string;
  logoUrl?: string;
  upiId: string;
  payeeName: string;
  customQrUrl?: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankName: string;
  bankBranch: string;
  supportWhatsapp: string;
  supportEmail: string;
  allowUpi: boolean;
  allowBankTransfer: boolean;
  allowEmi: boolean;
  allowCod: boolean;
  reservationMinutes: number;
}

export interface PgStoreData {
  settings: PgSettings;
  products: PgProduct[];
  orders: PgOrder[];
}

export const DEFAULT_PG_SETTINGS: PgSettings = {
  businessName: AYURVEEZ_PAYMENT_DETAILS.payeeName,
  tagline: 'Verified Ayurvedic Care & Direct Zero-Fee UPI Checkout',
  brandColor: '#0D3B2E',
  logoUrl: '',
  upiId: AYURVEEZ_PAYMENT_DETAILS.upiId,
  payeeName: AYURVEEZ_PAYMENT_DETAILS.payeeName,
  customQrUrl: '',
  bankAccountName: AYURVEEZ_PAYMENT_DETAILS.accountName,
  bankAccountNumber: AYURVEEZ_PAYMENT_DETAILS.accountNumber,
  bankIfsc: AYURVEEZ_PAYMENT_DETAILS.ifscCode,
  bankName: AYURVEEZ_PAYMENT_DETAILS.bankName,
  bankBranch: '',
  supportWhatsapp: `91${AYURVEEZ_SUPPORT_WHATSAPP}`,
  supportEmail: AYURVEEZ_PAYMENT_DETAILS.supportEmail,
  allowUpi: true,
  allowBankTransfer: true,
  allowEmi: true,
  allowCod: true,
  reservationMinutes: 30,
};

export function pgUid(prefix: string): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 6; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function makePgOrderNumber(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `ORD-${y}${m}${day}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
}

export function fmtInrPaise(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: safe % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(safe / 100);
}

export function fmtPlainPaise(paise: number): string {
  return (Math.max(0, Math.round(paise)) / 100).toFixed(2);
}

export function parseRupeesToPaise(val: string | number): number | null {
  const raw = String(val ?? '').trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const [rs, ps = ''] = raw.split('.');
  const total = Number(rs) * 100 + Number(ps.padEnd(2, '0'));
  if (!Number.isSafeInteger(total) || total < 100 || total > 50_000_000) return null;
  return total;
}

export function cleanPgPhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.length >= 10 && digits.length <= 15) return digits;
  return '';
}

export function safeHttpUrl(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '';
  try {
    const base = typeof window !== 'undefined' ? window.location.origin : 'https://ayurveez-connect.vercel.app';
    const u = new URL(val, base);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

export function safeReturnUrl(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '';
  if (val.startsWith('/') && !val.startsWith('//')) {
    return typeof window !== 'undefined' ? `${window.location.origin}${val}` : val;
  }
  return safeHttpUrl(val);
}

export function extractGoogleDriveFileId(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '';
  const m1 = /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/.exec(val);
  if (m1?.[1]) return m1[1];
  const m2 = /drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/.exec(val);
  if (m2?.[1]) return m2[1];
  const m3 = /drive\.usercontent\.google\.com\/download\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/.exec(val);
  if (m3?.[1]) return m3[1];
  return '';
}

export function safeImageUrl(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(val) && val.length <= 350_000) {
    return val;
  }
  const driveId = extractGoogleDriveFileId(val);
  if (driveId) return `https://drive.google.com/thumbnail?id=${driveId}&sz=w800`;
  return safeHttpUrl(val);
}

/** Compress an uploaded image file to a base64 data URL under Firestore's ~350KB guard */
export async function compressImageFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a PNG, JPG, WebP, or GIF image file.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image must be smaller than 10 MB.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode the selected image.'));
    el.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image compression is unavailable in this browser.');

  const tryEncode = (maxDim: number, quality: number): string => {
    let { width, height } = img;
    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.max(1, Math.round((height * maxDim) / width));
        width = maxDim;
      } else {
        width = Math.max(1, Math.round((width * maxDim) / height));
        height = maxDim;
      }
    }
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const webp = canvas.toDataURL('image/webp', quality);
    if (webp.startsWith('data:image/webp') && webp.length < 340_000) return webp;
    return canvas.toDataURL('image/jpeg', quality);
  };

  for (const [maxDim, quality] of [
    [900, 0.82],
    [760, 0.74],
    [640, 0.65],
    [520, 0.56],
    [400, 0.48],
  ] as const) {
    const out = tryEncode(maxDim, quality);
    if (out.length <= 340_000) return out;
  }
  throw new Error('Could not compress image under 340 KB. Please upload a smaller image or use a Google Drive link.');
}

export type UpiAppId = 'gpay' | 'phonepe' | 'paytm' | 'bhim' | 'amazon' | 'cred' | 'generic';

export function buildUpiAppDeepLink(
  app: UpiAppId,
  params: {
    upiId: string;
    payeeName: string;
    amountInrPlain: string;
    transactionNote: string;
    transactionRef?: string;
  }
): string {
  const pa = encodeURIComponent(params.upiId.trim()).replace(/%40/g, '@');
  const pn = encodeURIComponent(params.payeeName.trim().slice(0, 40));
  const am = params.amountInrPlain;
  const tn = encodeURIComponent(params.transactionNote.trim().slice(0, 50));
  const tr = params.transactionRef
    ? `&tr=${encodeURIComponent(params.transactionRef.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32))}`
    : '';
  const query = `pa=${pa}&pn=${pn}&am=${am}&cu=INR&tn=${tn}${tr}`;
  const isAndroid = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
  const isIos = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);

  if (app === 'gpay') {
    if (isAndroid) return `intent://pay?${query}#Intent;scheme=upi;package=com.google.android.apps.nbu.paisa.user;end`;
    if (isIos) return `gpay://upi/pay?${query}`;
    return `upi://pay?${query}`;
  }
  if (app === 'phonepe') {
    if (isAndroid) return `intent://pay?${query}#Intent;scheme=upi;package=com.phonepe.app;end`;
    if (isIos) return `phonepe://pay?${query}`;
    return `upi://pay?${query}`;
  }
  if (app === 'paytm') {
    if (isAndroid) return `intent://pay?${query}#Intent;scheme=upi;package=net.one97.paytm;end`;
    if (isIos) return `paytmmp://pay?${query}`;
    return `upi://pay?${query}`;
  }
  if (app === 'bhim') {
    if (isAndroid) return `intent://pay?${query}#Intent;scheme=upi;package=in.org.npci.upiapp;end`;
    return `upi://pay?${query}`;
  }
  if (app === 'amazon') {
    if (isAndroid) return `intent://pay?${query}#Intent;scheme=upi;package=in.amazon.mShop.android.shopping;end`;
    return `upi://pay?${query}`;
  }
  if (app === 'cred') {
    if (isAndroid) return `intent://pay?${query}#Intent;scheme=upi;package=com.dreamplug.androidapp;end`;
    return `upi://pay?${query}`;
  }
  return `upi://pay?${query}`;
}

export function computePgCharges(
  basePaise: number,
  rows: Array<{ label: string; type: 'fixed' | 'percent'; value: number }>
): { charges: PgCharge[]; totalChargesPaise: number; finalPaise: number; summary: string } {
  const charges: PgCharge[] = [];
  let total = 0;
  for (const r of rows.slice(0, 10)) {
    const label = r.label.trim().slice(0, 50);
    const val = Number(r.value);
    if (!label || !Number.isFinite(val) || val <= 0) continue;
    const type = r.type === 'percent' ? 'percent' : 'fixed';
    const amountPaise =
      type === 'percent' ? Math.round((basePaise * Math.min(100, val)) / 100) : Math.round(val * 100);
    if (amountPaise <= 0) continue;
    charges.push({ label, type, value: val, amountPaise });
    total += amountPaise;
  }
  const finalPaise = Math.min(50_000_000, basePaise + total);
  const summary = charges.map((c) => `${c.label} (${fmtInrPaise(c.amountPaise)})`).join(' + ');
  return { charges, totalChargesPaise: total, finalPaise, summary };
}

/** Floored whole-rupee EMI schedule so total collected NEVER exceeds MRP */
export function computePgEmi(totalPaise: number, installments: 2 | 3, durationMonths = 12) {
  const safeParts: 2 | 3 = installments === 2 ? 2 : 3;
  const safeMonths = Math.max(1, Math.min(60, Math.round(durationMonths || 12)));
  const perPaise = Math.max(100, Math.floor(totalPaise / 100 / safeParts) * 100);
  const accessMonths = Math.round((safeMonths / safeParts) * 10) / 10;
  return {
    totalInstallments: safeParts,
    installmentPaise: perPaise,
    totalScheduledPaise: perPaise * safeParts,
    accessMonths,
    durationMonths: safeMonths,
  };
}

/** Formula-injection-safe CSV export */
export function downloadPgCsv(filename: string, rows: Array<Array<unknown>>) {
  const esc = (v: unknown) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = rows.map((r) => r.map(esc).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function pgCatLabel(cat: PgCategory): string {
  switch (cat) {
    case 'physical':
      return 'Physical';
    case 'course':
      return 'Course';
    case 'subscription':
      return 'Subscription';
    case 'consultation':
      return 'Consultation';
    default:
      return 'Service';
  }
}

export function pgStatusBadgeClass(st: PgOrderStatus): string {
  if (st === 'VERIFIED') return 'bg-[#E3EFEA] text-[#0D3B2E] border-[#1B6650]/30';
  if (st === 'PAYMENT_VERIFICATION_PENDING') return 'bg-[#FDF4DF] text-[#9E7420] border-[#C49A3B]/40';
  if (st === 'PAYMENT_PENDING') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
  if (st === 'REJECTED' || st === 'CANCELLED') return 'bg-rose-50 text-rose-700 border-rose-200';
  return 'bg-[#F2EBD9] text-[#4A645B] border-[#E4D9BE]';
}

export function buildBuiltInCheckoutUrl(params: {
  productId?: string;
  bookingId?: string;
  title?: string;
  amountInr?: number;
  category?: PgCategory;
  name?: string;
  phone?: string;
  email?: string;
  exact?: boolean;
  returnUrl?: string;
}): string {
  const qs = new URLSearchParams();
  if (params.productId) {
    qs.set('product', params.productId);
  } else {
    if (params.title) qs.set('title', params.title);
    if (typeof params.amountInr === 'number' && Number.isFinite(params.amountInr) && params.amountInr > 0) {
      qs.set('amount', params.amountInr.toFixed(2));
    }
    if (params.category) qs.set('category', params.category);
  }
  if (params.bookingId) qs.set('bookingId', params.bookingId);
  if (params.name) qs.set('name', params.name);
  if (params.phone) qs.set('phone', params.phone);
  if (params.email) qs.set('email', params.email);
  if (params.exact) qs.set('exact', '1');
  if (params.returnUrl) qs.set('returnUrl', params.returnUrl);
  return `/checkout?${qs.toString()}`;
}

export function isPgProductOutOfStock(p: PgProduct): boolean {
  return !p.active || p.stockQuantity === 0;
}
