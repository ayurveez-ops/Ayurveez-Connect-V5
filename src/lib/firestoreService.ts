import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { CLINICAL_DISEASE_PRESETS } from '../data/clinicalDiseasePresets';
import {
  AMOUNT_LOCK_HOURS,
  AYURVEEZ_PAY_CONFIG,
  AYURVEEZ_PAYMENT_DETAILS,
  AYURVEEZ_SUPPORT_WHATSAPP,
  buildLockId,
  canDoctorRescheduleAppointment,
  getEffectiveFollowUpFee,
  getTodayIso,
  normalizeDriveOrImageUrl,
  normalizeIndianPhone10,
  slugifyDoctorName,
  type AdminPageKey,
  type AdminStaffRecord,
  type AdminStaffRole,
  type AiSuggestionDraft,
  type AmountLock,
  type Appointment,
  type AppointmentStatus,
  type ApprovalStatus,
  type CatalogProduct,
  type CatalogProductCategory,
  type ClinicInfo,
  type ConsultationMode,
  type DoctorPrivate,
  type DoctorPublic,
  type InventoryItem,
  type InventoryMovement,
  type InventoryMovementType,
  type InventorySlip,
  type InventorySlipLineItem,
  type MedicineItem,
  type MedicineOrder,
  type MedicineOrderStatus,
  type OnlineCallType,
  type PaymentQuote,
  type PayoutMethod,
  type PayoutStatus,
  type AiProviderId,
  type PlatformSettings,
  type Prescription,
  type ScheduleByMode,
  type SlipPaymentMode,
  type SocialLinkItem,
  type SocialPlatform,
  type WebsiteThemeId,
  type TeamAccessRecord,
  type TeamMember,
  type TeamPayment,
  type TeamPaymentMode,
  type TeamPayoutPreference,
  type TeamPermission,
  type UserProfile,
} from './types';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

// -----------------------------------------------------------------------------
// User Profile
// -----------------------------------------------------------------------------
export async function updateUserProfileFields(
  uid: string,
  updates: Partial<
    Pick<
      UserProfile,
      | 'displayName'
      | 'mobile'
      | 'age'
      | 'gender'
      | 'address'
      | 'bloodGroup'
      | 'allergies'
      | 'chronicConditions'
      | 'heightCm'
      | 'weightKg'
      | 'emergencyContact'
      | 'preferredLanguage'
    >
  >
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.displayName !== undefined) clean.displayName = updates.displayName.trim().slice(0, 120);
    if (updates.mobile !== undefined) clean.mobile = updates.mobile.trim().slice(0, 25);
    if (updates.age !== undefined && Number.isFinite(updates.age)) clean.age = Math.max(0, Math.min(120, Math.round(updates.age)));
    if (updates.gender !== undefined) clean.gender = updates.gender;
    if (updates.address !== undefined) clean.address = updates.address.trim().slice(0, 400);
    if (updates.bloodGroup !== undefined) clean.bloodGroup = updates.bloodGroup.trim().slice(0, 16);
    if (updates.allergies !== undefined) clean.allergies = updates.allergies.trim().slice(0, 400);
    if (updates.chronicConditions !== undefined) clean.chronicConditions = updates.chronicConditions.trim().slice(0, 500);
    if (updates.heightCm !== undefined && Number.isFinite(updates.heightCm)) {
      clean.heightCm = Math.max(0, Math.min(300, Math.round(updates.heightCm * 10) / 10));
    }
    if (updates.weightKg !== undefined && Number.isFinite(updates.weightKg)) {
      clean.weightKg = Math.max(0, Math.min(400, Math.round(updates.weightKg * 10) / 10));
    }
    if (updates.emergencyContact !== undefined) {
      clean.emergencyContact = updates.emergencyContact.trim().slice(0, 120);
    }
    if (updates.preferredLanguage !== undefined) clean.preferredLanguage = updates.preferredLanguage;
    await updateDoc(doc(db, 'users', uid), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// Doctors & Public Directory
// -----------------------------------------------------------------------------
export async function listApprovedDoctors(opts?: {
  includeHidden?: boolean;
}): Promise<DoctorPublic[]> {
  const path = 'doctors';
  try {
    const q = query(
      collection(db, path),
      where('approvalStatus', '==', 'approved'),
      limit(50)
    );
    const snap = await getDocs(q);
    const docs = snap.docs.map((d) => d.data() as DoctorPublic);
    if (opts?.includeHidden) return docs;
    return docs.filter((d) => !d.hiddenFromDirectory && !d.blocked);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function adminSetDoctorDirectoryVisibility(
  doctorId: string,
  hiddenFromDirectory: boolean
): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Admin sign-in required.');
  }
  const path = `doctors/${doctorId}`;
  try {
    await updateDoc(doc(db, 'doctors', doctorId), {
      hiddenFromDirectory: Boolean(hiddenFromDirectory),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listAllDoctorsForAdmin(): Promise<DoctorPublic[]> {
  if (!auth.currentUser) {
    throw new Error('Admin sign-in required.');
  }
  const path = 'doctors';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DoctorPublic);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getDoctorBySlug(slug: string): Promise<DoctorPublic | null> {
  const cleanSlug = slug.trim().toLowerCase().replace(/^(?:dr-)+/, 'dr-');
  if (!/^[a-z0-9-]+$/.test(cleanSlug)) return null;
  try {
    let slugSnap = await getDoc(doc(db, 'slugs', cleanSlug));
    if (!slugSnap.exists() && cleanSlug.startsWith('dr-') && cleanSlug.length > 3) {
      const bareSlug = cleanSlug.slice(3);
      if (/^[a-z0-9-]+$/.test(bareSlug)) {
        slugSnap = await getDoc(doc(db, 'slugs', bareSlug));
      }
    }
    if (!slugSnap.exists()) return null;
    const doctorId = (slugSnap.data() as { doctorId?: string }).doctorId;
    if (!doctorId) return null;
    const docSnap = await getDoc(doc(db, 'doctors', doctorId));
    if (!docSnap.exists()) return null;
    return docSnap.data() as DoctorPublic;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `slugs/${cleanSlug}`);
  }
}

export async function getDoctorPublicById(doctorId: string): Promise<DoctorPublic | null> {
  const cleanId = doctorId.trim();
  if (!/^[a-zA-Z0-9_-]+$/.test(cleanId)) return null;
  try {
    const snap = await getDoc(doc(db, 'doctors', cleanId));
    return snap.exists() ? (snap.data() as DoctorPublic) : null;
  } catch {
    return null;
  }
}

export async function getDoctorPrivate(doctorId: string): Promise<DoctorPrivate | null> {
  const path = `doctor_private/${doctorId}`;
  try {
    const snap = await getDoc(doc(db, 'doctor_private', doctorId));
    return snap.exists() ? (snap.data() as DoctorPrivate) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export interface RegisterDoctorPayload {
  doctorId: string;
  email: string;
  name: string;
  photoURL: string;
  mobile: string;
  whatsappNumber?: string;
  degree: string;
  experienceYears: number;
  registrationNumber: string;
  stateCouncil: string;
  specialization: string;
  bio: string;
  consultationFee: number;
  videoConsultationFee?: number;
  phoneConsultationFee?: number;
  homeAddress: string;
  certificateName: string;
  certificateDataUrl: string;
  clinics: ClinicInfo[];
  runsPanchkarmaClinic?: boolean;
  panchkarmaClinicSameAsMain?: boolean;
  panchkarmaClinic?: ClinicInfo;
  availableDays: string[];
  timeSlots: string[];
  scheduleByMode?: ScheduleByMode;
  languages: string[];
}

export async function registerDoctorApplication(payload: RegisterDoctorPayload): Promise<string> {
  const baseSlug = slugifyDoctorName(payload.name);
  let chosenSlug = baseSlug;

  // Find a unique slug
  for (let i = 0; i < 6; i++) {
    const candidate = i === 0 ? baseSlug : `${baseSlug}-${Math.random().toString(36).slice(2, 5)}`;
    const existingSlug = await getDoc(doc(db, 'slugs', candidate));
    if (!existingSlug.exists() || (existingSlug.data() as { doctorId?: string }).doctorId === payload.doctorId) {
      chosenSlug = candidate;
      break;
    }
  }

  try {
    const batch = writeBatch(db);
    const doctorRef = doc(db, 'doctors', payload.doctorId);
    const privateRef = doc(db, 'doctor_private', payload.doctorId);
    const slugRef = doc(db, 'slugs', chosenSlug);

    const existingDoc = await getDoc(doctorRef);
    const existingSlug = await getDoc(slugRef);

    const runsPk = Boolean(payload.runsPanchkarmaClinic);
    const pkSame = runsPk ? payload.panchkarmaClinicSameAsMain !== false : false;
    const cleanPkClinic =
      runsPk && !pkSame && payload.panchkarmaClinic && payload.panchkarmaClinic.name.trim()
        ? {
            name: payload.panchkarmaClinic.name.trim().slice(0, 120),
            address: (payload.panchkarmaClinic.address || '').trim().slice(0, 240),
            timings: (payload.panchkarmaClinic.timings || '').trim().slice(0, 120),
            phone: (payload.panchkarmaClinic.phone || '').trim().slice(0, 40),
          }
        : undefined;

    const cleanSbm: Record<string, { availableDays: string[]; timeSlots: string[]; clinicName?: string }> = {};
    if (payload.scheduleByMode) {
      (['online', 'clinic', 'panchkarma'] as ConsultationMode[]).forEach((m) => {
        const entry = payload.scheduleByMode?.[m];
        if (entry) {
          const item: { availableDays: string[]; timeSlots: string[]; clinicName?: string } = {
            availableDays: (entry.availableDays || []).slice(0, 7),
            timeSlots: (entry.timeSlots || []).slice(0, 24),
          };
          if (entry.clinicName && entry.clinicName.trim()) {
            item.clinicName = entry.clinicName.trim().slice(0, 120);
          }
          cleanSbm[m] = item;
        }
      });
    }

    const publicData: Record<string, unknown> = {
      doctorId: payload.doctorId,
      slug: chosenSlug,
      name: payload.name.trim().slice(0, 120),
      photoURL: (payload.photoURL || '').slice(0, 200000),
      degree: payload.degree.trim().slice(0, 120),
      experienceYears: Math.max(0, Math.min(80, Number(payload.experienceYears) || 0)),
      registrationNumber: payload.registrationNumber.trim().slice(0, 80),
      stateCouncil: payload.stateCouncil.trim().slice(0, 120),
      specialization: (payload.specialization || '').trim().slice(0, 160),
      bio: (payload.bio || '').trim().slice(0, 1000),
      consultationFee: Math.max(0, Math.min(50000, Number(payload.consultationFee) || 0)),
      ...(payload.videoConsultationFee !== undefined
        ? { videoConsultationFee: Math.max(0, Math.min(50000, Number(payload.videoConsultationFee) || 0)) }
        : {}),
      ...(payload.phoneConsultationFee !== undefined
        ? { phoneConsultationFee: Math.max(0, Math.min(50000, Number(payload.phoneConsultationFee) || 0)) }
        : {}),
      clinics: payload.clinics.slice(0, 10).map((c) => ({
        name: c.name.trim().slice(0, 120),
        address: c.address.trim().slice(0, 240),
        timings: c.timings.trim().slice(0, 120),
        phone: (c.phone || '').trim().slice(0, 40),
      })),
      runsPanchkarmaClinic: runsPk,
      panchkarmaClinicSameAsMain: pkSame,
      ...(cleanPkClinic ? { panchkarmaClinic: cleanPkClinic } : {}),
      availableDays: payload.availableDays.slice(0, 7),
      timeSlots: payload.timeSlots.slice(0, 24),
      ...(Object.keys(cleanSbm).length > 0 ? { scheduleByMode: cleanSbm } : {}),
      languages: payload.languages.slice(0, 6),
      approvalStatus: 'pending' as ApprovalStatus,
      createdAt: existingDoc.exists() ? (existingDoc.data() as DoctorPublic).createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const cleanMobile = payload.mobile.trim().slice(0, 25);
    const cleanWhatsapp = (payload.whatsappNumber || payload.mobile).trim().slice(0, 25);

    const privateData = {
      doctorId: payload.doctorId,
      email: payload.email.trim().slice(0, 200),
      mobile: cleanMobile,
      whatsappNumber: cleanWhatsapp,
      homeAddress: payload.homeAddress.trim().slice(0, 400),
      certificateName: (payload.certificateName || '').slice(0, 200),
      certificateDataUrl: (payload.certificateDataUrl || '').slice(0, 650000),
      createdAt: existingDoc.exists() ? (existingDoc.data() as DoctorPublic).createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(doctorRef, publicData);
    batch.set(privateRef, privateData);
    if (!existingSlug.exists()) {
      batch.set(slugRef, {
        slug: chosenSlug,
        doctorId: payload.doctorId,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
    void triggerWelcomeEmail({
      uid: payload.doctorId,
      email: payload.email,
      name: payload.name,
      role: 'doctor',
    });
    return chosenSlug;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `doctors/${payload.doctorId}`);
  }
}

export async function updateDoctorScheduleAndClinics(
  doctorId: string,
  updates: {
    clinics?: ClinicInfo[];
    runsPanchkarmaClinic?: boolean;
    panchkarmaClinicSameAsMain?: boolean;
    panchkarmaClinic?: ClinicInfo;
    availableDays?: string[];
    timeSlots?: string[];
    scheduleByMode?: ScheduleByMode;
    unavailableDates?: string[];
    unavailableSlotsByDate?: Record<string, string[]>;
    preferredLanguage?: string;
    languages?: string[];
    photoURL?: string;
    consultationFee?: number;
    videoConsultationFee?: number;
    phoneConsultationFee?: number;
    bio?: string;
    specialization?: string;
    medicineFulfillmentMode?: 'ayurveez' | 'self';
    publicWhatsappNumber?: string;
    followUpPolicy?: 'free' | 'paid';
    followUpFeeMode?: 'same' | 'custom';
    followUpFee?: number;
  }
): Promise<void> {
  const path = `doctors/${doctorId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.clinics !== undefined) {
      clean.clinics = updates.clinics.slice(0, 10).map((c) => ({
        name: c.name.trim().slice(0, 120),
        address: c.address.trim().slice(0, 240),
        timings: c.timings.trim().slice(0, 120),
        phone: (c.phone || '').trim().slice(0, 40),
      }));
    }
    if (updates.runsPanchkarmaClinic !== undefined) {
      clean.runsPanchkarmaClinic = Boolean(updates.runsPanchkarmaClinic);
    }
    if (updates.panchkarmaClinicSameAsMain !== undefined) {
      clean.panchkarmaClinicSameAsMain = Boolean(updates.panchkarmaClinicSameAsMain);
    }
    if (updates.panchkarmaClinic !== undefined) {
      clean.panchkarmaClinic = {
        name: updates.panchkarmaClinic.name.trim().slice(0, 120),
        address: updates.panchkarmaClinic.address.trim().slice(0, 240),
        timings: updates.panchkarmaClinic.timings.trim().slice(0, 120),
        phone: (updates.panchkarmaClinic.phone || '').trim().slice(0, 40),
      };
    }
    if (updates.availableDays !== undefined) {
      clean.availableDays = updates.availableDays.slice(0, 7);
    }
    if (updates.timeSlots !== undefined) {
      clean.timeSlots = updates.timeSlots.slice(0, 24);
    }
    if (updates.scheduleByMode !== undefined) {
      const sbm: Record<string, { availableDays: string[]; timeSlots: string[]; clinicName?: string }> = {};
      (['online', 'clinic', 'panchkarma'] as ConsultationMode[]).forEach((m) => {
        const entry = updates.scheduleByMode?.[m];
        if (entry) {
          const item: { availableDays: string[]; timeSlots: string[]; clinicName?: string } = {
            availableDays: (entry.availableDays || []).slice(0, 7),
            timeSlots: (entry.timeSlots || []).slice(0, 24),
          };
          if (entry.clinicName && entry.clinicName.trim()) {
            item.clinicName = entry.clinicName.trim().slice(0, 120);
          }
          sbm[m] = item;
        }
      });
      clean.scheduleByMode = sbm;
    }
    if (updates.unavailableDates !== undefined) {
      const validDates = Array.from(
        new Set(
          updates.unavailableDates
            .map((d) => String(d || '').trim())
            .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        )
      )
        .sort()
        .slice(0, 120);
      clean.unavailableDates = validDates;
    }
    if (updates.unavailableSlotsByDate !== undefined) {
      const mapClean: Record<string, string[]> = {};
      const entries = Object.entries(updates.unavailableSlotsByDate)
        .filter(([dateKey]) => /^\d{4}-\d{2}-\d{2}$/.test(dateKey))
        .sort(([a], [b]) => a.localeCompare(b));
      for (const [dateKey, rawSlots] of entries) {
        if (Object.keys(mapClean).length >= 60) break;
        const cleanSlots = Array.from(
          new Set(
            (Array.isArray(rawSlots) ? rawSlots : [])
              .map((s) => String(s || '').trim().slice(0, 40))
              .filter(Boolean)
          )
        ).slice(0, 24);
        if (cleanSlots.length > 0) {
          mapClean[dateKey] = cleanSlots;
        }
      }
      clean.unavailableSlotsByDate = mapClean;
    }
    if (updates.preferredLanguage !== undefined) {
      clean.preferredLanguage = updates.preferredLanguage.trim().slice(0, 60);
    }
    if (updates.languages !== undefined) {
      clean.languages = updates.languages.slice(0, 6).map((l) => l.trim().slice(0, 40));
    }
    if (updates.photoURL !== undefined) {
      clean.photoURL = updates.photoURL.slice(0, 200000);
    }
    if (updates.consultationFee !== undefined) {
      clean.consultationFee = Math.max(0, Math.min(50000, Number(updates.consultationFee) || 0));
    }
    if (updates.videoConsultationFee !== undefined) {
      clean.videoConsultationFee = Math.max(0, Math.min(50000, Number(updates.videoConsultationFee) || 0));
    }
    if (updates.phoneConsultationFee !== undefined) {
      clean.phoneConsultationFee = Math.max(0, Math.min(50000, Number(updates.phoneConsultationFee) || 0));
    }
    if (updates.bio !== undefined) {
      clean.bio = updates.bio.slice(0, 1000);
    }
    if (updates.specialization !== undefined) {
      clean.specialization = updates.specialization.slice(0, 160);
    }
    if (updates.medicineFulfillmentMode !== undefined) {
      clean.medicineFulfillmentMode = updates.medicineFulfillmentMode === 'self' ? 'self' : 'ayurveez';
    }
    if (updates.publicWhatsappNumber !== undefined) {
      clean.publicWhatsappNumber = updates.publicWhatsappNumber.replace(/\D/g, '').slice(-10);
    }
    if (updates.followUpPolicy !== undefined) {
      clean.followUpPolicy = updates.followUpPolicy === 'paid' ? 'paid' : 'free';
    }
    if (updates.followUpFeeMode !== undefined) {
      clean.followUpFeeMode = updates.followUpFeeMode === 'same' ? 'same' : 'custom';
    }
    if (updates.followUpFee !== undefined) {
      clean.followUpFee = Math.max(0, Math.min(50000, Number(updates.followUpFee) || 0));
    }
    await updateDoc(doc(db, 'doctors', doctorId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateDoctorPayoutDetails(
  doctorId: string,
  updates: {
    payoutMethod: PayoutMethod;
    bankAccountName?: string;
    bankName?: string;
    bankAccountNumber?: string;
    bankIfscCode?: string;
    upiId?: string;
    consentGiven: boolean;
  }
): Promise<void> {
  const path = `doctor_private/${doctorId}`;
  try {
    const clean: Record<string, unknown> = {
      payoutMethod: updates.payoutMethod,
      bankAccountName: (updates.bankAccountName || '').trim().slice(0, 120),
      bankName: (updates.bankName || '').trim().slice(0, 120),
      bankAccountNumber: (updates.bankAccountNumber || '').trim().slice(0, 40),
      bankIfscCode: (updates.bankIfscCode || '').trim().toUpperCase().slice(0, 20),
      upiId: (updates.upiId || '').trim().slice(0, 100),
      updatedAt: serverTimestamp(),
    };
    if (updates.consentGiven) {
      clean.payoutConsentGiven = true;
      clean.payoutDetailsLocked = true;
      clean.payoutConsentAt = serverTimestamp();
    } else {
      clean.payoutConsentGiven = false;
      clean.payoutDetailsLocked = false;
    }
    await updateDoc(doc(db, 'doctor_private', doctorId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateDoctorHomeAddress(
  doctorId: string,
  homeAddress: string
): Promise<void> {
  const path = `doctor_private/${doctorId}`;
  try {
    await updateDoc(doc(db, 'doctor_private', doctorId), {
      homeAddress: homeAddress.trim().slice(0, 400),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateDoctorRegistrationNumber(
  doctorId: string,
  registrationNumber: string,
  stateCouncil?: string
): Promise<void> {
  const path = `doctors/${doctorId}`;
  try {
    const clean: Record<string, unknown> = {
      registrationNumber: registrationNumber.trim().slice(0, 80),
      updatedAt: serverTimestamp(),
    };
    if (stateCouncil !== undefined) {
      clean.stateCouncil = stateCouncil.trim().slice(0, 120);
    }
    await updateDoc(doc(db, 'doctors', doctorId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateDoctorPrivateMobile(
  doctorId: string,
  mobile: string
): Promise<void> {
  const path = `doctor_private/${doctorId}`;
  try {
    await updateDoc(doc(db, 'doctor_private', doctorId), {
      mobile: mobile.trim().slice(0, 25),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminSetDoctorApproval(
  doctorId: string,
  status: ApprovalStatus,
  rejectionReason = ''
): Promise<void> {
  const path = `doctors/${doctorId}`;
  try {
    await updateDoc(doc(db, 'doctors', doctorId), {
      approvalStatus: status,
      rejectionReason: rejectionReason.trim().slice(0, 400),
      ...(status === 'approved' ? { blocked: false, blockedReason: '' } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
  if (status === 'approved') {
    try {
      const userRef = doc(db, 'users', doctorId);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        await updateDoc(userRef, {
          role: 'doctor',
          blocked: false,
          blockedReason: '',
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-fatal: doctor approval already succeeded even if the linked user doc is missing
      // or a pending_doctors staff manager does not have patients write access.
    }
  }
}

export async function adminUpdateDoctorRecords(
  doctorId: string,
  publicUpdates: {
    name?: string;
    degree?: string;
    experienceYears?: number;
    registrationNumber?: string;
    stateCouncil?: string;
    specialization?: string;
    consultationFee?: number;
    videoConsultationFee?: number;
    phoneConsultationFee?: number;
    preferredLanguage?: string;
    clinics?: ClinicInfo[];
    runsPanchkarmaClinic?: boolean;
    panchkarmaClinicSameAsMain?: boolean;
    panchkarmaClinic?: ClinicInfo;
  },
  privateUpdates: {
    mobile?: string;
    whatsappNumber?: string;
    homeAddress?: string;
    payoutMethod?: PayoutMethod;
    bankAccountName?: string;
    bankName?: string;
    bankAccountNumber?: string;
    bankIfscCode?: string;
    upiId?: string;
    certificateName?: string;
    certificateDataUrl?: string;
  }
): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Admin sign-in required.');
  }
  const path = `doctors/${doctorId}`;
  try {
    const batch = writeBatch(db);
    const cleanPub: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (publicUpdates.name !== undefined) cleanPub.name = publicUpdates.name.trim().slice(0, 120);
    if (publicUpdates.degree !== undefined) cleanPub.degree = publicUpdates.degree.trim().slice(0, 120);
    if (publicUpdates.experienceYears !== undefined) {
      cleanPub.experienceYears = Math.max(0, Math.min(80, Math.round(Number(publicUpdates.experienceYears) || 0)));
    }
    if (publicUpdates.registrationNumber !== undefined) {
      cleanPub.registrationNumber = publicUpdates.registrationNumber.trim().slice(0, 80);
    }
    if (publicUpdates.stateCouncil !== undefined) {
      cleanPub.stateCouncil = publicUpdates.stateCouncil.trim().slice(0, 120);
    }
    if (publicUpdates.specialization !== undefined) {
      cleanPub.specialization = publicUpdates.specialization.trim().slice(0, 160);
    }
    if (publicUpdates.consultationFee !== undefined) {
      cleanPub.consultationFee = Math.max(0, Math.min(50000, Number(publicUpdates.consultationFee) || 0));
    }
    if (publicUpdates.videoConsultationFee !== undefined) {
      cleanPub.videoConsultationFee = Math.max(0, Math.min(50000, Number(publicUpdates.videoConsultationFee) || 0));
    }
    if (publicUpdates.phoneConsultationFee !== undefined) {
      cleanPub.phoneConsultationFee = Math.max(0, Math.min(50000, Number(publicUpdates.phoneConsultationFee) || 0));
    }
    if (publicUpdates.preferredLanguage !== undefined) {
      cleanPub.preferredLanguage = publicUpdates.preferredLanguage.trim().slice(0, 60);
    }
    if (publicUpdates.clinics !== undefined) {
      cleanPub.clinics = publicUpdates.clinics
        .filter((c) => c.name.trim())
        .slice(0, 10)
        .map((c) => ({
          name: c.name.trim().slice(0, 120),
          address: (c.address || '').trim().slice(0, 240),
          timings: (c.timings || '').trim().slice(0, 120),
          phone: (c.phone || '').trim().slice(0, 40),
        }));
    }
    if (publicUpdates.runsPanchkarmaClinic !== undefined) {
      cleanPub.runsPanchkarmaClinic = Boolean(publicUpdates.runsPanchkarmaClinic);
    }
    if (publicUpdates.panchkarmaClinicSameAsMain !== undefined) {
      cleanPub.panchkarmaClinicSameAsMain = Boolean(publicUpdates.panchkarmaClinicSameAsMain);
    }
    if (publicUpdates.panchkarmaClinic !== undefined && publicUpdates.panchkarmaClinic.name.trim()) {
      cleanPub.panchkarmaClinic = {
        name: publicUpdates.panchkarmaClinic.name.trim().slice(0, 120),
        address: (publicUpdates.panchkarmaClinic.address || '').trim().slice(0, 240),
        timings: (publicUpdates.panchkarmaClinic.timings || '').trim().slice(0, 120),
        phone: (publicUpdates.panchkarmaClinic.phone || '').trim().slice(0, 40),
      };
    }
    batch.update(doc(db, 'doctors', doctorId), cleanPub);

    const privRef = doc(db, 'doctor_private', doctorId);
    const privSnap = await getDoc(privRef);
    if (privSnap.exists()) {
      const cleanPriv: Record<string, unknown> = { updatedAt: serverTimestamp() };
      if (privateUpdates.mobile !== undefined) cleanPriv.mobile = privateUpdates.mobile.trim().slice(0, 25);
      if (privateUpdates.whatsappNumber !== undefined) {
        cleanPriv.whatsappNumber = privateUpdates.whatsappNumber.trim().slice(0, 25);
      }
      if (privateUpdates.homeAddress !== undefined) {
        cleanPriv.homeAddress = privateUpdates.homeAddress.trim().slice(0, 400);
      }
      if (privateUpdates.payoutMethod !== undefined) cleanPriv.payoutMethod = privateUpdates.payoutMethod;
      if (privateUpdates.bankAccountName !== undefined) {
        cleanPriv.bankAccountName = privateUpdates.bankAccountName.trim().slice(0, 120);
      }
      if (privateUpdates.bankName !== undefined) {
        cleanPriv.bankName = privateUpdates.bankName.trim().slice(0, 120);
      }
      if (privateUpdates.bankAccountNumber !== undefined) {
        cleanPriv.bankAccountNumber = privateUpdates.bankAccountNumber.trim().slice(0, 40);
      }
      if (privateUpdates.bankIfscCode !== undefined) {
        cleanPriv.bankIfscCode = privateUpdates.bankIfscCode.trim().toUpperCase().slice(0, 20);
      }
      if (privateUpdates.upiId !== undefined) cleanPriv.upiId = privateUpdates.upiId.trim().slice(0, 100);
      if (privateUpdates.certificateName !== undefined) {
        cleanPriv.certificateName = privateUpdates.certificateName.trim().slice(0, 200);
      }
      if (privateUpdates.certificateDataUrl !== undefined) {
        cleanPriv.certificateDataUrl = privateUpdates.certificateDataUrl.slice(0, 650000);
      }
      batch.update(privRef, cleanPriv);
    }

    if (publicUpdates.name !== undefined || privateUpdates.mobile !== undefined) {
      const userRef = doc(db, 'users', doctorId);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        const userClean: Record<string, unknown> = { updatedAt: serverTimestamp() };
        if (publicUpdates.name !== undefined) userClean.displayName = publicUpdates.name.trim().slice(0, 120);
        if (privateUpdates.mobile !== undefined) userClean.mobile = privateUpdates.mobile.trim().slice(0, 25);
        batch.update(userRef, userClean);
      }
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// Admin: User/Patient Database, Lock Access & Delete Data
// -----------------------------------------------------------------------------
export async function listAllUsersForAdmin(): Promise<UserProfile[]> {
  if (!auth.currentUser) {
    throw new Error('Admin sign-in required.');
  }
  const path = 'users';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listAllPrescriptionsForAdmin(): Promise<Prescription[]> {
  if (!auth.currentUser) {
    throw new Error('Admin sign-in required.');
  }
  const path = 'prescriptions';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Prescription)
      .sort((a, b) => b.date.localeCompare(a.date));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getPrescriptionByIdForAdmin(
  prescriptionId: string
): Promise<Prescription | null> {
  const cleanId = prescriptionId.trim();
  if (!/^[a-zA-Z0-9_-]{3,160}$/.test(cleanId)) return null;
  const path = `prescriptions/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'prescriptions', cleanId));
    return snap.exists() ? (snap.data() as Prescription) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function adminSetUserBlocked(
  uid: string,
  blocked: boolean,
  reason = ''
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      blocked,
      blockedReason: blocked ? reason.trim().slice(0, 400) || 'Account locked by administrator.' : '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminSetDoctorBlocked(
  doctorId: string,
  blocked: boolean,
  reason = '',
  restoreStatus: ApprovalStatus = 'approved'
): Promise<void> {
  const path = `doctors/${doctorId}`;
  try {
    const batch = writeBatch(db);
    const cleanReason = blocked ? reason.trim().slice(0, 400) || 'Access locked by administrator.' : '';
    batch.update(doc(db, 'doctors', doctorId), {
      blocked,
      blockedReason: cleanReason,
      approvalStatus: blocked ? 'locked' : restoreStatus,
      updatedAt: serverTimestamp(),
    });
    const userRef = doc(db, 'users', doctorId);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      batch.update(userRef, {
        blocked,
        blockedReason: cleanReason,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

async function deleteQueryDocs(collectionName: string, field: string, value: string): Promise<void> {
  const q = query(collection(db, collectionName), where(field, '==', value), limit(200));
  const snap = await getDocs(q);
  if (snap.empty) return;
  const batch = writeBatch(db);
  snap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
}

export async function adminDeletePatientData(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await deleteQueryDocs('appointments', 'patientId', uid);
    await deleteQueryDocs('prescriptions', 'patientId', uid);
    await deleteDoc(doc(db, 'users', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function adminDeleteDoctorData(doctorId: string, slug?: string): Promise<void> {
  const path = `doctors/${doctorId}`;
  try {
    await deleteQueryDocs('appointments', 'doctorId', doctorId);
    await deleteQueryDocs('prescriptions', 'doctorId', doctorId);
    await deleteQueryDocs('slot_locks', 'doctorId', doctorId);
    const batch = writeBatch(db);
    batch.delete(doc(db, 'doctors', doctorId));
    batch.delete(doc(db, 'doctor_private', doctorId));
    if (slug) {
      batch.delete(doc(db, 'slugs', slug));
    }
    const userRef = doc(db, 'users', doctorId);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      batch.delete(userRef);
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function triggerWelcomeEmail(input: {
  uid: string;
  email: string;
  name: string;
  role: 'patient' | 'doctor';
}): Promise<boolean> {
  try {
    const res = await fetch('/api/send-welcome-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => ({}))) as { sent?: boolean };
    return Boolean(res.ok && data.sent);
  } catch {
    return false;
  }
}

// -----------------------------------------------------------------------------
// Appointments & Atomic Double-Booking Prevention
// -----------------------------------------------------------------------------
export async function getBookedSlotsForDate(doctorId: string, date: string): Promise<string[]> {
  const path = 'slot_locks';
  try {
    const q = query(
      collection(db, path),
      where('doctorId', '==', doctorId),
      where('date', '==', date),
      where('active', '==', true),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => (d.data() as { slot: string }).slot);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// -----------------------------------------------------------------------------
// Platform Fee Settings & 48-Hour Unique-Paise Locks
// -----------------------------------------------------------------------------
export async function getPlatformSettings(): Promise<PlatformSettings> {
  const defaults: PlatformSettings = {
    platformFeePct: AYURVEEZ_PAYMENT_DETAILS.defaultPlatformFeePct,
    upiId: AYURVEEZ_PAYMENT_DETAILS.upiId,
    accountName: AYURVEEZ_PAYMENT_DETAILS.accountName,
    bankName: AYURVEEZ_PAYMENT_DETAILS.bankName,
    accountNumber: AYURVEEZ_PAYMENT_DETAILS.accountNumber,
    ifscCode: AYURVEEZ_PAYMENT_DETAILS.ifscCode,
    businessName: AYURVEEZ_PAY_CONFIG.businessName,
    businessSlug: AYURVEEZ_PAY_CONFIG.businessSlug,
    websiteUrl: AYURVEEZ_PAY_CONFIG.websiteUrl,
    supportEmail: AYURVEEZ_PAYMENT_DETAILS.supportEmail,
    adminWhatsappNumber: AYURVEEZ_SUPPORT_WHATSAPP,
    gatewayBaseUrl: AYURVEEZ_PAY_CONFIG.baseUrl,
    verificationMode: 'manual_bank',
    websiteName: AYURVEEZ_PAY_CONFIG.businessName,
    websiteTitle: 'Ayurveez Connect — Ayurvedic care, from home.',
    websiteLogoUrl: '',
    websiteTheme: 'forest',
    heroEyebrow: 'Ayurveez Teleconsultation',
    heroHeadline: 'Ayurvedic care, from home.',
    heroTaglineHi: 'आयुर्वेदिक उपचार, अब आपके घर से।',
    heroDescription:
      'Consult verified Ayurvedic doctors on video or phone, book clinic visits, and receive clear digital prescriptions.',
    heroImageUrl: '',
    aboutEyebrow: 'Our Mission',
    aboutTitle: 'About Ayurveez Connect',
    aboutParagraph1:
      'Ayurveez Connect brings classical Ayurvedic consultation into the comfort of every home. Every practitioner on the platform submits registration credentials and state council certificates for manual verification before seeing patients.',
    aboutParagraph2:
      'Patients enjoy simple Google sign-in, transparent time slots without double bookings, direct video or phone consultation links, and clear digital prescriptions with medicines, Pathya-Apathya diet advice, and lifestyle guidance.',
    contactPhone: `+91-${AYURVEEZ_SUPPORT_WHATSAPP}`,
    contactAddress: 'Vishnupuri Colony, Near Bengali Ashram, Gaya (823001), Bihar, India',
    contactHours: 'Mon – Sun · 9:00 AM – 8:00 PM IST',
    footerTagline:
      'Verified Ayurvedic consultations, digital prescriptions, and holistic clinic care — from home.',
    socialLinks: [],
    aiMultiProviderEnabled: false,
    aiPrimaryProvider: 'gemini',
    aiEnabledProviders: ['gemini'],
  };
  try {
    const snap = await getDoc(doc(db, 'settings', 'platform'));
    if (!snap.exists()) return defaults;
    const data = snap.data() as Partial<PlatformSettings>;
    const validTheme: WebsiteThemeId =
      data.websiteTheme === 'sandalwood' ||
      data.websiteTheme === 'tulsi' ||
      data.websiteTheme === 'lotus' ||
      data.websiteTheme === 'neem'
        ? data.websiteTheme
        : 'forest';
    const validProvidersSet = new Set<AiProviderId>([
      'gemini',
      'groq',
      'openrouter',
      'anthropic',
      'openai',
    ]);
    const aiPrimary: AiProviderId =
      data.aiPrimaryProvider && validProvidersSet.has(data.aiPrimaryProvider)
        ? data.aiPrimaryProvider
        : 'gemini';
    const aiEnabled: AiProviderId[] = Array.isArray(data.aiEnabledProviders)
      ? Array.from(
          new Set(
            data.aiEnabledProviders.filter((p): p is AiProviderId => validProvidersSet.has(p))
          )
        )
      : ['gemini'];
    if (aiEnabled.length === 0) aiEnabled.push('gemini');
    return {
      ...defaults,
      ...data,
      websiteTheme: validTheme,
      businessSlug: AYURVEEZ_PAY_CONFIG.businessSlug,
      verificationMode: 'manual_bank',
      platformFeePct:
        typeof data.platformFeePct === 'number' && Number.isFinite(data.platformFeePct)
          ? data.platformFeePct
          : defaults.platformFeePct,
      socialLinks: Array.isArray(data.socialLinks) ? data.socialLinks : [],
      aiMultiProviderEnabled: data.aiMultiProviderEnabled === true,
      aiPrimaryProvider: aiPrimary,
      aiEnabledProviders: aiEnabled,
    };
  } catch {
    return defaults;
  }
}

export async function adminUpdatePlatformFeePct(
  platformFeePct: number,
  adminEmail: string
): Promise<void> {
  const existing = await getPlatformSettings();
  await adminUpdatePlatformSettings({ ...existing, platformFeePct }, adminEmail);
}

const VALID_SOCIAL_PLATFORMS: ReadonlySet<SocialPlatform> = new Set([
  'instagram',
  'facebook',
  'youtube',
  'twitter',
  'linkedin',
  'telegram',
  'website',
]);

function sanitizeSocialLinks(links?: SocialLinkItem[]): SocialLinkItem[] {
  if (!Array.isArray(links)) return [];
  const out: SocialLinkItem[] = [];
  for (const item of links) {
    if (out.length >= 10) break;
    const url = String(item?.url || '').trim().slice(0, 300);
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const rawPlat = String(item?.platform || 'website').toLowerCase() as SocialPlatform;
    const platform: SocialPlatform = VALID_SOCIAL_PLATFORMS.has(rawPlat) ? rawPlat : 'website';
    out.push({
      platform,
      label: String(item?.label || '').trim().slice(0, 40),
      url,
    });
  }
  return out;
}

export async function adminUpdatePlatformSettings(
  updates: Partial<PlatformSettings> & { platformFeePct: number },
  adminEmail: string
): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Admin sign-in required.');
  }
  const pct = Math.max(0, Math.min(50, Math.round(Number(updates.platformFeePct) * 100) / 100));
  const path = 'settings/platform';
  try {
    const existing = await getPlatformSettings();
    const merged: PlatformSettings = { ...existing, ...updates };
    const cleanWa = normalizeIndianPhone10(merged.adminWhatsappNumber) || AYURVEEZ_SUPPORT_WHATSAPP;
    const cleanHero = normalizeDriveOrImageUrl(merged.heroImageUrl).slice(0, 500000);
    const cleanLogo = normalizeDriveOrImageUrl(merged.websiteLogoUrl).slice(0, 250000);
    const cleanSocials = sanitizeSocialLinks(merged.socialLinks);

    await setDoc(doc(db, 'settings', 'platform'), {
      platformFeePct: pct,
      upiId: (merged.upiId ?? AYURVEEZ_PAYMENT_DETAILS.upiId).trim().slice(0, 100),
      accountName: (merged.accountName ?? AYURVEEZ_PAYMENT_DETAILS.accountName).trim().slice(0, 120),
      bankName: (merged.bankName ?? AYURVEEZ_PAYMENT_DETAILS.bankName).trim().slice(0, 120),
      accountNumber: (merged.accountNumber ?? AYURVEEZ_PAYMENT_DETAILS.accountNumber).trim().slice(0, 40),
      ifscCode: (merged.ifscCode ?? AYURVEEZ_PAYMENT_DETAILS.ifscCode).trim().toUpperCase().slice(0, 20),
      businessName: (merged.businessName ?? AYURVEEZ_PAY_CONFIG.businessName).trim().slice(0, 120),
      businessSlug: AYURVEEZ_PAY_CONFIG.businessSlug,
      websiteUrl: (merged.websiteUrl ?? AYURVEEZ_PAY_CONFIG.websiteUrl).trim().slice(0, 240),
      supportEmail: (merged.supportEmail ?? AYURVEEZ_PAYMENT_DETAILS.supportEmail).trim().slice(0, 200),
      adminWhatsappNumber: cleanWa,
      gatewayBaseUrl: (merged.gatewayBaseUrl ?? AYURVEEZ_PAY_CONFIG.baseUrl)
        .trim()
        .replace(/\/+$/, '')
        .slice(0, 240),
      verificationMode: 'manual_bank',
      websiteName: (merged.websiteName ?? AYURVEEZ_PAY_CONFIG.businessName).trim().slice(0, 80),
      websiteTitle: (merged.websiteTitle ?? '').trim().slice(0, 140),
      websiteLogoUrl: cleanLogo,
      websiteTheme:
        merged.websiteTheme === 'sandalwood' ||
        merged.websiteTheme === 'tulsi' ||
        merged.websiteTheme === 'lotus' ||
        merged.websiteTheme === 'neem'
          ? merged.websiteTheme
          : 'forest',
      heroEyebrow: (merged.heroEyebrow ?? '').trim().slice(0, 80),
      heroHeadline: (merged.heroHeadline ?? '').trim().slice(0, 140),
      heroTaglineHi: (merged.heroTaglineHi ?? '').trim().slice(0, 140),
      heroDescription: (merged.heroDescription ?? '').trim().slice(0, 500),
      heroImageUrl: cleanHero,
      aboutEyebrow: (merged.aboutEyebrow ?? '').trim().slice(0, 80),
      aboutTitle: (merged.aboutTitle ?? '').trim().slice(0, 120),
      aboutParagraph1: (merged.aboutParagraph1 ?? '').trim().slice(0, 1200),
      aboutParagraph2: (merged.aboutParagraph2 ?? '').trim().slice(0, 1200),
      contactPhone: (merged.contactPhone ?? '').trim().slice(0, 40),
      contactAddress: (merged.contactAddress ?? '').trim().slice(0, 300),
      contactHours: (merged.contactHours ?? '').trim().slice(0, 120),
      footerTagline: (merged.footerTagline ?? '').trim().slice(0, 300),
      socialLinks: cleanSocials,
      aiMultiProviderEnabled: merged.aiMultiProviderEnabled === true,
      aiPrimaryProvider: ((): AiProviderId => {
        const valid = new Set<AiProviderId>(['gemini', 'groq', 'openrouter', 'anthropic', 'openai']);
        return merged.aiPrimaryProvider && valid.has(merged.aiPrimaryProvider)
          ? merged.aiPrimaryProvider
          : 'gemini';
      })(),
      aiEnabledProviders: ((): AiProviderId[] => {
        const valid = new Set<string>(['gemini', 'groq', 'openrouter', 'anthropic', 'openai']);
        const raw: string[] = Array.isArray(merged.aiEnabledProviders)
          ? merged.aiEnabledProviders
          : ['gemini'];
        const cleaned = Array.from(new Set(raw.filter((p): p is AiProviderId => valid.has(p))));
        if (!cleaned.includes('gemini')) cleaned.unshift('gemini');
        return cleaned.slice(0, 5);
      })(),
      updatedBy: adminEmail.trim().slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function adminDeleteAppointment(appointmentId: string): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Admin sign-in required.');
  }
  const path = `appointments/${appointmentId}`;
  try {
    await deleteDoc(doc(db, 'appointments', appointmentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// Admin Staff RBAC (/admin_staff/{email})
// -----------------------------------------------------------------------------
const VALID_ADMIN_PAGE_KEYS: ReadonlySet<AdminPageKey> = new Set([
  'dashboard',
  'pending_doctors',
  'all_doctors',
  'patients',
  'payment_gateway',
  'medicine_orders',
  'medicine_catalog',
]);

export async function getMyAdminStaffAccess(email: string): Promise<AdminStaffRecord | null> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return null;
  try {
    const snap = await getDoc(doc(db, 'admin_staff', cleanEmail));
    if (!snap.exists()) return null;
    const data = snap.data() as AdminStaffRecord;
    return data.active ? data : null;
  } catch {
    return null;
  }
}

export async function listAdminStaffForAdmin(): Promise<AdminStaffRecord[]> {
  if (!auth.currentUser) throw new Error('Admin sign-in required.');
  const path = 'admin_staff';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((d) => d.data() as AdminStaffRecord)
      .sort((a, b) => a.email.localeCompare(b.email));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveAdminStaffMember(input: {
  email: string;
  role: AdminStaffRole;
  roleLabel: string;
  allowedPages: AdminPageKey[];
  active: boolean;
  adminEmail: string;
  isNew?: boolean;
}): Promise<AdminStaffRecord> {
  if (!auth.currentUser) throw new Error('Admin sign-in required.');
  const cleanEmail = input.email.trim().toLowerCase().slice(0, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }
  const cleanLabel = input.roleLabel.trim().slice(0, 60) || (input.role === 'manager' ? 'Manager' : 'Read Only');
  const cleanPages = Array.from(
    new Set(input.allowedPages.filter((p) => VALID_ADMIN_PAGE_KEYS.has(p)))
  ).slice(0, 7);
  if (cleanPages.length === 0) {
    throw new Error('Select at least one page for this staff member.');
  }
  const ref = doc(db, 'admin_staff', cleanEmail);
  const path = `admin_staff/${cleanEmail}`;
  try {
    const existing = await getDoc(ref);
    const payload = {
      email: cleanEmail,
      role: input.role,
      roleLabel: cleanLabel,
      allowedPages: cleanPages,
      active: Boolean(input.active),
      createdBy: input.adminEmail.trim().slice(0, 200),
      createdAt: existing.exists() ? existing.data().createdAt || serverTimestamp() : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    return payload as AdminStaffRecord;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteAdminStaffMember(email: string): Promise<void> {
  if (!auth.currentUser) throw new Error('Admin sign-in required.');
  const cleanEmail = email.trim().toLowerCase();
  const path = `admin_staff/${cleanEmail}`;
  try {
    await deleteDoc(doc(db, 'admin_staff', cleanEmail));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// Ayurveez Connect Catalog Products (/catalog_products/{productId})
// -----------------------------------------------------------------------------
export async function listAllCatalogProductsForAdmin(): Promise<CatalogProduct[]> {
  if (!auth.currentUser) {
    throw new Error('Admin sign-in required.');
  }
  const path = 'catalog_products';
  try {
    const q = query(
      collection(db, path),
      where('businessSlug', '==', AYURVEEZ_PAY_CONFIG.businessSlug),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as CatalogProduct)
      .sort((a, b) => a.title.localeCompare(b.title));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listActiveCatalogProducts(): Promise<CatalogProduct[]> {
  const path = 'catalog_products';
  try {
    const q = query(
      collection(db, path),
      where('businessSlug', '==', AYURVEEZ_PAY_CONFIG.businessSlug),
      where('active', '==', true),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as CatalogProduct);
  } catch {
    return [];
  }
}

export async function adminSaveCatalogProduct(input: {
  productId: string;
  title: string;
  description?: string;
  category: CatalogProductCategory;
  priceInr: number;
  active: boolean;
  isNew: boolean;
}): Promise<CatalogProduct> {
  if (!auth.currentUser) {
    throw new Error('Admin sign-in required.');
  }
  const cleanId = input.productId.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  if (cleanId.length < 2) {
    throw new Error('Product ID must be at least 2 characters (letters, numbers, _ or -).');
  }
  const cleanTitle = input.title.trim().slice(0, 140);
  if (cleanTitle.length < 2) {
    throw new Error('Product title must be at least 2 characters.');
  }
  const cleanPrice = Math.round(Number(input.priceInr) * 100) / 100;
  if (!Number.isFinite(cleanPrice) || cleanPrice < 1 || cleanPrice > 500000) {
    throw new Error('Price must be between ₹1 and ₹5,00,000.');
  }
  const cleanDesc = (input.description || '').trim().slice(0, 600);
  const path = `catalog_products/${cleanId}`;
  const ref = doc(db, 'catalog_products', cleanId);

  try {
    if (!input.isNew) {
      await updateDoc(ref, {
        title: cleanTitle,
        description: cleanDesc,
        category: input.category,
        priceInr: cleanPrice,
        active: Boolean(input.active),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        productId: cleanId,
        businessSlug: AYURVEEZ_PAY_CONFIG.businessSlug,
        title: cleanTitle,
        description: cleanDesc,
        category: input.category,
        priceInr: cleanPrice,
        active: Boolean(input.active),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      productId: cleanId,
      businessSlug: AYURVEEZ_PAY_CONFIG.businessSlug,
      title: cleanTitle,
      description: cleanDesc,
      category: input.category,
      priceInr: cleanPrice,
      active: Boolean(input.active),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function adminToggleCatalogProductActive(
  productId: string,
  active: boolean
): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Admin sign-in required.');
  }
  const path = `catalog_products/${productId}`;
  try {
    await updateDoc(doc(db, 'catalog_products', productId), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminDeleteCatalogProduct(productId: string): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Admin sign-in required.');
  }
  const path = `catalog_products/${productId}`;
  try {
    await deleteDoc(doc(db, 'catalog_products', productId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function getActiveLockedAmountsInRange(
  minAmountPaise: number,
  maxAmountPaise: number
): Promise<number[]> {
  try {
    const start = Math.max(1, Math.floor(minAmountPaise));
    const end = Math.max(start, Math.floor(maxAmountPaise));
    const q = query(
      collection(db, 'amount_locks'),
      where('amountPaise', '>=', start),
      where('amountPaise', '<=', end),
      limit(150)
    );
    const snap = await getDocs(q);
    const nowMs = Date.now();
    const used: number[] = [];
    snap.docs.forEach((d) => {
      const data = d.data() as AmountLock;
      const exp = data.expiresAt as { toMillis?: () => number } | undefined;
      const expMs = exp && typeof exp.toMillis === 'function' ? exp.toMillis() : 0;
      if (expMs > nowMs && Number.isInteger(data.amountPaise) && data.amountPaise >= start && data.amountPaise <= end) {
        used.push(data.amountPaise);
      }
    });
    return used;
  } catch {
    return [];
  }
}

function generateBuiltInBookingId(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  try {
    const buf = new Uint8Array(6);
    crypto.getRandomValues(buf);
    for (let i = 0; i < 6; i++) suffix += alphabet[buf[i] % alphabet.length];
  } catch {
    for (let i = 0; i < 6; i++) suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `AVZ-${y}${m}${d}-${suffix}`;
}

export async function requestServerPaymentQuote(input: {
  doctorId: string;
  consultationFeeEstimate?: number;
  consultationMode?: ConsultationMode;
  onlineCallType?: OnlineCallType;
  followUpOfAppointmentId?: string;
  date: string;
  slot: string;
}): Promise<PaymentQuote> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in before continuing to payment.');
  }

  const [settings, doctorSnap, pgSnap] = await Promise.all([
    getPlatformSettings(),
    getDoc(doc(db, 'doctors', input.doctorId)),
    getDoc(doc(db, 'pg_settings', 'default')).catch(() => null),
  ]);

  if (!doctorSnap.exists()) {
    throw new Error('This doctor could not be found. Please choose another verified doctor.');
  }
  const doctorData = doctorSnap.data() as DoctorPublic;
  if (doctorData.approvalStatus !== 'approved' || doctorData.blocked === true) {
    throw new Error(
      'This doctor is currently unavailable for online booking. Please choose another verified doctor.'
    );
  }

  let effectiveMode: ConsultationMode =
    input.consultationMode === 'clinic' ||
    input.consultationMode === 'panchkarma' ||
    input.consultationMode === 'online'
      ? input.consultationMode
      : 'online';
  let effectiveCallType: OnlineCallType | undefined =
    effectiveMode === 'online' ? (input.onlineCallType === 'phone' ? 'phone' : 'video') : undefined;

  let feeRaw: number;
  if (input.followUpOfAppointmentId?.trim()) {
    const prevSnap = await getDoc(
      doc(db, 'appointments', input.followUpOfAppointmentId.trim())
    ).catch(() => null);
    if (prevSnap?.exists()) {
      const prevApt = prevSnap.data() as Appointment;
      if (prevApt.patientId === currentUser.uid) {
        effectiveMode =
          prevApt.consultationMode === 'clinic' ||
          prevApt.consultationMode === 'panchkarma' ||
          prevApt.consultationMode === 'online'
            ? prevApt.consultationMode
            : effectiveMode;
        effectiveCallType =
          effectiveMode === 'online'
            ? prevApt.onlineCallType === 'phone'
              ? 'phone'
              : prevApt.onlineCallType === 'video'
                ? 'video'
                : effectiveCallType
            : undefined;
      }
    }
    feeRaw = getEffectiveFollowUpFee(doctorData, effectiveMode, effectiveCallType);
  } else {
    const baseFee = Number(doctorData.consultationFee ?? 0) || 0;
    const videoFee = Number(doctorData.videoConsultationFee ?? baseFee) || 0;
    const phoneFee = Number(doctorData.phoneConsultationFee ?? baseFee) || 0;
    feeRaw =
      effectiveMode === 'online'
        ? effectiveCallType === 'phone'
          ? phoneFee
          : videoFee
        : baseFee;
  }

  if (!Number.isFinite(feeRaw) || feeRaw <= 0) {
    const est = Number(input.consultationFeeEstimate ?? 0);
    feeRaw = Number.isFinite(est) && est > 0 ? est : 0;
  }
  const consultationFee = Math.max(0, Math.min(50000, Math.round(feeRaw * 100) / 100));
  const feePaise = Math.round(consultationFee * 100);
  const platformFeePct = Math.max(0, Math.min(50, Number(settings.platformFeePct) || 0));
  const platformFeePaise = Math.round((feePaise * platformFeePct) / 100);
  const platformFee = Number((platformFeePaise / 100).toFixed(2));
  const rawTotalPaise = feePaise + platformFeePaise;

  if (rawTotalPaise <= 1) {
    throw new Error('Unable to calculate a valid consultation fee. Please contact ayurveez@gmail.com.');
  }

  // Reserve a unique 1-99 paise discount that does not collide with active Firestore amount_locks
  const maxDiscount = rawTotalPaise > 100 ? Math.min(99, rawTotalPaise - 100) : Math.min(99, rawTotalPaise - 1);
  const minAmt = Math.max(1, rawTotalPaise - maxDiscount);
  const maxAmt = Math.max(minAmt, rawTotalPaise - 1);
  const usedList = await getActiveLockedAmountsInRange(minAmt, maxAmt);
  const usedSet = new Set(usedList);

  const available: number[] = [];
  for (let d = 1; d <= maxDiscount; d++) {
    if (!usedSet.has(rawTotalPaise - d)) {
      available.push(d);
    }
  }
  const pool = available.length > 0 ? available : Array.from({ length: maxDiscount }, (_, i) => i + 1);
  let pickIdx = 0;
  try {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    pickIdx = buf[0] % pool.length;
  } catch {
    pickIdx = Math.floor(Math.random() * pool.length);
  }
  const discountPaise = Math.max(1, Math.min(99, pool[pickIdx]));
  const discountAmount = Number((discountPaise / 100).toFixed(2));
  const amountPaise = Math.max(1, rawTotalPaise - discountPaise);
  const totalPayable = Number((amountPaise / 100).toFixed(2));
  const roundedBaseRupees = Math.floor(amountPaise / 100);
  const bookingId = generateBuiltInBookingId();
  const amountLockId = `amt_${amountPaise}`;
  const expiresAtMs = Date.now() + Math.max(1, AMOUNT_LOCK_HOURS - 1) * 60 * 60 * 1000;

  const pgData = pgSnap?.exists() ? (pgSnap.data() as Record<string, unknown>) : null;
  const upiId =
    (typeof pgData?.upiId === 'string' && pgData.upiId.trim()) ||
    settings.upiId ||
    AYURVEEZ_PAYMENT_DETAILS.upiId;
  const payeeName =
    (typeof pgData?.payeeName === 'string' && pgData.payeeName.trim()) ||
    (typeof pgData?.businessName === 'string' && pgData.businessName.trim()) ||
    settings.businessName ||
    'Ayurveez Connect';

  const upiParams = new URLSearchParams({
    pa: upiId,
    pn: payeeName,
    am: totalPayable.toFixed(2),
    cu: 'INR',
    tn: `${payeeName} - ${bookingId}`,
    tr: bookingId,
  });

  return {
    bookingId,
    doctorId: input.doctorId,
    doctorName: doctorData.name || 'Doctor',
    date: input.date,
    slot: input.slot,
    consultationMode: effectiveMode,
    onlineCallType: effectiveCallType,
    consultationFee,
    platformFeePct,
    platformFee,
    roundUpDiff: 0,
    roundedBaseRupees,
    discountPaise,
    discountAmount,
    uniquePaise: discountPaise,
    matchingAmount: discountAmount,
    totalPayable,
    amountPaise,
    amountLockId,
    upiUri: `upi://pay?${upiParams.toString()}`,
    expiresAtMs,
    quoteToken: 'builtin',
  };
}

async function parseApiJsonResponse<T extends Record<string, unknown>>(
  res: Response
): Promise<{ payload: T; errorDetail?: string }> {
  const rawText = await res.text().catch(() => '');
  if (!rawText.trim()) {
    return {
      payload: {} as T,
      errorDetail: res.ok
        ? undefined
        : `Server returned an empty response (HTTP ${res.status}). Check Vercel Function logs and environment variables.`,
    };
  }
  try {
    const parsed = JSON.parse(rawText);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { payload: parsed as T };
    }
    return { payload: {} as T };
  } catch {
    const compact = rawText
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 180);
    return {
      payload: {} as T,
      errorDetail: `Server API error (HTTP ${res.status}): ${
        compact || 'Unexpected non-JSON response from server.'
      }`,
    };
  }
}

export async function verifyServerPaymentQuote(quoteToken: string): Promise<boolean> {
  const currentUser = auth.currentUser;
  if (!currentUser) return false;
  const idToken = await currentUser.getIdToken();
  const res = await fetch('/api/verify-payment-quote', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ quoteToken }),
  });
  const data = (await res.json().catch(() => ({}))) as { valid?: boolean };
  return Boolean(res.ok && data.valid);
}

// -----------------------------------------------------------------------------
// YouPI-PG Gateway Client Helpers (server-proxied; no keys in browser)
// -----------------------------------------------------------------------------
export interface YoupiGatewayStatus {
  configured: boolean;
  webhookConfigured: boolean;
  gatewayHost: string;
}

export interface YoupiPaymentSession {
  configured: boolean;
  bookingId: string;
  sessionId: string;
  checkoutUrl: string;
  amountPaise: number;
  status: string;
}

export async function getYoupiGatewayStatus(): Promise<YoupiGatewayStatus> {
  try {
    const res = await fetch('/api/youpi/status');
    if (!res.ok) {
      return { configured: false, webhookConfigured: false, gatewayHost: '' };
    }
    const data = (await res.json()) as Partial<YoupiGatewayStatus>;
    return {
      configured: Boolean(data.configured),
      webhookConfigured: Boolean(data.webhookConfigured),
      gatewayHost: typeof data.gatewayHost === 'string' ? data.gatewayHost : '',
    };
  } catch {
    return { configured: false, webhookConfigured: false, gatewayHost: '' };
  }
}

export async function createYoupiPaymentSession(input: {
  quoteToken: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
}): Promise<YoupiPaymentSession> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in before starting YouPI checkout.');
  }
  const idToken = await currentUser.getIdToken();
  const res = await fetch('/api/youpi/create-payment', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(input),
  });
  const parsed = await parseApiJsonResponse<Partial<YoupiPaymentSession> & { error?: string }>(res);
  const data = parsed.payload;
  if (!res.ok) {
    throw new Error(
      data.error || parsed.errorDetail || `Could not start YouPI-PG payment session (HTTP ${res.status}).`
    );
  }
  return {
    configured: Boolean(data.configured),
    bookingId: String(data.bookingId || ''),
    sessionId: String(data.sessionId || ''),
    checkoutUrl: String(data.checkoutUrl || ''),
    amountPaise: Number(data.amountPaise || 0),
    status: String(data.status || 'PENDING'),
  };
}

export async function getYoupiPaymentStatus(
  bookingId: string
): Promise<{ found: boolean; status: string; utr?: string }> {
  const currentUser = auth.currentUser;
  if (!currentUser) return { found: false, status: 'UNKNOWN' };
  try {
    const idToken = await currentUser.getIdToken();
    const res = await fetch(`/api/youpi/payment/${encodeURIComponent(bookingId)}`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) return { found: false, status: 'UNKNOWN' };
    const data = (await res.json()) as { found?: boolean; status?: string; utr?: string };
    return {
      found: Boolean(data.found),
      status: String(data.status || 'UNKNOWN'),
      utr: data.utr,
    };
  } catch {
    return { found: false, status: 'UNKNOWN' };
  }
}

export interface GatewayEventItem {
  bookingId: string;
  ownerUid?: string;
  sessionId?: string;
  event?: string;
  deliveryId?: string;
  status: string;
  paymentId?: string;
  orderId?: string;
  businessId?: string;
  businessName?: string;
  productId?: string;
  productName?: string;
  amount?: number;
  amountPaise?: number;
  originalAmountPaise?: number;
  currency?: string;
  method?: string;
  utr?: string;
  customerName?: string;
  customerEmail?: string;
  customerWhatsapp?: string;
  rejectionReason?: string;
  completedAt?: string | number;
  timestamp?: string | number;
  amountMismatch?: boolean;
  updatedAtMs: number;
}

export interface GatewayEventsResponse {
  events: GatewayEventItem[];
  redisConfigured: boolean;
  webhookConfigured: boolean;
  gatewayConfigured: boolean;
  gatewayHost: string;
  syncConfigured: boolean;
  syncHost: string;
  publicWebhookUrl?: string;
}

export async function listGatewayEventsForAdmin(): Promise<GatewayEventsResponse> {
  const empty: GatewayEventsResponse = {
    events: [],
    redisConfigured: false,
    webhookConfigured: false,
    gatewayConfigured: false,
    gatewayHost: '',
    syncConfigured: false,
    syncHost: '',
  };
  const currentUser = auth.currentUser;
  if (!currentUser) return empty;
  try {
    const idToken = await currentUser.getIdToken();
    const res = await fetch('/api/youpi/events', {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) return empty;
    const data = (await res.json()) as Partial<GatewayEventsResponse>;
    return {
      events: Array.isArray(data.events) ? data.events : [],
      redisConfigured: Boolean(data.redisConfigured),
      webhookConfigured: Boolean(data.webhookConfigured),
      gatewayConfigured: Boolean(data.gatewayConfigured),
      gatewayHost: typeof data.gatewayHost === 'string' ? data.gatewayHost : '',
      syncConfigured: Boolean(data.syncConfigured),
      syncHost: typeof data.syncHost === 'string' ? data.syncHost : '',
      publicWebhookUrl:
        typeof data.publicWebhookUrl === 'string' ? data.publicWebhookUrl : undefined,
    };
  } catch {
    return empty;
  }
}

export async function pushGatewaySyncEvent(
  event: string,
  data: Record<string, unknown>
): Promise<{ synced: boolean; configured: boolean; message: string; deliveryId?: string }> {
  const currentUser = auth.currentUser;
  if (!currentUser) return { synced: false, configured: false, message: 'Not signed in.' };
  try {
    const idToken = await currentUser.getIdToken();
    const res = await fetch('/api/gateway/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ event, data }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      synced?: boolean;
      configured?: boolean;
      message?: string;
      deliveryId?: string;
    };
    return {
      synced: Boolean(res.ok && json.synced),
      configured: Boolean(json.configured),
      message: typeof json.message === 'string' ? json.message : 'Sync completed.',
      deliveryId: typeof json.deliveryId === 'string' ? json.deliveryId : undefined,
    };
  } catch {
    return { synced: false, configured: false, message: 'Network error during sync.' };
  }
}

export interface BookAppointmentInput {
  doctor: DoctorPublic;
  clinic: ClinicInfo | null;
  consultationMode: ConsultationMode;
  onlineCallType?: OnlineCallType;
  patientId: string;
  patientName: string;
  patientEmail: string;
  patientMobile: string;
  whatsappNumber: string;
  messageConsent: boolean;
  patientAge: number;
  patientHeightCm?: number;
  patientWeightKg?: number;
  patientBmi?: number;
  patientGender: 'Female' | 'Male' | 'Other';
  visitType?: 'new' | 'follow_up';
  followUpOfAppointmentId?: string;
  symptomDuration?: string;
  symptoms: string;
  medicalHistory: string;
  driveRecordsUrl?: string;
  clinicalImageDataUrl?: string;
  clinicalImageName?: string;
  date: string;
  slot: string;
  consentGiven: boolean;
  paymentQuote: PaymentQuote;
}

const PENDING_BOOKING_PREFIX = 'avz_pending_booking_';

export function savePendingBookingDraft(input: BookAppointmentInput): void {
  const bookingId = input.paymentQuote?.bookingId?.trim();
  if (!bookingId || typeof window === 'undefined') return;
  const key = `${PENDING_BOOKING_PREFIX}${bookingId}`;
  try {
    window.sessionStorage.setItem(key, JSON.stringify(input));
  } catch {
    // If a clinical photo pushes sessionStorage over quota, keep the rest of the booking intact.
    try {
      const { clinicalImageDataUrl: _img, clinicalImageName: _name, ...withoutImg } = input;
      void _img;
      void _name;
      window.sessionStorage.setItem(key, JSON.stringify(withoutImg));
    } catch {
      // Ignore storage errors
    }
  }
}

export function readPendingBookingDraft(bookingId: string): BookAppointmentInput | null {
  const cleanId = bookingId.trim();
  if (!cleanId || typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(`${PENDING_BOOKING_PREFIX}${cleanId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BookAppointmentInput;
    if (!parsed || !parsed.doctor?.doctorId || !parsed.paymentQuote?.bookingId || !parsed.slot || !parsed.date) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingBookingDraft(bookingId: string): void {
  const cleanId = bookingId.trim();
  if (!cleanId || typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(`${PENDING_BOOKING_PREFIX}${cleanId}`);
  } catch {
    // Ignore storage errors
  }
}

export async function bookAppointmentAtomic(input: BookAppointmentInput): Promise<Appointment> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with Google before clicking "Pay Now".');
  }
  if (!currentUser.emailVerified) {
    await currentUser.reload().catch(() => undefined);
    if (!auth.currentUser?.emailVerified) {
      throw new Error('Please verify your Google account email before booking an appointment.');
    }
  }
  if (currentUser.uid !== input.patientId) {
    throw new Error('Your sign-in session changed. Please refresh the page and try again.');
  }

  const quote = input.paymentQuote;
  const bookingId = String(quote.bookingId || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(bookingId)) {
    throw new Error('Invalid booking ID. Please go back and request a new payment quote.');
  }
  const appointmentId = bookingId;
  const lockId = buildLockId(input.doctor.doctorId, input.date, input.slot);
  const expectedAmtPaise = Math.max(1, Math.round(Number(quote.amountPaise) || 0));
  const amountLockId = (quote.amountLockId || `amt_${expectedAmtPaise}`).trim().slice(0, 64);
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(amountLockId)) {
    throw new Error('Invalid payment lock ID. Please go back and request a new payment quote.');
  }
  const lockRef = doc(db, 'slot_locks', lockId);
  const amountLockRef = doc(db, 'amount_locks', amountLockId);
  const aptRef = doc(db, 'appointments', appointmentId);
  const cleanWhatsapp = input.whatsappNumber.replace(/\D/g, '').slice(-10);
  const cleanPatientEmail = input.patientEmail.trim().toLowerCase().slice(0, 200);
  const cleanSymptoms = input.symptoms.trim().slice(0, 1000);
  const safeGender: 'Female' | 'Male' | 'Other' =
    input.patientGender === 'Female' || input.patientGender === 'Male' || input.patientGender === 'Other'
      ? input.patientGender
      : 'Other';
  const safeMode: ConsultationMode =
    input.consultationMode === 'clinic' ||
    input.consultationMode === 'panchkarma' ||
    input.consultationMode === 'online'
      ? input.consultationMode
      : 'online';

  if (cleanWhatsapp.length !== 10) {
    throw new Error('Please enter a valid 10-digit WhatsApp number.');
  }
  if (!input.messageConsent) {
    throw new Error('Please agree to receive booking updates on email and WhatsApp.');
  }
  if (cleanPatientEmail.length < 3 || !cleanPatientEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  if (cleanSymptoms.length < 2) {
    throw new Error('Please describe your symptoms (at least 2 characters).');
  }

  // Only force-refresh ID token when the cached token does not already show email_verified === true
  let tokenEmailVerified: boolean | null = null;
  try {
    let tokenResult = await currentUser.getIdTokenResult(false);
    tokenEmailVerified =
      typeof tokenResult.claims?.email_verified === 'boolean'
        ? tokenResult.claims.email_verified
        : null;
    if (tokenEmailVerified !== true) {
      await currentUser.getIdToken(true);
      tokenResult = await currentUser.getIdTokenResult(false);
      tokenEmailVerified =
        typeof tokenResult.claims?.email_verified === 'boolean'
          ? tokenResult.claims.email_verified
          : null;
    }
  } catch {
    // Continue; Firestore will validate the cached token
  }
  if (tokenEmailVerified === false) {
    throw new Error(
      'Your Google sign-in token does not show a verified email yet. Please sign out, sign back in with Google, and click "Pay Now" again.'
    );
  }

  const withTimeout = <T,>(promise: Promise<T>, ms: number, msg: string): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error(msg)), ms);
      promise.then(
        (val) => {
          window.clearTimeout(timer);
          resolve(val);
        },
        (err) => {
          window.clearTimeout(timer);
          reject(err);
        }
      );
    });

  const nowMs = Date.now();
  const serverExpMs = Number(quote.expiresAtMs);
  const targetExpMs =
    Number.isFinite(serverExpMs) && serverExpMs > 0
      ? serverExpMs
      : nowMs + Math.max(1, AMOUNT_LOCK_HOURS - 1) * 60 * 60 * 1000;
  const expiresAt = Timestamp.fromMillis(targetExpMs);

  const safeDiscountPaise = Math.max(
    1,
    Math.min(99, Math.round(Number(quote.discountPaise ?? quote.uniquePaise) || 1))
  );
  const safeDiscountAmount = Number((safeDiscountPaise / 100).toFixed(2));
  const safeAmountPaise = Math.max(
    1,
    Math.min(10000099, Math.round(Number(quote.amountPaise) || 0))
  );
  const safeRoundedRupees = Math.max(0, Math.min(100000, Math.floor(safeAmountPaise / 100)));
  const safeUniquePaise = safeDiscountPaise;
  const safeConsultationFee = Math.max(
    0,
    Math.min(50000, Number(quote.consultationFee) || 0)
  );
  const safePlatformFeePct = Math.max(
    0,
    Math.min(50, Number(quote.platformFeePct) || 0)
  );
  const safePlatformFee = Math.max(0, Math.min(25000, Number(quote.platformFee) || 0));
  const safeRoundUpDiff = 0;
  const safeMatchingAmount = safeDiscountAmount;
  const safeTotalPayable = Math.max(
    0,
    Math.min(100000, Number((safeAmountPaise / 100).toFixed(2)))
  );
  const safeAge = Number.isFinite(input.patientAge)
    ? Math.max(0, Math.min(120, Math.round(input.patientAge)))
    : 0;
  const isClinic =
    (safeMode === 'clinic' || safeMode === 'panchkarma') && Boolean(input.clinic);
  const rawDriveUrl = (input.driveRecordsUrl || '')
    .trim()
    .replace(/^https:\/\//i, 'https://');
  const safeDriveUrl =
    rawDriveUrl && rawDriveUrl.startsWith('https://') ? rawDriveUrl.slice(0, 500) : '';
  const rawClinicalImg = (input.clinicalImageDataUrl || '')
    .trim()
    .replace(/^data:image\/(jpeg|jpg|png|webp);base64,/i, (m) => m.toLowerCase());
  const hasValidClinicalImg =
    Boolean(rawClinicalImg) &&
    /^data:image\/(jpeg|jpg|png|webp);base64,/.test(rawClinicalImg) &&
    rawClinicalImg.length <= 350000;
  const safeDoctorSlug = /^[a-z0-9-]{2,80}$/.test(input.doctor.slug || '')
    ? input.doctor.slug
    : slugifyDoctorName(input.doctor.name || 'ayurveda-doctor');

  const buildPayloads = (now: ReturnType<typeof serverTimestamp>) => {
    const lockPayload = {
      doctorId: input.doctor.doctorId,
      date: input.date,
      slot: input.slot.trim().slice(0, 30),
      active: true,
      appointmentId,
      createdAt: now,
    };
    const record: Record<string, unknown> = {
      appointmentId,
      bookingId,
      lockId,
      amountLockId,
      doctorId: input.doctor.doctorId,
      doctorName: (input.doctor.name.trim() || 'Doctor').slice(0, 120),
      doctorSlug: safeDoctorSlug,
      consultationMode: safeMode,
      ...(safeMode === 'online' && input.onlineCallType
        ? { onlineCallType: input.onlineCallType }
        : {}),
      clinicName: isClinic ? input.clinic!.name.trim().slice(0, 160) : '',
      clinicAddress: isClinic ? input.clinic!.address.trim().slice(0, 300) : '',
      clinicPhone: isClinic ? (input.clinic!.phone || '').trim().slice(0, 40) : '',
      patientId: input.patientId,
      patientName: (input.patientName.trim() || 'Patient').slice(0, 120),
      patientEmail: cleanPatientEmail,
      patientMobile: (input.patientMobile || cleanWhatsapp).trim().slice(0, 25),
      whatsappNumber: cleanWhatsapp,
      messageConsent: true,
      patientAge: safeAge,
      patientGender: safeGender,
      visitType: input.visitType === 'follow_up' ? 'follow_up' : 'new',
      ...(input.followUpOfAppointmentId?.trim()
        ? { followUpOfAppointmentId: input.followUpOfAppointmentId.trim().slice(0, 128) }
        : {}),
      symptomDuration: (input.symptomDuration || '').trim().slice(0, 120),
      symptoms: cleanSymptoms,
      medicalHistory: input.medicalHistory.trim().slice(0, 1000),
      ...(safeDriveUrl ? { driveRecordsUrl: safeDriveUrl } : {}),
      ...(hasValidClinicalImg
        ? {
            clinicalImageDataUrl: rawClinicalImg,
            clinicalImageName: (input.clinicalImageName || 'clinical-photo.jpg')
              .trim()
              .slice(0, 160),
            clinicalImageUploadedAt: now,
            clinicalImageExpiresAt: Timestamp.fromMillis(nowMs + 90 * 24 * 60 * 60 * 1000),
          }
        : {}),
      consentGiven: true,
      date: input.date,
      slot: input.slot.trim().slice(0, 30),
      status: 'payment_pending' as AppointmentStatus,
      consultationLink: '',
      paymentStatus: 'pending',
      consultationFee: safeConsultationFee,
      platformFeePct: safePlatformFeePct,
      platformFee: safePlatformFee,
      roundUpDiff: safeRoundUpDiff,
      discountPaise: safeDiscountPaise,
      discountAmount: safeDiscountAmount,
      uniquePaise: safeUniquePaise,
      matchingAmount: safeMatchingAmount,
      totalPayable: safeTotalPayable,
      amountPaise: safeAmountPaise,
      paymentSubmittedAt: now,
      verificationEmailStatus: 'not_sent',
      rejectionEmailStatus: 'not_sent',
      payoutStatus: 'unpaid',
      payoutAmount: safeConsultationFee,
      payoutReference: '',
      payoutDate: '',
      createdAt: now,
      updatedAt: now,
    };
    if (
      input.patientHeightCm !== undefined &&
      Number.isFinite(input.patientHeightCm) &&
      input.patientHeightCm > 0
    ) {
      record.patientHeightCm = Math.max(
        0,
        Math.min(300, Math.round(input.patientHeightCm * 10) / 10)
      );
    }
    if (
      input.patientWeightKg !== undefined &&
      Number.isFinite(input.patientWeightKg) &&
      input.patientWeightKg > 0
    ) {
      record.patientWeightKg = Math.max(
        0,
        Math.min(400, Math.round(input.patientWeightKg * 10) / 10)
      );
    }
    if (
      input.patientBmi !== undefined &&
      Number.isFinite(input.patientBmi) &&
      input.patientBmi > 0
    ) {
      record.patientBmi = Math.max(0, Math.min(150, Math.round(input.patientBmi * 10) / 10));
    }
    return { lockPayload, record };
  };

  const runPostCommitBestEffort = async (createdNew: boolean) => {
    if (createdNew) {
      // Best-effort Firestore unique-amount lock for the built-in payment gateway.
      try {
        const existingAmt = await getDoc(amountLockRef);
        let shouldWrite = true;
        if (existingAmt.exists()) {
          const amtData = existingAmt.data() as AmountLock;
          const exp = amtData.expiresAt as { toMillis?: () => number } | undefined;
          const expMs = exp && typeof exp.toMillis === 'function' ? exp.toMillis() : 0;
          if (amtData.bookingId === bookingId || expMs > Date.now() - 5 * 60 * 1000) {
            shouldWrite = false;
          }
        }
        if (shouldWrite) {
          await setDoc(amountLockRef, {
            roundedRupees: safeRoundedRupees,
            paise: safeAmountPaise % 100,
            amountPaise: safeAmountPaise,
            discountPaise: safeDiscountPaise,
            discountAmount: safeDiscountAmount,
            bookingId,
            expiresAt,
            createdAt: serverTimestamp(),
          });
        }
      } catch {
        // Non-fatal — appointment record already carries the unique payable amount
      }
    }
    try {
      await updateDoc(doc(db, 'users', input.patientId), {
        mobile: cleanWhatsapp,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal — appointment already carries the validated WhatsApp number
    }
  };

  let lastOp: OperationType = OperationType.WRITE;
  let lastPath = `appointments/${appointmentId}`;
  let usedBatchFallback = false;
  let commitStage = 'batch';
  let aptOnlyDenied = false;
  let lockWriteErrCode = '';

  try {
    // Use pre-checks + atomic writeBatch directly (slot_locks strictly denies non-admin updates,
    // so batch.set(lockRef) + batch.set(aptRef) still enforces atomic double-booking protection
    // without runTransaction's internal retry stalls and timeouts on flaky mobile networks).
    lastOp = OperationType.GET;
    lastPath = `appointments+slot_locks/${appointmentId}`;
    const [existingAptSnap, existingLockSnap] = await withTimeout(
      Promise.all([getDoc(aptRef), getDoc(lockRef)]),
      20000,
      'Checking slot availability timed out. Please check your internet connection and tap "I Have Paid" again.'
    );
    if (existingAptSnap.exists()) {
      const aptData = existingAptSnap.data() as Appointment;
      if (aptData.patientId === input.patientId) {
        await runPostCommitBestEffort(false);
        return aptData;
      }
      throw new Error(
        'This booking ID has already been submitted. Please go back and request a new payment amount.'
      );
    }
    if (
      existingLockSnap.exists() &&
      (existingLockSnap.data() as { active?: boolean }).active !== false
    ) {
      throw new Error('This slot has just been booked. Please pick another time.');
    }

    lastOp = OperationType.WRITE;
    lastPath = `slot_locks+appointments/${appointmentId}`;
    const { lockPayload, record } = buildPayloads(serverTimestamp());
    const batch = writeBatch(db);
    batch.set(lockRef, lockPayload);
    batch.set(aptRef, record);
    await withTimeout(
      batch.commit(),
      30000,
      'Submitting your booking timed out. Please check your internet connection and tap "I Have Paid" again.'
    );
    await runPostCommitBestEffort(true);
    return record as unknown as Appointment;
  } catch (err) {
    const rawMsg =
      err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();

    // If the commit timed out on the client, check whether the appointment actually landed on the server
    if (rawMsg.includes('timed out')) {
      try {
        const checkApt = await withTimeout(
          getDoc(aptRef),
          8000,
          'Timeout check expired'
        );
        if (checkApt.exists()) {
          const aptData = checkApt.data() as Appointment;
          if (aptData.patientId === input.patientId) {
            await runPostCommitBestEffort(false);
            return aptData;
          }
        }
      } catch {
        // Proceed to throw timeout message below
      }
      throw err;
    }

    if (
      err instanceof Error &&
      (err.message.includes('just been booked') ||
        err.message.includes('exact paise amount') ||
        err.message.includes('exact payable amount') ||
        err.message.includes('already been submitted'))
    ) {
      throw err;
    }

    // If the atomic batch failed with permission-denied, verify slot_locks wasn't taken in a race
    // and safely probe appointments/{appointmentId} first (never leaves an orphaned slot_locks doc).
    if (
      lastOp === OperationType.WRITE &&
      (rawMsg.includes('permission') || rawMsg.includes('missing or insufficient'))
    ) {
      usedBatchFallback = true;
      commitStage = 'apt_fallback';
      const recheckLock = await getDoc(lockRef)
        .then((s) => s.exists() && (s.data() as { active?: boolean }).active !== false)
        .catch(() => false);
      if (recheckLock) {
        throw new Error('This slot has just been booked. Please pick another time.');
      }

      const { lockPayload, record } = buildPayloads(serverTimestamp());
      try {
        await withTimeout(
          setDoc(aptRef, record),
          25000,
          'Submitting your booking timed out. Please check your internet connection and tap "I Have Paid" again.'
        );
        // Appointment created cleanly; try locking the slot right after (non-fatal if slot_locks rule denies)
        try {
          await setDoc(lockRef, lockPayload);
        } catch (lockErr) {
          lockWriteErrCode =
            lockErr && typeof lockErr === 'object' && 'code' in lockErr
              ? String((lockErr as { code?: unknown }).code || 'error')
              : 'error';
        }
        await runPostCommitBestEffort(true);
        return record as unknown as Appointment;
      } catch (aptErr) {
        const aptErrMsg =
          aptErr instanceof Error ? aptErr.message.toLowerCase() : String(aptErr || '').toLowerCase();
        if (aptErrMsg.includes('timed out')) {
          throw aptErr;
        }
        aptOnlyDenied =
          aptErrMsg.includes('permission') || aptErrMsg.includes('missing or insufficient');
        err = aptErr;
      }
    }

    const finalMsg =
      err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
    if (finalMsg.includes('permission') || finalMsg.includes('missing or insufficient')) {
      try {
        const [userSnap, docSnap] = await Promise.all([
          getDoc(doc(db, 'users', input.patientId)).catch(() => null),
          getDoc(doc(db, 'doctors', input.doctor.doctorId)).catch(() => null),
        ]);
        const userBlocked = userSnap?.exists() ? userSnap.data()?.blocked === true : false;
        const docExists = docSnap?.exists() === true;
        const docStatus = docExists ? String(docSnap?.data()?.approvalStatus || '') : 'missing';
        const docBlocked = docExists ? docSnap?.data()?.blocked === true : false;
        if (userBlocked) {
          throw new Error(
            'Your account is currently restricted from booking appointments. Please contact ayurveez@gmail.com.'
          );
        }
        if (!docExists || docStatus !== 'approved' || docBlocked) {
          throw new Error(
            'This doctor is currently unavailable for online booking. Please choose another verified doctor.'
          );
        }

        const { lockPayload, record } = buildPayloads(serverTimestamp());
        const failedChecks: string[] = [];
        const isId = (v: unknown) =>
          typeof v === 'string' && v.length >= 1 && v.length <= 160 && /^[a-zA-Z0-9_-]+$/.test(v);
        const isSlug = (v: unknown) =>
          typeof v === 'string' && v.length >= 2 && v.length <= 80 && /^[a-z0-9-]+$/.test(v);
        const isDateStr = (v: unknown) =>
          typeof v === 'string' && v.length === 10 && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v);

        if (tokenEmailVerified !== true) failedChecks.push(`claimVerified=${String(tokenEmailVerified)}`);
        if (!isId(lockId)) failedChecks.push(`lockId=${lockId}`);
        if (!isId(lockPayload.doctorId)) failedChecks.push('lockDoctorId');
        if (!isDateStr(lockPayload.date)) failedChecks.push(`lockDate=${lockPayload.date}`);
        if (typeof lockPayload.slot !== 'string' || lockPayload.slot.length < 1 || lockPayload.slot.length > 30) {
          failedChecks.push(`lockSlot=${String(lockPayload.slot)}`);
        }
        if (!isId(appointmentId)) failedChecks.push(`aptId=${appointmentId}`);
        if (!isSlug(record.doctorSlug)) failedChecks.push(`slug=${String(record.doctorSlug)}`);
        if (typeof record.patientEmail !== 'string' || record.patientEmail.length < 3) failedChecks.push('email');
        if (typeof record.whatsappNumber !== 'string' || !/^[0-9]{10}$/.test(record.whatsappNumber)) {
          failedChecks.push('wa');
        }
        if (typeof record.symptoms !== 'string' || record.symptoms.length < 2 || record.symptoms.length > 1000) {
          failedChecks.push('symptoms');
        }
        if (typeof record.patientName !== 'string' || record.patientName.length < 1 || record.patientName.length > 120) {
          failedChecks.push('patientName');
        }
        if (typeof record.doctorName !== 'string' || record.doctorName.length < 1 || record.doctorName.length > 120) {
          failedChecks.push('doctorName');
        }
        if (record.patientId !== currentUser.uid) failedChecks.push('patientIdMismatch');
        if (typeof record.discountAmount !== 'number' || record.discountAmount < 0 || record.discountAmount > 1) {
          failedChecks.push(`discAmt=${String(record.discountAmount)}`);
        }
        if (typeof record.matchingAmount !== 'number' || record.matchingAmount < 0 || record.matchingAmount > 2) {
          failedChecks.push(`matchAmt=${String(record.matchingAmount)}`);
        }
        if (typeof record.platformFee !== 'number' || record.platformFee < 0 || record.platformFee > 25000) {
          failedChecks.push(`pFee=${String(record.platformFee)}`);
        }
        if (typeof record.consultationFee !== 'number' || record.consultationFee < 0 || record.consultationFee > 50000) {
          failedChecks.push(`fee=${String(record.consultationFee)}`);
        }
        if (typeof record.totalPayable !== 'number' || record.totalPayable < 0 || record.totalPayable > 100000) {
          failedChecks.push(`total=${String(record.totalPayable)}`);
        }
        if (typeof record.platformFeePct !== 'number' || record.platformFeePct < 0 || record.platformFeePct > 50) {
          failedChecks.push(`pFeePct=${String(record.platformFeePct)}`);
        }
        if (typeof record.roundUpDiff !== 'number' || record.roundUpDiff < 0 || record.roundUpDiff > 1) {
          failedChecks.push(`roundUp=${String(record.roundUpDiff)}`);
        }
        if (typeof record.discountPaise !== 'number' || record.discountPaise < 0 || record.discountPaise > 99) {
          failedChecks.push(`dPaise=${String(record.discountPaise)}`);
        }
        if (typeof record.uniquePaise !== 'number' || record.uniquePaise < 0 || record.uniquePaise > 99) {
          failedChecks.push(`uPaise=${String(record.uniquePaise)}`);
        }
        if (typeof record.amountPaise !== 'number' || record.amountPaise < 0 || record.amountPaise > 10000099) {
          failedChecks.push(`amtPaise=${String(record.amountPaise)}`);
        }
        if (typeof record.payoutAmount !== 'number' || record.payoutAmount < 0 || record.payoutAmount > 50000) {
          failedChecks.push(`payoutAmt=${String(record.payoutAmount)}`);
        }
        if (typeof record.patientAge !== 'number' || record.patientAge < 0 || record.patientAge > 120) {
          failedChecks.push(`age=${String(record.patientAge)}`);
        }
        if (record.patientGender !== 'Female' && record.patientGender !== 'Male' && record.patientGender !== 'Other') {
          failedChecks.push(`gender=${String(record.patientGender)}`);
        }
        if (!isId(record.bookingId)) failedChecks.push(`bookingId=${String(record.bookingId)}`);
        if (!isId(record.doctorId)) failedChecks.push(`docId=${String(record.doctorId)}`);
        if (typeof record.amountLockId !== 'string' || record.amountLockId.length > 64) {
          failedChecks.push(`amtLockId=${String(record.amountLockId)}`);
        }
        if (typeof record.patientMobile !== 'string' || record.patientMobile.length > 25) {
          failedChecks.push(`mobLen=${String((record.patientMobile as string)?.length)}`);
        }
        if (typeof record.symptomDuration !== 'string' || record.symptomDuration.length > 120) {
          failedChecks.push(`durLen=${String((record.symptomDuration as string)?.length)}`);
        }
        const imgVal = typeof record.clinicalImageDataUrl === 'string' ? record.clinicalImageDataUrl : '';
        if (imgVal && (imgVal.length > 350000 || !/^data:image\/(jpeg|jpg|png|webp);base64,/.test(imgVal))) {
          failedChecks.push(`imgBad=${imgVal.length}:${imgVal.slice(0, 32)}`);
        }
        const driveVal = typeof record.driveRecordsUrl === 'string' ? record.driveRecordsUrl : '';
        if (driveVal && (driveVal.length > 500 || !driveVal.startsWith('https://'))) {
          failedChecks.push(`driveBad=${driveVal.length}:${driveVal.slice(0, 24)}`);
        }
        const allowedKeys = new Set([
          'appointmentId','bookingId','lockId','amountLockId','doctorId','doctorName','doctorSlug',
          'clinicName','clinicAddress','clinicPhone','consultationMode','onlineCallType',
          'patientId','patientName','patientEmail','patientMobile','whatsappNumber','messageConsent',
          'patientAge','patientHeightCm','patientWeightKg','patientBmi','patientGender',
          'visitType','symptomDuration','symptoms','medicalHistory','driveRecordsUrl',
          'clinicalImageDataUrl','clinicalImageName','clinicalImageUploadedAt','clinicalImageExpiresAt',
          'prescribedInvestigations','investigationReportUrls','investigationReportsUploadedAt',
          'isFreeFollowUp','followUpOfAppointmentId','rescheduledFrom','consentGiven','date','slot',
          'status','consultationLink','paymentStatus','consultationFee','platformFeePct','platformFee',
          'roundUpDiff','discountPaise','discountAmount','uniquePaise','matchingAmount','totalPayable',
          'amountPaise','paymentSubmittedAt','paymentVerifiedAt','paymentRejectedAt','paymentRejectionReason',
          'verificationEmailStatus','verificationEmailError','rejectionEmailStatus','rejectionEmailError',
          'payoutStatus','payoutAmount','payoutReference','payoutDate','createdAt','updatedAt',
        ]);
        const extraKeys = Object.keys(record).filter((k) => !allowedKeys.has(k));
        if (extraKeys.length) failedChecks.push(`extraKeys=${extraKeys.join('+')}`);
        const lockExistsNow = await getDoc(lockRef)
          .then((s) => s.exists())
          .catch(() => null);

        const errCode =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code || 'unknown')
            : 'unknown';
        const diag = [
          `stage=${commitStage}`,
          `code=${errCode}`,
          `aptDenied=${String(aptOnlyDenied)}`,
          ...(lockWriteErrCode ? [`lockErr=${lockWriteErrCode}`] : []),
          `lockExists=${String(lockExistsNow)}`,
          `claimVerified=${String(tokenEmailVerified)}`,
          `batchFallback=${String(usedBatchFallback)}`,
          `lockId=${lockId}`,
          `docId=${input.doctor.doctorId}`,
          `slug=${safeDoctorSlug}`,
          `date=${input.date}`,
          `slot=${input.slot.trim()}`,
          `dNameLen=${String((record.doctorName as string)?.length)}`,
          `pFeePct=${String(record.platformFeePct)}`,
          `amtLockLen=${String((record.amountLockId as string)?.length)}`,
          `uBlocked=${String(userSnap?.exists() ? userSnap.data()?.blocked : 'no_doc')}`,
          `dBlockedRaw=${String(docExists ? docSnap?.data()?.blocked : 'no_doc')}`,
          `mode=${safeMode}`,
          `call=${String(record.onlineCallType || 'none')}`,
          `visit=${String(record.visitType)}`,
          `age=${String(safeAge)}`,
          `gender=${safeGender}`,
          `hasImg=${String(Boolean(imgVal))}${imgVal ? `:${imgVal.length}` : ''}`,
          `hasDrive=${String(Boolean(driveVal))}`,
          `keys=${String(Object.keys(record).length)}`,
          `fee=${String(safeConsultationFee)}`,
          `pFee=${String(safePlatformFee)}`,
          `disc=${String(safeDiscountPaise)}`,
          `amt=${String(safeAmountPaise)}`,
          `lens=${String((record.patientName as string).length)}/${String((record.patientEmail as string).length)}/${String((record.symptoms as string).length)}/${String((record.medicalHistory as string).length)}`,
          `userDoc=${String(Boolean(userSnap?.exists()))}`,
          `docStatus=${docStatus}`,
          `docBlocked=${String(docBlocked)}`,
          `checks=${failedChecks.length ? failedChecks.join('|') : 'all_ok'}`,
        ].join(', ');
        lastPath = `${lastPath} [${diag}]`;
      } catch (diagErr) {
        if (
          diagErr instanceof Error &&
          (diagErr.message.includes('restricted from booking') ||
            diagErr.message.includes('unavailable for online booking'))
        ) {
          throw diagErr;
        }
      }
    }
    handleFirestoreError(err, lastOp, lastPath);
  }
}

// -----------------------------------------------------------------------------
// Admin Payments Console: List, Verify, Reject, Resend Email & Doctor Payouts
// -----------------------------------------------------------------------------
export async function listAllAppointmentsForAdmin(): Promise<Appointment[]> {
  if (!auth.currentUser) {
    throw new Error('Admin sign-in required.');
  }
  const path = 'appointments';
  try {
    const q = query(collection(db, path), limit(250));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Appointment)
      .sort((a, b) => {
        const getMs = (x: Appointment) => {
          const raw = (x.paymentSubmittedAt || x.createdAt) as
            | { toMillis?: () => number; seconds?: number }
            | undefined;
          if (raw && typeof raw.toMillis === 'function') return raw.toMillis();
          if (raw && typeof raw.seconds === 'number') return raw.seconds * 1000;
          return 0;
        };
        return getMs(b) - getMs(a);
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

async function sendAdminPaymentEmail(
  type: 'verified' | 'rejected',
  apt: Appointment,
  meetingLink = '',
  rejectionReason = ''
): Promise<{ sent: boolean; configured: boolean; message: string }> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return { sent: false, configured: true, message: 'Admin session expired. Please sign in again.' };
  }
  try {
    const tokenResult = await currentUser.getIdTokenResult();
    let idToken =
      tokenResult.claims?.email_verified === true
        ? tokenResult.token
        : await currentUser.getIdToken(true);

    const payloadJson = JSON.stringify({
      type,
      patientEmail: apt.patientEmail || '',
      patientName: apt.patientName,
      bookingId: apt.bookingId || apt.appointmentId,
      doctorName: apt.doctorName,
      date: apt.date,
      slot: apt.slot,
      consultationMode: apt.consultationMode || 'online',
      clinicName: apt.clinicName || '',
      clinicAddress: apt.clinicAddress || '',
      meetingLink,
      totalPayable: apt.totalPayable,
      rejectionReason,
    });

    let res = await fetch('/api/admin/send-payment-email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
        'X-Firebase-Id-Token': idToken,
      },
      body: payloadJson,
    });
    if (res.status === 401) {
      idToken = await currentUser.getIdToken(true);
      res = await fetch('/api/admin/send-payment-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
          'X-Firebase-Id-Token': idToken,
        },
        body: payloadJson,
      });
    }
    const data = (await res.json().catch(() => ({}))) as {
      sent?: boolean;
      configured?: boolean;
      message?: string;
    };
    return {
      sent: Boolean(res.ok && data.sent),
      configured: data.configured !== false,
      message: data.message || (res.ok ? 'Email processed.' : 'Email failed to send.'),
    };
  } catch {
    return {
      sent: false,
      configured: true,
      message: 'Network error while sending email.',
    };
  }
}

export async function adminVerifyAppointmentPayment(
  apt: Appointment,
  meetingLink: string
): Promise<{
  updated: Appointment;
  emailResult: { sent: boolean; configured: boolean; message: string };
}> {
  const path = `appointments/${apt.appointmentId}`;
  const cleanLink = meetingLink.trim().slice(0, 400);
  const payoutAmount = Number(apt.consultationFee ?? 0);
  try {
    await updateDoc(doc(db, 'appointments', apt.appointmentId), {
      status: 'confirmed',
      paymentStatus: 'verified',
      consultationLink: cleanLink,
      paymentVerifiedAt: serverTimestamp(),
      payoutAmount,
      payoutStatus: apt.payoutStatus || 'unpaid',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  const nextApt: Appointment = {
    ...apt,
    status: 'confirmed',
    paymentStatus: 'verified',
    consultationLink: cleanLink,
    payoutAmount,
    payoutStatus: apt.payoutStatus || 'unpaid',
  };
  const emailResult = await sendAdminPaymentEmail('verified', nextApt, cleanLink);
  await updateDoc(doc(db, 'appointments', apt.appointmentId), {
    verificationEmailStatus: emailResult.sent ? 'sent' : 'failed',
    verificationEmailError: emailResult.sent ? '' : emailResult.message.slice(0, 400),
    updatedAt: serverTimestamp(),
  }).catch(() => undefined);

  return {
    updated: {
      ...nextApt,
      verificationEmailStatus: emailResult.sent ? 'sent' : 'failed',
      verificationEmailError: emailResult.sent ? '' : emailResult.message,
    },
    emailResult,
  };
}

export async function adminRejectAppointmentPayment(
  apt: Appointment,
  reason = ''
): Promise<{
  updated: Appointment;
  emailResult: { sent: boolean; configured: boolean; message: string };
}> {
  const path = `appointments/${apt.appointmentId}`;
  const cleanReason = reason.trim().slice(0, 400);
  try {
    await updateDoc(doc(db, 'appointments', apt.appointmentId), {
      status: 'cancelled',
      paymentStatus: 'rejected',
      paymentRejectedAt: serverTimestamp(),
      paymentRejectionReason: cleanReason,
      updatedAt: serverTimestamp(),
    });
    if (apt.amountLockId) {
      await deleteDoc(doc(db, 'amount_locks', apt.amountLockId)).catch(() => undefined);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  const nextApt: Appointment = {
    ...apt,
    status: 'cancelled',
    paymentStatus: 'rejected',
    paymentRejectionReason: cleanReason,
  };
  const emailResult = await sendAdminPaymentEmail('rejected', nextApt, '', cleanReason);
  await updateDoc(doc(db, 'appointments', apt.appointmentId), {
    rejectionEmailStatus: emailResult.sent ? 'sent' : 'failed',
    rejectionEmailError: emailResult.sent ? '' : emailResult.message.slice(0, 400),
    updatedAt: serverTimestamp(),
  }).catch(() => undefined);

  return {
    updated: {
      ...nextApt,
      rejectionEmailStatus: emailResult.sent ? 'sent' : 'failed',
      rejectionEmailError: emailResult.sent ? '' : emailResult.message,
    },
    emailResult,
  };
}

export async function adminResendPaymentEmail(
  apt: Appointment,
  type: 'verified' | 'rejected'
): Promise<{ sent: boolean; configured: boolean; message: string }> {
  const emailResult = await sendAdminPaymentEmail(
    type,
    apt,
    apt.consultationLink || '',
    apt.paymentRejectionReason || ''
  );
  await updateDoc(doc(db, 'appointments', apt.appointmentId), {
    ...(type === 'verified'
      ? {
          verificationEmailStatus: emailResult.sent ? 'sent' : 'failed',
          verificationEmailError: emailResult.sent ? '' : emailResult.message.slice(0, 400),
        }
      : {
          rejectionEmailStatus: emailResult.sent ? 'sent' : 'failed',
          rejectionEmailError: emailResult.sent ? '' : emailResult.message.slice(0, 400),
        }),
    updatedAt: serverTimestamp(),
  }).catch(() => undefined);
  return emailResult;
}

export async function adminUpdateDoctorPayout(
  appointmentId: string,
  updates: {
    payoutStatus: PayoutStatus;
    payoutAmount?: number;
    payoutReference: string;
    payoutDate: string;
  }
): Promise<void> {
  const path = `appointments/${appointmentId}`;
  const cleanStatus: PayoutStatus = updates.payoutStatus === 'paid' ? 'paid' : 'unpaid';
  const rawAmt = updates.payoutAmount;
  const cleanAmt =
    rawAmt !== undefined && Number.isFinite(Number(rawAmt))
      ? Math.max(0, Math.min(50000, Number(rawAmt)))
      : undefined;
  try {
    await updateDoc(doc(db, 'appointments', appointmentId), {
      payoutStatus: cleanStatus,
      ...(cleanAmt !== undefined ? { payoutAmount: cleanAmt } : {}),
      payoutReference: String(updates.payoutReference || '').trim().slice(0, 120),
      payoutDate: String(updates.payoutDate || '').trim().slice(0, 20),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listPatientAppointments(patientId: string): Promise<Appointment[]> {
  const path = 'appointments';
  try {
    const q = query(
      collection(db, path),
      where('patientId', '==', patientId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Appointment)
      .sort((a, b) => `${b.date} ${b.slot}`.localeCompare(`${a.date} ${a.slot}`));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listDoctorAppointments(doctorId: string): Promise<Appointment[]> {
  const path = 'appointments';
  try {
    const q = query(
      collection(db, path),
      where('doctorId', '==', doctorId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Appointment)
      .sort((a, b) => `${a.date} ${a.slot}`.localeCompare(`${b.date} ${b.slot}`));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function updateAppointmentByDoctor(
  appointmentId: string,
  updates: { status?: AppointmentStatus; consultationLink?: string }
): Promise<void> {
  const path = `appointments/${appointmentId}`;
  try {
    const data: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.status !== undefined) data.status = updates.status;
    if (updates.consultationLink !== undefined) {
      data.consultationLink = updates.consultationLink.trim().slice(0, 400);
    }
    await updateDoc(doc(db, 'appointments', appointmentId), data);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cancelAppointmentByPatient(appointmentId: string): Promise<void> {
  const path = `appointments/${appointmentId}`;
  try {
    await updateDoc(doc(db, 'appointments', appointmentId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

const LOCAL_DEMO_APT_PREFIX = 'avz_local_demo_apts_';

export function isLocalDemoAppointment(appointmentId: string): boolean {
  return appointmentId.startsWith('demo_local_');
}

export function listLocalDemoAppointments(doctorId: string): Appointment[] {
  if (typeof window === 'undefined' || !doctorId) return [];
  try {
    const raw = window.localStorage.getItem(`${LOCAL_DEMO_APT_PREFIX}${doctorId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Appointment[]) : [];
  } catch {
    return [];
  }
}

function saveLocalDemoAppointments(doctorId: string, list: Appointment[]): void {
  if (typeof window === 'undefined' || !doctorId) return;
  try {
    window.localStorage.setItem(`${LOCAL_DEMO_APT_PREFIX}${doctorId}`, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

export function updateLocalDemoAppointment(
  doctorId: string,
  appointmentId: string,
  patch: Partial<Appointment>
): void {
  const next = listLocalDemoAppointments(doctorId).map((a) =>
    a.appointmentId === appointmentId ? { ...a, ...patch, updatedAt: new Date().toISOString() } : a
  );
  saveLocalDemoAppointments(doctorId, next);
}

export function deleteLocalDemoAppointment(doctorId: string, appointmentId: string): void {
  const next = listLocalDemoAppointments(doctorId).filter((a) => a.appointmentId !== appointmentId);
  saveLocalDemoAppointments(doctorId, next);
  try {
    window.localStorage.removeItem(`avz_local_demo_rx_${appointmentId}`);
  } catch {
    // ignore storage errors
  }
}

export async function createDemoAppointmentForDoctor(
  doctor: DoctorPublic,
  doctorEmail: string
): Promise<Appointment> {
  const randomPreset =
    CLINICAL_DISEASE_PRESETS[Math.floor(Math.random() * CLINICAL_DISEASE_PRESETS.length)];

  const demoNames = [
    'Aarav Sharma',
    'Ananya Verma',
    'Rohan Kulkarni',
    'Priya Nair',
    'Vikram Joshi',
    'Sneha Deshmukh',
    'Karan Malhotra',
    'Meera Iyer',
    'Arjun Reddy',
    'Neha Gupta',
  ];
  const chosenName = demoNames[Math.floor(Math.random() * demoNames.length)];
  const isFemale = ['Ananya Verma', 'Priya Nair', 'Sneha Deshmukh', 'Meera Iyer', 'Neha Gupta'].includes(chosenName);
  const age = 22 + Math.floor(Math.random() * 44);
  const heightCm = isFemale ? 156 + Math.floor(Math.random() * 14) : 166 + Math.floor(Math.random() * 16);
  const weightKg = isFemale ? 50 + Math.floor(Math.random() * 24) : 60 + Math.floor(Math.random() * 28);
  const bmi = Math.round((weightKg / ((heightCm / 100) * (heightCm / 100))) * 10) / 10;

  const currentUid = auth.currentUser?.uid;
  if (!currentUid) {
    throw new Error('Please sign in as an approved doctor before adding a demo patient.');
  }
  const safeSlug =
    String(doctor.slug || doctor.name || 'ayurveez-doctor')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'ayurveez-doctor';
  const safeDocName = String(doctor.name || 'Ayurvedic Doctor').trim().slice(0, 120) || 'Ayurvedic Doctor';
  const safeSlot = String(doctor.timeSlots?.[0] || '10:00 AM').trim().slice(0, 30) || '10:00 AM';
  const safeEmail = String(doctorEmail || auth.currentUser?.email || 'demo@ayurveez.local')
    .trim()
    .slice(0, 200);

  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const appointmentId = `demo_${suffix}`;
  const bookingId = `DEMO-${Date.now().toString().slice(-6)}`;
  const lockId = `demo_lock_${suffix}`;
  const today = getTodayIso();
  const clinic = doctor.clinics?.[0];
  const path = `appointments/${appointmentId}`;

  const rawSymptoms = `${randomPreset.name || 'General'}: ${randomPreset.symptoms || 'Routine Ayurvedic consultation'}`
    .trim()
    .slice(0, 990);
  const symptomText = rawSymptoms.length >= 2 ? rawSymptoms : 'General Ayurvedic consultation';
  const durationText = String(randomPreset.typicalDuration || '2 weeks').trim().slice(0, 120);
  const historyText = `Preset demo case (${randomPreset.category || 'General'}) — ${randomPreset.ayurvedicName || ''} / ${randomPreset.modernName || ''}. No known drug allergies.`
    .trim()
    .slice(0, 990);

  const payload = {
    appointmentId,
    bookingId,
    lockId,
    doctorId: currentUid,
    doctorName: safeDocName,
    doctorSlug: safeSlug.length >= 2 ? safeSlug : 'ayurveez-doctor',
    clinicName: String(clinic?.name || 'Demo Clinic').slice(0, 160),
    clinicAddress: String(clinic?.address || '').slice(0, 300),
    clinicPhone: String(clinic?.phone || '').slice(0, 40),
    consultationMode: 'online' as ConsultationMode,
    onlineCallType: 'video' as OnlineCallType,
    patientId: currentUid,
    patientName: `${chosenName} (Demo)`.slice(0, 120),
    patientEmail: safeEmail.length >= 3 ? safeEmail : 'demo@ayurveez.local',
    patientMobile: '9876543210',
    whatsappNumber: '9876543210',
    messageConsent: true,
    patientAge: age,
    patientHeightCm: heightCm,
    patientWeightKg: weightKg,
    patientBmi: bmi,
    patientGender: (isFemale ? 'Female' : 'Male') as 'Female' | 'Male',
    visitType: 'new' as const,
    symptomDuration: durationText,
    symptoms: symptomText,
    medicalHistory: historyText,
    consentGiven: true,
    date: today,
    slot: safeSlot,
    status: 'confirmed' as AppointmentStatus,
    consultationLink: '',
    paymentStatus: 'verified' as const,
    consultationFee: 0,
    platformFeePct: 0,
    platformFee: 0,
    roundUpDiff: 0,
    totalPayable: 0,
    amountPaise: 0,
    payoutStatus: 'unpaid' as PayoutStatus,
    payoutAmount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'appointments', appointmentId), payload);
    return {
      ...payload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as Appointment;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'permission-denied') {
      // Live Firestore rules do not yet include the demo_ appointment exception;
      // keep the sandbox test case usable locally without blocking consultation testing.
      const nowIso = new Date().toISOString();
      const localApt: Appointment = {
        ...payload,
        appointmentId: `demo_local_${suffix}`,
        lockId: `demo_local_lock_${suffix}`,
        createdAt: nowIso,
        updatedAt: nowIso,
      } as Appointment;
      const existing = listLocalDemoAppointments(currentUid);
      saveLocalDemoAppointments(currentUid, [localApt, ...existing].slice(0, 20));
      return localApt;
    }
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteDemoAppointmentForDoctor(appointmentId: string): Promise<void> {
  if (!appointmentId.startsWith('demo_')) {
    throw new Error('Only demo appointments can be removed here.');
  }
  if (isLocalDemoAppointment(appointmentId)) {
    const currentUid = auth.currentUser?.uid || '';
    deleteLocalDemoAppointment(currentUid, appointmentId);
    return;
  }
  const path = `appointments/${appointmentId}`;
  try {
    await deleteDoc(doc(db, 'appointments', appointmentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// Prescriptions & Consultation Drafts
// -----------------------------------------------------------------------------
export async function listDoctorPrescriptions(doctorId: string): Promise<Prescription[]> {
  const path = 'prescriptions';
  try {
    const q = query(
      collection(db, path),
      where('doctorId', '==', doctorId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Prescription)
      .sort((a, b) => b.date.localeCompare(a.date));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getPrescriptionByIdForViewer(
  prescriptionId: string
): Promise<{ prescription: Prescription | null; denied: boolean }> {
  const cleanId = prescriptionId.trim();
  if (!/^[a-zA-Z0-9_-]{3,160}$/.test(cleanId)) {
    return { prescription: null, denied: false };
  }
  try {
    const snap = await getDoc(doc(db, 'prescriptions', cleanId));
    return {
      prescription: snap.exists() ? (snap.data() as Prescription) : null,
      denied: false,
    };
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'permission-denied') {
      return { prescription: null, denied: true };
    }
    throw err;
  }
}

export async function listPatientApprovedPrescriptions(patientId: string): Promise<Prescription[]> {
  const path = 'prescriptions';
  try {
    const q = query(
      collection(db, path),
      where('patientId', '==', patientId),
      where('status', '==', 'approved'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Prescription)
      .sort((a, b) => b.date.localeCompare(a.date));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function savePrescriptionRecord(payload: {
  existingId?: string;
  appointment: Appointment;
  doctor: DoctorPublic;
  notes: string;
  chiefComplaint?: string;
  diagnosis: string;
  medicines: MedicineItem[];
  prescribedInvestigations?: string[];
  dietAdvice: string;
  lifestyleAdvice: string;
  aiDraftUsed: boolean;
  prakriti?: string;
  agni?: string;
  kostha?: string;
  selectedAcharya?: string;
  medicosData?: string;
  followUpDays?: number;
  followUpDuration?: string;
  status: 'draft' | 'approved';
}): Promise<Prescription> {
  const prescriptionId = payload.existingId || makeId('rx');
  const rxRef = doc(db, 'prescriptions', prescriptionId);
  const path = `prescriptions/${prescriptionId}`;

  const cleanMeds = payload.medicines
    .filter((m) => m.name.trim())
    .slice(0, 20)
    .map((m) => ({
      name: m.name.trim().slice(0, 120),
      dose: m.dose.trim().slice(0, 80),
      timing: m.timing.trim().slice(0, 80),
      duration: m.duration.trim().slice(0, 80),
    }));

  const cleanInvestigations = (payload.prescribedInvestigations || [])
    .map((x) => String(x || '').trim().slice(0, 160))
    .filter(Boolean)
    .slice(0, 20);
  const cleanComplaint = (payload.chiefComplaint || payload.appointment.symptoms || '')
    .trim()
    .slice(0, 1000);

  const safeMedicosFields: Record<string, string> = {};
  if (typeof payload.prakriti === 'string' && payload.prakriti.trim()) {
    safeMedicosFields.prakriti = payload.prakriti.trim().slice(0, 120);
  }
  if (typeof payload.agni === 'string' && payload.agni.trim()) {
    safeMedicosFields.agni = payload.agni.trim().slice(0, 80);
  }
  if (typeof payload.kostha === 'string' && payload.kostha.trim()) {
    safeMedicosFields.kostha = payload.kostha.trim().slice(0, 80);
  }
  if (typeof payload.selectedAcharya === 'string' && payload.selectedAcharya.trim()) {
    safeMedicosFields.selectedAcharya = payload.selectedAcharya.trim().slice(0, 60);
  }
  if (typeof payload.medicosData === 'string' && payload.medicosData.length > 0 && payload.medicosData.length <= 120000) {
    safeMedicosFields.medicosData = payload.medicosData;
  }

  const followUpFields: Record<string, number | string> = {};
  if (typeof payload.followUpDays === 'number' && Number.isFinite(payload.followUpDays) && payload.followUpDays >= 0) {
    followUpFields.followUpDays = Math.min(365, Math.round(payload.followUpDays));
  }
  if (typeof payload.followUpDuration === 'string' && payload.followUpDuration.trim()) {
    followUpFields.followUpDuration = payload.followUpDuration.trim().slice(0, 60);
  }

  const extraClinicalFields: Record<string, unknown> = {};
  if (cleanComplaint) extraClinicalFields.chiefComplaint = cleanComplaint;
  if (cleanInvestigations.length > 0) extraClinicalFields.prescribedInvestigations = cleanInvestigations;

  const safeDoctorName = String(payload.doctor.name || '').trim().slice(0, 120) || 'Doctor';
  const safeDoctorDegree = String(payload.doctor.degree || '').trim().slice(0, 120) || 'BAMS';
  const safeDoctorRegNumber =
    String(payload.doctor.registrationNumber || '').trim().slice(0, 80) || 'N/A';
  const safeDoctorStateCouncil = String(payload.doctor.stateCouncil || '').trim().slice(0, 120);
  const safePatientName =
    String(payload.appointment.patientName || '').trim().slice(0, 120) || 'Patient';
  const parsedAge = Number(payload.appointment.patientAge);
  const safePatientAge = Number.isFinite(parsedAge)
    ? Math.max(0, Math.min(120, parsedAge))
    : 0;
  const safePatientGender: 'Female' | 'Male' | 'Other' =
    payload.appointment.patientGender === 'Female' ||
    payload.appointment.patientGender === 'Male' ||
    payload.appointment.patientGender === 'Other'
      ? payload.appointment.patientGender
      : 'Other';
  const rawDate = String(payload.appointment.date || '').trim();
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
    ? rawDate
    : new Date().toISOString().slice(0, 10);
  const safeDiagnosis = String(payload.diagnosis || '').trim().slice(0, 400) || 'Clinical Evaluation';
  const safeClinicName = String(
    payload.appointment.clinicName || payload.doctor.clinics[0]?.name || ''
  ).slice(0, 160);
  const safeClinicAddress = String(
    payload.appointment.clinicAddress || payload.doctor.clinics[0]?.address || ''
  ).slice(0, 300);
  const safeClinicPhone = String(
    payload.appointment.clinicPhone || payload.doctor.clinics[0]?.phone || ''
  )
    .trim()
    .slice(0, 40);

  try {
    if (payload.existingId) {
      await updateDoc(rxRef, {
        notes: String(payload.notes || '').trim().slice(0, 2500),
        diagnosis: safeDiagnosis,
        medicines: cleanMeds,
        dietAdvice: String(payload.dietAdvice || '').trim().slice(0, 1500),
        lifestyleAdvice: String(payload.lifestyleAdvice || '').trim().slice(0, 1500),
        aiDraftUsed: Boolean(payload.aiDraftUsed),
        ...extraClinicalFields,
        ...safeMedicosFields,
        ...followUpFields,
        status: payload.status,
        clinicName: safeClinicName,
        clinicAddress: safeClinicAddress,
        clinicPhone: safeClinicPhone,
        updatedAt: serverTimestamp(),
      });
      const updatedSnap = await getDoc(rxRef);
      return updatedSnap.data() as Prescription;
    }

    const record = {
      prescriptionId,
      appointmentId: payload.appointment.appointmentId,
      doctorId: payload.doctor.doctorId,
      doctorName: safeDoctorName,
      doctorDegree: safeDoctorDegree,
      doctorRegNumber: safeDoctorRegNumber,
      doctorStateCouncil: safeDoctorStateCouncil,
      clinicName: safeClinicName,
      clinicAddress: safeClinicAddress,
      clinicPhone: safeClinicPhone,
      patientId: payload.appointment.patientId,
      patientName: safePatientName,
      patientAge: safePatientAge,
      patientGender: safePatientGender,
      date: safeDate,
      notes: String(payload.notes || '').trim().slice(0, 2500),
      diagnosis: safeDiagnosis,
      medicines: cleanMeds,
      dietAdvice: String(payload.dietAdvice || '').trim().slice(0, 1500),
      lifestyleAdvice: String(payload.lifestyleAdvice || '').trim().slice(0, 1500),
      aiDraftUsed: Boolean(payload.aiDraftUsed),
      ...extraClinicalFields,
      ...safeMedicosFields,
      ...followUpFields,
      status: payload.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(rxRef, record);
    return record as Prescription;
  } catch (err) {
    const errCode = (err as { code?: string })?.code || 'unknown';
    let ruleDiag: Record<string, unknown> = { errCode };
    if (errCode === 'permission-denied') {
      try {
        const [exRxSnap, docSnap, userSnap, aptSnap] = await Promise.all([
          getDoc(rxRef).catch(() => null),
          auth.currentUser?.uid
            ? getDoc(doc(db, 'doctors', auth.currentUser.uid)).catch(() => null)
            : Promise.resolve(null),
          auth.currentUser?.uid
            ? getDoc(doc(db, 'users', auth.currentUser.uid)).catch(() => null)
            : Promise.resolve(null),
          getDoc(doc(db, 'appointments', payload.appointment.appointmentId)).catch(() => null),
        ]);
        const exData = exRxSnap?.exists() ? exRxSnap.data() : null;
        const allowedAllKeys = new Set([
          'prescriptionId', 'appointmentId', 'doctorId', 'doctorName', 'doctorDegree', 'doctorRegNumber', 'doctorStateCouncil',
          'clinicName', 'clinicAddress', 'clinicPhone', 'patientId', 'patientName', 'patientAge', 'patientGender', 'date',
          'notes', 'chiefComplaint', 'diagnosis', 'medicines', 'prescribedInvestigations', 'dietAdvice', 'lifestyleAdvice',
          'aiDraftUsed', 'prakriti', 'agni', 'kostha', 'selectedAcharya', 'medicosData', 'followUpDays', 'followUpDuration',
          'status', 'createdAt', 'updatedAt',
        ]);
        const updatePayloadKeys = [
          'notes', 'diagnosis', 'medicines', 'dietAdvice', 'lifestyleAdvice', 'aiDraftUsed',
          ...Object.keys(extraClinicalFields),
          ...Object.keys(safeMedicosFields),
          ...Object.keys(followUpFields),
          'status', 'clinicName', 'clinicAddress', 'clinicPhone', 'updatedAt',
        ];
        const docData = docSnap?.exists() ? docSnap.data() : null;
        const userData = userSnap?.exists() ? userSnap.data() : null;
        const aptData = aptSnap?.exists() ? aptSnap.data() : null;
        ruleDiag = {
          errCode,
          rxExists: Boolean(exData),
          existingStatus: exData?.status,
          existingDoctorId: exData?.doctorId,
          existingCreatedAtType: exData?.createdAt ? typeof exData.createdAt : 'missing',
          existingExtraKeys: exData ? Object.keys(exData).filter((k) => !allowedAllKeys.has(k)) : [],
          existingMissingReq: exData
            ? ['prescriptionId', 'appointmentId', 'doctorId', 'doctorName', 'doctorDegree', 'doctorRegNumber', 'patientId', 'patientName', 'patientAge', 'patientGender', 'date', 'diagnosis', 'medicines', 'status', 'createdAt', 'updatedAt'].filter((k) => !(k in exData))
            : [],
          updateKeys: updatePayloadKeys,
          docExists: Boolean(docData),
          docApproval: docData?.approvalStatus,
          docBlocked: docData?.blocked,
          userExists: Boolean(userData),
          userBlocked: userData?.blocked,
          aptExists: Boolean(aptData),
          aptDoctorId: aptData?.doctorId,
          aptPatientId: aptData?.patientId,
          aptStatus: aptData?.status,
          aptPaymentStatus: aptData?.paymentStatus,
          tokenEmailVerified: (await auth.currentUser?.getIdTokenResult().catch(() => null))?.claims?.email_verified,
        };
      } catch {
        // Ignore secondary diagnostic read errors
      }
    }
    console.error('[savePrescriptionRecord] Write failed diagnostics:', {
      mode: payload.existingId ? 'update' : 'create',
      prescriptionId,
      appointmentId: payload.appointment.appointmentId,
      appointmentStatus: payload.appointment.status,
      paymentStatus: payload.appointment.paymentStatus,
      doctorId: payload.doctor.doctorId,
      authUid: auth.currentUser?.uid,
      status: payload.status,
      patientGender: safePatientGender,
      patientAge: safePatientAge,
      date: safeDate,
      diagnosisLen: safeDiagnosis.length,
      medsCount: cleanMeds.length,
      medicosLen: safeMedicosFields.medicosData?.length || 0,
      ...ruleDiag,
    });
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updatePrescriptionFollowUp(
  prescriptionId: string,
  followUpDays: number,
  followUpDuration: string
): Promise<void> {
  const path = `prescriptions/${prescriptionId}`;
  try {
    const cleanDays = Math.max(0, Math.min(365, Math.round(Number(followUpDays) || 0)));
    await updateDoc(doc(db, 'prescriptions', prescriptionId), {
      followUpDays: cleanDays,
      followUpDuration: followUpDuration.trim().slice(0, 60),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function requestAiSuggestion(input: {
  patientAge?: number | string;
  patientGender?: string;
  symptoms?: string;
  medicalHistory?: string;
  doctorNotes?: string;
}): Promise<AiSuggestionDraft> {
  const res = await fetch('/api/ai-suggest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const parsed = await parseApiJsonResponse<Record<string, unknown> & { error?: string }>(res);
  if (!res.ok) {
    throw new Error(
      parsed.payload.error ||
        parsed.errorDetail ||
        `Could not load sample AI suggestion (HTTP ${res.status}).`
    );
  }
  return parsed.payload as unknown as AiSuggestionDraft;
}

export async function triggerPrescriptionEmail(
  patientEmail: string,
  prescription: Prescription,
  patientMessage = '',
  extras?: {
    doctorSlug?: string;
    bookingId?: string;
    followUpDuration?: string;
    followUpDate?: string;
    prescriptionUrl?: string;
    investigations?: string[];
    chiefComplaint?: string;
    healthReportUrl?: string;
  }
): Promise<{ sent: boolean; configured: boolean; message: string }> {
  try {
    const res = await fetch('/api/send-prescription-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientEmail,
        prescriptionId: prescription.prescriptionId,
        patientName: prescription.patientName,
        patientAge: prescription.patientAge,
        patientGender: prescription.patientGender,
        doctorName: prescription.doctorName,
        doctorDegree: prescription.doctorDegree,
        doctorRegNumber: prescription.doctorRegNumber,
        doctorStateCouncil: prescription.doctorStateCouncil || '',
        doctorSlug: extras?.doctorSlug || '',
        bookingId: extras?.bookingId || prescription.appointmentId || '',
        clinicName: prescription.clinicName || '',
        clinicAddress: prescription.clinicAddress || '',
        clinicPhone: prescription.clinicPhone || '',
        date: prescription.date,
        chiefComplaint: extras?.chiefComplaint || prescription.chiefComplaint || '',
        diagnosis: prescription.diagnosis,
        notes: prescription.notes || '',
        medicines: prescription.medicines,
        investigations: extras?.investigations || prescription.prescribedInvestigations || [],
        healthReportUrl: extras?.healthReportUrl || '',
        dietAdvice: prescription.dietAdvice || '',
        lifestyleAdvice: prescription.lifestyleAdvice || '',
        followUpDuration: extras?.followUpDuration || '',
        followUpDate: extras?.followUpDate || '',
        prescriptionUrl: extras?.prescriptionUrl || '',
        patientMessage: patientMessage.trim().slice(0, 1000),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      sent?: boolean;
      configured?: boolean;
      message?: string;
    };
    return {
      sent: Boolean(res.ok && data.sent),
      configured: data.configured !== false,
      message: data.message || (res.ok ? 'Prescription email processed.' : 'Unable to send email.'),
    };
  } catch {
    return {
      sent: false,
      configured: true,
      message: 'Network error while sending prescription email.',
    };
  }
}

// -----------------------------------------------------------------------------
// Doctor Clinic Inventory, Stock Movements & Billing Slips
// -----------------------------------------------------------------------------
export async function listDoctorInventoryItems(doctorId: string): Promise<InventoryItem[]> {
  const path = `doctors/${doctorId}/inventory_items`;
  try {
    const q = query(
      collection(db, 'doctors', doctorId, 'inventory_items'),
      where('doctorId', '==', doctorId),
      limit(300)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as InventoryItem)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listDoctorInventoryMovements(doctorId: string): Promise<InventoryMovement[]> {
  const path = `doctors/${doctorId}/inventory_movements`;
  try {
    const q = query(
      collection(db, 'doctors', doctorId, 'inventory_movements'),
      where('doctorId', '==', doctorId),
      limit(400)
    );
    const snap = await getDocs(q);
    const toMs = (x: InventoryMovement) => {
      const r = x.createdAt as { toMillis?: () => number; seconds?: number } | undefined;
      if (r && typeof r.toMillis === 'function') return r.toMillis();
      if (r && typeof r.seconds === 'number') return r.seconds * 1000;
      return 0;
    };
    return snap.docs
      .map((d) => d.data() as InventoryMovement)
      .sort((a, b) => toMs(b) - toMs(a) || b.date.localeCompare(a.date));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listDoctorInventorySlips(doctorId: string): Promise<InventorySlip[]> {
  const path = `doctors/${doctorId}/inventory_slips`;
  try {
    const q = query(
      collection(db, 'doctors', doctorId, 'inventory_slips'),
      where('doctorId', '==', doctorId),
      limit(300)
    );
    const snap = await getDocs(q);
    const toMs = (x: InventorySlip) => {
      const r = x.createdAt as { toMillis?: () => number; seconds?: number } | undefined;
      if (r && typeof r.toMillis === 'function') return r.toMillis();
      if (r && typeof r.seconds === 'number') return r.seconds * 1000;
      return 0;
    };
    return snap.docs
      .map((d) => d.data() as InventorySlip)
      .sort((a, b) => toMs(b) - toMs(a) || b.date.localeCompare(a.date));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export interface SaveInventoryItemInput {
  itemId?: string;
  name: string;
  sku?: string;
  category: string;
  unit: string;
  quantity: number;
  reorderLevel: number;
  purchasePrice: number;
  sellingPrice: number;
  gstPct: number;
  expiryDate?: string;
  batchNumber?: string;
  supplier?: string;
  rackLocation?: string;
  tags?: string[];
  notes?: string;
}

export async function saveDoctorInventoryItem(
  doctorId: string,
  input: SaveInventoryItemInput
): Promise<InventoryItem> {
  const isNew = !input.itemId;
  const itemId = input.itemId || makeId('inv');
  const itemRef = doc(db, 'doctors', doctorId, 'inventory_items', itemId);
  const path = `doctors/${doctorId}/inventory_items/${itemId}`;
  const cleanQty = Math.max(0, Math.min(1000000, Number(input.quantity) || 0));
  const cleanPurchase = Math.max(0, Math.min(1000000, Math.round((Number(input.purchasePrice) || 0) * 100) / 100));
  const cleanSelling = Math.max(0, Math.min(1000000, Math.round((Number(input.sellingPrice) || 0) * 100) / 100));
  const cleanReorder = Math.max(0, Math.min(100000, Number(input.reorderLevel) || 0));
  const cleanGst = Math.max(0, Math.min(28, Number(input.gstPct) || 0));
  const cleanExpiry =
    input.expiryDate && /^\d{4}-\d{2}-\d{2}$/.test(input.expiryDate.trim())
      ? input.expiryDate.trim()
      : '';
  const cleanTags = (input.tags || [])
    .map((t) => t.trim().slice(0, 24))
    .filter(Boolean)
    .slice(0, 6);

  try {
    if (isNew) {
      const batch = writeBatch(db);
      const record = {
        itemId,
        doctorId,
        name: input.name.trim().slice(0, 140),
        sku: (input.sku || '').trim().slice(0, 60),
        category: (input.category || 'Other').trim().slice(0, 60),
        unit: (input.unit || 'Bottle').trim().slice(0, 30),
        quantity: cleanQty,
        reorderLevel: cleanReorder,
        purchasePrice: cleanPurchase,
        sellingPrice: cleanSelling,
        gstPct: cleanGst,
        expiryDate: cleanExpiry,
        batchNumber: (input.batchNumber || '').trim().slice(0, 60),
        supplier: (input.supplier || '').trim().slice(0, 120),
        rackLocation: (input.rackLocation || '').trim().slice(0, 60),
        tags: cleanTags,
        notes: (input.notes || '').trim().slice(0, 400),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(itemRef, record);

      if (cleanQty > 0) {
        const movementId = makeId('mov');
        const movRef = doc(db, 'doctors', doctorId, 'inventory_movements', movementId);
        batch.set(movRef, {
          movementId,
          doctorId,
          itemId,
          itemName: record.name,
          type: 'stock_in' as InventoryMovementType,
          quantity: cleanQty,
          previousQty: 0,
          newQty: cleanQty,
          unitCost: cleanPurchase,
          totalValue: Math.round(cleanQty * cleanPurchase * 100) / 100,
          reason: 'Opening stock',
          slipId: '',
          slipNumber: '',
          date: getTodayIso(),
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return record as InventoryItem;
    }

    const existingSnap = await getDoc(itemRef);
    if (!existingSnap.exists()) {
      throw new Error('Inventory item not found.');
    }
    const prev = existingSnap.data() as InventoryItem;
    const diff = cleanQty - (Number(prev.quantity) || 0);
    const batch = writeBatch(db);
    const updates = {
      name: input.name.trim().slice(0, 140),
      sku: (input.sku || '').trim().slice(0, 60),
      category: (input.category || 'Other').trim().slice(0, 60),
      unit: (input.unit || 'Bottle').trim().slice(0, 30),
      quantity: cleanQty,
      reorderLevel: cleanReorder,
      purchasePrice: cleanPurchase,
      sellingPrice: cleanSelling,
      gstPct: cleanGst,
      expiryDate: cleanExpiry,
      batchNumber: (input.batchNumber || '').trim().slice(0, 60),
      supplier: (input.supplier || '').trim().slice(0, 120),
      rackLocation: (input.rackLocation || '').trim().slice(0, 60),
      tags: cleanTags,
      notes: (input.notes || '').trim().slice(0, 400),
      updatedAt: serverTimestamp(),
    };
    batch.update(itemRef, updates);

    if (diff !== 0) {
      const movementId = makeId('mov');
      const movRef = doc(db, 'doctors', doctorId, 'inventory_movements', movementId);
      const absQty = Math.abs(diff);
      const unitCost = diff > 0 ? cleanPurchase : cleanSelling;
      batch.set(movRef, {
        movementId,
        doctorId,
        itemId,
        itemName: updates.name,
        type: (diff > 0 ? 'stock_in' : 'stock_out') as InventoryMovementType,
        quantity: absQty,
        previousQty: Number(prev.quantity) || 0,
        newQty: cleanQty,
        unitCost,
        totalValue: Math.round(absQty * unitCost * 100) / 100,
        reason: 'Manual edit adjustment',
        slipId: '',
        slipNumber: '',
        date: getTodayIso(),
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return { ...prev, ...updates } as InventoryItem;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteDoctorInventoryItem(
  doctorId: string,
  itemId: string
): Promise<void> {
  const path = `doctors/${doctorId}/inventory_items/${itemId}`;
  try {
    await deleteDoc(doc(db, 'doctors', doctorId, 'inventory_items', itemId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function adjustDoctorInventoryStock(
  doctorId: string,
  input: {
    itemId: string;
    type: InventoryMovementType;
    quantity: number;
    unitCost?: number;
    reason: string;
    date?: string;
  }
): Promise<{ item: InventoryItem; movement: InventoryMovement }> {
  const qty = Number(input.quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    throw new Error('Quantity must be greater than zero.');
  }
  const itemRef = doc(db, 'doctors', doctorId, 'inventory_items', input.itemId);
  const path = `doctors/${doctorId}/inventory_items/${input.itemId}`;
  const movementId = makeId('mov');
  const movRef = doc(db, 'doctors', doctorId, 'inventory_movements', movementId);
  const cleanDate =
    input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : getTodayIso();

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(itemRef);
      if (!snap.exists()) {
        throw new Error('Inventory item not found.');
      }
      const prev = snap.data() as InventoryItem;
      const previousQty = Number(prev.quantity) || 0;
      const newQty = input.type === 'stock_in' ? previousQty + qty : previousQty - qty;
      if (newQty < 0) {
        throw new Error(`Not enough stock. Available: ${previousQty} ${prev.unit}.`);
      }
      const unitCost =
        input.unitCost !== undefined && Number.isFinite(input.unitCost) && input.unitCost >= 0
          ? Math.round(input.unitCost * 100) / 100
          : input.type === 'stock_in'
            ? prev.purchasePrice
            : prev.sellingPrice;

      tx.update(itemRef, {
        quantity: newQty,
        updatedAt: serverTimestamp(),
      });

      const movement = {
        movementId,
        doctorId,
        itemId: prev.itemId,
        itemName: prev.name,
        type: input.type,
        quantity: qty,
        previousQty,
        newQty,
        unitCost,
        totalValue: Math.round(qty * unitCost * 100) / 100,
        reason: (input.reason || (input.type === 'stock_in' ? 'Restock' : 'Dispensed')).trim().slice(0, 200),
        slipId: '',
        slipNumber: '',
        date: cleanDate,
        createdAt: serverTimestamp(),
      };
      tx.set(movRef, movement);

      return {
        item: { ...prev, quantity: newQty },
        movement: movement as InventoryMovement,
      };
    });
  } catch (err) {
    if (err instanceof Error && (err.message.includes('Not enough stock') || err.message.includes('not found'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function createDoctorInventorySlip(
  doctor: DoctorPublic,
  input: {
    patientName: string;
    patientPhone: string;
    paymentMode: SlipPaymentMode;
    discountAmount: number;
    notes: string;
    date?: string;
    lines: Array<{
      itemId: string;
      qty: number;
      unitPrice: number;
      gstPct: number;
    }>;
  }
): Promise<InventorySlip> {
  if (!input.lines.length) {
    throw new Error('Add at least one item to generate a bill.');
  }
  const doctorId = doctor.doctorId;
  const slipId = makeId('slip');
  const cleanDate =
    input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : getTodayIso();
  const compactDate = cleanDate.replace(/-/g, '').slice(2);
  const slipNumber = `INV-${compactDate}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const slipRef = doc(db, 'doctors', doctorId, 'inventory_slips', slipId);
  const path = `doctors/${doctorId}/inventory_slips/${slipId}`;
  const clinic = doctor.clinics[0];

  try {
    return await runTransaction(db, async (tx) => {
      // Read all items sequentially first inside transaction
      const snapshots: Array<{ ref: ReturnType<typeof doc>; item: InventoryItem; line: (typeof input.lines)[number] }> = [];
      for (const line of input.lines.slice(0, 30)) {
        const qty = Number(line.qty);
        if (!Number.isFinite(qty) || qty <= 0) {
          throw new Error('All billed item quantities must be greater than zero.');
        }
        const ref = doc(db, 'doctors', doctorId, 'inventory_items', line.itemId);
        const snap = await tx.get(ref);
        if (!snap.exists()) {
          throw new Error('One of the selected items no longer exists.');
        }
        const item = snap.data() as InventoryItem;
        if ((Number(item.quantity) || 0) < qty) {
          throw new Error(`Insufficient stock for "${item.name}". Available: ${item.quantity} ${item.unit}.`);
        }
        snapshots.push({ ref, item, line });
      }

      const builtItems: InventorySlipLineItem[] = [];
      let subtotal = 0;
      let taxAmount = 0;

      for (const { ref, item, line } of snapshots) {
        const qty = Number(line.qty);
        const unitPrice = Math.max(0, Math.round((Number(line.unitPrice) || 0) * 100) / 100);
        const gstPct = Math.max(0, Math.min(28, Number(line.gstPct) || 0));
        const lineSubtotal = Math.round(qty * unitPrice * 100) / 100;
        const lineTax = Math.round(lineSubtotal * (gstPct / 100) * 100) / 100;
        const lineTotal = Math.round((lineSubtotal + lineTax) * 100) / 100;

        subtotal += lineSubtotal;
        taxAmount += lineTax;

        builtItems.push({
          itemId: item.itemId,
          name: item.name,
          batchNumber: item.batchNumber || '',
          unit: item.unit,
          qty,
          unitPrice,
          gstPct,
          lineSubtotal,
          lineTax,
          lineTotal,
        });

        const previousQty = Number(item.quantity) || 0;
        const newQty = Math.max(0, Math.round((previousQty - qty) * 1000) / 1000);
        tx.update(ref, {
          quantity: newQty,
          updatedAt: serverTimestamp(),
        });

        const movId = makeId('mov');
        const movRef = doc(db, 'doctors', doctorId, 'inventory_movements', movId);
        tx.set(movRef, {
          movementId: movId,
          doctorId,
          itemId: item.itemId,
          itemName: item.name,
          type: 'stock_out' as InventoryMovementType,
          quantity: qty,
          previousQty,
          newQty,
          unitCost: unitPrice,
          totalValue: lineTotal,
          reason: `Billed (${slipNumber})${input.patientName.trim() ? ` - ${input.patientName.trim()}` : ''}`.slice(0, 200),
          slipId,
          slipNumber,
          date: cleanDate,
          createdAt: serverTimestamp(),
        });
      }

      subtotal = Math.round(subtotal * 100) / 100;
      taxAmount = Math.round(taxAmount * 100) / 100;
      const discountAmount = Math.max(
        0,
        Math.min(subtotal + taxAmount, Math.round((Number(input.discountAmount) || 0) * 100) / 100)
      );
      const grandTotal = Math.max(0, Math.round((subtotal + taxAmount - discountAmount) * 100) / 100);

      const slipRecord = {
        slipId,
        slipNumber,
        doctorId,
        doctorName: doctor.name.trim().slice(0, 120),
        doctorDegree: (doctor.degree || '').trim().slice(0, 120),
        doctorRegNumber: (doctor.registrationNumber || '').trim().slice(0, 80),
        clinicName: (clinic?.name || '').trim().slice(0, 160),
        clinicAddress: (clinic?.address || '').trim().slice(0, 300),
        clinicPhone: (clinic?.phone || '').trim().slice(0, 40),
        patientName: input.patientName.trim().slice(0, 120),
        patientPhone: input.patientPhone.trim().slice(0, 25),
        date: cleanDate,
        paymentMode: input.paymentMode,
        items: builtItems,
        subtotal,
        discountAmount,
        taxAmount,
        grandTotal,
        notes: input.notes.trim().slice(0, 400),
        createdAt: serverTimestamp(),
      };
      tx.set(slipRef, slipRecord);
      return slipRecord as InventorySlip;
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Insufficient stock') ||
        err.message.includes('no longer exists') ||
        err.message.includes('quantities must be greater'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// -----------------------------------------------------------------------------
// Doctor Team Management & Salary Tracking
// -----------------------------------------------------------------------------
export async function listDoctorTeamMembers(doctorId: string): Promise<TeamMember[]> {
  const path = `doctors/${doctorId}/team_members`;
  try {
    const q = query(
      collection(db, 'doctors', doctorId, 'team_members'),
      where('doctorId', '==', doctorId)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as TeamMember)
      .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export interface SaveTeamMemberInput {
  memberId?: string;
  name: string;
  role: string;
  email?: string;
  phone: string;
  whatsappNumber: string;
  whatsappSameAsPhone?: boolean;
  age?: number;
  gender?: '' | 'Female' | 'Male' | 'Other';
  address?: string;
  joiningDate: string;
  paymentDay: number;
  salaryInr: number;
  payoutMethod?: TeamPayoutPreference;
  bankAccountName?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankIfscCode?: string;
  upiId?: string;
  permissions?: TeamPermission[];
  notes?: string;
  active: boolean;
  previousEmail?: string;
  doctorWhatsApp?: string;
}

const VALID_TEAM_PERMS: TeamPermission[] = ['inventory', 'patients_rx', 'queue'];

function sanitizeTeamPermissions(perms?: TeamPermission[]): TeamPermission[] {
  if (!Array.isArray(perms)) return [];
  const seen = new Set<TeamPermission>();
  perms.forEach((p) => {
    if (VALID_TEAM_PERMS.includes(p)) seen.add(p);
  });
  return Array.from(seen).slice(0, 3);
}

export async function saveDoctorTeamMember(
  doctorId: string,
  input: SaveTeamMemberInput
): Promise<TeamMember> {
  const isNew = !input.memberId;
  const memberId =
    input.memberId || `tm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `doctors/${doctorId}/team_members/${memberId}`;
  const cleanPhone = input.phone.replace(/\D/g, '').slice(-10) || input.phone.trim().slice(0, 25);
  const cleanWa = input.whatsappSameAsPhone
    ? cleanPhone
    : input.whatsappNumber.replace(/\D/g, '').slice(-10) || cleanPhone;
  const cleanEmail = (input.email || '').trim().toLowerCase().slice(0, 200);
  const prevEmail = (input.previousEmail || '').trim().toLowerCase().slice(0, 200);
  const cleanPerms = sanitizeTeamPermissions(input.permissions);
  const docWa = (input.doctorWhatsApp || '').replace(/\D/g, '').slice(-10);

  try {
    const ref = doc(db, 'doctors', doctorId, 'team_members', memberId);
    const payload: Record<string, unknown> = {
      memberId,
      doctorId,
      name: input.name.trim().slice(0, 120),
      role: input.role.trim().slice(0, 80),
      email: cleanEmail,
      phone: cleanPhone.slice(0, 25),
      whatsappNumber: cleanWa.slice(0, 25),
      whatsappSameAsPhone: Boolean(input.whatsappSameAsPhone),
      gender: input.gender || '',
      address: (input.address || '').trim().slice(0, 400),
      joiningDate: input.joiningDate,
      paymentDay: Math.max(1, Math.min(28, Math.round(Number(input.paymentDay) || 1))),
      salaryInr: Math.max(0, Math.min(10000000, Math.round((Number(input.salaryInr) || 0) * 100) / 100)),
      payoutMethod: (input.payoutMethod || 'bank') as TeamPayoutPreference,
      bankAccountName: (input.bankAccountName || '').trim().slice(0, 120),
      bankName: (input.bankName || '').trim().slice(0, 120),
      bankAccountNumber: (input.bankAccountNumber || '').trim().slice(0, 40),
      bankIfscCode: (input.bankIfscCode || '').trim().toUpperCase().slice(0, 20),
      upiId: (input.upiId || '').trim().slice(0, 100),
      permissions: cleanPerms,
      notes: (input.notes || '').trim().slice(0, 400),
      active: Boolean(input.active),
      updatedAt: serverTimestamp(),
    };
    if (input.age !== undefined && Number.isFinite(input.age) && input.age >= 0 && input.age <= 100) {
      payload.age = Math.round(input.age);
    }

    const batch = writeBatch(db);
    if (isNew) {
      payload.createdAt = serverTimestamp();
      batch.set(ref, payload);
    } else {
      const { memberId: _m, doctorId: _d, ...updateFields } = payload;
      void _m;
      void _d;
      batch.update(ref, updateFields);
    }

    // Remove previous email access record if email changed
    if (prevEmail && prevEmail.includes('@') && prevEmail !== cleanEmail) {
      batch.delete(doc(db, 'doctors', doctorId, 'team_access', prevEmail));
    }

    // Sync lightweight email-keyed team_access lookup doc for staff portal RBAC
    if (cleanEmail && cleanEmail.includes('@')) {
      const accessRef = doc(db, 'doctors', doctorId, 'team_access', cleanEmail);
      if (cleanPerms.length > 0) {
        batch.set(accessRef, {
          doctorId,
          memberId,
          name: input.name.trim().slice(0, 120),
          email: cleanEmail,
          role: input.role.trim().slice(0, 80),
          permissions: cleanPerms,
          active: Boolean(input.active),
          doctorWhatsApp: docWa,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.delete(accessRef);
      }
    }

    await batch.commit();
    return payload as unknown as TeamMember;
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteDoctorTeamMember(
  doctorId: string,
  memberId: string,
  email?: string
): Promise<void> {
  const path = `doctors/${doctorId}/team_members/${memberId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'doctors', doctorId, 'team_members', memberId));
    const cleanEmail = (email || '').trim().toLowerCase();
    if (cleanEmail && cleanEmail.includes('@')) {
      batch.delete(doc(db, 'doctors', doctorId, 'team_access', cleanEmail));
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function getTeamAccessForCurrentUser(
  doctorId: string,
  email: string
): Promise<TeamAccessRecord | null> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) return null;
  const path = `doctors/${doctorId}/team_access/${cleanEmail}`;
  try {
    const snap = await getDoc(doc(db, 'doctors', doctorId, 'team_access', cleanEmail));
    if (!snap.exists()) return null;
    return snap.data() as TeamAccessRecord;
  } catch (err) {
    console.warn('[team_access] get failed:', path, err);
    return null;
  }
}

export async function listDoctorTeamPayments(doctorId: string): Promise<TeamPayment[]> {
  const path = `doctors/${doctorId}/team_payments`;
  try {
    const q = query(
      collection(db, 'doctors', doctorId, 'team_payments'),
      where('doctorId', '==', doctorId)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as TeamPayment)
      .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function recordDoctorTeamPayment(
  doctorId: string,
  input: {
    memberId: string;
    memberName: string;
    monthKey: string;
    amountInr: number;
    paymentDate: string;
    paymentMode: TeamPaymentMode;
    reference?: string;
    notes?: string;
  }
): Promise<TeamPayment> {
  const paymentId = `tp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `doctors/${doctorId}/team_payments/${paymentId}`;
  try {
    const payload = {
      paymentId,
      doctorId,
      memberId: input.memberId,
      memberName: input.memberName.trim().slice(0, 120),
      monthKey: input.monthKey,
      amountInr: Math.max(0.01, Math.min(10000000, Math.round((Number(input.amountInr) || 0) * 100) / 100)),
      paymentDate: input.paymentDate,
      paymentMode: input.paymentMode,
      reference: (input.reference || '').trim().slice(0, 120),
      notes: (input.notes || '').trim().slice(0, 400),
      createdAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'doctors', doctorId, 'team_payments', paymentId), payload);
    return payload as TeamPayment;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteDoctorTeamPayment(
  doctorId: string,
  paymentId: string
): Promise<void> {
  const path = `doctors/${doctorId}/team_payments/${paymentId}`;
  try {
    await deleteDoc(doc(db, 'doctors', doctorId, 'team_payments', paymentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// Patient Investigation Reports (max 3 Google Drive URLs per appointment)
// -----------------------------------------------------------------------------
export async function saveInvestigationReportsForAppointment(
  appointmentId: string,
  urls: string[]
): Promise<string[]> {
  const clean = urls
    .map((u) => u.trim().replace(/^https:\/\//i, 'https://'))
    .filter((u) => /^https:\/\/\S+/.test(u))
    .slice(0, 3)
    .map((u) => u.slice(0, 500));

  if (clean.length === 0) {
    throw new Error('Please enter at least one valid https:// Google Drive link.');
  }

  const path = `appointments/${appointmentId}`;
  try {
    await updateDoc(doc(db, 'appointments', appointmentId), {
      investigationReportUrls: clean,
      investigationReportsUploadedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return clean;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// Patient Reschedule Appointment (>= 3 hours prior, same doctor, atomic lock)
// -----------------------------------------------------------------------------
export async function rescheduleAppointmentByPatient(input: {
  appointment: Appointment;
  newDate: string;
  newSlot: string;
}): Promise<Appointment> {
  const { appointment, newDate, newSlot } = input;
  const cleanSlot = newSlot.trim().slice(0, 30);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate) || !cleanSlot) {
    throw new Error('Please select a valid date and time slot.');
  }
  const newLockId = buildLockId(appointment.doctorId, newDate, cleanSlot);
  if (newLockId === appointment.lockId) {
    return appointment;
  }

  const aptRef = doc(db, 'appointments', appointment.appointmentId);
  const oldLockRef = appointment.lockId ? doc(db, 'slot_locks', appointment.lockId) : null;
  const newLockRef = doc(db, 'slot_locks', newLockId);
  const path = `appointments/${appointment.appointmentId}`;

  try {
    return await runTransaction(db, async (tx) => {
      const existingLock = await tx.get(newLockRef);
      const oldLockSnap = oldLockRef ? await tx.get(oldLockRef) : null;
      if (
        existingLock.exists() &&
        (existingLock.data() as { active?: boolean }).active !== false
      ) {
        throw new Error('This time slot is already booked. Please choose another available slot.');
      }
      const now = serverTimestamp();
      tx.set(newLockRef, {
        doctorId: appointment.doctorId,
        date: newDate,
        slot: cleanSlot,
        active: true,
        appointmentId: appointment.appointmentId,
        createdAt: now,
      });
      const prevStamp = `${appointment.date} ${appointment.slot}`.slice(0, 60);
      tx.update(aptRef, {
        date: newDate,
        slot: cleanSlot,
        lockId: newLockId,
        rescheduledFrom: prevStamp,
        updatedAt: now,
      });
      if (
        oldLockRef &&
        oldLockSnap &&
        oldLockSnap.exists() &&
        (oldLockSnap.data() as { active?: boolean }).active !== false
      ) {
        tx.update(oldLockRef, {
          active: false,
          appointmentId: appointment.appointmentId,
        });
      }
      return {
        ...appointment,
        date: newDate,
        slot: cleanSlot,
        lockId: newLockId,
        rescheduledFrom: prevStamp,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// Doctor Reschedule Appointment (>= 24 hours / 1 day prior, atomic slot lock)
// -----------------------------------------------------------------------------
export async function rescheduleAppointmentByDoctor(input: {
  appointment: Appointment;
  newDate: string;
  newSlot: string;
}): Promise<Appointment> {
  const { appointment, newDate, newSlot } = input;
  if (!canDoctorRescheduleAppointment(appointment)) {
    throw new Error('Appointments can only be rescheduled at least 24 hours (1 day) prior.');
  }
  const cleanSlot = newSlot.trim().slice(0, 30);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate) || !cleanSlot) {
    throw new Error('Please select a valid new date and time slot.');
  }
  const newLockId = buildLockId(appointment.doctorId, newDate, cleanSlot);
  if (newLockId === appointment.lockId) {
    return appointment;
  }

  const aptRef = doc(db, 'appointments', appointment.appointmentId);
  const oldLockRef = appointment.lockId ? doc(db, 'slot_locks', appointment.lockId) : null;
  const newLockRef = doc(db, 'slot_locks', newLockId);
  const path = `appointments/${appointment.appointmentId}`;

  try {
    return await runTransaction(db, async (tx) => {
      const existingLock = await tx.get(newLockRef);
      const oldLockSnap = oldLockRef ? await tx.get(oldLockRef) : null;
      if (
        existingLock.exists() &&
        (existingLock.data() as { active?: boolean }).active !== false
      ) {
        throw new Error('This time slot is already booked. Please choose another available slot.');
      }
      const now = serverTimestamp();
      tx.set(newLockRef, {
        doctorId: appointment.doctorId,
        date: newDate,
        slot: cleanSlot,
        active: true,
        appointmentId: appointment.appointmentId,
        createdAt: now,
      });
      const prevStamp = `${appointment.date} ${appointment.slot}`.slice(0, 60);
      tx.update(aptRef, {
        date: newDate,
        slot: cleanSlot,
        lockId: newLockId,
        rescheduledFrom: prevStamp,
        updatedAt: now,
      });
      if (
        oldLockRef &&
        oldLockSnap &&
        oldLockSnap.exists() &&
        (oldLockSnap.data() as { active?: boolean }).active !== false
      ) {
        tx.update(oldLockRef, {
          active: false,
          appointmentId: appointment.appointmentId,
        });
      }
      return {
        ...appointment,
        date: newDate,
        slot: cleanSlot,
        lockId: newLockId,
        rescheduledFrom: prevStamp,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// Free Follow-up Booking (within doctor-suggested duration, same mode, ₹0 fee)
// -----------------------------------------------------------------------------
export interface FreeFollowUpBookingInput {
  doctor: DoctorPublic;
  clinic: ClinicInfo | null;
  previousAppointment: Appointment;
  patientId: string;
  patientName: string;
  patientEmail: string;
  patientMobile: string;
  whatsappNumber: string;
  patientAge: number;
  patientGender: 'Female' | 'Male' | 'Other';
  symptomDuration?: string;
  symptoms: string;
  medicalHistory?: string;
  clinicalImageDataUrl?: string;
  clinicalImageName?: string;
  date: string;
  slot: string;
}

export async function bookFreeFollowUpAppointment(
  input: FreeFollowUpBookingInput
): Promise<Appointment> {
  const cleanWhatsapp = input.whatsappNumber.replace(/\D/g, '').slice(-10);
  if (cleanWhatsapp.length !== 10) {
    throw new Error('Please provide a valid 10-digit WhatsApp number.');
  }
  const cleanEmail = input.patientEmail.trim().toLowerCase().slice(0, 200);
  if (cleanEmail.length < 3 || !cleanEmail.includes('@')) {
    throw new Error('Please provide a valid email address.');
  }
  const mode: ConsultationMode = input.previousAppointment.consultationMode || 'online';
  const callType =
    mode === 'online' &&
    (input.previousAppointment.onlineCallType === 'video' ||
      input.previousAppointment.onlineCallType === 'phone')
      ? input.previousAppointment.onlineCallType
      : undefined;
  const appointmentId = makeId('fu');
  const lockId = buildLockId(input.doctor.doctorId, input.date, input.slot);
  const aptRef = doc(db, 'appointments', appointmentId);
  const lockRef = doc(db, 'slot_locks', lockId);
  const path = `appointments/${appointmentId}`;

  try {
    return await runTransaction(db, async (tx) => {
      const existingLock = await tx.get(lockRef);
      if (
        existingLock.exists() &&
        (existingLock.data() as { active?: boolean }).active !== false
      ) {
        throw new Error('This time slot has just been booked. Please select another slot.');
      }
      const now = serverTimestamp();
      tx.set(lockRef, {
        doctorId: input.doctor.doctorId,
        date: input.date,
        slot: input.slot.trim().slice(0, 30),
        active: true,
        appointmentId,
        createdAt: now,
      });

      const isClinic = (mode === 'clinic' || mode === 'panchkarma') && Boolean(input.clinic);
      const fallbackSymptoms = `Follow-up of ${input.previousAppointment.bookingId || input.previousAppointment.appointmentId}`;
      const record: Record<string, unknown> = {
        appointmentId,
        bookingId: appointmentId,
        lockId,
        doctorId: input.doctor.doctorId,
        doctorName: (input.doctor.name.trim() || 'Doctor').slice(0, 120),
        doctorSlug: input.doctor.slug,
        consultationMode: mode,
        ...(callType ? { onlineCallType: callType } : {}),
        clinicName: isClinic ? input.clinic!.name.trim().slice(0, 160) : '',
        clinicAddress: isClinic ? input.clinic!.address.trim().slice(0, 300) : '',
        clinicPhone: isClinic ? (input.clinic!.phone || '').trim().slice(0, 40) : '',
        patientId: input.patientId,
        patientName: (input.patientName.trim() || 'Patient').slice(0, 120),
        patientEmail: cleanEmail,
        patientMobile: (input.patientMobile || cleanWhatsapp).trim().slice(0, 25),
        whatsappNumber: cleanWhatsapp,
        messageConsent: true,
        patientAge: Math.max(0, Math.min(120, Math.round(input.patientAge))),
        patientGender: input.patientGender,
        visitType: 'follow_up',
        isFreeFollowUp: true,
        followUpOfAppointmentId: input.previousAppointment.appointmentId.trim().slice(0, 128),
        symptomDuration: (input.symptomDuration || '').trim().slice(0, 120),
        symptoms: (input.symptoms.trim().length >= 2 ? input.symptoms.trim() : fallbackSymptoms).slice(0, 1000),
        medicalHistory: (input.medicalHistory || '').trim().slice(0, 1000),
        ...(input.clinicalImageDataUrl?.trim() &&
        /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(input.clinicalImageDataUrl.trim()) &&
        input.clinicalImageDataUrl.trim().length <= 350000
          ? {
              clinicalImageDataUrl: input.clinicalImageDataUrl.trim(),
              clinicalImageName: (input.clinicalImageName || 'clinical-photo.jpg')
                .trim()
                .slice(0, 160),
              clinicalImageUploadedAt: now,
              clinicalImageExpiresAt: Timestamp.fromMillis(
                Date.now() + 90 * 24 * 60 * 60 * 1000
              ),
            }
          : {}),
        consentGiven: true,
        date: input.date,
        slot: input.slot.trim().slice(0, 30),
        status: 'confirmed' as AppointmentStatus,
        consultationLink: '',
        paymentStatus: 'verified',
        consultationFee: 0,
        platformFeePct: 0,
        platformFee: 0,
        roundUpDiff: 0,
        discountPaise: 0,
        discountAmount: 0,
        uniquePaise: 0,
        matchingAmount: 0,
        totalPayable: 0,
        amountPaise: 0,
        paymentSubmittedAt: now,
        paymentVerifiedAt: now,
        verificationEmailStatus: 'not_sent',
        rejectionEmailStatus: 'not_sent',
        payoutStatus: 'unpaid',
        payoutAmount: 0,
        payoutReference: '',
        payoutDate: '',
        createdAt: now,
        updatedAt: now,
      };
      tx.set(aptRef, record);
      return record as unknown as Appointment;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

/**
 * Clears an expired (> 90 days) clinical image payload from an appointment document
 * to protect patient privacy and free up Firestore storage.
 */
export async function clearExpiredClinicalImage(appointmentId: string): Promise<void> {
  if (!auth.currentUser || !appointmentId) return;
  try {
    await updateDoc(doc(db, 'appointments', appointmentId), {
      clinicalImageDataUrl: '',
      clinicalImageName: '',
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal: UI still hides expired images automatically
  }
}

// -----------------------------------------------------------------------------
// Admin Medicine Orders (from prescriptions across all patients)
// -----------------------------------------------------------------------------
export async function listAllApprovedPrescriptionsForAdmin(): Promise<Prescription[]> {
  const path = 'prescriptions';
  try {
    const q = query(
      collection(db, path),
      where('status', '==', 'approved'),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Prescription)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listMedicineOrdersForAdmin(): Promise<MedicineOrder[]> {
  const path = 'medicine_orders';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as MedicineOrder);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listPatientMedicineOrders(patientId: string): Promise<MedicineOrder[]> {
  const path = 'medicine_orders';
  try {
    const q = query(
      collection(db, path),
      where('patientId', '==', patientId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as MedicineOrder);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveMedicineOrder(input: {
  orderId: string;
  prescriptionId: string;
  appointmentId: string;
  bookingId?: string;
  patientId: string;
  patientName: string;
  patientPhone?: string;
  patientEmail?: string;
  doctorId: string;
  doctorName: string;
  doctorSlug?: string;
  diagnosis?: string;
  medicines: MedicineItem[];
  mrpAmount: number;
  discountAmount: number;
  finalAmount: number;
  paymentUrl?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  courierName?: string;
  adminNote?: string;
  status: MedicineOrderStatus;
}): Promise<MedicineOrder> {
  const path = `medicine_orders/${input.orderId}`;
  const cleanMeds = (input.medicines || [])
    .filter((m) => m.name?.trim())
    .slice(0, 20)
    .map((m) => ({
      name: m.name.trim().slice(0, 120),
      dose: (m.dose || '').trim().slice(0, 80),
      timing: (m.timing || '').trim().slice(0, 80),
      duration: (m.duration || '').trim().slice(0, 80),
    }));
  const record: Record<string, unknown> = {
    orderId: input.orderId.trim().slice(0, 128),
    prescriptionId: input.prescriptionId.trim().slice(0, 128),
    appointmentId: input.appointmentId.trim().slice(0, 128),
    bookingId: (input.bookingId || input.appointmentId || '').trim().slice(0, 80),
    patientId: input.patientId.trim().slice(0, 128),
    patientName: input.patientName.trim().slice(0, 120),
    patientPhone: (input.patientPhone || '').trim().slice(0, 25),
    patientEmail: (input.patientEmail || '').trim().slice(0, 200),
    doctorId: input.doctorId.trim().slice(0, 128),
    doctorName: input.doctorName.trim().slice(0, 120),
    doctorSlug: (input.doctorSlug || '').trim().slice(0, 100),
    diagnosis: (input.diagnosis || '').trim().slice(0, 400),
    medicines: cleanMeds,
    mrpAmount: Math.max(0, Math.min(1000000, Math.round((Number(input.mrpAmount) || 0) * 100) / 100)),
    discountAmount: Math.max(0, Math.min(1000000, Math.round((Number(input.discountAmount) || 0) * 100) / 100)),
    finalAmount: Math.max(0, Math.min(1000000, Math.round((Number(input.finalAmount) || 0) * 100) / 100)),
    paymentUrl: (input.paymentUrl || '').trim().slice(0, 1000),
    trackingNumber: (input.trackingNumber || '').trim().slice(0, 120),
    trackingUrl: (input.trackingUrl || '').trim().slice(0, 500),
    courierName: (input.courierName || '').trim().slice(0, 100),
    adminNote: (input.adminNote || '').trim().slice(0, 500),
    status: input.status,
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = doc(db, 'medicine_orders', input.orderId);
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      record.createdAt = serverTimestamp();
    }
    await setDoc(ref, record, { merge: true });
    return record as unknown as MedicineOrder;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function getUserProfileById(uid: string): Promise<UserProfile | null> {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch {
    return null;
  }
}

