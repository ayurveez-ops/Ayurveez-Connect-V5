import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  adminRejectAppointmentPayment,
  adminUpdatePlatformSettings,
  adminVerifyAppointmentPayment,
  getPlatformSettings,
  listAllAppointmentsForAdmin,
} from './firestoreService';
import {
  DEFAULT_PG_SETTINGS,
  safeHttpUrl,
  type PgCharge,
  type PgOrder,
  type PgProduct,
  type PgSettings,
  type PgStoreData,
} from './pgTypes';
import type { Appointment } from './types';

function tsToIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string' && value.trim()) return value;
  return new Date().toISOString();
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function mapProduct(id: string, raw: Record<string, unknown>): PgProduct {
  const charges = Array.isArray(raw.charges)
    ? (raw.charges as PgCharge[]).filter(
        (c) => c && typeof c.label === 'string' && Number.isFinite(Number(c.amountPaise))
      )
    : [];
  return {
    id,
    name: String(raw.name || 'Unnamed Item'),
    description: String(raw.description || ''),
    imageUrl: typeof raw.imageUrl === 'string' && raw.imageUrl ? raw.imageUrl : undefined,
    category: (raw.category as PgProduct['category']) || 'physical',
    baseAmountPaise: Number(raw.baseAmountPaise) || 100,
    charges,
    totalChargesPaise: Number(raw.totalChargesPaise) || 0,
    originalAmountPaise: Number(raw.originalAmountPaise) || Number(raw.baseAmountPaise) || 100,
    stockQuantity:
      typeof raw.stockQuantity === 'number' && Number.isFinite(raw.stockQuantity)
        ? raw.stockQuantity
        : undefined,
    manufacturingDate:
      typeof raw.manufacturingDate === 'string' && raw.manufacturingDate
        ? raw.manufacturingDate
        : undefined,
    expiryDate:
      typeof raw.expiryDate === 'string' && raw.expiryDate ? raw.expiryDate : undefined,
    durationMonths:
      typeof raw.durationMonths === 'number' && Number.isFinite(raw.durationMonths)
        ? raw.durationMonths
        : undefined,
    allowUpi: raw.allowUpi !== false,
    allowBankTransfer: raw.allowBankTransfer !== false,
    allowEmi: raw.allowEmi === true,
    emiInstallments: raw.emiInstallments === 2 ? 2 : 3,
    allowCod: raw.allowCod === true,
    active: raw.active !== false,
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function mapOrder(id: string, raw: Record<string, unknown>): PgOrder {
  return {
    id,
    orderNumber: String(raw.orderNumber || id),
    productId: typeof raw.productId === 'string' ? raw.productId : undefined,
    bookingId: typeof raw.bookingId === 'string' ? raw.bookingId : undefined,
    productName: String(raw.productName || 'Order'),
    productCategory: (raw.productCategory as PgOrder['productCategory']) || 'service',
    paymentMethod: (raw.paymentMethod as PgOrder['paymentMethod']) || 'UPI_QR',
    originalAmountPaise: Number(raw.originalAmountPaise) || 100,
    discountPaise: Number(raw.discountPaise) || 0,
    payableAmountPaise: Number(raw.payableAmountPaise) || 100,
    baseAmountPaise: typeof raw.baseAmountPaise === 'number' ? raw.baseAmountPaise : undefined,
    totalChargesPaise: typeof raw.totalChargesPaise === 'number' ? raw.totalChargesPaise : undefined,
    chargesSummary: typeof raw.chargesSummary === 'string' ? raw.chargesSummary : undefined,
    customerUid: typeof raw.customerUid === 'string' ? raw.customerUid : undefined,
    customerName: String(raw.customerName || 'Customer'),
    customerPhone: String(raw.customerPhone || ''),
    customerEmail: typeof raw.customerEmail === 'string' ? raw.customerEmail : undefined,
    customerUtr: typeof raw.customerUtr === 'string' ? raw.customerUtr : undefined,
    status: (raw.status as PgOrder['status']) || 'PAYMENT_PENDING',
    rejectionReason: typeof raw.rejectionReason === 'string' ? raw.rejectionReason : undefined,
    bankCreditConfirmed: raw.bankCreditConfirmed === true,
    verifiedAt: typeof raw.verifiedAt === 'string' ? raw.verifiedAt : undefined,
    expiresAtMs: Number(raw.expiresAtMs) || Date.now(),
    isEmi: raw.isEmi === true,
    emiInstallmentNumber:
      typeof raw.emiInstallmentNumber === 'number' ? raw.emiInstallmentNumber : undefined,
    emiTotalInstallments:
      raw.emiTotalInstallments === 2 || raw.emiTotalInstallments === 3
        ? raw.emiTotalInstallments
        : undefined,
    emiDurationMonths:
      typeof raw.emiDurationMonths === 'number' ? raw.emiDurationMonths : undefined,
    emiAccessMonths: typeof raw.emiAccessMonths === 'number' ? raw.emiAccessMonths : undefined,
    shippingAddressLine:
      typeof raw.shippingAddressLine === 'string' ? raw.shippingAddressLine : undefined,
    shippingLandmark: typeof raw.shippingLandmark === 'string' ? raw.shippingLandmark : undefined,
    shippingPincode: typeof raw.shippingPincode === 'string' ? raw.shippingPincode : undefined,
    shippingCity: typeof raw.shippingCity === 'string' ? raw.shippingCity : undefined,
    shippingState: typeof raw.shippingState === 'string' ? raw.shippingState : undefined,
    expectedDelivery: typeof raw.expectedDelivery === 'string' ? raw.expectedDelivery : undefined,
    fulfillmentStatus: raw.fulfillmentStatus as PgOrder['fulfillmentStatus'] | undefined,
    courierName: typeof raw.courierName === 'string' ? raw.courierName : undefined,
    trackingNumber: typeof raw.trackingNumber === 'string' ? raw.trackingNumber : undefined,
    trackingUrl: typeof raw.trackingUrl === 'string' ? raw.trackingUrl : undefined,
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

// -----------------------------------------------------------------------------
// Settings
// -----------------------------------------------------------------------------
export async function getPgSettings(): Promise<PgSettings> {
  const path = 'pg_settings/default';
  try {
    const snap = await getDoc(doc(db, 'pg_settings', 'default'));
    if (snap.exists()) {
      const d = snap.data() as Record<string, unknown>;
      return {
        ...DEFAULT_PG_SETTINGS,
        businessName: String(d.businessName || DEFAULT_PG_SETTINGS.businessName),
        tagline: String(d.tagline ?? DEFAULT_PG_SETTINGS.tagline),
        brandColor: String(d.brandColor || DEFAULT_PG_SETTINGS.brandColor),
        logoUrl: typeof d.logoUrl === 'string' ? d.logoUrl : '',
        upiId: String(d.upiId ?? DEFAULT_PG_SETTINGS.upiId),
        payeeName: String(d.payeeName ?? DEFAULT_PG_SETTINGS.payeeName),
        customQrUrl: typeof d.customQrUrl === 'string' ? d.customQrUrl : '',
        bankAccountName: String(d.bankAccountName ?? DEFAULT_PG_SETTINGS.bankAccountName),
        bankAccountNumber: String(d.bankAccountNumber ?? DEFAULT_PG_SETTINGS.bankAccountNumber),
        bankIfsc: String(d.bankIfsc ?? DEFAULT_PG_SETTINGS.bankIfsc),
        bankName: String(d.bankName ?? DEFAULT_PG_SETTINGS.bankName),
        bankBranch: String(d.bankBranch ?? ''),
        supportWhatsapp: String(d.supportWhatsapp ?? DEFAULT_PG_SETTINGS.supportWhatsapp),
        supportEmail: String(d.supportEmail ?? DEFAULT_PG_SETTINGS.supportEmail),
        allowUpi: d.allowUpi !== false,
        allowBankTransfer: d.allowBankTransfer !== false,
        allowEmi: d.allowEmi !== false,
        allowCod: d.allowCod !== false,
        reservationMinutes: Math.max(
          5,
          Math.min(2880, Number(d.reservationMinutes) || DEFAULT_PG_SETTINGS.reservationMinutes)
        ),
      };
    }
    // Seed defaults cleanly from existing platform settings (read-only) so UPI/bank info carries over
    const platform = await getPlatformSettings().catch(() => null);
    if (platform) {
      return {
        ...DEFAULT_PG_SETTINGS,
        businessName: platform.businessName || DEFAULT_PG_SETTINGS.businessName,
        upiId: platform.upiId || DEFAULT_PG_SETTINGS.upiId,
        payeeName: platform.businessName || DEFAULT_PG_SETTINGS.payeeName,
        bankAccountName: platform.accountName || DEFAULT_PG_SETTINGS.bankAccountName,
        bankAccountNumber: platform.accountNumber || DEFAULT_PG_SETTINGS.bankAccountNumber,
        bankIfsc: platform.ifscCode || DEFAULT_PG_SETTINGS.bankIfsc,
        bankName: platform.bankName || DEFAULT_PG_SETTINGS.bankName,
        supportEmail: platform.supportEmail || DEFAULT_PG_SETTINGS.supportEmail,
      };
    }
    return DEFAULT_PG_SETTINGS;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
    return DEFAULT_PG_SETTINGS;
  }
}

export async function savePgSettings(settings: PgSettings, adminEmail = 'ayurveez@gmail.com'): Promise<void> {
  const path = 'pg_settings/default';
  try {
    const payload = {
      businessName: settings.businessName.trim().slice(0, 120) || DEFAULT_PG_SETTINGS.businessName,
      tagline: settings.tagline.trim().slice(0, 200),
      brandColor: /^#[0-9a-fA-F]{3,8}$/.test(settings.brandColor.trim())
        ? settings.brandColor.trim()
        : DEFAULT_PG_SETTINGS.brandColor,
      logoUrl: (settings.logoUrl || '').trim().slice(0, 400000),
      upiId: settings.upiId.trim().slice(0, 120),
      payeeName: settings.payeeName.trim().slice(0, 120),
      customQrUrl: (settings.customQrUrl || '').trim().slice(0, 400000),
      bankAccountName: (settings.bankAccountName || '').trim().slice(0, 120),
      bankAccountNumber: (settings.bankAccountNumber || '').trim().slice(0, 50),
      bankIfsc: (settings.bankIfsc || '').trim().toUpperCase().slice(0, 20),
      bankName: (settings.bankName || '').trim().slice(0, 120),
      bankBranch: (settings.bankBranch || '').trim().slice(0, 120),
      supportWhatsapp: (settings.supportWhatsapp || '').replace(/\D/g, '').slice(0, 20),
      supportEmail: (settings.supportEmail || '').trim().slice(0, 200),
      allowUpi: Boolean(settings.allowUpi),
      allowBankTransfer: Boolean(settings.allowBankTransfer),
      allowEmi: Boolean(settings.allowEmi),
      allowCod: Boolean(settings.allowCod),
      reservationMinutes: Math.max(5, Math.min(2880, Math.round(Number(settings.reservationMinutes) || 30))),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'pg_settings', 'default'), payload);

    // Keep core UPI/bank/business fields aligned with /settings/platform used by DoctorBookingPage
    const existingPlatform = await getPlatformSettings().catch(() => null);
    await adminUpdatePlatformSettings(
      {
        platformFeePct: existingPlatform?.platformFeePct ?? 2,
        upiId: payload.upiId,
        accountName: payload.bankAccountName,
        bankName: payload.bankName,
        accountNumber: payload.bankAccountNumber,
        ifscCode: payload.bankIfsc,
        businessName: payload.businessName,
        supportEmail: payload.supportEmail,
      },
      adminEmail
    ).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    throw err;
  }
}

// -----------------------------------------------------------------------------
// Products / Catalog
// -----------------------------------------------------------------------------
export async function listPgProductsForAdmin(): Promise<PgProduct[]> {
  const path = 'pg_products';
  try {
    const snap = await getDocs(collection(db, 'pg_products'));
    return snap.docs
      .map((d) => mapProduct(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
    return [];
  }
}

export async function listActivePgProducts(): Promise<PgProduct[]> {
  const path = 'pg_products';
  try {
    const q = query(collection(db, 'pg_products'), where('active', '==', true));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapProduct(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
    return [];
  }
}

export async function getPgProduct(productId: string): Promise<PgProduct | null> {
  const path = `pg_products/${productId}`;
  try {
    if (!/^[a-zA-Z0-9_-]{1,120}$/.test(productId)) return null;
    const snap = await getDoc(doc(db, 'pg_products', productId));
    if (!snap.exists()) return null;
    return mapProduct(snap.id, snap.data() as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
    return null;
  }
}

export async function savePgProduct(product: PgProduct): Promise<void> {
  const path = `pg_products/${product.id}`;
  try {
    const payload = stripUndefined({
      id: product.id,
      name: product.name.trim().slice(0, 160),
      description: product.description.trim().slice(0, 1000),
      imageUrl: product.imageUrl ? product.imageUrl.trim().slice(0, 400000) : undefined,
      category: product.category,
      baseAmountPaise: Math.max(100, Math.min(50_000_000, Math.round(product.baseAmountPaise))),
      charges: product.charges.slice(0, 10).map((c) => ({
        label: c.label.trim().slice(0, 50),
        type: c.type === 'percent' ? 'percent' : 'fixed',
        value: Number(c.value) || 0,
        amountPaise: Math.max(0, Math.round(c.amountPaise)),
      })),
      totalChargesPaise: Math.max(0, Math.min(50_000_000, Math.round(product.totalChargesPaise))),
      originalAmountPaise: Math.max(100, Math.min(50_000_000, Math.round(product.originalAmountPaise))),
      stockQuantity:
        product.category === 'physical' && product.stockQuantity !== undefined
          ? Math.max(0, Math.min(1_000_000, Math.round(product.stockQuantity)))
          : undefined,
      manufacturingDate:
        product.category === 'physical' && product.manufacturingDate
          ? product.manufacturingDate
          : undefined,
      expiryDate:
        product.category === 'physical' && product.expiryDate ? product.expiryDate : undefined,
      durationMonths:
        product.category !== 'physical' && product.durationMonths !== undefined
          ? Math.max(1, Math.min(60, Math.round(product.durationMonths)))
          : undefined,
      allowUpi: Boolean(product.allowUpi),
      allowBankTransfer: Boolean(product.allowBankTransfer),
      allowEmi: product.category !== 'physical' && Boolean(product.allowEmi),
      emiInstallments: product.emiInstallments === 2 ? 2 : 3,
      allowCod: product.category === 'physical' && Boolean(product.allowCod),
      active: Boolean(product.active),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'pg_products', product.id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    throw err;
  }
}

export async function deletePgProduct(productId: string): Promise<void> {
  const path = `pg_products/${productId}`;
  try {
    await deleteDoc(doc(db, 'pg_products', productId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    throw err;
  }
}

// -----------------------------------------------------------------------------
// Orders & Transactions
// -----------------------------------------------------------------------------
export async function listPgOrdersForAdmin(): Promise<PgOrder[]> {
  const path = 'pg_orders';
  try {
    const snap = await getDocs(collection(db, 'pg_orders'));
    return snap.docs
      .map((d) => mapOrder(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
    return [];
  }
}

export async function createPgOrder(order: PgOrder): Promise<void> {
  const path = `pg_orders/${order.id}`;
  try {
    const payload = stripUndefined({
      id: order.id,
      orderNumber: order.orderNumber.slice(0, 60),
      productId: order.productId ? order.productId.slice(0, 120) : undefined,
      bookingId: order.bookingId ? order.bookingId.slice(0, 120) : undefined,
      productName: order.productName.trim().slice(0, 200),
      productCategory: order.productCategory,
      paymentMethod: order.paymentMethod,
      originalAmountPaise: Math.max(100, Math.min(50_000_000, Math.round(order.originalAmountPaise))),
      discountPaise: Math.max(0, Math.min(99, Math.round(order.discountPaise))),
      payableAmountPaise: Math.max(100, Math.min(50_000_000, Math.round(order.payableAmountPaise))),
      baseAmountPaise:
        order.baseAmountPaise !== undefined ? Math.max(0, Math.round(order.baseAmountPaise)) : undefined,
      totalChargesPaise:
        order.totalChargesPaise !== undefined ? Math.max(0, Math.round(order.totalChargesPaise)) : undefined,
      chargesSummary: order.chargesSummary ? order.chargesSummary.slice(0, 500) : undefined,
      customerUid: order.customerUid ? order.customerUid.slice(0, 128) : undefined,
      customerName: order.customerName.trim().slice(0, 140),
      customerPhone: order.customerPhone.replace(/\D/g, '').slice(0, 20),
      customerEmail: order.customerEmail ? order.customerEmail.trim().slice(0, 200) : undefined,
      customerUtr: order.customerUtr ? order.customerUtr.trim().slice(0, 80) : undefined,
      status:
        order.status === 'PAYMENT_PENDING' || order.status === 'PAYMENT_VERIFICATION_PENDING'
          ? order.status
          : 'PAYMENT_VERIFICATION_PENDING',
      bankCreditConfirmed: false,
      expiresAtMs: order.expiresAtMs,
      isEmi: order.isEmi === true ? true : undefined,
      emiInstallmentNumber: order.emiInstallmentNumber,
      emiTotalInstallments: order.emiTotalInstallments,
      emiDurationMonths: order.emiDurationMonths,
      emiAccessMonths: order.emiAccessMonths,
      shippingAddressLine: order.shippingAddressLine
        ? order.shippingAddressLine.trim().slice(0, 400)
        : undefined,
      shippingLandmark: order.shippingLandmark
        ? order.shippingLandmark.trim().slice(0, 200)
        : undefined,
      shippingPincode: order.shippingPincode ? order.shippingPincode.slice(0, 12) : undefined,
      shippingCity: order.shippingCity ? order.shippingCity.trim().slice(0, 120) : undefined,
      shippingState: order.shippingState ? order.shippingState.trim().slice(0, 120) : undefined,
      expectedDelivery: order.expectedDelivery ? order.expectedDelivery.slice(0, 80) : undefined,
      fulfillmentStatus: order.fulfillmentStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'pg_orders', order.id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
    throw err;
  }
}

export async function submitPgOrderPaymentProof(orderId: string, utr: string): Promise<void> {
  const path = `pg_orders/${orderId}`;
  try {
    await updateDoc(doc(db, 'pg_orders', orderId), {
      status: 'PAYMENT_VERIFICATION_PENDING',
      customerUtr: utr.trim().slice(0, 80),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
    throw err;
  }
}

export async function updatePgOrderByAdmin(
  orderId: string,
  patch: Partial<PgOrder>
): Promise<void> {
  const path = `pg_orders/${orderId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.status !== undefined) clean.status = patch.status;
    if (patch.bankCreditConfirmed !== undefined) clean.bankCreditConfirmed = patch.bankCreditConfirmed;
    if (patch.verifiedAt !== undefined) clean.verifiedAt = patch.verifiedAt.slice(0, 60);
    if (patch.rejectionReason !== undefined) clean.rejectionReason = patch.rejectionReason.slice(0, 400);
    if (patch.fulfillmentStatus !== undefined) clean.fulfillmentStatus = patch.fulfillmentStatus;
    if (patch.courierName !== undefined) clean.courierName = patch.courierName.trim().slice(0, 120);
    if (patch.trackingNumber !== undefined) clean.trackingNumber = patch.trackingNumber.trim().slice(0, 120);
    if (patch.trackingUrl !== undefined) clean.trackingUrl = safeHttpUrl(patch.trackingUrl).slice(0, 500);
    await updateDoc(doc(db, 'pg_orders', orderId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
    throw err;
  }
}

export async function deletePgOrder(orderId: string): Promise<void> {
  const path = `pg_orders/${orderId}`;
  try {
    await deleteDoc(doc(db, 'pg_orders', orderId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    throw err;
  }
}

export async function clearVerifiedPgOrders(orderIds: string[]): Promise<number> {
  if (orderIds.length === 0) return 0;
  const path = 'pg_orders/clear_verified';
  try {
    let deleted = 0;
    for (let i = 0; i < orderIds.length; i += 400) {
      const chunk = orderIds.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, 'pg_orders', id));
      }
      await batch.commit();
      deleted += chunk.length;
    }
    return deleted;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    throw err;
  }
}

export async function clearVerifiedAppointmentsByAdmin(appointmentIds: string[]): Promise<number> {
  if (appointmentIds.length === 0) return 0;
  const path = 'appointments/clear_verified';
  try {
    let deleted = 0;
    for (let i = 0; i < appointmentIds.length; i += 400) {
      const chunk = appointmentIds.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, 'appointments', id));
      }
      await batch.commit();
      deleted += chunk.length;
    }
    return deleted;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    throw err;
  }
}

export interface SyncLinkedAppointmentResult {
  synced: boolean;
  matched: boolean;
  alreadySynced?: boolean;
  appointmentId?: string;
  updatedAppointment?: Appointment;
  emailResult?: { sent: boolean; configured: boolean; message: string };
  error?: string;
}

/**
 * Extracts possible consultation booking/appointment IDs from a PG order in priority order.
 */
export function extractPgOrderBookingIds(order: PgOrder): string[] {
  const candidates: string[] = [];
  const push = (raw?: string) => {
    const clean = String(raw || '').trim();
    if (!clean || !/^[a-zA-Z0-9_-]{1,160}$/.test(clean)) return;
    if (!candidates.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      candidates.push(clean);
    }
  };
  push(order.bookingId);
  push(order.orderNumber);
  const titleMatches = String(order.productName || '').match(/\bAVZ-[A-Z0-9-]+\b/gi) || [];
  for (const m of titleMatches) push(m);
  return candidates;
}

function formatSyncError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown error');
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const parsed = JSON.parse(raw) as { error?: unknown; path?: unknown };
      const msg = typeof parsed.error === 'string' && parsed.error.trim() ? parsed.error.trim() : raw;
      const p = typeof parsed.path === 'string' && parsed.path.trim() ? ` (${parsed.path.trim()})` : '';
      return `${msg}${p}`;
    } catch {
      return raw;
    }
  }
  return raw;
}

/**
 * When an admin verifies or rejects a built-in PG order linked to a doctor consultation
 * (via bookingId, orderNumber, or title reference), keep the corresponding /appointments
 * record synced inside this app.
 */
export async function syncLinkedAppointmentPayment(
  order: PgOrder,
  decision: 'verify' | 'reject',
  reason?: string,
  meetingLink?: string
): Promise<SyncLinkedAppointmentResult> {
  const candidates = extractPgOrderBookingIds(order);
  if (candidates.length === 0) {
    return { synced: false, matched: false };
  }

  let matchedApt: Appointment | null = null;
  try {
    // 1. Direct O(1) lookup by document ID (avoids the limit(250) cap).
    for (const candidate of candidates) {
      try {
        const snap = await getDoc(doc(db, 'appointments', candidate));
        if (snap.exists()) {
          matchedApt = snap.data() as Appointment;
          break;
        }
      } catch {
        // Continue to next candidate / fallback scan
      }
    }

    // 2. Fallback scan matching trimmed / case-insensitive bookingId or appointmentId.
    if (!matchedApt) {
      const lowerSet = new Set(candidates.map((c) => c.toLowerCase()));
      const appointments = await listAllAppointmentsForAdmin();
      matchedApt =
        appointments.find((a) => {
          const bId = String(a.bookingId || '').trim().toLowerCase();
          const aId = String(a.appointmentId || '').trim().toLowerCase();
          return (bId && lowerSet.has(bId)) || (aId && lowerSet.has(aId));
        }) || null;
    }

    if (!matchedApt) {
      return { synced: false, matched: false };
    }

    const nextLink = (meetingLink !== undefined ? meetingLink : matchedApt.consultationLink || '').trim();

    if (
      decision === 'verify' &&
      matchedApt.paymentStatus === 'verified' &&
      matchedApt.status !== 'payment_pending' &&
      (meetingLink === undefined || nextLink === (matchedApt.consultationLink || '').trim())
    ) {
      return {
        synced: true,
        matched: true,
        alreadySynced: true,
        appointmentId: matchedApt.appointmentId,
        updatedAppointment: matchedApt,
      };
    }

    if (
      decision === 'reject' &&
      matchedApt.paymentStatus === 'rejected' &&
      matchedApt.status === 'cancelled'
    ) {
      return {
        synced: true,
        matched: true,
        alreadySynced: true,
        appointmentId: matchedApt.appointmentId,
        updatedAppointment: matchedApt,
      };
    }

    if (decision === 'verify') {
      const { updated, emailResult } = await adminVerifyAppointmentPayment(matchedApt, nextLink);
      return {
        synced: true,
        matched: true,
        appointmentId: updated.appointmentId,
        updatedAppointment: updated,
        emailResult,
      };
    }

    const { updated, emailResult } = await adminRejectAppointmentPayment(
      matchedApt,
      reason || 'Payment credit not found'
    );
    return {
      synced: true,
      matched: true,
      appointmentId: updated.appointmentId,
      updatedAppointment: updated,
      emailResult,
    };
  } catch (err) {
    return {
      synced: false,
      matched: Boolean(matchedApt),
      appointmentId: matchedApt?.appointmentId,
      error: formatSyncError(err),
    };
  }
}

export async function importPgBackupForAdmin(data: PgStoreData): Promise<void> {
  const path = 'pg_backup_import';
  try {
    await savePgSettings(data.settings);
    const batch = writeBatch(db);
    let ops = 0;
    for (const p of data.products.slice(0, 200)) {
      if (!p?.id || !/^[a-zA-Z0-9_-]{1,120}$/.test(p.id)) continue;
      batch.set(
        doc(db, 'pg_products', p.id),
        stripUndefined({
          id: p.id,
          name: String(p.name || 'Item').slice(0, 160),
          description: String(p.description || '').slice(0, 1000),
          imageUrl: p.imageUrl ? String(p.imageUrl).slice(0, 400000) : undefined,
          category: p.category || 'physical',
          baseAmountPaise: Math.max(100, Math.round(Number(p.baseAmountPaise) || 100)),
          charges: Array.isArray(p.charges) ? p.charges.slice(0, 10) : [],
          totalChargesPaise: Math.max(0, Math.round(Number(p.totalChargesPaise) || 0)),
          originalAmountPaise: Math.max(100, Math.round(Number(p.originalAmountPaise) || 100)),
          stockQuantity:
            p.category === 'physical' && p.stockQuantity !== undefined
              ? Math.max(0, Math.round(Number(p.stockQuantity)))
              : undefined,
          manufacturingDate: p.category === 'physical' && p.manufacturingDate ? p.manufacturingDate : undefined,
          expiryDate: p.category === 'physical' && p.expiryDate ? p.expiryDate : undefined,
          durationMonths:
            p.category !== 'physical' && p.durationMonths !== undefined
              ? Math.max(1, Math.min(60, Math.round(Number(p.durationMonths))))
              : undefined,
          allowUpi: p.allowUpi !== false,
          allowBankTransfer: p.allowBankTransfer !== false,
          allowEmi: p.category !== 'physical' && p.allowEmi === true,
          emiInstallments: p.emiInstallments === 2 ? 2 : 3,
          allowCod: p.category === 'physical' && p.allowCod === true,
          active: p.active !== false,
          updatedAt: serverTimestamp(),
        })
      );
      ops++;
    }
    if (ops > 0) await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    throw err;
  }
}
