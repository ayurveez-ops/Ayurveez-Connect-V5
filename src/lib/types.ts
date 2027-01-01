export type UserRole = 'patient' | 'doctor' | 'admin';
export type Language = 'en' | 'hi';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'locked';
export type AppointmentStatus =
  | 'payment_pending'
  | 'confirmed'
  | 'booked'
  | 'waiting'
  | 'in_consultation'
  | 'done'
  | 'cancelled';
export type PaymentStatus = 'pending' | 'verified' | 'rejected';
export type PayoutStatus = 'unpaid' | 'paid';
export type EmailDeliveryStatus = 'not_sent' | 'sent' | 'failed';

export const AYURVEEZ_PAYMENT_DETAILS = {
  payeeName: 'Ayurveez Connect',
  accountName: 'Ravi Shankar Kumar',
  upiId: 'thersk@axl',
  bankName: 'State Bank Of India',
  accountNumber: '41139275178',
  ifscCode: 'SBIN0061746',
  defaultPlatformFeePct: 2,
  supportEmail: 'ayurveez@gmail.com',
} as const;

export const AYURVEEZ_SUPPORT_WHATSAPP = '8271890090';
export const AYURVEEZ_SUPPORT_EMAIL = AYURVEEZ_PAYMENT_DETAILS.supportEmail;

let runtimeAdminWhatsappDigits = AYURVEEZ_SUPPORT_WHATSAPP;

export function normalizeIndianPhone10(raw?: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return '';
}

export function setActiveAdminWhatsapp(raw?: string): void {
  const clean = normalizeIndianPhone10(raw);
  runtimeAdminWhatsappDigits = clean || AYURVEEZ_SUPPORT_WHATSAPP;
}

export function getActiveAdminWhatsapp(): string {
  return runtimeAdminWhatsappDigits || AYURVEEZ_SUPPORT_WHATSAPP;
}

export function getAdminWhatsAppHref(message?: string): string {
  const base = `https://wa.me/91${getActiveAdminWhatsapp()}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}

export function normalizeDriveOrImageUrl(raw?: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:image/')) return trimmed;
  const fileMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (fileMatch?.[1]) {
    return `https://drive.google.com/thumbnail?id=${fileMatch[1]}&sz=w1600`;
  }
  const idMatch = trimmed.match(/drive\.google\.com\/(?:open|uc|thumbnail)\?[^#]*\bid=([a-zA-Z0-9_-]+)/i);
  if (idMatch?.[1]) {
    return `https://drive.google.com/thumbnail?id=${idMatch[1]}&sz=w1600`;
  }
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) return trimmed;
  return '';
}

export type ConsultationMode = 'online' | 'clinic' | 'panchkarma';

export const CONSULTATION_MODE_LABELS: Record<ConsultationMode, string> = {
  online: 'Online Consultation',
  clinic: 'Clinic Visit',
  panchkarma: 'Panchkarma Slot',
};

export function formatConsultationModeLabel(mode?: ConsultationMode): string {
  if (!mode) return 'Online Consultation';
  return CONSULTATION_MODE_LABELS[mode] || 'Online Consultation';
}

export const DOCTOR_LANGUAGE_OPTIONS = [
  'English',
  'Hindi',
  'Punjabi',
  'Marathi',
  'Gujarati',
  'Bengali',
  'Tamil',
  'Telugu',
  'Kannada',
  'Malayalam',
  'Odia',
  'Urdu',
  'Other',
] as const;

export function buildDoctorChangeRequestWhatsAppUrl(input: {
  doctorName: string;
  registrationNumber?: string;
  mobile?: string;
  fields?: string;
}): string {
  const lines = [
    'Namaste Ayurveez Connect Team,',
    '',
    'I would like to request an update to my locked doctor profile / clinic details:',
    `Doctor Name: ${input.doctorName || '—'}`,
    input.registrationNumber ? `Registration No.: ${input.registrationNumber}` : '',
    input.mobile ? `Registered Mobile: ${input.mobile}` : '',
    input.fields
      ? `Details to change: ${input.fields}`
      : 'Details to change: Name / Registration No. / Phone No. / Address / Bank or UPI / Clinic Data',
    '',
    'Please help me verify and update these details.',
  ].filter(Boolean);
  return getAdminWhatsAppHref(lines.join('\n'));
}

export function computeFollowUpDateIso(visitDateIso: string, followUpDays?: number): string | null {
  if (!followUpDays || !Number.isFinite(followUpDays) || followUpDays <= 0) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(visitDateIso)) return null;
  const [y, m, d] = visitDateIso.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + Math.round(followUpDays));
  return toIsoDate(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

export function buildPatientFollowUpWhatsAppUrl(input: {
  patientPhone?: string;
  patientName: string;
  doctorName: string;
  doctorWhatsApp?: string;
  clinicName?: string;
  visitDate?: string;
  diagnosis?: string;
  followUpDuration?: string;
  followUpDateIso?: string | null;
  bookingSlug?: string;
  origin?: string;
}): string | null {
  const digits = (input.patientPhone || '').replace(/\D/g, '').slice(-10);
  if (digits.length !== 10) return null;
  const docWaDigits = (input.doctorWhatsApp || '').replace(/\D/g, '').slice(-10);
  const docContactLine = docWaDigits.length === 10 ? `+91-${docWaDigits}` : '';
  const baseOrigin =
    input.origin?.trim() ||
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '');
  const cleanOrigin = baseOrigin.replace(/\/+$/, '');
  const bookingLink =
    cleanOrigin && input.bookingSlug ? `${cleanOrigin}${getDoctorProfilePath(input.bookingSlug)}` : '';
  const cleanDx = stripSampleDraftLabel(input.diagnosis || '');
  const lines = [
    `Namaste ${input.patientName} ji,`,
    '',
    `I hope you are feeling noticeably better since our consultation${input.visitDate ? ` on ${formatDisplayDate(input.visitDate)}` : ''}${cleanDx ? ` for ${cleanDx}` : ''}.`,
    '',
    'In Ayurveda, the first phase starts the healing — the timely follow-up locks in lasting relief and ensures the root cause does not return.',
    input.followUpDuration
      ? `Your review was planned after *${input.followUpDuration}*${input.followUpDateIso ? ` (around ${formatDisplayDate(input.followUpDateIso)})` : ''}. Taking just a few minutes now will help us adjust your dose, diet, and next steps at the right time.`
      : 'It is a great time for a quick check-in so we can review your progress and fine-tune your treatment for lasting results.',
    '',
    bookingLink
      ? `Reserve your follow-up slot directly here:\n${bookingLink}`
      : 'Please reply with your preferred day and time so we can confirm your follow-up slot.',
    docContactLine ? `\nDoctor's direct WhatsApp / Call: ${docContactLine}` : '',
    '',
    'Wishing you steady recovery and good health,',
    `*${input.doctorName}*${input.clinicName ? `\n${input.clinicName}` : ''}`,
  ].filter(Boolean);
  return `https://wa.me/91${digits}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export const AYURVEEZ_PAY_CONFIG = {
  baseUrl: 'https://ayurveez-pg.vercel.app',
  businessName: 'Ayurveez Connect',
  businessSlug: 'ayurveez-connect',
  websiteUrl: 'https://ayurveez.in',
  consoleUrl: 'https://ayurveez-pg.vercel.app/?business=ayurveez-connect',
  defaultReturnUrl: 'https://ayurveez.in',
  workshopProductId: 'prod_connect_workshop',
  workshopPriceInr: 999,
} as const;

export function buildAyurveezPayCheckoutUrl(params: {
  title?: string;
  amount?: number;
  product?: string;
  returnUrl?: string;
  gatewayBaseUrl?: string;
}): string {
  const qs = new URLSearchParams();
  qs.set('business', AYURVEEZ_PAY_CONFIG.businessSlug);
  if (params.product) {
    qs.set('product', params.product);
  } else {
    if (params.title) qs.set('title', params.title);
    if (typeof params.amount === 'number' && Number.isFinite(params.amount) && params.amount > 0) {
      qs.set('amount', params.amount.toFixed(2).replace(/\.00$/, ''));
    }
  }
  const safeReturnUrl =
    params.returnUrl ||
    (typeof window !== 'undefined' && window.location?.href
      ? window.location.href
      : AYURVEEZ_PAY_CONFIG.defaultReturnUrl);
  qs.set('returnUrl', safeReturnUrl);
  const rawBase = (params.gatewayBaseUrl || AYURVEEZ_PAY_CONFIG.baseUrl).trim().replace(/\/+$/, '');
  const safeBase = /^https?:\/\//i.test(rawBase) ? rawBase : AYURVEEZ_PAY_CONFIG.baseUrl;
  return `${safeBase}/checkout?${qs.toString()}`;
}

export const MIN_BOOKING_LEAD_HOURS = 6;
export const AMOUNT_LOCK_HOURS = 48;

export type SocialPlatform =
  | 'instagram'
  | 'facebook'
  | 'youtube'
  | 'twitter'
  | 'linkedin'
  | 'telegram'
  | 'website';

export interface SocialLinkItem {
  platform: SocialPlatform;
  label?: string;
  url: string;
}

export type AdminPageKey =
  | 'dashboard'
  | 'pending_doctors'
  | 'all_doctors'
  | 'patients'
  | 'payment_gateway'
  | 'medicine_orders'
  | 'medicine_catalog';

export const ADMIN_PAGE_OPTIONS: ReadonlyArray<{
  key: AdminPageKey;
  label: string;
  description: string;
}> = [
  { key: 'dashboard', label: 'Dashboard', description: 'Admin overview stats & KPIs' },
  { key: 'pending_doctors', label: 'Pending Doctors', description: 'Approve or reject doctor applications' },
  { key: 'all_doctors', label: 'All Doctors', description: 'Doctor database, directory visibility & edits' },
  { key: 'patients', label: 'Patients', description: 'Registered patients database & bookings' },
  { key: 'payment_gateway', label: 'Payment Gateway', description: 'Pending verify, transactions & reports' },
  { key: 'medicine_orders', label: 'Medicine Order', description: 'Prescription quotes, status & tracking' },
  { key: 'medicine_catalog', label: 'Medicine Catalog', description: 'Store products, pricing & stock' },
];

export type AdminStaffRole = 'manager' | 'readonly';

export interface AdminStaffRecord {
  email: string;
  role: AdminStaffRole;
  roleLabel: string;
  allowedPages: AdminPageKey[];
  active: boolean;
  createdBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type WebsiteThemeId =
  | 'forest'
  | 'sandalwood'
  | 'tulsi'
  | 'lotus'
  | 'neem';

export interface WebsiteThemeOption {
  id: WebsiteThemeId;
  name: string;
  subtitle: string;
  primary: string;
  primaryDark: string;
  primaryHover: string;
  accent: string;
  surface: string;
  card: string;
}

export const WEBSITE_THEMES: ReadonlyArray<WebsiteThemeOption> = [
  {
    id: 'forest',
    name: 'Classic Ayurveda',
    subtitle: 'Deep forest green & warm gold',
    primary: '#0D3B2E',
    primaryDark: '#09261E',
    primaryHover: '#134E3C',
    accent: '#C49A3B',
    surface: '#FAF6EE',
    card: '#FDFBF6',
  },
  {
    id: 'sandalwood',
    name: 'Sandalwood & Terracotta',
    subtitle: 'Warm earthen clay, ivory & bronze',
    primary: '#6E2C1B',
    primaryDark: '#4B1C11',
    primaryHover: '#843823',
    accent: '#C88D3B',
    surface: '#FCF6F0',
    card: '#FFFDFB',
  },
  {
    id: 'tulsi',
    name: 'Tulsi Ocean Teal',
    subtitle: 'Calm herbal teal, soft mist & amber',
    primary: '#0F4C5C',
    primaryDark: '#0A333E',
    primaryHover: '#166275',
    accent: '#C9963A',
    surface: '#F2F8F9',
    card: '#FAFDFE',
  },
  {
    id: 'lotus',
    name: 'Royal Lotus Indigo',
    subtitle: 'Refined deep indigo, pearl & saffron gold',
    primary: '#232F54',
    primaryDark: '#17203B',
    primaryHover: '#304070',
    accent: '#C99B3B',
    surface: '#F6F7FB',
    card: '#FCFCFF',
  },
  {
    id: 'neem',
    name: 'Neem & Parchment',
    subtitle: 'Botanical olive moss, linen & copper',
    primary: '#364A21',
    primaryDark: '#243215',
    primaryHover: '#455D2B',
    accent: '#BC7C37',
    surface: '#F7F8F1',
    card: '#FCFDF9',
  },
];

export type AiProviderId = 'gemini' | 'groq' | 'openrouter' | 'anthropic' | 'openai';

export const AI_PROVIDER_OPTIONS: ReadonlyArray<{
  id: AiProviderId;
  label: string;
  envVar: string;
  freeTier: boolean;
  note: string;
}> = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    envVar: 'GEMINI_API_KEY',
    freeTier: true,
    note: 'Default engine · Supports text, shlokas & clinical image analysis',
  },
  {
    id: 'groq',
    label: 'Groq (Llama 3.3 70B)',
    envVar: 'GROQ_API_KEY',
    freeTier: true,
    note: 'Very fast · Free tier available at console.groq.com',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter (Free Models)',
    envVar: 'OPENROUTER_API_KEY',
    freeTier: true,
    note: 'Free community models available at openrouter.ai',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude (Haiku)',
    envVar: 'ANTHROPIC_API_KEY',
    freeTier: false,
    note: 'Paid API · Strong clinical reasoning fallback',
  },
  {
    id: 'openai',
    label: 'OpenAI (GPT-4o mini)',
    envVar: 'OPENAI_API_KEY',
    freeTier: false,
    note: 'Paid API · Fast structured JSON fallback',
  },
];

export interface PlatformSettings {
  platformFeePct: number;
  upiId?: string;
  accountName?: string;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  businessName?: string;
  businessSlug?: 'ayurveez-connect';
  websiteUrl?: string;
  supportEmail?: string;
  adminWhatsappNumber?: string;
  gatewayBaseUrl?: string;
  verificationMode?: 'manual_bank';
  // Website content settings
  websiteName?: string;
  websiteTitle?: string;
  websiteLogoUrl?: string;
  websiteTheme?: WebsiteThemeId;
  heroEyebrow?: string;
  heroHeadline?: string;
  heroTaglineHi?: string;
  heroDescription?: string;
  heroImageUrl?: string;
  aboutEyebrow?: string;
  aboutTitle?: string;
  aboutParagraph1?: string;
  aboutParagraph2?: string;
  contactPhone?: string;
  contactAddress?: string;
  contactHours?: string;
  footerTagline?: string;
  socialLinks?: SocialLinkItem[];
  // AI routing settings (server-side env vars hold API keys; never store keys here)
  aiMultiProviderEnabled?: boolean;
  aiPrimaryProvider?: AiProviderId;
  aiEnabledProviders?: AiProviderId[];
  updatedAt?: unknown;
  updatedBy?: string;
}

export type CatalogProductCategory = 'workshop' | 'consultation' | 'package' | 'other';

export interface CatalogProduct {
  productId: string;
  businessSlug: 'ayurveez-connect';
  title: string;
  description?: string;
  category: CatalogProductCategory;
  priceInr: number;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AmountLock {
  roundedRupees: number;
  paise: number;
  amountPaise: number;
  discountPaise?: number;
  discountAmount?: number;
  bookingId: string;
  expiresAt?: unknown;
  createdAt?: unknown;
}

export type OnlineCallType = 'video' | 'phone';

export interface PaymentQuote {
  bookingId: string;
  doctorId: string;
  doctorName: string;
  date: string;
  slot: string;
  consultationMode?: ConsultationMode;
  onlineCallType?: OnlineCallType;
  consultationFee: number;
  platformFeePct: number;
  platformFee: number;
  roundUpDiff: number;
  roundedBaseRupees: number;
  discountPaise?: number;
  discountAmount?: number;
  uniquePaise: number;
  matchingAmount: number;
  totalPayable: number;
  amountPaise: number;
  amountLockId: string;
  upiUri: string;
  expiresAtMs: number;
  quoteToken: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  role: UserRole;
  mobile?: string;
  age?: number;
  gender?: '' | 'Female' | 'Male' | 'Other';
  address?: string;
  bloodGroup?: string;
  allergies?: string;
  chronicConditions?: string;
  heightCm?: number;
  weightKg?: number;
  emergencyContact?: string;
  preferredLanguage?: string;
  blocked?: boolean;
  blockedReason?: string;
  welcomeEmailSent?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClinicInfo {
  name: string;
  address: string;
  timings: string;
  phone?: string;
}

export interface ModeSchedule {
  availableDays: string[];
  timeSlots: string[];
  clinicName?: string;
}

export interface ScheduleByMode {
  online?: ModeSchedule;
  clinic?: ModeSchedule;
  panchkarma?: ModeSchedule;
}

export type PayoutMethod = 'bank' | 'upi';

export interface DoctorPublic {
  doctorId: string;
  slug: string;
  name: string;
  photoURL?: string;
  degree: string;
  experienceYears: number;
  registrationNumber: string;
  stateCouncil: string;
  specialization?: string;
  bio?: string;
  consultationFee?: number;
  videoConsultationFee?: number;
  phoneConsultationFee?: number;
  clinics: ClinicInfo[];
  runsPanchkarmaClinic?: boolean;
  panchkarmaClinicSameAsMain?: boolean;
  panchkarmaClinic?: ClinicInfo;
  availableDays: string[];
  timeSlots: string[];
  scheduleByMode?: ScheduleByMode;
  unavailableDates?: string[];
  unavailableSlotsByDate?: Record<string, string[]>;
  preferredLanguage?: string;
  languages?: string[];
  approvalStatus: ApprovalStatus;
  medicineFulfillmentMode?: 'ayurveez' | 'self';
  publicWhatsappNumber?: string;
  followUpPolicy?: 'free' | 'paid';
  followUpFeeMode?: 'same' | 'custom';
  followUpFee?: number;
  hiddenFromDirectory?: boolean;
  rejectionReason?: string;
  blocked?: boolean;
  blockedReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DoctorPrivate {
  doctorId: string;
  email: string;
  mobile: string;
  whatsappNumber?: string;
  homeAddress: string;
  certificateName?: string;
  certificateDataUrl?: string;
  payoutMethod?: PayoutMethod;
  bankAccountName?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankIfscCode?: string;
  upiId?: string;
  payoutConsentGiven?: boolean;
  payoutConsentAt?: unknown;
  payoutDetailsLocked?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Appointment {
  appointmentId: string;
  bookingId?: string;
  lockId: string;
  amountLockId?: string;
  doctorId: string;
  doctorName: string;
  doctorSlug: string;
  clinicName?: string;
  clinicAddress?: string;
  clinicPhone?: string;
  consultationMode?: ConsultationMode;
  onlineCallType?: OnlineCallType;
  patientId: string;
  patientName: string;
  patientEmail?: string;
  patientMobile?: string;
  whatsappNumber?: string;
  messageConsent?: boolean;
  patientAge: number;
  patientHeightCm?: number;
  patientWeightKg?: number;
  patientBmi?: number;
  patientGender: 'Female' | 'Male' | 'Other';
  visitType?: 'new' | 'follow_up';
  symptomDuration?: string;
  symptoms: string;
  medicalHistory?: string;
  driveRecordsUrl?: string;
  clinicalImageDataUrl?: string;
  clinicalImageName?: string;
  clinicalImageUploadedAt?: unknown;
  clinicalImageExpiresAt?: unknown;
  prescribedInvestigations?: string[];
  investigationReportUrls?: string[];
  investigationReportsUploadedAt?: unknown;
  isFreeFollowUp?: boolean;
  followUpOfAppointmentId?: string;
  rescheduledFrom?: string;
  consentGiven: boolean;
  date: string;
  slot: string;
  status: AppointmentStatus;
  consultationLink?: string;
  paymentStatus?: PaymentStatus;
  consultationFee?: number;
  platformFeePct?: number;
  platformFee?: number;
  roundUpDiff?: number;
  discountPaise?: number;
  discountAmount?: number;
  uniquePaise?: number;
  matchingAmount?: number;
  totalPayable?: number;
  amountPaise?: number;
  paymentSubmittedAt?: unknown;
  paymentVerifiedAt?: unknown;
  paymentRejectedAt?: unknown;
  paymentRejectionReason?: string;
  verificationEmailStatus?: EmailDeliveryStatus;
  verificationEmailError?: string;
  rejectionEmailStatus?: EmailDeliveryStatus;
  rejectionEmailError?: string;
  payoutStatus?: PayoutStatus;
  payoutAmount?: number;
  payoutReference?: string;
  payoutDate?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MedicineItem {
  name: string;
  dose: string;
  timing: string;
  duration: string;
}

export interface Prescription {
  prescriptionId: string;
  appointmentId: string;
  doctorId: string;
  doctorName: string;
  doctorDegree: string;
  doctorRegNumber: string;
  doctorStateCouncil?: string;
  clinicName?: string;
  clinicAddress?: string;
  clinicPhone?: string;
  patientId: string;
  patientName: string;
  patientAge: number;
  patientGender: 'Female' | 'Male' | 'Other';
  date: string;
  notes?: string;
  chiefComplaint?: string;
  diagnosis: string;
  medicines: MedicineItem[];
  prescribedInvestigations?: string[];
  dietAdvice?: string;
  lifestyleAdvice?: string;
  aiDraftUsed?: boolean;
  prakriti?: string;
  agni?: string;
  kostha?: string;
  selectedAcharya?: string;
  medicosData?: string;
  followUpDays?: number;
  followUpDuration?: string;
  status: 'draft' | 'approved';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type MedicineFulfillmentMode = 'ayurveez' | 'self';

export type MedicineOrderStatus =
  | 'pending'
  | 'quoted'
  | 'paid'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export interface MedicineOrder {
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
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MedicosPrescriptionSnapshot {
  result: unknown;
  patientAddress?: string;
  patientContact?: string;
  diseaseInput: string;
  selectedAcharya: string;
  confirmedMedicines: Record<string, boolean>;
  confirmedShodhana: Record<string, boolean>;
  confirmedInvestigations: Record<string, boolean>;
  confirmedModernMedicines: Record<string, boolean>;
}

export interface AiSuggestionDraft {
  isSampleData: boolean;
  label: string;
  disclaimer: string;
  suggestedDiagnosis: string;
  suggestedNotes: string;
  medicines: MedicineItem[];
  dietAdvice: string;
  lifestyleAdvice: string;
}

export const ALL_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const DEFAULT_SLOTS = [
  '09:00 AM',
  '09:30 AM',
  '10:00 AM',
  '10:30 AM',
  '11:00 AM',
  '11:30 AM',
  '12:00 PM',
  '04:00 PM',
  '04:30 PM',
  '05:00 PM',
  '05:30 PM',
  '06:00 PM',
  '06:30 PM',
  '07:00 PM',
];

export const ALL_CLINIC_SLOTS = [
  '06:00 AM',
  '06:30 AM',
  '07:00 AM',
  '07:30 AM',
  '08:00 AM',
  '08:30 AM',
  '09:00 AM',
  '09:30 AM',
  '10:00 AM',
  '10:30 AM',
  '11:00 AM',
  '11:30 AM',
  '12:00 PM',
  '12:30 PM',
  '01:00 PM',
  '01:30 PM',
  '02:00 PM',
  '02:30 PM',
  '03:00 PM',
  '03:30 PM',
  '04:00 PM',
  '04:30 PM',
  '05:00 PM',
  '05:30 PM',
  '06:00 PM',
  '06:30 PM',
  '07:00 PM',
  '07:30 PM',
  '08:00 PM',
  '08:30 PM',
  '09:00 PM',
  '09:30 PM',
  '10:00 PM',
];

export function slugifyDoctorName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/^(?:dr\.?\s+)+/i, 'dr-')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^(?:dr-)+/, 'dr-')
    .slice(0, 48);
  return base || 'ayurveda-doctor';
}

export function getDoctorProfilePath(slug?: string | null): string {
  const clean = String(slug || '')
    .trim()
    .toLowerCase()
    .replace(/^\/+/, '')
    .replace(/^dr\//, '')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/^-+|-+$/g, '');
  if (!clean) return '';
  const singleDrSlug = clean.startsWith('dr-')
    ? clean.replace(/^(?:dr-)+/, 'dr-')
    : `dr-${clean}`;
  return `/${singleDrSlug}`;
}

export function buildLockId(doctorId: string, date: string, slot: string): string {
  const cleanSlot = slot.replace(/[^a-zA-Z0-9]+/g, '').toLowerCase();
  return `${doctorId.slice(0, 48)}_${date}_${cleanSlot}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function toIsoDate(year: number, monthIndex: number, day: number): string {
  const y = year;
  const m = String(monthIndex + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayIso(now = new Date()): string {
  return toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
}

export function isPastDate(isoDate: string, now = new Date()): boolean {
  return isoDate < getTodayIso(now);
}

export function getMaxBookingIso(now = new Date()): string {
  const year = now.getFullYear();
  const targetMonth = now.getMonth() + 1;
  const maxDayInTargetMonth = new Date(year, targetMonth + 1, 0).getDate();
  const day = Math.min(now.getDate(), maxDayInTargetMonth);
  const dt = new Date(year, targetMonth, day);
  return toIsoDate(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

export function isAfterMaxBookingDate(isoDate: string, now = new Date()): boolean {
  return isoDate > getMaxBookingIso(now);
}

/**
 * Parses common time slot strings like "09:00 AM", "2:30 pm", "14:00", or "10 AM"
 * into minutes since local midnight (0..1439). Returns null if unparseable.
 */
export function parseSlotToMinutes(slot: string): number | null {
  const clean = slot.trim().toUpperCase();
  const match = clean.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = match[2] ? Number(match[2]) : 0;
  const meridiem = match[3];
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || minutes < 0 || minutes > 59) {
    return null;
  }
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === 'AM') {
      hours = hours === 12 ? 0 : hours;
    } else {
      hours = hours === 12 ? 12 : hours + 12;
    }
  } else if (hours < 0 || hours > 23) {
    return null;
  }
  return hours * 60 + minutes;
}

export function getSlotDateTime(isoDate: string, slot: string): Date | null {
  const [y, m, d] = isoDate.split('-').map(Number);
  const slotMins = parseSlotToMinutes(slot);
  if (!y || !m || !d || slotMins === null) return null;
  const hours = Math.floor(slotMins / 60);
  const minutes = slotMins % 60;
  return new Date(y, m - 1, d, hours, minutes, 0, 0);
}

export function isSlotInPast(isoDate: string, slot: string, now = new Date()): boolean {
  const today = getTodayIso(now);
  if (isoDate < today) return true;
  if (isoDate > today) return false;
  const slotMins = parseSlotToMinutes(slot);
  if (slotMins === null) return false;
  const nowMins = now.getHours() * 60 + now.getMinutes();
  return slotMins <= nowMins;
}

export function isSlotWithinLeadWindow(
  isoDate: string,
  slot: string,
  now = new Date(),
  minHours = MIN_BOOKING_LEAD_HOURS
): boolean {
  const dt = getSlotDateTime(isoDate, slot);
  if (!dt) return false;
  return dt.getTime() - now.getTime() < minHours * 60 * 60 * 1000;
}

export function isSlotBookable(isoDate: string, slot: string, now = new Date()): boolean {
  return !isSlotInPast(isoDate, slot, now) && !isSlotWithinLeadWindow(isoDate, slot, now);
}

export function formatInr(amount: number | undefined | null): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '₹0.00';
  return `₹${num.toFixed(2)}`;
}

export function isAppointmentConfirmed(apt: Appointment): boolean {
  if (apt.paymentStatus === 'pending' || apt.paymentStatus === 'rejected') return false;
  if (apt.status === 'payment_pending' || apt.status === 'cancelled') return false;
  return true;
}

export function getDoctorFacingStatusLabel(apt: Appointment): 'Payment pending' | 'Confirmed' | 'Cancelled' {
  if (apt.paymentStatus === 'rejected' || apt.status === 'cancelled') return 'Cancelled';
  if (apt.paymentStatus === 'pending' || apt.status === 'payment_pending') return 'Payment pending';
  return 'Confirmed';
}

export function formatTimestampDisplay(ts: unknown): string {
  if (!ts) return '—';
  if (typeof ts === 'string' || typeof ts === 'number') {
    const dt = new Date(ts);
    return Number.isNaN(dt.getTime())
      ? '—'
      : dt.toLocaleString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
  }
  const maybeTs = ts as { toDate?: () => Date; seconds?: number };
  if (typeof maybeTs.toDate === 'function') {
    const dt = maybeTs.toDate();
    return dt.toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  if (typeof maybeTs.seconds === 'number') {
    const dt = new Date(maybeTs.seconds * 1000);
    return dt.toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return '—';
}

export function buildWhatsAppVerifyUrl(apt: Appointment): string | null {
  const digits = (apt.whatsappNumber || apt.patientMobile || '').replace(/\D/g, '').slice(-10);
  if (digits.length !== 10) return null;
  const bookingId = apt.bookingId || apt.appointmentId;
  const lines = [
    `Namaste ${apt.patientName},`,
    '',
    'Your payment has been verified and your consultation is CONFIRMED on Ayurveez Connect!',
    '',
    `Booking ID: ${bookingId}`,
    `Doctor: ${apt.doctorName}`,
    `Date & Time: ${formatDisplayDate(apt.date)} at ${apt.slot}`,
    apt.consultationMode === 'clinic'
      ? `Mode: Clinic Visit${apt.clinicName ? ` (${apt.clinicName})` : ''}`
      : apt.consultationMode === 'panchkarma'
        ? `Mode: Panchkarma Slot${apt.clinicName ? ` (${apt.clinicName})` : ''}`
        : 'Mode: Online Consultation',
    apt.consultationLink ? `Meeting Link: ${apt.consultationLink}` : '',
    apt.totalPayable !== undefined ? `Amount Paid: ${formatInr(apt.totalPayable)}` : '',
    '',
    'For any help, contact ayurveez@gmail.com',
    '— Ayurveez Connect Team',
  ].filter(Boolean);
  return `https://wa.me/91${digits}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function getScheduleForMode(doctor: DoctorPublic, mode: ConsultationMode): ModeSchedule {
  const specific = doctor.scheduleByMode?.[mode];
  if (specific && (specific.availableDays?.length || specific.timeSlots?.length || specific.clinicName)) {
    return {
      availableDays: Array.isArray(specific.availableDays) ? specific.availableDays : [],
      timeSlots: Array.isArray(specific.timeSlots) ? specific.timeSlots : [],
      ...(specific.clinicName ? { clinicName: specific.clinicName } : {}),
    };
  }
  return {
    availableDays: Array.isArray(doctor.availableDays) ? doctor.availableDays : [],
    timeSlots: Array.isArray(doctor.timeSlots) ? doctor.timeSlots : [],
  };
}

export function isDoctorDateUnavailable(
  doctor: DoctorPublic | null | undefined,
  isoDate: string
): boolean {
  if (!doctor || !isoDate) return false;
  return Array.isArray(doctor.unavailableDates) && doctor.unavailableDates.includes(isoDate);
}

export function getDoctorBlockedSlotsForDate(
  doctor: DoctorPublic | null | undefined,
  isoDate: string
): string[] {
  if (!doctor || !isoDate) return [];
  const map = doctor.unavailableSlotsByDate;
  if (!map || typeof map !== 'object') return [];
  const slots = map[isoDate];
  return Array.isArray(slots) ? slots.filter((s): s is string => typeof s === 'string') : [];
}

export function getAllConfiguredDoctorSlots(doctor: DoctorPublic): string[] {
  const set = new Set<string>();
  (doctor.timeSlots || []).forEach((s) => {
    if (s) set.add(s);
  });
  (['online', 'clinic', 'panchkarma'] as ConsultationMode[]).forEach((m) => {
    (doctor.scheduleByMode?.[m]?.timeSlots || []).forEach((s) => {
      if (s) set.add(s);
    });
  });
  if (set.size === 0) {
    return [...ALL_CLINIC_SLOTS];
  }
  return Array.from(set).sort((a, b) => {
    const ai = ALL_CLINIC_SLOTS.indexOf(a);
    const bi = ALL_CLINIC_SLOTS.indexOf(b);
    if (ai >= 0 && bi >= 0) return ai - bi;
    if (ai >= 0) return -1;
    if (bi >= 0) return 1;
    return a.localeCompare(b);
  });
}

// -----------------------------------------------------------------------------
// Clinic Inventory & Billing Types
// -----------------------------------------------------------------------------
export const INVENTORY_CATEGORIES = [
  'Churna',
  'Avaleha',
  'Vati / Guggulu',
  'Taila',
  'Ghrita',
  'Asava / Arishta',
  'Syrup / Kwath',
  'Capsule / Tablet',
  'Panchkarma',
  'Raw Herb',
  'External / Oil',
  'Other',
] as const;

export const INVENTORY_UNITS = [
  'Bottle',
  'Jar',
  'Strip',
  'Pack',
  'Box',
  'Nos',
  'ml',
  'gm',
  'kg',
  'Sachet',
] as const;

export type InventoryMovementType = 'stock_in' | 'stock_out';
export type SlipPaymentMode = 'cash' | 'upi' | 'card' | 'credit';

export interface InventoryItem {
  itemId: string;
  doctorId: string;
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
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InventoryMovement {
  movementId: string;
  doctorId: string;
  itemId: string;
  itemName: string;
  type: InventoryMovementType;
  quantity: number;
  previousQty: number;
  newQty: number;
  unitCost: number;
  totalValue: number;
  reason?: string;
  slipId?: string;
  slipNumber?: string;
  date: string;
  createdAt?: unknown;
}

export interface InventorySlipLineItem {
  itemId: string;
  name: string;
  batchNumber?: string;
  unit: string;
  qty: number;
  unitPrice: number;
  gstPct: number;
  lineSubtotal: number;
  lineTax: number;
  lineTotal: number;
}

export interface InventorySlip {
  slipId: string;
  slipNumber: string;
  doctorId: string;
  doctorName: string;
  doctorDegree?: string;
  doctorRegNumber?: string;
  clinicName?: string;
  clinicAddress?: string;
  clinicPhone?: string;
  patientName?: string;
  patientPhone?: string;
  date: string;
  paymentMode: SlipPaymentMode;
  items: InventorySlipLineItem[];
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  grandTotal: number;
  notes?: string;
  createdAt?: unknown;
}

export function daysUntilDate(isoDate?: string, now = new Date()): number | null {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
}

export function formatDisplayDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function getWeekdayShort(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getDay()];
}

export function formatStatusLabel(status: AppointmentStatus): string {
  const map: Record<AppointmentStatus, string> = {
    payment_pending: 'Payment pending',
    confirmed: 'Confirmed',
    booked: 'Confirmed',
    waiting: 'Waiting',
    in_consultation: 'In consultation',
    done: 'Done',
    cancelled: 'Cancelled',
  };
  return map[status] || status;
}

export function stripSampleDraftLabel(text: string): string {
  return (text || '').replace(/\s*\(sample draft\)\s*/gi, ' ').replace(/\s{2,}/g, ' ').trim();
}

export function calculateBmi(
  weightKgRaw?: number | string,
  heightCmRaw?: number | string
): { value: number; category: string } | null {
  const w = Number(weightKgRaw);
  const h = Number(heightCmRaw);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  if (h < 30 || h > 300 || w < 1 || w > 400) return null;
  const meters = h / 100;
  const bmi = Math.round((w / (meters * meters)) * 10) / 10;
  if (!Number.isFinite(bmi) || bmi <= 0) return null;
  let category = 'Normal weight';
  if (bmi < 18.5) category = 'Underweight';
  else if (bmi >= 30) category = 'Obese';
  else if (bmi >= 25) category = 'Overweight';
  return { value: bmi, category };
}

// -----------------------------------------------------------------------------
// Clinic Team Management & Salary Tracking Types
// -----------------------------------------------------------------------------
export type TeamPaymentMode = 'cash' | 'upi' | 'bank';
export type TeamPayoutPreference = 'bank' | 'upi' | 'cash';
export type TeamPermission = 'inventory' | 'patients_rx' | 'queue';

export const TEAM_PERMISSION_OPTIONS: Array<{
  id: TeamPermission;
  label: string;
  description: string;
}> = [
  {
    id: 'inventory',
    label: 'Manage Inventory & Billing',
    description: 'Add/edit stock, adjust quantities, generate billing slips, and view inventory reports.',
  },
  {
    id: 'patients_rx',
    label: 'Patients & Prescription (Reminders)',
    description: 'Read-only view of treated patients, revisit timers, and WhatsApp follow-up reminders.',
  },
  {
    id: 'queue',
    label: "Today's Queue (Read-Only)",
    description: "Read-only view of today's booked appointments and patient queue status.",
  },
];

export interface TeamMonthlyAdjustment {
  skip?: boolean; // Member took off / unpaid leave for this month
  deductionInr?: number; // Salary cut / deduction for this month
  reason?: string;
}

export interface TeamPayrollMeta {
  firstPaymentDate?: string; // YYYY-MM-DD (e.g., 2027-02-01)
  monthlyAdjustments?: Record<string, TeamMonthlyAdjustment>; // key: YYYY-MM
}

export interface TeamMember {
  memberId: string;
  doctorId: string;
  name: string;
  role: string;
  email?: string;
  phone: string;
  whatsappNumber: string;
  whatsappSameAsPhone?: boolean;
  age?: number;
  gender?: '' | 'Female' | 'Male' | 'Other';
  address?: string;
  joiningDate: string; // YYYY-MM-DD
  paymentDay: number; // 1..28
  firstPaymentDate?: string; // YYYY-MM-DD (client-synced payroll meta)
  monthlyAdjustments?: Record<string, TeamMonthlyAdjustment>; // client-synced payroll meta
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
  createdAt?: unknown;
  updatedAt?: unknown;
}

const TEAM_PAYROLL_META_PREFIX = 'ayurveez_team_payroll_meta_';

export function loadTeamPayrollMetaMap(doctorId: string): Record<string, TeamPayrollMeta> {
  if (typeof window === 'undefined' || !doctorId) return {};
  try {
    const raw = window.localStorage.getItem(`${TEAM_PAYROLL_META_PREFIX}${doctorId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, TeamPayrollMeta>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveTeamPayrollMeta(
  doctorId: string,
  memberId: string,
  meta: TeamPayrollMeta
): Record<string, TeamPayrollMeta> {
  const current = loadTeamPayrollMetaMap(doctorId);
  const next: Record<string, TeamPayrollMeta> = {
    ...current,
    [memberId]: {
      ...(current[memberId] || {}),
      ...meta,
    },
  };
  if (typeof window !== 'undefined' && doctorId) {
    try {
      window.localStorage.setItem(`${TEAM_PAYROLL_META_PREFIX}${doctorId}`, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function mergeTeamMemberWithPayrollMeta(
  member: TeamMember,
  metaMap: Record<string, TeamPayrollMeta>
): TeamMember {
  const meta = metaMap[member.memberId];
  if (!meta) return member;
  return {
    ...member,
    firstPaymentDate: member.firstPaymentDate || meta.firstPaymentDate,
    monthlyAdjustments: member.monthlyAdjustments || meta.monthlyAdjustments,
  };
}

export interface TeamAccessRecord {
  doctorId: string;
  memberId: string;
  name: string;
  email: string;
  role: string;
  permissions: TeamPermission[];
  active: boolean;
  doctorWhatsApp?: string;
  updatedAt?: unknown;
}

export interface TeamPayment {
  paymentId: string;
  doctorId: string;
  memberId: string;
  memberName: string;
  monthKey: string; // YYYY-MM
  amountInr: number;
  paymentDate: string; // YYYY-MM-DD
  paymentMode: TeamPaymentMode;
  reference?: string;
  notes?: string;
  createdAt?: unknown;
}

export function getCurrentMonthKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatMonthKeyLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
}

export type TeamDueStatus =
  | 'paid'
  | 'skipped'
  | 'overdue'
  | 'due_today'
  | 'due_soon'
  | 'upcoming'
  | 'not_joined'
  | 'inactive';

function getNextMonthDueIso(year: number, month1Based: number, day: number): string {
  const nextMonthIndex = month1Based; // JS Date month is 0-based, so month1Based gives next month
  const nextDate = new Date(year, nextMonthIndex, 1);
  return toIsoDate(nextDate.getFullYear(), nextDate.getMonth(), day);
}

export function getTeamMemberDueStatus(
  member: TeamMember,
  payments: TeamPayment[],
  monthKey = getCurrentMonthKey(),
  now = new Date()
): {
  status: TeamDueStatus;
  dueDateIso: string;
  daysLeft: number | null;
  paidAmount: number;
  remainingAmount: number;
  baseSalary: number;
  deductionAmount: number;
  payableAmount: number;
  adjustment?: TeamMonthlyAdjustment;
} {
  const [yRaw, mRaw] = monthKey.split('-').map(Number);
  const y = yRaw || now.getFullYear();
  const m = mRaw || now.getMonth() + 1;
  const safeDay = Math.max(1, Math.min(28, Math.round(member.paymentDay || 1)));
  const rawDueDateIso = toIsoDate(y, m - 1, safeDay);
  const baseSalary = Math.max(0, Number(member.salaryInr) || 0);
  const adjustment = member.monthlyAdjustments?.[monthKey];
  const isSkipped = Boolean(adjustment?.skip);
  const deductionAmount = isSkipped
    ? baseSalary
    : Math.max(0, Math.min(baseSalary, Number(adjustment?.deductionInr) || 0));
  const payableAmount = isSkipped ? 0 : Math.max(0, baseSalary - deductionAmount);
  const paidAmount = payments
    .filter((p) => p.memberId === member.memberId && p.monthKey === monthKey)
    .reduce((sum, p) => sum + (Number(p.amountInr) || 0), 0);
  const remainingAmount = isSkipped ? 0 : Math.max(0, payableAmount - paidAmount);

  if (!member.active) {
    return {
      status: 'inactive',
      dueDateIso: rawDueDateIso,
      daysLeft: daysUntilDate(rawDueDateIso, now),
      paidAmount,
      remainingAmount,
      baseSalary,
      deductionAmount,
      payableAmount,
      adjustment,
    };
  }
  if (isSkipped) {
    return {
      status: 'skipped',
      dueDateIso: rawDueDateIso,
      daysLeft: daysUntilDate(rawDueDateIso, now),
      paidAmount,
      remainingAmount: 0,
      baseSalary,
      deductionAmount,
      payableAmount: 0,
      adjustment,
    };
  }
  if (paidAmount >= payableAmount && payableAmount > 0) {
    return {
      status: 'paid',
      dueDateIso: rawDueDateIso,
      daysLeft: daysUntilDate(rawDueDateIso, now),
      paidAmount,
      remainingAmount: 0,
      baseSalary,
      deductionAmount,
      payableAmount,
      adjustment,
    };
  }

  // Respect explicit First Payment Date when configured (e.g., joined 28 Dec, first pay 1 Feb)
  const firstPayIso = /^\d{4}-\d{2}-\d{2}$/.test(member.firstPaymentDate || '')
    ? member.firstPaymentDate!
    : '';
  if (firstPayIso) {
    const firstPayMonthKey = firstPayIso.slice(0, 7);
    if (monthKey < firstPayMonthKey) {
      return {
        status: 'not_joined',
        dueDateIso: firstPayIso,
        daysLeft: daysUntilDate(firstPayIso, now),
        paidAmount,
        remainingAmount,
        baseSalary,
        deductionAmount,
        payableAmount,
        adjustment,
      };
    }
    if (monthKey === firstPayMonthKey) {
      const dLeft = daysUntilDate(firstPayIso, now);
      let status: TeamDueStatus = 'upcoming';
      if (dLeft !== null) {
        if (dLeft < 0) status = 'overdue';
        else if (dLeft === 0) status = 'due_today';
        else if (dLeft <= 5) status = 'due_soon';
      }
      return {
        status,
        dueDateIso: firstPayIso,
        daysLeft: dLeft,
        paidAmount,
        remainingAmount,
        baseSalary,
        deductionAmount,
        payableAmount,
        adjustment,
      };
    }
  } else {
    // Salary is always payable AFTER joining — never due on or before joining date
    const joinIso = /^\d{4}-\d{2}-\d{2}$/.test(member.joiningDate || '') ? member.joiningDate : '';
    if (joinIso) {
      const joinMonthKey = joinIso.slice(0, 7);
      if (monthKey < joinMonthKey) {
        const [jy, jm] = joinMonthKey.split('-').map(Number);
        const joinMonthDue = toIsoDate(jy, jm - 1, safeDay);
        const firstDueIso = joinMonthDue <= joinIso ? getNextMonthDueIso(jy, jm, safeDay) : joinMonthDue;
        return {
          status: 'not_joined',
          dueDateIso: firstDueIso,
          daysLeft: daysUntilDate(firstDueIso, now),
          paidAmount,
          remainingAmount,
          baseSalary,
          deductionAmount,
          payableAmount,
          adjustment,
        };
      }
      if (rawDueDateIso <= joinIso) {
        const firstDueIso = getNextMonthDueIso(y, m, safeDay);
        return {
          status: 'upcoming',
          dueDateIso: firstDueIso,
          daysLeft: daysUntilDate(firstDueIso, now),
          paidAmount,
          remainingAmount,
          baseSalary,
          deductionAmount,
          payableAmount,
          adjustment,
        };
      }
    }
  }

  const daysLeft = daysUntilDate(rawDueDateIso, now);
  const baseResult = {
    dueDateIso: rawDueDateIso,
    daysLeft,
    paidAmount,
    remainingAmount,
    baseSalary,
    deductionAmount,
    payableAmount,
    adjustment,
  };
  if (daysLeft === null) return { status: 'upcoming', ...baseResult };
  if (daysLeft < 0) return { status: 'overdue', ...baseResult };
  if (daysLeft === 0) return { status: 'due_today', ...baseResult };
  if (daysLeft <= 5) return { status: 'due_soon', ...baseResult };
  return { status: 'upcoming', ...baseResult };
}

export function buildTeamAppointmentWhatsAppUrl(input: {
  member: TeamMember;
  doctorName: string;
  clinicName?: string;
  doctorWhatsApp?: string;
  portalUrl?: string;
}): string | null {
  const digits = (input.member.whatsappNumber || input.member.phone || '')
    .replace(/\D/g, '')
    .slice(-10);
  if (digits.length !== 10) return null;
  const docWaDigits = (input.doctorWhatsApp || '').replace(/\D/g, '').slice(-10);
  const lines = [
    `Namaste ${input.member.name} ji,`,
    '',
    `Welcome to our team! You have been appointed as *${input.member.role}*${input.clinicName ? ` at *${input.clinicName}*` : ''}.`,
    '',
    `Joining Date: ${formatDisplayDate(input.member.joiningDate)}`,
    `Monthly Salary: ₹${Number(input.member.salaryInr || 0).toLocaleString('en-IN')}`,
    `Salary Payment Day: ${input.member.paymentDay} of every month`,
    '',
    'Your official Appointment Letter image is being shared along with this message. Please review and confirm.',
    input.portalUrl && input.member.email && (input.member.permissions?.length ?? 0) > 0
      ? `\nYour Team Panel Link (sign in with ${input.member.email}):\n${input.portalUrl}`
      : '',
    docWaDigits.length === 10 ? `\nContact: +91-${docWaDigits}` : '',
    '',
    `Warm regards,\n*${input.doctorName}*${input.clinicName ? `\n${input.clinicName}` : ''}`,
  ].filter(Boolean);
  return `https://wa.me/91${digits}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildTeamPortalWhatsAppUrl(input: {
  member: TeamMember;
  doctorName: string;
  clinicName?: string;
  portalUrl: string;
}): string | null {
  const digits = (input.member.whatsappNumber || input.member.phone || '')
    .replace(/\D/g, '')
    .slice(-10);
  if (digits.length !== 10) return null;
  const permLabels = (input.member.permissions || [])
    .map((p) => TEAM_PERMISSION_OPTIONS.find((o) => o.id === p)?.label)
    .filter(Boolean)
    .join(', ');
  const lines = [
    `Namaste ${input.member.name} ji,`,
    '',
    `Here is your unique Team Panel link for *${input.clinicName || input.doctorName}*:`,
    input.portalUrl,
    '',
    `Please sign in with Google using your registered email: *${input.member.email || 'your registered email'}*`,
    permLabels ? `Assigned access: ${permLabels}` : '',
    '',
    `Regards,\n*${input.doctorName}*`,
  ].filter(Boolean);
  return `https://wa.me/91${digits}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildTeamSalaryPaidWhatsAppUrl(input: {
  member: TeamMember;
  payment: TeamPayment;
  doctorName: string;
  clinicName?: string;
}): string | null {
  const digits = (input.member.whatsappNumber || input.member.phone || '')
    .replace(/\D/g, '')
    .slice(-10);
  if (digits.length !== 10) return null;
  const lines = [
    `Namaste ${input.member.name} ji,`,
    '',
    `Your salary for *${formatMonthKeyLabel(input.payment.monthKey)}* has been paid.`,
    '',
    `Amount Paid: ₹${Number(input.payment.amountInr || 0).toLocaleString('en-IN')}`,
    `Date: ${formatDisplayDate(input.payment.paymentDate)}`,
    `Mode: ${input.payment.paymentMode.toUpperCase()}`,
    input.payment.reference ? `Ref / UTR: ${input.payment.reference}` : '',
    '',
    `Thank you for your dedication!\n*${input.doctorName}*${input.clinicName ? `\n${input.clinicName}` : ''}`,
  ].filter(Boolean);
  return `https://wa.me/91${digits}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export const AYURVEEZ_ADMIN_ORDER_WHATSAPP = AYURVEEZ_SUPPORT_WHATSAPP;
export const AYURVEEZ_MEDICATIONS_STORE_URL = `https://wa.me/91${AYURVEEZ_SUPPORT_WHATSAPP}`;

export function buildHealthReportUploadUrl(input: {
  origin?: string;
  bookingId?: string;
}): string {
  const base = (
    input.origin ||
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '')
  ).replace(/\/+$/, '');
  const booking = (input.bookingId || '').trim();
  if (!base) return booking ? `/health-report?booking=${encodeURIComponent(booking)}` : '/health-report';
  return booking
    ? `${base}/health-report?booking=${encodeURIComponent(booking)}`
    : `${base}/health-report`;
}

function summarizeDiagnosisForWhatsApp(raw?: string, maxLength = 70): string {
  const cleaned = String(raw || '')
    .replace(/^(?:provisional\s+diagnosis|final\s+diagnosis|diagnosis|vyadhi\s*vinischaya)\s*[:\-–—]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';

  // Keep only the concise primary condition before long explanatory clauses.
  const firstClause = cleaned.split(/\s*[;\n]\s*|\s+[—–-]\s+|\.\s+/)[0]?.trim() || cleaned;
  const candidate = firstClause.length >= 4 ? firstClause : cleaned;

  if (candidate.length <= maxLength) {
    return candidate.replace(/[,:;.\-–—\s]+$/, '');
  }

  const sliced = candidate.slice(0, maxLength - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const trimmed = (lastSpace > 24 ? sliced.slice(0, lastSpace) : sliced)
    .replace(/[,:;.\-–—(\s]+$/, '');
  return trimmed ? `${trimmed}…` : candidate.slice(0, maxLength);
}

export function buildAdminMedicineOrderWhatsAppUrl(input: {
  patientName?: string;
  patientPhone?: string;
  doctorName?: string;
  doctorWhatsapp?: string;
  fulfillmentMode?: MedicineFulfillmentMode;
  bookingId?: string;
  diagnosis?: string;
  medicines: {
    medicineName?: string;
    name?: string;
    dosage?: string;
    dose?: string;
    timing?: string;
    duration?: string;
  }[];
}): string {
  const docDigits = (input.doctorWhatsapp || '').replace(/\D/g, '').slice(-10);
  const isSelfManaged = input.fulfillmentMode === 'self' && docDigits.length === 10;
  const targetDigits = isSelfManaged ? docDigits : getActiveAdminWhatsapp();
  const recipient = isSelfManaged
    ? `Dr. ${input.doctorName?.replace(/^Dr\.?\s*/i, '').trim() || 'Doctor'}`
    : 'Ayurveez Team';

  const shortDiagnosis = summarizeDiagnosisForWhatsApp(input.diagnosis);

  const medLines = input.medicines
    .map((m) => {
      const label = (m.medicineName || m.name || '').trim();
      if (!label) return '';
      const dose = (m.dosage || m.dose || '').trim();
      const parts = [label, dose ? `(${dose})` : '', m.duration ? `· ${m.duration}` : ''].filter(Boolean);
      return parts.join(' ');
    })
    .filter(Boolean)
    .map((line, i) => `${i + 1}. ${line}`);

  const lines = [
    `Namaste ${recipient},`,
    '',
    isSelfManaged
      ? `I would like to order the prescribed medicines directly from your clinic and confirm total cost and delivery/pickup details.`
      : `I would like to order my doctor-prescribed medicines and know the *best discounted total price* with delivery details.`,
    input.patientName?.trim() ? `*Patient:* ${input.patientName.trim()}` : '',
    input.patientPhone?.trim() ? `*Phone:* ${input.patientPhone.trim()}` : '',
    input.doctorName?.trim() ? `*Doctor:* ${input.doctorName.trim()}` : '',
    input.bookingId?.trim() ? `*Booking ID:* ${input.bookingId.trim()}` : '',
    shortDiagnosis ? `*Diagnosis:* ${shortDiagnosis}` : '',
    '',
    medLines.length > 0 ? '*Prescribed Medicines to Order:*' : '*Medicines:* Please share quotation for my prescription.',
    ...medLines,
    '',
    isSelfManaged
      ? `Please confirm availability, total charges, and how to receive the medicines.`
      : `Please confirm the price, discount, and payment link.`,
  ].filter((line, i, arr) => {
    if (line !== '') return true;
    return i > 0 && arr[i - 1] !== '';
  });

  return `https://wa.me/91${targetDigits}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function getMedicineOrderWhatsAppLabel(status: MedicineOrderStatus): string {
  switch (status) {
    case 'quoted':
      return 'Send Payment Link';
    case 'paid':
      return 'Send Paid Confirmation';
    case 'shipped':
      return 'Send Tracking Details';
    case 'delivered':
      return 'Send Delivery Note';
    case 'cancelled':
      return 'Send Cancellation Note';
    case 'pending':
    default:
      return 'Send WhatsApp Quote';
  }
}

export function buildAdminDiscountOrderWhatsAppUrl(input: {
  order: MedicineOrder;
}): string {
  const o = input.order;
  const digits = (o.patientPhone || '').replace(/\D/g, '').slice(-10);
  const patientLabel = o.patientName?.trim() || 'Patient';
  const doctorLabel = o.doctorName || 'Ayurveez Connect';
  const medLines = (o.medicines || [])
    .filter((m) => m.name?.trim())
    .map(
      (m, i) =>
        `${i + 1}. *${m.name.trim()}*${m.dose ? ` (${m.dose})` : ''}${m.duration ? ` · ${m.duration}` : ''}`
    );

  const pricingBlock = [
    o.mrpAmount > 0 ? `*Total MRP:* Rs. ${o.mrpAmount.toFixed(2)}` : '',
    o.discountAmount > 0 ? `*Special Discount:* -Rs. ${o.discountAmount.toFixed(2)}` : '',
    o.finalAmount > 0 ? `*Final Payable Amount:* Rs. ${o.finalAmount.toFixed(2)}` : '',
  ].filter(Boolean);

  let lines: string[] = [];

  if (o.status === 'quoted') {
    lines = [
      `Namaste ${patientLabel} ji,`,
      '',
      `Your medicine quotation from *${doctorLabel}* is ready with an exclusive clinic discount.`,
      o.bookingId ? `*Booking ID:* ${o.bookingId}` : '',
      '',
      medLines.length > 0 ? '*Medicines Included:*' : '',
      ...medLines,
      '',
      ...pricingBlock,
      o.paymentUrl?.trim()
        ? `\n*Complete Secure Payment & Enter Delivery Address:*\n${o.paymentUrl.trim()}`
        : '',
      o.adminNote?.trim() ? `\n*Note:* ${o.adminNote.trim()}` : '',
      '',
      `Please reply here if you have any questions.\n*Ayurveez Healthcare*`,
    ];
  } else if (o.status === 'paid') {
    lines = [
      `Namaste ${patientLabel} ji,`,
      '',
      `Your payment${o.finalAmount > 0 ? ` of *Rs. ${o.finalAmount.toFixed(2)}*` : ''} has been *verified* for your prescribed medicines from *${doctorLabel}*.`,
      o.bookingId ? `*Booking ID:* ${o.bookingId}` : '',
      '',
      `Our pharmacy team is now *processing and packaging* your order carefully. We will share tracking details on WhatsApp as soon as it ships.`,
      o.adminNote?.trim() ? `\n*Note:* ${o.adminNote.trim()}` : '',
      '',
      `Thank you for trusting *Ayurveez Healthcare*.`,
    ];
  } else if (o.status === 'shipped') {
    const trackingBits = [
      o.courierName?.trim() ? `*Courier:* ${o.courierName.trim()}` : '',
      o.trackingNumber?.trim() ? `*Tracking ID:* ${o.trackingNumber.trim()}` : '',
      o.trackingUrl?.trim() ? `*Track Your Parcel:*\n${o.trackingUrl.trim()}` : '',
    ].filter(Boolean);
    lines = [
      `Namaste ${patientLabel} ji,`,
      '',
      `Great news! Your prescribed medicine order from *${doctorLabel}* has been *shipped*.`,
      o.bookingId ? `*Booking ID:* ${o.bookingId}` : '',
      '',
      trackingBits.length > 0
        ? trackingBits.join('\n')
        : `Your shipment is on the way. We will update courier details here if needed.`,
      o.adminNote?.trim() ? `\n*Note:* ${o.adminNote.trim()}` : '',
      '',
      `Please message us once received.\n*Ayurveez Healthcare*`,
    ];
  } else if (o.status === 'delivered') {
    lines = [
      `Namaste ${patientLabel} ji,`,
      '',
      `Your medicine order from *${doctorLabel}* has been marked *delivered*.`,
      o.bookingId ? `*Booking ID:* ${o.bookingId}` : '',
      '',
      `Please start your medicines as guided on your prescription for best results. Wishing you a smooth recovery!`,
      o.adminNote?.trim() ? `\n*Note:* ${o.adminNote.trim()}` : '',
      '',
      `Warm regards,\n*Ayurveez Healthcare*`,
    ];
  } else if (o.status === 'cancelled') {
    lines = [
      `Namaste ${patientLabel} ji,`,
      '',
      `Your medicine order${o.bookingId ? ` (Booking ID: *${o.bookingId}*)` : ''} has been *cancelled*.`,
      o.adminNote?.trim() ? `\n*Reason / Note:* ${o.adminNote.trim()}` : '',
      '',
      `If you would like to reorder or need assistance, please reply to this message.\n*Ayurveez Healthcare*`,
    ];
  } else {
    lines = [
      `Namaste ${patientLabel} ji,`,
      '',
      `We have received your prescribed medicine list from *${doctorLabel}* and are preparing your best discounted quote.`,
      o.bookingId ? `*Booking ID:* ${o.bookingId}` : '',
      '',
      medLines.length > 0 ? '*Medicines Included:*' : '',
      ...medLines,
      '',
      ...pricingBlock,
      o.adminNote?.trim() ? `\n*Note:* ${o.adminNote.trim()}` : '',
      '',
      `Reply here to confirm your order.\n*Ayurveez Healthcare*`,
    ];
  }

  const cleaned = lines.filter((line, i, arr) => {
    if (line !== '') return true;
    return i > 0 && arr[i - 1] !== '';
  });
  const encoded = encodeURIComponent(cleaned.join('\n'));
  return digits.length === 10
    ? `https://wa.me/91${digits}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

export function buildReportCheckedFollowUpWhatsAppUrl(input: {
  appointment: Appointment;
  doctorName: string;
  doctorSlug?: string;
  origin?: string;
  note?: string;
}): string {
  const apt = input.appointment;
  const digits = (apt.whatsappNumber || apt.patientMobile || '').replace(/\D/g, '').slice(-10);
  const base = (
    input.origin ||
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '')
  ).replace(/\/+$/, '');
  const slug = (input.doctorSlug || apt.doctorSlug || '').trim();
  const bookingUrl =
    base && slug
      ? `${base}${getDoctorProfilePath(slug)}?followUpOf=${encodeURIComponent(apt.appointmentId)}&mode=${encodeURIComponent(apt.consultationMode || 'online')}`
      : '';
  const lines = [
    `Namaste ${apt.patientName?.trim() || 'Patient'} ji,`,
    '',
    `We have checked your uploaded investigation report(s) for booking *${apt.bookingId || apt.appointmentId}*.`,
    `Please book a *follow-up consultation* with *${input.doctorName}* so we can review the findings in detail and adjust your treatment plan.`,
    input.note?.trim() ? `\n*Doctor's Note:* ${input.note.trim()}` : '',
    bookingUrl ? `\n*Book Follow-up Here:*\n${bookingUrl}` : '',
    '',
    `Warm regards,\n*${input.doctorName}*\nAyurveez Connect`,
  ].filter((line, i, arr) => {
    if (line !== '') return true;
    return i > 0 && arr[i - 1] !== '';
  });
  const encoded = encodeURIComponent(lines.join('\n'));
  return digits.length === 10
    ? `https://wa.me/91${digits}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

export function parseAppointmentStartDate(dateIso?: string, slot?: string): Date | null {
  if (!dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return null;
  const rawSlot = (slot || '').trim();
  if (!rawSlot) return new Date(`${dateIso}T00:00:00`);
  const firstPart = rawSlot.split('-')[0].trim();
  const match = firstPart.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!match) return new Date(`${dateIso}T09:00:00`);
  let hours = parseInt(match[1], 10);
  const mins = parseInt(match[2], 10);
  const ampm = (match[3] || '').toUpperCase();
  if (ampm === 'PM' && hours < 12) hours += 12;
  if (ampm === 'AM' && hours === 12) hours = 0;
  const d = new Date(`${dateIso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  d.setHours(hours, mins, 0, 0);
  return d;
}

export function canRescheduleAppointment(apt: Appointment, nowMs: number = Date.now()): boolean {
  if (apt.status === 'done' || apt.status === 'cancelled') return false;
  const start = parseAppointmentStartDate(apt.date, apt.slot);
  if (!start) return false;
  const threeHoursMs = 3 * 60 * 60 * 1000;
  return start.getTime() - nowMs >= threeHoursMs;
}

export function canDoctorRescheduleAppointment(
  apt: Appointment,
  nowMs: number = Date.now()
): boolean {
  if (apt.status === 'done' || apt.status === 'cancelled' || apt.status === 'in_consultation') {
    return false;
  }
  const start = parseAppointmentStartDate(apt.date, apt.slot);
  if (!start) return false;
  const oneDayMs = 24 * 60 * 60 * 1000;
  return start.getTime() - nowMs >= oneDayMs;
}

export function getEffectiveFollowUpFee(
  doctor: Pick<
    DoctorPublic,
    | 'consultationFee'
    | 'videoConsultationFee'
    | 'phoneConsultationFee'
    | 'followUpPolicy'
    | 'followUpFeeMode'
    | 'followUpFee'
  >,
  mode: ConsultationMode,
  onlineCallType?: OnlineCallType
): number {
  if (doctor.followUpPolicy !== 'paid') return 0;
  const baseFee = Number(doctor.consultationFee ?? 0) || 0;
  const videoFee = Number(doctor.videoConsultationFee ?? baseFee) || 0;
  const phoneFee = Number(doctor.phoneConsultationFee ?? baseFee) || 0;
  const regularFee =
    mode === 'online' ? (onlineCallType === 'phone' ? phoneFee : videoFee) : baseFee;
  if (doctor.followUpFeeMode === 'same') {
    return Math.max(0, Math.min(50000, regularFee));
  }
  const rawCustom = Number(doctor.followUpFee);
  if (!Number.isFinite(rawCustom) || rawCustom < 0) {
    return Math.max(0, Math.min(50000, regularFee));
  }
  return Math.max(0, Math.min(regularFee, rawCustom));
}

export function buildDoctorRescheduleWhatsAppUrl(input: {
  appointment: Appointment;
  doctorName: string;
  oldDate?: string;
  oldSlot?: string;
  doctorPhone?: string;
  clinicName?: string;
}): string {
  const apt = input.appointment;
  const digits = (apt.whatsappNumber || apt.patientMobile || '').replace(/\D/g, '').slice(-10);
  const oldLabel =
    input.oldDate && input.oldSlot
      ? `${formatDisplayDate(input.oldDate)} at ${input.oldSlot}`
      : apt.rescheduledFrom || '';
  const modeLabel = formatConsultationModeLabel(apt.consultationMode);
  const docPhoneDigits = (input.doctorPhone || '').replace(/\D/g, '').slice(-10);
  const clinicLine =
    (apt.consultationMode === 'clinic' || apt.consultationMode === 'panchkarma') &&
    (input.clinicName || apt.clinicName)
      ? `*Clinic:* ${input.clinicName || apt.clinicName}`
      : '';
  const lines = [
    `Namaste ${apt.patientName?.trim() || 'Patient'} ji,`,
    '',
    `Your upcoming Ayurvedic consultation with *${input.doctorName}* has been *rescheduled* due to updated doctor availability.`,
    `*Booking ID:* ${apt.bookingId || apt.appointmentId}`,
    oldLabel ? `*Previous Slot:* ${oldLabel}` : '',
    `*New Date & Time:* ${formatDisplayDate(apt.date)} at ${apt.slot}`,
    `*Mode:* ${modeLabel}`,
    clinicLine,
    '',
    `Please let us know if this new timing works for you${
      docPhoneDigits.length === 10 ? ` or contact us on +91 ${docPhoneDigits}` : ''
    }.`,
    '',
    `Warm regards,\n*${input.doctorName}*\nAyurveez Connect`,
  ].filter((line, i, arr) => {
    if (line !== '') return true;
    return i > 0 && arr[i - 1] !== '';
  });
  const encoded = encodeURIComponent(lines.join('\n'));
  return digits.length === 10
    ? `https://wa.me/91${digits}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

export function getFreeFollowUpExpiryIso(
  apt: Appointment,
  rx?: Prescription | null
): string {
  const days =
    rx?.followUpDays && rx.followUpDays > 0
      ? rx.followUpDays
      : rx?.followUpDuration
        ? (() => {
            const iso = computeFollowUpDateFromLabel(rx.followUpDuration, apt.date);
            if (!iso) return 0;
            const start = new Date(`${apt.date}T00:00:00`).getTime();
            const end = new Date(`${iso}T00:00:00`).getTime();
            return Number.isFinite(start) && Number.isFinite(end)
              ? Math.max(0, Math.round((end - start) / 86400000))
              : 0;
          })()
        : 0;
  if (!days || !apt.date) return '';
  const start = new Date(`${apt.date}T00:00:00`);
  if (Number.isNaN(start.getTime())) return '';
  start.setDate(start.getDate() + days);
  return toIsoDate(start.getFullYear(), start.getMonth(), start.getDate());
}

export function isEligibleForFreeFollowUp(
  apt: Appointment,
  rx?: Prescription | null,
  nowMs: number = Date.now()
): boolean {
  if (apt.status !== 'done') return false;
  if (apt.isFreeFollowUp) return false;
  const expiryIso = getFreeFollowUpExpiryIso(apt, rx);
  if (!expiryIso) return false;
  const expiryEnd = new Date(`${expiryIso}T23:59:59`).getTime();
  return Number.isFinite(expiryEnd) && nowMs <= expiryEnd;
}

export function isSafeHttpsUrl(raw?: string | null): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function buildDoctorPrescriptionLink(input: {
  origin?: string;
  prescriptionId?: string;
  doctorSlug?: string;
  bookingId?: string;
}): string {
  const host =
    typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname.toLowerCase()
      : '';
  const isProdDomain = host === 'ayurveez.in' || host === 'www.ayurveez.in';
  const base = (
    input.origin ||
    (isProdDomain && typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : AYURVEEZ_PAY_CONFIG.websiteUrl)
  ).replace(/\/+$/, '');
  const rxId = (input.prescriptionId || '').trim();
  const slug = (input.doctorSlug || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!rxId) return base ? (slug ? `${base}${getDoctorProfilePath(slug)}` : base) : '';
  return `${base}/rx/${encodeURIComponent(rxId)}`;
}

export const FOLLOW_UP_DURATION_OPTIONS: { value: string; label: string; days: number | null }[] = [
  { value: '', label: 'No follow-up', days: null },
  { value: '3 days', label: '3 days', days: 3 },
  { value: '5 days', label: '5 days', days: 5 },
  { value: '7 days', label: '7 days (1 week)', days: 7 },
  { value: '10 days', label: '10 days', days: 10 },
  { value: '14 days', label: '14 days (2 weeks)', days: 14 },
  { value: '21 days', label: '21 days (3 weeks)', days: 21 },
  { value: '1 month', label: '1 month', days: 30 },
  { value: '2 months', label: '2 months', days: 60 },
  { value: '3 months', label: '3 months', days: 90 },
  { value: '6 months', label: '6 months', days: 180 },
];

export function computeFollowUpDateFromLabel(durationLabel?: string, baseDateIso?: string): string {
  const raw = (durationLabel || '').trim().toLowerCase();
  if (!raw) return '';
  let days = 0;
  const numMatch = raw.match(/(\d+)/);
  const n = numMatch ? Math.max(1, parseInt(numMatch[1], 10)) : 1;
  if (raw.includes('day')) days = n;
  else if (raw.includes('week')) days = n * 7;
  else if (raw.includes('month')) days = n * 30;
  else if (raw.includes('year')) days = n * 365;
  if (!days || days > 730) return '';
  const start = baseDateIso ? new Date(`${baseDateIso}T00:00:00`) : new Date();
  if (Number.isNaN(start.getTime())) return '';
  start.setDate(start.getDate() + days);
  return toIsoDate(start.getFullYear(), start.getMonth(), start.getDate());
}

export function buildPatientMedicationWhatsAppUrl(input: {
  patientPhone?: string;
  patientName?: string;
  doctorName?: string;
  doctorWhatsapp?: string;
  medicineFulfillmentMode?: MedicineFulfillmentMode;
  clinicName?: string;
  bookingId?: string;
  prescriptionId?: string;
  prescriptionUrl?: string;
  healthReportUrl?: string;
  diagnosis?: string;
  investigations?: string[];
  medicines: {
    medicineName: string;
    dosage?: string;
    anupana?: string;
    timing?: string;
  }[];
  followUpDuration?: string;
  followUpDate?: string;
  note?: string;
}): string {
  const digits = (input.patientPhone || '').replace(/\D/g, '').slice(-10);
  const docDigits = (input.doctorWhatsapp || '').replace(/\D/g, '').slice(-10);
  const isSelfManaged = input.medicineFulfillmentMode === 'self' && docDigits.length === 10;

  const cleanMeds = input.medicines.filter((m) => m.medicineName?.trim());
  const medLines = cleanMeds.map((m, idx) => {
    const parts = [
      `${idx + 1}. *${m.medicineName.trim()}*`,
      m.dosage ? `Dose: ${m.dosage}` : '',
      m.anupana ? `Anupana: ${m.anupana}` : '',
      m.timing ? `Timing: ${m.timing}` : '',
    ].filter(Boolean);
    return parts.join(' | ');
  });

  const cleanInvestigations = (input.investigations || [])
    .map((x) => x.trim())
    .filter(Boolean);

  const orderUrl = buildAdminMedicineOrderWhatsAppUrl({
    patientName: input.patientName,
    patientPhone: input.patientPhone,
    doctorName: input.doctorName,
    doctorWhatsapp: docDigits,
    fulfillmentMode: isSelfManaged ? 'self' : 'ayurveez',
    bookingId: input.bookingId,
    diagnosis: input.diagnosis,
    medicines: cleanMeds,
  });

  const resolvedHealthReportUrl =
    cleanInvestigations.length > 0
      ? input.healthReportUrl?.trim() ||
        buildHealthReportUploadUrl({ bookingId: input.bookingId })
      : '';

  const resolvedFollowUpDate =
    input.followUpDate?.trim() ||
    (input.followUpDuration?.trim() ? computeFollowUpDateFromLabel(input.followUpDuration) : '');
  const followUpText = input.followUpDuration?.trim()
    ? `${input.followUpDuration.trim()}${resolvedFollowUpDate ? ` (${formatDisplayDate(resolvedFollowUpDate)})` : ''}`
    : resolvedFollowUpDate
      ? formatDisplayDate(resolvedFollowUpDate)
      : '';

  const shortDiagnosis = summarizeDiagnosisForWhatsApp(input.diagnosis);

  const lines = [
    `Namaste ${input.patientName?.trim() || 'Patient'} ji,`,
    '',
    `Thank you for consulting *${input.doctorName || 'your Ayurvedic Doctor'}*${input.clinicName ? ` (${input.clinicName})` : ''}.`,
    `Your personalized Ayurvedic recovery plan is ready — starting your medicines on time helps your body respond faster before symptoms deepen.`,
    input.bookingId?.trim() ? `*Booking ID:* ${input.bookingId.trim()}` : '',
    shortDiagnosis ? `*Diagnosis:* ${shortDiagnosis}` : '',
    '',
    input.prescriptionUrl?.trim()
      ? `*📄 Official Prescription Pad:*\n${input.prescriptionUrl.trim()}`
      : '',
    '',
    medLines.length > 0 ? '*🌿 Prescribed Medicines (Begin Today):*' : '',
    ...medLines,
    '',
    cleanInvestigations.length > 0 ? '*🧪 Suggested Investigations:*' : '',
    ...cleanInvestigations.map((inv, idx) => `${idx + 1}. ${inv}`),
    resolvedHealthReportUrl
      ? `\n*📤 Upload Investigation Report(s) (Up to 3 Google Drive Links):*\n${resolvedHealthReportUrl}`
      : '',
    '',
    isSelfManaged
      ? `*🛒 Order Prescribed Medicines Directly from ${input.doctorName || 'Doctor'} (+91 ${docDigits}):*`
      : `*🛒 Order Genuine Medicines on WhatsApp (+91 ${AYURVEEZ_ADMIN_ORDER_WHATSAPP}):*`,
    isSelfManaged
      ? `Tap below to message Dr. ${input.doctorName?.replace(/^Dr\.?\s*/i, '').trim() || 'Clinic'} on WhatsApp to order your medicines and confirm delivery/pickup:`
      : `Tap below to message our medicine desk with your prescription and get the best discounted price:`,
    orderUrl,
    followUpText
      ? `\n*📅 Recommended Follow-up:* ${followUpText}\nTimely review lets us fine-tune your dosage as your doshas rebalance and lock in lasting relief.`
      : '',
    input.note?.trim() ? `\n*📝 Doctor's Note:* ${input.note.trim()}` : '',
    '',
    `Wishing you a swift and lasting recovery,\n*${input.doctorName || 'Ayurveez Connect'}*`,
  ].filter((line, i, arr) => {
    if (line !== '') return true;
    return i > 0 && arr[i - 1] !== '';
  });

  const encoded = encodeURIComponent(lines.join('\n'));
  return digits.length === 10
    ? `https://wa.me/91${digits}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

export function buildFollowUpReminderWhatsAppUrl(input: {
  appointment: Appointment;
  doctorName: string;
  doctorPhone?: string;
  followUpDate?: string;
}): string {
  const apt = input.appointment;
  const digits = (apt.whatsappNumber || apt.patientMobile || '')
    .replace(/\D/g, '')
    .slice(-10);
  const docPhone = (input.doctorPhone || '').trim();
  const orderUrl = buildAdminMedicineOrderWhatsAppUrl({
    patientName: apt.patientName,
    patientPhone: digits,
    doctorName: input.doctorName,
    bookingId: apt.bookingId || apt.appointmentId,
    medicines: [],
  });
  const lines = [
    `Namaste ${apt.patientName?.trim() || 'Patient'} ji,`,
    '',
    `We hope you are feeling better after your consultation with *${input.doctorName}*!`,
    input.followUpDate
      ? `This is a gentle reminder for your *follow-up review on ${formatDisplayDate(input.followUpDate)}*.`
      : `This is a gentle reminder to book your *follow-up review* so we can track your recovery and adjust your medicines on time.`,
    apt.bookingId ? `*Previous Booking ID:* ${apt.bookingId}` : '',
    '',
    `Consistency matters in Ayurveda — continuing your medicines and completing your review ensures your root cause heals completely.`,
    `*Order Refill Medicines (WhatsApp +91 ${AYURVEEZ_ADMIN_ORDER_WHATSAPP}):* ${orderUrl}`,
    docPhone ? `*Clinic Contact:* ${docPhone}` : '',
    '',
    `Warm regards,\n*${input.doctorName}*\nAyurveez Connect`,
  ].filter((line, i, arr) => {
    if (line !== '') return true;
    return i > 0 && arr[i - 1] !== '';
  });

  const encoded = encodeURIComponent(lines.join('\n'));
  return digits.length === 10
    ? `https://wa.me/91${digits}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

export function buildAppointmentReminderWhatsAppUrl(input: {
  appointment: Appointment;
  doctorName: string;
  doctorPhone?: string;
  meetingLinkOverride?: string;
}): string {
  const apt = input.appointment;
  const digits = (apt.whatsappNumber || apt.patientMobile || '')
    .replace(/\D/g, '')
    .slice(-10);
  const linkOrPhone = (input.meetingLinkOverride ?? apt.consultationLink ?? '').trim();
  const docPhone = (input.doctorPhone || '').trim();
  const modeLabel =
    apt.consultationMode === 'online'
      ? `Online (${apt.onlineCallType === 'phone' ? 'Phone Call' : 'Video Call'})`
      : formatConsultationModeLabel(apt.consultationMode);

  const lines = [
    `Namaste ${apt.patientName?.trim() || 'Patient'} ji,`,
    '',
    `This is a reminder for your upcoming appointment with *${input.doctorName}* on *${formatDisplayDate(apt.date)}* at *${apt.slot}*.`,
    `*Mode:* ${modeLabel}`,
    apt.bookingId ? `*Booking ID:* ${apt.bookingId}` : '',
    linkOrPhone
      ? `*Meeting Link / Call Number:* ${linkOrPhone}`
      : apt.consultationMode === 'online'
        ? '*Meeting Link / Call Number:* Will be shared shortly before your slot.'
        : '',
    apt.consultationMode !== 'online' && apt.clinicName
      ? `*Clinic:* ${apt.clinicName}${apt.clinicAddress ? `, ${apt.clinicAddress}` : ''}`
      : '',
    docPhone ? `*Doctor Contact:* ${docPhone}` : '',
    '',
    `Please be ready 5 minutes early.\nRegards,\n*${input.doctorName}*${docPhone ? `\nPh: ${docPhone}` : ''}\nAyurveez Connect`,
  ].filter((line, i, arr) => {
    if (line !== '') return true;
    return i > 0 && arr[i - 1] !== '';
  });

  const encoded = encodeURIComponent(lines.join('\n'));
  return digits.length === 10
    ? `https://wa.me/91${digits}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

