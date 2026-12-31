import React, { useEffect, useState } from 'react';
import {
  Building2,
  CreditCard,
  Globe,
  ImagePlus,
  Info,
  MessageCircle,
  Plus,
  Save,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  X,
  CheckCircle2,
  AlertTriangle,
  Leaf,
  Edit3,
  Palette,
  Sparkles,
  Brain,
} from 'lucide-react';
import { AdminDiagnosticMemoryPanel } from './AdminDiagnosticMemoryPanel';
import { useAuth } from '../contexts/AuthContext';
import { useSiteConfig } from '../contexts/SiteConfigContext';
import {
  adminUpdatePlatformSettings,
  deleteAdminStaffMember,
  getPlatformSettings,
  listAdminStaffForAdmin,
  pushGatewaySyncEvent,
  saveAdminStaffMember,
} from '../lib/firestoreService';
import {
  ADMIN_PAGE_OPTIONS,
  AI_PROVIDER_OPTIONS,
  AYURVEEZ_PAY_CONFIG,
  AYURVEEZ_PAYMENT_DETAILS,
  AYURVEEZ_SUPPORT_WHATSAPP,
  normalizeDriveOrImageUrl,
  normalizeIndianPhone10,
  WEBSITE_THEMES,
  type AdminPageKey,
  type AdminStaffRecord,
  type AdminStaffRole,
  type AiProviderId,
  type PlatformSettings,
  type SocialLinkItem,
  type SocialPlatform,
  type WebsiteThemeId,
} from '../lib/types';
import {
  fetchAiProvidersStatus,
  type AiProviderStatusItem,
} from '../services/geminiMedical';

type SettingsTopicId =
  | 'identity'
  | 'theme'
  | 'hero'
  | 'about'
  | 'contact'
  | 'social'
  | 'payment'
  | 'ai'
  | 'memory'
  | 'staff';

const TOPICS: Array<{
  id: SettingsTopicId;
  label: string;
  desc: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'identity',
    label: 'Website & Logo',
    desc: 'Brand name, title & logo',
    icon: <Building2 className="w-4 h-4" />,
  },
  {
    id: 'theme',
    label: 'Color Theme',
    desc: 'Global colors for all users',
    icon: <Palette className="w-4 h-4" />,
  },
  {
    id: 'hero',
    label: 'Hero Section',
    desc: 'Headline, copy & hero image',
    icon: <ImagePlus className="w-4 h-4" />,
  },
  {
    id: 'about',
    label: 'About Section',
    desc: 'Mission text & story',
    icon: <Info className="w-4 h-4" />,
  },
  {
    id: 'contact',
    label: 'Contact & WhatsApp',
    desc: 'Admin WhatsApp, email & hours',
    icon: <MessageCircle className="w-4 h-4" />,
  },
  {
    id: 'social',
    label: 'Social Media',
    desc: 'Instagram, YouTube & links',
    icon: <Share2 className="w-4 h-4" />,
  },
  {
    id: 'payment',
    label: 'Payment & Bank',
    desc: 'Fee %, UPI & bank account',
    icon: <CreditCard className="w-4 h-4" />,
  },
  {
    id: 'ai',
    label: 'AI Engine & Fallback',
    desc: 'Gemini default & multi-AI toggle',
    icon: <Sparkles className="w-4 h-4" />,
  },
  {
    id: 'memory',
    label: 'Diagnostic Memory',
    desc: 'Review & export AI learnings',
    icon: <Brain className="w-4 h-4" />,
  },
  {
    id: 'staff',
    label: 'Staff & Roles',
    desc: 'Managers & read-only access',
    icon: <ShieldCheck className="w-4 h-4" />,
  },
];

const SOCIAL_PLATFORMS: Array<{ value: SocialPlatform; label: string }> = [
  { value: 'instagram', label: 'Instagram' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'twitter', label: 'Twitter / X' },
  { value: 'linkedin', label: 'LinkedIn' },
  { value: 'telegram', label: 'Telegram' },
  { value: 'website', label: 'Website / Blog' },
];

async function compressImageFile(
  file: File,
  maxDim: number,
  maxChars: number,
  preserveTransparency = false
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image file (PNG, JPG, WebP, or GIF).');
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
    el.onerror = () => reject(new Error('Could not decode the selected image.'));
    el.src = rawDataUrl;
  });

  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  if (w > maxDim || h > maxDim) {
    const scale = maxDim / Math.max(w, h);
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image processing unavailable in this browser.');

  if (!preserveTransparency) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(img, 0, 0, w, h);

  if (preserveTransparency) {
    const pngUrl = canvas.toDataURL('image/png');
    if (pngUrl.length <= maxChars) return pngUrl;
    const webpUrl = canvas.toDataURL('image/webp', 0.85);
    if (webpUrl.length <= maxChars) return webpUrl;
    const webpSmall = canvas.toDataURL('image/webp', 0.65);
    if (webpSmall.length <= maxChars) return webpSmall;
  }

  let jpegUrl = canvas.toDataURL('image/jpeg', 0.82);
  if (jpegUrl.length > maxChars) {
    jpegUrl = canvas.toDataURL('image/jpeg', 0.62);
  }
  if (jpegUrl.length > maxChars) {
    jpegUrl = canvas.toDataURL('image/jpeg', 0.45);
  }
  if (jpegUrl.length > maxChars) {
    throw new Error('Image is still too large after compression. Please pick a smaller image.');
  }
  return jpegUrl;
}

const inputCls =
  'w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#D8CEB3] text-sm text-[#102A22] focus:outline-none focus:ring-2 focus:ring-[#0D3B2E]/20 focus:border-[#0D3B2E]';
const labelCls = 'block text-xs font-semibold text-[#355248] mb-1.5';

interface AdminSettingsPanelProps {
  onSaved?: (next: PlatformSettings) => void;
}

export const AdminSettingsPanel: React.FC<AdminSettingsPanelProps> = ({ onSaved }) => {
  const { user } = useAuth();
  const { refreshSiteConfig, updateSiteConfigLocal } = useSiteConfig();

  const [activeTopic, setActiveTopic] = useState<SettingsTopicId>('identity');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [logoUploading, setLogoUploading] = useState(false);
  const [heroUploading, setHeroUploading] = useState(false);

  const [form, setForm] = useState<{
    websiteName: string;
    websiteTitle: string;
    websiteLogoUrl: string;
    websiteTheme: WebsiteThemeId;
    businessName: string;
    websiteUrl: string;
    heroEyebrow: string;
    heroHeadline: string;
    heroTaglineHi: string;
    heroDescription: string;
    heroImageUrl: string;
    aboutEyebrow: string;
    aboutTitle: string;
    aboutParagraph1: string;
    aboutParagraph2: string;
    adminWhatsappNumber: string;
    contactPhone: string;
    supportEmail: string;
    contactAddress: string;
    contactHours: string;
    footerTagline: string;
    socialLinks: SocialLinkItem[];
    platformFeePct: string;
    upiId: string;
    accountName: string;
    bankName: string;
    accountNumber: string;
    ifscCode: string;
    gatewayBaseUrl: string;
    aiMultiProviderEnabled: boolean;
    aiPrimaryProvider: AiProviderId;
    aiEnabledProviders: AiProviderId[];
  }>({
    websiteName: AYURVEEZ_PAY_CONFIG.businessName,
    websiteTitle: 'Ayurveez Connect — Ayurvedic care, from home.',
    websiteLogoUrl: '',
    websiteTheme: 'forest',
    businessName: AYURVEEZ_PAY_CONFIG.businessName,
    websiteUrl: AYURVEEZ_PAY_CONFIG.websiteUrl,
    heroEyebrow: 'Ayurveez Teleconsultation',
    heroHeadline: 'Ayurvedic care, from home.',
    heroTaglineHi: 'आयुर्वेदिक उपचार, अब आपके घर से।',
    heroDescription: '',
    heroImageUrl: '',
    aboutEyebrow: 'Our Mission',
    aboutTitle: 'About Ayurveez Connect',
    aboutParagraph1: '',
    aboutParagraph2: '',
    adminWhatsappNumber: AYURVEEZ_SUPPORT_WHATSAPP,
    contactPhone: `+91-${AYURVEEZ_SUPPORT_WHATSAPP}`,
    supportEmail: AYURVEEZ_PAYMENT_DETAILS.supportEmail,
    contactAddress: '',
    contactHours: 'Mon – Sun · 9:00 AM – 8:00 PM IST',
    footerTagline: '',
    socialLinks: [],
    platformFeePct: String(AYURVEEZ_PAYMENT_DETAILS.defaultPlatformFeePct),
    upiId: AYURVEEZ_PAYMENT_DETAILS.upiId,
    accountName: AYURVEEZ_PAYMENT_DETAILS.accountName,
    bankName: AYURVEEZ_PAYMENT_DETAILS.bankName,
    accountNumber: AYURVEEZ_PAYMENT_DETAILS.accountNumber,
    ifscCode: AYURVEEZ_PAYMENT_DETAILS.ifscCode,
    gatewayBaseUrl: AYURVEEZ_PAY_CONFIG.baseUrl,
    aiMultiProviderEnabled: false,
    aiPrimaryProvider: 'gemini',
    aiEnabledProviders: ['gemini'],
  });

  // Safe read-only server AI env status (booleans only — never contains API keys)
  const [aiStatusList, setAiStatusList] = useState<AiProviderStatusItem[]>([]);
  const [aiStatusLoading, setAiStatusLoading] = useState(false);
  const [aiStatusErr, setAiStatusErr] = useState<string | null>(null);

  // Staff RBAC State
  const [staffList, setStaffList] = useState<AdminStaffRecord[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffSaving, setStaffSaving] = useState(false);
  const [staffDeleteTarget, setStaffDeleteTarget] = useState<AdminStaffRecord | null>(null);
  const [staffForm, setStaffForm] = useState<{
    email: string;
    role: AdminStaffRole;
    roleLabel: string;
    allowedPages: AdminPageKey[];
    active: boolean;
  }>({
    email: '',
    role: 'manager',
    roleLabel: '',
    allowedPages: ['dashboard'],
    active: true,
  });

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setError(null);
    window.setTimeout(() => setNotice((prev) => (prev === msg ? null : prev)), 4000);
  };

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const s = await getPlatformSettings();
        if (!active) return;
        setForm({
          websiteName: s.websiteName || AYURVEEZ_PAY_CONFIG.businessName,
          websiteTitle: s.websiteTitle || 'Ayurveez Connect — Ayurvedic care, from home.',
          websiteLogoUrl: s.websiteLogoUrl || '',
          websiteTheme: s.websiteTheme || 'forest',
          businessName: s.businessName || AYURVEEZ_PAY_CONFIG.businessName,
          websiteUrl: s.websiteUrl || AYURVEEZ_PAY_CONFIG.websiteUrl,
          heroEyebrow: s.heroEyebrow || 'Ayurveez Teleconsultation',
          heroHeadline: s.heroHeadline || 'Ayurvedic care, from home.',
          heroTaglineHi: s.heroTaglineHi || 'आयुर्वेदिक उपचार, अब आपके घर से।',
          heroDescription: s.heroDescription || '',
          heroImageUrl: s.heroImageUrl || '',
          aboutEyebrow: s.aboutEyebrow || 'Our Mission',
          aboutTitle: s.aboutTitle || 'About Ayurveez Connect',
          aboutParagraph1: s.aboutParagraph1 || '',
          aboutParagraph2: s.aboutParagraph2 || '',
          adminWhatsappNumber: s.adminWhatsappNumber || AYURVEEZ_SUPPORT_WHATSAPP,
          contactPhone: s.contactPhone || `+91-${AYURVEEZ_SUPPORT_WHATSAPP}`,
          supportEmail: s.supportEmail || AYURVEEZ_PAYMENT_DETAILS.supportEmail,
          contactAddress: s.contactAddress || '',
          contactHours: s.contactHours || 'Mon – Sun · 9:00 AM – 8:00 PM IST',
          footerTagline: s.footerTagline || '',
          socialLinks: Array.isArray(s.socialLinks) ? s.socialLinks : [],
          platformFeePct: String(s.platformFeePct ?? AYURVEEZ_PAYMENT_DETAILS.defaultPlatformFeePct),
          upiId: s.upiId || AYURVEEZ_PAYMENT_DETAILS.upiId,
          accountName: s.accountName || AYURVEEZ_PAYMENT_DETAILS.accountName,
          bankName: s.bankName || AYURVEEZ_PAYMENT_DETAILS.bankName,
          accountNumber: s.accountNumber || AYURVEEZ_PAYMENT_DETAILS.accountNumber,
          ifscCode: s.ifscCode || AYURVEEZ_PAYMENT_DETAILS.ifscCode,
          gatewayBaseUrl: s.gatewayBaseUrl || AYURVEEZ_PAY_CONFIG.baseUrl,
          aiMultiProviderEnabled: s.aiMultiProviderEnabled === true,
          aiPrimaryProvider: s.aiPrimaryProvider || 'gemini',
          aiEnabledProviders:
            Array.isArray(s.aiEnabledProviders) && s.aiEnabledProviders.length > 0
              ? s.aiEnabledProviders
              : ['gemini'],
        });
      } catch {
        if (active) setError('Could not load settings right now.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const loadAiStatus = async () => {
    setAiStatusLoading(true);
    setAiStatusErr(null);
    try {
      const res = await fetchAiProvidersStatus();
      setAiStatusList(res.providers);
    } catch (err) {
      setAiStatusErr(err instanceof Error ? err.message : 'Could not check server AI key status.');
    } finally {
      setAiStatusLoading(false);
    }
  };

  useEffect(() => {
    if (activeTopic === 'ai') {
      void loadAiStatus();
    }
  }, [activeTopic]);

  const loadStaff = async () => {
    setStaffLoading(true);
    try {
      const list = await listAdminStaffForAdmin();
      setStaffList(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load staff accounts.');
    } finally {
      setStaffLoading(false);
    }
  };

  useEffect(() => {
    if (activeTopic === 'staff') {
      void loadStaff();
    }
  }, [activeTopic]);

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoUploading(true);
    setError(null);
    try {
      const dataUrl = await compressImageFile(file, 320, 230000, true);
      setForm((prev) => ({ ...prev, websiteLogoUrl: dataUrl }));
      flashNotice('Logo ready — click "Save Changes" to publish it across the website.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not process logo image.');
    } finally {
      setLogoUploading(false);
    }
  };

  const handleHeroFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setHeroUploading(true);
    setError(null);
    try {
      const dataUrl = await compressImageFile(file, 1280, 480000, false);
      setForm((prev) => ({ ...prev, heroImageUrl: dataUrl }));
      flashNotice('Hero image ready — click "Save Changes" to update the homepage.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not process hero image.');
    } finally {
      setHeroUploading(false);
    }
  };

  const handleSaveSettings = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const pct = Number(form.platformFeePct);
    if (!Number.isFinite(pct) || pct < 0 || pct > 50) {
      setError('Platform fee percentage must be between 0% and 50%.');
      setActiveTopic('payment');
      return;
    }
    const cleanWa = normalizeIndianPhone10(form.adminWhatsappNumber);
    if (!cleanWa || cleanWa.length !== 10) {
      setError('Please enter a valid 10-digit Admin WhatsApp number.');
      setActiveTopic('contact');
      return;
    }
    if (!form.upiId.trim()) {
      setError('Please enter a valid UPI ID.');
      setActiveTopic('payment');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload: Partial<PlatformSettings> & { platformFeePct: number } = {
        platformFeePct: pct,
        websiteName: form.websiteName.trim() || AYURVEEZ_PAY_CONFIG.businessName,
        websiteTitle: form.websiteTitle.trim(),
        websiteLogoUrl: form.websiteLogoUrl.trim(),
        websiteTheme: form.websiteTheme,
        businessName: form.businessName.trim() || AYURVEEZ_PAY_CONFIG.businessName,
        websiteUrl: form.websiteUrl.trim() || AYURVEEZ_PAY_CONFIG.websiteUrl,
        heroEyebrow: form.heroEyebrow.trim(),
        heroHeadline: form.heroHeadline.trim(),
        heroTaglineHi: form.heroTaglineHi.trim(),
        heroDescription: form.heroDescription.trim(),
        heroImageUrl: normalizeDriveOrImageUrl(form.heroImageUrl),
        aboutEyebrow: form.aboutEyebrow.trim(),
        aboutTitle: form.aboutTitle.trim(),
        aboutParagraph1: form.aboutParagraph1.trim(),
        aboutParagraph2: form.aboutParagraph2.trim(),
        adminWhatsappNumber: cleanWa,
        contactPhone: form.contactPhone.trim(),
        supportEmail: form.supportEmail.trim() || AYURVEEZ_PAYMENT_DETAILS.supportEmail,
        contactAddress: form.contactAddress.trim(),
        contactHours: form.contactHours.trim(),
        footerTagline: form.footerTagline.trim(),
        socialLinks: form.socialLinks
          .map((item) => ({
            platform: item.platform,
            label: (item.label || '').trim(),
            url: (item.url || '').trim(),
          }))
          .filter((item) => /^https?:\/\//i.test(item.url)),
        upiId: form.upiId.trim(),
        accountName: form.accountName.trim(),
        bankName: form.bankName.trim(),
        accountNumber: form.accountNumber.trim(),
        ifscCode: form.ifscCode.trim().toUpperCase(),
        gatewayBaseUrl: form.gatewayBaseUrl.trim() || AYURVEEZ_PAY_CONFIG.baseUrl,
        aiMultiProviderEnabled: form.aiMultiProviderEnabled,
        aiPrimaryProvider: form.aiPrimaryProvider,
        aiEnabledProviders: form.aiEnabledProviders.includes('gemini')
          ? form.aiEnabledProviders
          : ['gemini', ...form.aiEnabledProviders],
      };

      await adminUpdatePlatformSettings(
        payload,
        user?.email || AYURVEEZ_PAYMENT_DETAILS.supportEmail
      );
      updateSiteConfigLocal(payload);
      await refreshSiteConfig();
      onSaved?.(payload as PlatformSettings);
      void pushGatewaySyncEvent('settings.updated', {
        businessName: payload.businessName,
        platformFeePct: pct,
        upiId: payload.upiId,
      });
      flashNotice('Settings saved and published across the website.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = staffForm.email.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('Please enter a valid Google email address for the team member.');
      return;
    }
    if (staffForm.allowedPages.length === 0) {
      setError('Please select at least one page this person can access.');
      return;
    }
    setStaffSaving(true);
    setError(null);
    try {
      await saveAdminStaffMember({
        email,
        role: staffForm.role,
        roleLabel:
          staffForm.roleLabel.trim() ||
          (staffForm.role === 'manager' ? 'Manager' : 'Read Only'),
        allowedPages: staffForm.allowedPages,
        active: staffForm.active,
        adminEmail: user?.email || AYURVEEZ_PAYMENT_DETAILS.supportEmail,
        isNew: !staffList.some((s) => s.email.toLowerCase() === email),
      });
      await loadStaff();
      setStaffForm({
        email: '',
        role: 'manager',
        roleLabel: '',
        allowedPages: ['dashboard'],
        active: true,
      });
      flashNotice(`Saved ${staffForm.role === 'manager' ? 'Manager' : 'Read Only'} access for ${email}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save staff member.');
    } finally {
      setStaffSaving(false);
    }
  };

  const handleConfirmDeleteStaff = async () => {
    if (!staffDeleteTarget) return;
    setStaffSaving(true);
    try {
      await deleteAdminStaffMember(staffDeleteTarget.email);
      setStaffList((prev) => prev.filter((s) => s.email !== staffDeleteTarget.email));
      setStaffDeleteTarget(null);
      flashNotice(`Removed staff access for ${staffDeleteTarget.email}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove staff member.');
    } finally {
      setStaffSaving(false);
    }
  };

  const toggleStaffPage = (key: AdminPageKey) => {
    setStaffForm((prev) => ({
      ...prev,
      allowedPages: prev.allowedPages.includes(key)
        ? prev.allowedPages.filter((p) => p !== key)
        : [...prev.allowedPages, key],
    }));
  };

  const resolvedHeroPreview = normalizeDriveOrImageUrl(form.heroImageUrl);
  const resolvedLogoPreview = normalizeDriveOrImageUrl(form.websiteLogoUrl);

  if (loading) {
    return (
      <div className="p-8 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] space-y-3">
        <div className="h-7 w-48 rounded-lg bg-[#F2EBD9] animate-pulse" />
        <div className="h-44 rounded-xl bg-[#F2EBD9] animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Alerts */}
      {notice && (
        <div className="p-3.5 rounded-xl bg-[#E3EFEA] border border-[#1B6650]/30 text-sm text-[#0D3B2E] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#1B6650] shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-rose-700 hover:bg-rose-100 rounded p-0.5 cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Two-Column Layout: Left Topics Sidebar | Right Active Editor */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
        {/* Left Topics Navigation */}
        <aside className="md:col-span-4 lg:col-span-3 md:sticky md:top-20 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] p-2.5">
          <div className="hidden md:block px-3 pt-1.5 pb-2.5 border-b border-[#E4D9BE] mb-2">
            <h2 className="font-display text-xl font-semibold text-[#0D3B2E]">Settings</h2>
            <p className="text-[11px] text-[#4A645B]">Choose a topic to edit</p>
          </div>
          <nav className="flex md:flex-col gap-1 overflow-x-auto md:overflow-visible pb-1 md:pb-0">
            {TOPICS.map((t) => {
              const active = activeTopic === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setActiveTopic(t.id);
                    setError(null);
                  }}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left transition-colors shrink-0 md:shrink md:w-full cursor-pointer ${
                    active
                      ? 'bg-[#0D3B2E] text-[#FAF6EE]'
                      : 'text-[#102A22] hover:bg-[#F2EBD9]/80'
                  }`}
                >
                  <span className={active ? 'text-[#D8B45F]' : 'text-[#1B6650]'}>{t.icon}</span>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-semibold leading-tight whitespace-nowrap md:whitespace-normal">
                      {t.label}
                    </div>
                    <div
                      className={`hidden md:block text-[11px] leading-tight mt-0.5 truncate ${
                        active ? 'text-[#C8DBD3]' : 'text-[#5A736A]'
                      }`}
                    >
                      {t.desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Right Active Topic Panel */}
        <section className="md:col-span-8 lg:col-span-9 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] overflow-hidden">
          {activeTopic === 'memory' ? (
            <AdminDiagnosticMemoryPanel />
          ) : activeTopic !== 'staff' ? (
            <form onSubmit={(e) => void handleSaveSettings(e)} className="divide-y divide-[#E4D9BE]">
              {/* Panel Header */}
              <div className="px-5 sm:px-6 py-4 bg-[#FAF6EE] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-2xl font-semibold text-[#0D3B2E]">
                    {TOPICS.find((t) => t.id === activeTopic)?.label}
                  </h3>
                  <p className="text-xs text-[#4A645B]">
                    {TOPICS.find((t) => t.id === activeTopic)?.desc}
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={saving || logoUploading || heroUploading}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-4 h-4 text-[#D8B45F]" />
                  <span>{saving ? 'Saving...' : 'Save Changes'}</span>
                </button>
              </div>

              <div className="p-5 sm:p-6 space-y-5">
                {/* 0. GLOBAL COLOR THEME */}
                {activeTopic === 'theme' && (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-[#FAF6EE] border border-[#E4D9BE] text-xs text-[#355248] leading-relaxed">
                      Pick a color theme below to preview it live right away. Click{' '}
                      <strong className="text-[#0D3B2E]">Save Changes</strong> to apply the selected
                      theme globally across every page for all patients, doctors, and admins.
                      Printable prescriptions always remain clean white with dark ink.
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {WEBSITE_THEMES.map((theme) => {
                        const selected = form.websiteTheme === theme.id;
                        return (
                          <button
                            key={theme.id}
                            type="button"
                            onClick={() => {
                              setForm((prev) => ({ ...prev, websiteTheme: theme.id }));
                              if (typeof document !== 'undefined') {
                                document.documentElement.setAttribute('data-theme', theme.id);
                              }
                            }}
                            className={`text-left rounded-2xl border-2 overflow-hidden transition-all cursor-pointer bg-white ${
                              selected
                                ? 'border-[#0D3B2E] ring-2 ring-[#C49A3B]/50 shadow-md'
                                : 'border-[#E4D9BE] hover:border-[#0D3B2E]/50'
                            }`}
                          >
                            {/* Mini visual site preview */}
                            <div
                              className="p-3 space-y-2"
                              style={{ backgroundColor: theme.surface }}
                            >
                              <div
                                className="h-7 rounded-lg px-2.5 flex items-center justify-between"
                                style={{ backgroundColor: theme.primary }}
                              >
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full"
                                    style={{ backgroundColor: theme.accent }}
                                  />
                                  <span className="h-1.5 w-12 rounded-full bg-white/80" />
                                </div>
                                <span
                                  className="h-3 w-8 rounded"
                                  style={{ backgroundColor: theme.accent }}
                                />
                              </div>
                              <div
                                className="p-2.5 rounded-lg border flex items-center justify-between gap-2"
                                style={{
                                  backgroundColor: theme.card,
                                  borderColor: 'rgba(0,0,0,0.08)',
                                }}
                              >
                                <div className="space-y-1.5 flex-1">
                                  <div
                                    className="h-2 w-20 rounded-full"
                                    style={{ backgroundColor: theme.primary }}
                                  />
                                  <div className="h-1.5 w-14 rounded-full bg-black/20" />
                                </div>
                                <span
                                  className="px-2 py-1 rounded text-[9px] font-bold text-white"
                                  style={{ backgroundColor: theme.primaryHover }}
                                >
                                  Book
                                </span>
                              </div>
                            </div>

                            <div className="p-3.5 flex items-start justify-between gap-2 border-t border-[#ECE6D8]">
                              <div className="min-w-0">
                                <div className="text-sm font-bold text-[#102A22] flex items-center gap-1.5">
                                  <span className="truncate">{theme.name}</span>
                                </div>
                                <div className="text-[11px] text-[#5A736A] mt-0.5">
                                  {theme.subtitle}
                                </div>
                                <div className="flex items-center gap-1.5 mt-2">
                                  {[theme.primary, theme.primaryHover, theme.accent, theme.surface].map(
                                    (swatch, idx) => (
                                      <span
                                        key={idx}
                                        className="w-4 h-4 rounded-full border border-black/15"
                                        style={{ backgroundColor: swatch }}
                                        title={swatch}
                                      />
                                    )
                                  )}
                                </div>
                              </div>
                              {selected && (
                                <CheckCircle2 className="w-5 h-5 text-[#1B6650] shrink-0 mt-0.5" />
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 1. WEBSITE IDENTITY & LOGO */}
                {activeTopic === 'identity' && (
                  <div className="space-y-5">
                    {/* Logo Upload Card */}
                    <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E4D9BE] space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="text-sm font-bold text-[#0D3B2E]">Website Logo</div>
                          <p className="text-xs text-[#4A645B]">
                            Upload your logo from gallery or files (PNG, JPG, or WebP). Displays in the top bar, menu drawer, and footer.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-semibold cursor-pointer">
                            <Upload className="w-3.5 h-3.5 text-[#D8B45F]" />
                            <span>
                              {logoUploading
                                ? 'Processing...'
                                : resolvedLogoPreview
                                  ? 'Change Logo'
                                  : 'Upload from Gallery / Files'}
                            </span>
                            <input
                              type="file"
                              accept="image/*"
                              disabled={logoUploading}
                              onChange={(e) => void handleLogoFileChange(e)}
                              className="hidden"
                            />
                          </label>
                          {resolvedLogoPreview && (
                            <button
                              type="button"
                              onClick={() => setForm((p) => ({ ...p, websiteLogoUrl: '' }))}
                              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Remove</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Live Header & Footer Logo Preview */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="p-3.5 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] flex items-center gap-2.5">
                          {resolvedLogoPreview ? (
                            <img
                              src={resolvedLogoPreview}
                              alt="Logo preview on dark header"
                              className="h-9 w-9 rounded-lg object-contain bg-[#FAF6EE] p-0.5 border border-[#D8B45F]/40 shrink-0"
                            />
                          ) : (
                            <Leaf className="w-5 h-5 text-[#D8B45F] shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="font-display text-lg font-semibold truncate">
                              {form.websiteName || 'Ayurveez Connect'}
                            </div>
                            <div className="text-[10px] text-[#C8DBD3]">Dark Header Preview</div>
                          </div>
                        </div>

                        <div className="p-3.5 rounded-xl bg-[#FAF6EE] border border-[#E4D9BE] text-[#0D3B2E] flex items-center gap-2.5">
                          {resolvedLogoPreview ? (
                            <img
                              src={resolvedLogoPreview}
                              alt="Logo preview on light background"
                              className="h-9 w-9 rounded-lg object-contain bg-white p-0.5 border border-[#C49A3B]/40 shrink-0"
                            />
                          ) : (
                            <Leaf className="w-5 h-5 text-[#1B6650] shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="font-display text-lg font-semibold truncate">
                              {form.websiteName || 'Ayurveez Connect'}
                            </div>
                            <div className="text-[10px] text-[#4A645B]">Light Surface Preview</div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className={labelCls}>Website Brand Name</label>
                        <input
                          type="text"
                          maxLength={80}
                          value={form.websiteName}
                          onChange={(e) => setForm((p) => ({ ...p, websiteName: e.target.value }))}
                          placeholder="Ayurveez Connect"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Browser Tab Title (&lt;title&gt;)</label>
                        <input
                          type="text"
                          maxLength={140}
                          value={form.websiteTitle}
                          onChange={(e) => setForm((p) => ({ ...p, websiteTitle: e.target.value }))}
                          placeholder="Ayurveez Connect — Ayurvedic care, from home."
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Legal Business Name</label>
                        <input
                          type="text"
                          maxLength={120}
                          value={form.businessName}
                          onChange={(e) => setForm((p) => ({ ...p, businessName: e.target.value }))}
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Business Slug (Locked)</label>
                        <input
                          type="text"
                          disabled
                          value={AYURVEEZ_PAY_CONFIG.businessSlug}
                          className={`${inputCls} font-mono bg-[#F2EBD9] text-[#5A736A]`}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className={labelCls}>Public Website URL</label>
                        <input
                          type="url"
                          maxLength={240}
                          value={form.websiteUrl}
                          onChange={(e) => setForm((p) => ({ ...p, websiteUrl: e.target.value }))}
                          className={inputCls}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* 2. HERO SECTION */}
                {activeTopic === 'hero' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className={labelCls}>Eyebrow Text</label>
                        <input
                          type="text"
                          maxLength={80}
                          value={form.heroEyebrow}
                          onChange={(e) => setForm((p) => ({ ...p, heroEyebrow: e.target.value }))}
                          placeholder="Ayurveez Teleconsultation"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Hindi Subtitle</label>
                        <input
                          type="text"
                          maxLength={140}
                          value={form.heroTaglineHi}
                          onChange={(e) => setForm((p) => ({ ...p, heroTaglineHi: e.target.value }))}
                          placeholder="आयुर्वेदिक उपचार, अब आपके घर से।"
                          className={`${inputCls} font-devanagari`}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className={labelCls}>Main Headline</label>
                        <input
                          type="text"
                          maxLength={140}
                          value={form.heroHeadline}
                          onChange={(e) => setForm((p) => ({ ...p, heroHeadline: e.target.value }))}
                          placeholder="Ayurvedic care, from home."
                          className={inputCls}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className={labelCls}>Hero Description</label>
                        <textarea
                          rows={3}
                          maxLength={500}
                          value={form.heroDescription}
                          onChange={(e) =>
                            setForm((p) => ({ ...p, heroDescription: e.target.value }))
                          }
                          className={inputCls}
                        />
                      </div>
                    </div>

                    {/* Hero Image Upload or Google Drive URL */}
                    <div className="p-4 rounded-2xl bg-white border border-[#E4D9BE] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-[#0D3B2E]">Hero Image</div>
                          <p className="text-xs text-[#4A645B]">
                            Upload an image from your device OR paste a public Google Drive share link / image URL.
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-semibold cursor-pointer">
                            <Upload className="w-3.5 h-3.5 text-[#D8B45F]" />
                            <span>{heroUploading ? 'Processing...' : 'Upload Image'}</span>
                            <input
                              type="file"
                              accept="image/*"
                              disabled={heroUploading}
                              onChange={(e) => void handleHeroFileChange(e)}
                              className="hidden"
                            />
                          </label>
                          {form.heroImageUrl && (
                            <button
                              type="button"
                              onClick={() => setForm((p) => ({ ...p, heroImageUrl: '' }))}
                              className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold cursor-pointer"
                            >
                              Reset to Default
                            </button>
                          )}
                        </div>
                      </div>

                      <div>
                        <label className={labelCls}>Or paste Google Drive / Image URL</label>
                        <input
                          type="url"
                          value={
                            form.heroImageUrl.startsWith('data:') ? '' : form.heroImageUrl
                          }
                          onChange={(e) =>
                            setForm((p) => ({ ...p, heroImageUrl: e.target.value }))
                          }
                          placeholder="https://drive.google.com/file/d/.../view?usp=sharing"
                          className={inputCls}
                        />
                        {form.heroImageUrl.startsWith('data:') && (
                          <p className="text-[11px] text-[#1B6650] mt-1">
                            Using uploaded image file. Click &quot;Reset to Default&quot; to clear or upload another image.
                          </p>
                        )}
                      </div>

                      {resolvedHeroPreview && (
                        <div className="rounded-xl overflow-hidden border border-[#E4D9BE] bg-[#F2EBD9] max-h-60">
                          <img
                            src={resolvedHeroPreview}
                            alt="Hero preview"
                            referrerPolicy="no-referrer"
                            className="w-full h-56 object-cover object-center"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 3. ABOUT SECTION */}
                {activeTopic === 'about' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className={labelCls}>Section Eyebrow</label>
                        <input
                          type="text"
                          maxLength={80}
                          value={form.aboutEyebrow}
                          onChange={(e) => setForm((p) => ({ ...p, aboutEyebrow: e.target.value }))}
                          placeholder="Our Mission"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Section Title</label>
                        <input
                          type="text"
                          maxLength={120}
                          value={form.aboutTitle}
                          onChange={(e) => setForm((p) => ({ ...p, aboutTitle: e.target.value }))}
                          placeholder="About Ayurveez Connect"
                          className={inputCls}
                        />
                      </div>
                    </div>
                    <div>
                      <label className={labelCls}>Description Paragraph 1</label>
                      <textarea
                        rows={4}
                        maxLength={1200}
                        value={form.aboutParagraph1}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, aboutParagraph1: e.target.value }))
                        }
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Description Paragraph 2</label>
                      <textarea
                        rows={4}
                        maxLength={1200}
                        value={form.aboutParagraph2}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, aboutParagraph2: e.target.value }))
                        }
                        className={inputCls}
                      />
                    </div>
                  </div>
                )}

                {/* 4. CONTACT & ADMIN WHATSAPP */}
                {activeTopic === 'contact' && (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-[#E3EFEA] border border-[#1B6650]/30 space-y-2">
                      <label className="block text-xs font-bold uppercase tracking-wider text-[#0D3B2E]">
                        Admin WhatsApp Number (10 digits)
                      </label>
                      <input
                        type="tel"
                        required
                        maxLength={15}
                        value={form.adminWhatsappNumber}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, adminWhatsappNumber: e.target.value }))
                        }
                        placeholder="8271890090"
                        className={`${inputCls} font-mono font-bold text-base max-w-xs`}
                      />
                      <p className="text-xs text-[#2C4A3F]">
                        All medicine orders, doctor change requests, Contact &amp; FAQ buttons, Terms support links, and the footer WhatsApp link will automatically route to this number.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className={labelCls}>Display Support Phone</label>
                        <input
                          type="text"
                          maxLength={40}
                          value={form.contactPhone}
                          onChange={(e) => setForm((p) => ({ ...p, contactPhone: e.target.value }))}
                          placeholder="+91-8271890090"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Support Email</label>
                        <input
                          type="email"
                          maxLength={200}
                          value={form.supportEmail}
                          onChange={(e) => setForm((p) => ({ ...p, supportEmail: e.target.value }))}
                          className={inputCls}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className={labelCls}>Clinic / Office Address</label>
                        <input
                          type="text"
                          maxLength={300}
                          value={form.contactAddress}
                          onChange={(e) =>
                            setForm((p) => ({ ...p, contactAddress: e.target.value }))
                          }
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Support Hours</label>
                        <input
                          type="text"
                          maxLength={120}
                          value={form.contactHours}
                          onChange={(e) => setForm((p) => ({ ...p, contactHours: e.target.value }))}
                          placeholder="Mon – Sun · 9:00 AM – 8:00 PM IST"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Footer Brand Tagline</label>
                        <input
                          type="text"
                          maxLength={300}
                          value={form.footerTagline}
                          onChange={(e) =>
                            setForm((p) => ({ ...p, footerTagline: e.target.value }))
                          }
                          className={inputCls}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* 5. SOCIAL MEDIA */}
                {activeTopic === 'social' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-[#4A645B]">
                        Add your social media accounts (up to 10). Icons appear automatically in the redesigned footer.
                      </p>
                      <button
                        type="button"
                        disabled={form.socialLinks.length >= 10}
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            socialLinks: [
                              ...p.socialLinks,
                              { platform: 'instagram', label: '', url: 'https://' },
                            ],
                          }))
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <Plus className="w-3.5 h-3.5 text-[#D8B45F]" />
                        <span>Add Account</span>
                      </button>
                    </div>

                    {form.socialLinks.length === 0 ? (
                      <div className="p-8 rounded-xl border border-dashed border-[#D8CEB3] bg-white text-center text-xs text-[#5A736A]">
                        No social media accounts added yet. Click &quot;Add Account&quot; to add Instagram, YouTube, Facebook, and more.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {form.socialLinks.map((item, idx) => (
                          <div
                            key={idx}
                            className="p-3.5 rounded-xl bg-white border border-[#E4D9BE] grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
                          >
                            <div className="sm:col-span-3">
                              <select
                                value={item.platform}
                                onChange={(e) =>
                                  setForm((p) => ({
                                    ...p,
                                    socialLinks: p.socialLinks.map((x, i) =>
                                      i === idx
                                        ? { ...x, platform: e.target.value as SocialPlatform }
                                        : x
                                    ),
                                  }))
                                }
                                className={inputCls}
                              >
                                {SOCIAL_PLATFORMS.map((sp) => (
                                  <option key={sp.value} value={sp.value}>
                                    {sp.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="sm:col-span-3">
                              <input
                                type="text"
                                maxLength={40}
                                value={item.label || ''}
                                onChange={(e) =>
                                  setForm((p) => ({
                                    ...p,
                                    socialLinks: p.socialLinks.map((x, i) =>
                                      i === idx ? { ...x, label: e.target.value } : x
                                    ),
                                  }))
                                }
                                placeholder="Label (optional)"
                                className={inputCls}
                              />
                            </div>
                            <div className="sm:col-span-5 flex items-center gap-2">
                              <Globe className="w-4 h-4 text-[#9E7420] shrink-0 hidden sm:block" />
                              <input
                                type="url"
                                maxLength={300}
                                value={item.url}
                                onChange={(e) =>
                                  setForm((p) => ({
                                    ...p,
                                    socialLinks: p.socialLinks.map((x, i) =>
                                      i === idx ? { ...x, url: e.target.value } : x
                                    ),
                                  }))
                                }
                                placeholder="https://instagram.com/..."
                                className={inputCls}
                              />
                            </div>
                            <div className="sm:col-span-1 flex justify-end">
                              <button
                                type="button"
                                onClick={() =>
                                  setForm((p) => ({
                                    ...p,
                                    socialLinks: p.socialLinks.filter((_, i) => i !== idx),
                                  }))
                                }
                                aria-label="Remove social account"
                                className="p-2 rounded-lg text-rose-700 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 6. PAYMENT, BANK & UPI */}
                {activeTopic === 'payment' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={labelCls}>Platform Fee (%)</label>
                      <input
                        type="number"
                        min={0}
                        max={50}
                        step="0.1"
                        required
                        value={form.platformFeePct}
                        onChange={(e) => setForm((p) => ({ ...p, platformFeePct: e.target.value }))}
                        className={`${inputCls} font-mono font-bold`}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>UPI ID</label>
                      <input
                        type="text"
                        required
                        maxLength={100}
                        value={form.upiId}
                        onChange={(e) => setForm((p) => ({ ...p, upiId: e.target.value }))}
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Account Holder Name</label>
                      <input
                        type="text"
                        required
                        maxLength={120}
                        value={form.accountName}
                        onChange={(e) => setForm((p) => ({ ...p, accountName: e.target.value }))}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Bank Name</label>
                      <input
                        type="text"
                        required
                        maxLength={120}
                        value={form.bankName}
                        onChange={(e) => setForm((p) => ({ ...p, bankName: e.target.value }))}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Account Number</label>
                      <input
                        type="text"
                        required
                        maxLength={40}
                        value={form.accountNumber}
                        onChange={(e) => setForm((p) => ({ ...p, accountNumber: e.target.value }))}
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>IFSC Code</label>
                      <input
                        type="text"
                        required
                        maxLength={20}
                        value={form.ifscCode}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, ifscCode: e.target.value.toUpperCase() }))
                        }
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                  </div>
                )}

                {activeTopic === 'ai' && (
                  <div className="space-y-5">
                    <div className="p-4 rounded-2xl bg-white border border-[#E4D9BE] flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-sm font-bold text-[#0D3B2E]">
                          Enable Multi-AI Fallback for Doctors
                        </div>
                        <p className="text-xs text-[#4A645B] max-w-xl">
                          When <strong>OFF</strong>, doctors strictly use <strong>Google Gemini</strong> only. Turn <strong>ON</strong> to allow backup AI providers when Gemini is busy, rate-limited, or times out.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={form.aiMultiProviderEnabled}
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            aiMultiProviderEnabled: !p.aiMultiProviderEnabled,
                            aiPrimaryProvider: p.aiMultiProviderEnabled
                              ? 'gemini'
                              : p.aiPrimaryProvider,
                          }))
                        }
                        className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                          form.aiMultiProviderEnabled ? 'bg-[#1B6650]' : 'bg-stone-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                            form.aiMultiProviderEnabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    {form.aiMultiProviderEnabled && (
                      <div className="p-4 rounded-2xl bg-white border border-[#E4D9BE] space-y-4">
                        <div>
                          <label className={labelCls}>Primary (First Choice) AI Engine</label>
                          <select
                            value={form.aiPrimaryProvider}
                            onChange={(e) => {
                              const nextPrimary = e.target.value as AiProviderId;
                              setForm((p) => ({
                                ...p,
                                aiPrimaryProvider: nextPrimary,
                                aiEnabledProviders: p.aiEnabledProviders.includes(nextPrimary)
                                  ? p.aiEnabledProviders
                                  : [...p.aiEnabledProviders, nextPrimary],
                              }));
                            }}
                            className={inputCls}
                          >
                            {AI_PROVIDER_OPTIONS.map((opt) => {
                              const st = aiStatusList.find((x) => x.id === opt.id);
                              return (
                                <option key={opt.id} value={opt.id}>
                                  {opt.label} {opt.freeTier ? '(Free tier available)' : '(Paid API)'}{' '}
                                  {st ? (st.configured ? '— Ready' : '— Env key not set') : ''}
                                </option>
                              );
                            })}
                          </select>
                        </div>

                        <div className="space-y-2">
                          <label className={labelCls}>Allowed Backup AI Providers</label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {AI_PROVIDER_OPTIONS.map((opt) => {
                              const st = aiStatusList.find((x) => x.id === opt.id);
                              const isGemini = opt.id === 'gemini';
                              const checked = isGemini || form.aiEnabledProviders.includes(opt.id);
                              return (
                                <label
                                  key={opt.id}
                                  className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs cursor-pointer transition-colors ${
                                    checked
                                      ? 'bg-[#E3EFEA]/60 border-[#1B6650]/40'
                                      : 'bg-[#FAF6EE] border-[#E4D9BE]'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    disabled={isGemini}
                                    checked={checked}
                                    onChange={() => {
                                      setForm((p) => {
                                        const exists = p.aiEnabledProviders.includes(opt.id);
                                        const nextList = exists
                                          ? p.aiEnabledProviders.filter((x) => x !== opt.id)
                                          : [...p.aiEnabledProviders, opt.id];
                                        return {
                                          ...p,
                                          aiEnabledProviders: nextList.includes('gemini')
                                            ? nextList
                                            : ['gemini', ...nextList],
                                          aiPrimaryProvider:
                                            exists && p.aiPrimaryProvider === opt.id
                                              ? 'gemini'
                                              : p.aiPrimaryProvider,
                                        };
                                      });
                                    }}
                                    className="mt-0.5 accent-[#0D3B2E]"
                                  />
                                  <div className="min-w-0">
                                    <div className="font-bold text-[#0D3B2E] flex flex-wrap items-center gap-1.5">
                                      <span>{opt.label}</span>
                                      {opt.freeTier && (
                                        <span className="text-[9.5px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                                          Free Tier
                                        </span>
                                      )}
                                      {isGemini && (
                                        <span className="text-[9.5px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#0D3B2E] text-[#FAF6EE]">
                                          Default
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[11px] text-[#5A736A] mt-0.5">{opt.note}</p>
                                    {st && (
                                      <p
                                        className={`text-[10.5px] font-semibold mt-1 ${
                                          st.configured ? 'text-[#1B6650]' : 'text-amber-800'
                                        }`}
                                      >
                                        {st.configured
                                          ? `Server key configured (${st.envVar})`
                                          : `Not set yet on server (${st.envVar})`}
                                      </p>
                                    )}
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="p-4 rounded-2xl bg-[#FAF6EE] border border-[#E4D9BE] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold uppercase tracking-wider text-[#355248]">
                            Server API Key Status (Read-Only)
                          </div>
                          <p className="text-[11px] text-[#5A736A]">
                            For security, API keys are stored only as server environment secrets — never inside the browser or database.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void loadAiStatus()}
                          disabled={aiStatusLoading}
                          className="px-3 py-1.5 rounded-lg border border-[#E4D9BE] bg-white text-xs font-semibold text-[#0D3B2E] cursor-pointer hover:bg-[#E3EFEA] disabled:opacity-50"
                        >
                          {aiStatusLoading ? 'Checking...' : 'Refresh Status'}
                        </button>
                      </div>

                      {aiStatusErr && (
                        <div className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg p-2.5">
                          {aiStatusErr}
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {(aiStatusList.length > 0
                          ? aiStatusList
                          : AI_PROVIDER_OPTIONS.map((o) => ({
                              ...o,
                              configured: false,
                              model: '',
                            }))
                        ).map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-[#E4D9BE] text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-[#0D3B2E] truncate">
                                {item.label}
                              </div>
                              <div className="font-mono text-[10px] text-[#5A736A]">
                                {item.envVar}
                              </div>
                            </div>
                            <span
                              className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                item.configured
                                  ? 'bg-[#E3EFEA] text-[#1B6650]'
                                  : 'bg-stone-100 text-stone-600'
                              }`}
                            >
                              {item.configured ? 'Configured' : 'Not set'}
                            </span>
                          </div>
                        ))}
                      </div>
                      <p className="text-[11px] text-[#4A645B] leading-relaxed">
                        To add a backup key, open your hosting / AI Studio environment secrets and add{' '}
                        <code className="font-mono bg-white px-1 py-0.5 rounded border border-[#E4D9BE]">
                          GROQ_API_KEY
                        </code>{' '}
                        (free tier, fastest),{' '}
                        <code className="font-mono bg-white px-1 py-0.5 rounded border border-[#E4D9BE]">
                          OPENROUTER_API_KEY
                        </code>{' '}
                        (free models),{' '}
                        <code className="font-mono bg-white px-1 py-0.5 rounded border border-[#E4D9BE]">
                          ANTHROPIC_API_KEY
                        </code>
                        , or{' '}
                        <code className="font-mono bg-white px-1 py-0.5 rounded border border-[#E4D9BE]">
                          OPENAI_API_KEY
                        </code>
                        . Click <strong>Save Changes</strong> after adjusting your toggle.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </form>
          ) : (
            /* 7. STAFF & ROLES (RBAC) */
            <div className="divide-y divide-[#E4D9BE]">
              <div className="px-5 sm:px-6 py-4 bg-[#FAF6EE]">
                <h3 className="font-display text-2xl font-semibold text-[#0D3B2E]">
                  Staff &amp; Role Access
                </h3>
                <p className="text-xs text-[#4A645B]">
                  Add Google emails for your team. Choose <strong>Manager</strong> (can edit selected pages) or <strong>Read Only</strong> (view only), and name their role (e.g., Accountant).
                </p>
              </div>

              <div className="p-5 sm:p-6 space-y-6">
                <form
                  onSubmit={(e) => void handleSaveStaff(e)}
                  className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E4D9BE] space-y-4"
                >
                  <div className="flex items-center gap-2 text-sm font-bold text-[#0D3B2E]">
                    <UserPlus className="w-4 h-4 text-[#1B6650]" />
                    <span>Add / Update Team Member</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={labelCls}>Google Email Address</label>
                      <input
                        type="email"
                        required
                        value={staffForm.email}
                        onChange={(e) => setStaffForm((p) => ({ ...p, email: e.target.value }))}
                        placeholder="accountant@example.com"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Role Label (Name)</label>
                      <input
                        type="text"
                        maxLength={50}
                        value={staffForm.roleLabel}
                        onChange={(e) => setStaffForm((p) => ({ ...p, roleLabel: e.target.value }))}
                        placeholder="e.g. Accountant, Dispatch Lead, Support"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  {/* Role Type Radio */}
                  <div className="space-y-2">
                    <div className={labelCls}>Permission Level</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {(
                        [
                          {
                            id: 'manager' as AdminStaffRole,
                            title: 'Manager (Can Edit)',
                            desc: 'Can view and edit records on selected pages below.',
                          },
                          {
                            id: 'readonly' as AdminStaffRole,
                            title: 'Read Only (View Only)',
                            desc: 'Can only view selected pages — edit and delete buttons stay locked.',
                          },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setStaffForm((p) => ({ ...p, role: opt.id }))}
                          className={`p-3.5 rounded-xl border text-left cursor-pointer transition-colors ${
                            staffForm.role === opt.id
                              ? 'bg-[#0D3B2E] text-[#FAF6EE] border-[#0D3B2E]'
                              : 'bg-[#FAF6EE] text-[#102A22] border-[#E4D9BE] hover:border-[#0D3B2E]/40'
                          }`}
                        >
                          <div className="text-sm font-semibold">{opt.title}</div>
                          <div
                            className={`text-[11px] mt-0.5 ${
                              staffForm.role === opt.id ? 'text-[#C8DBD3]' : 'text-[#4A645B]'
                            }`}
                          >
                            {opt.desc}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Allowed Pages Checkboxes */}
                  <div className="space-y-2">
                    <div className={labelCls}>
                      Pages Accessible to This {staffForm.role === 'manager' ? 'Manager' : 'Read Only Member'}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {ADMIN_PAGE_OPTIONS.map((pg) => {
                        const checked = staffForm.allowedPages.includes(pg.key);
                        return (
                          <label
                            key={pg.key}
                            className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                              checked
                                ? 'bg-[#E3EFEA] border-[#1B6650]/50'
                                : 'bg-[#FAF6EE] border-[#E4D9BE]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleStaffPage(pg.key)}
                              className="mt-0.5 accent-[#0D3B2E]"
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-[#0D3B2E]">{pg.label}</div>
                              <div className="text-[11px] text-[#4A645B] leading-snug">
                                {pg.description}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0D3B2E] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={staffForm.active}
                        onChange={(e) => setStaffForm((p) => ({ ...p, active: e.target.checked }))}
                        className="accent-[#0D3B2E]"
                      />
                      <span>Account active</span>
                    </label>
                    <button
                      type="submit"
                      disabled={staffSaving}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-4 h-4 text-[#D8B45F]" />
                      <span>{staffSaving ? 'Saving...' : 'Save Staff Access'}</span>
                    </button>
                  </div>
                </form>

                {/* Existing Staff List */}
                <div className="space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#9E7420]">
                    Authorized Team Members ({staffList.length})
                  </div>
                  {staffLoading ? (
                    <div className="h-24 rounded-xl bg-[#F2EBD9] animate-pulse" />
                  ) : staffList.length === 0 ? (
                    <div className="p-6 rounded-xl border border-dashed border-[#D8CEB3] bg-white text-center text-xs text-[#5A736A]">
                      No team members added yet. Add an email above to grant Manager or Read Only access.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {staffList.map((member) => (
                        <div
                          key={member.email}
                          className="p-4 rounded-xl bg-white border border-[#E4D9BE] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-sm text-[#0D3B2E] break-all">
                                {member.email}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wider ${
                                  member.role === 'manager'
                                    ? 'bg-[#E3EFEA] border-[#1B6650]/40 text-[#0D3B2E]'
                                    : 'bg-[#FDF4DF] border-[#C49A3B]/40 text-[#7A570F]'
                                }`}
                              >
                                {member.roleLabel || member.role} ·{' '}
                                {member.role === 'manager' ? 'Manager' : 'Read Only'}
                              </span>
                              {!member.active && (
                                <span className="px-2 py-0.5 rounded-md border border-slate-300 bg-slate-100 text-slate-600 text-[10px] font-bold uppercase">
                                  Paused
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#4A645B]">
                              Pages:{' '}
                              {member.allowedPages
                                .map(
                                  (k) =>
                                    ADMIN_PAGE_OPTIONS.find((opt) => opt.key === k)?.label || k
                                )
                                .join(', ')}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setStaffForm({
                                  email: member.email,
                                  role: member.role,
                                  roleLabel: member.roleLabel || '',
                                  allowedPages: [...member.allowedPages],
                                  active: member.active,
                                })
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#0D3B2E]/30 text-[#0D3B2E] text-xs font-semibold cursor-pointer hover:bg-[#FAF6EE]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setStaffDeleteTarget(member)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Remove</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Delete Staff Confirmation Modal */}
      {staffDeleteTarget && (
        <div className="fixed inset-0 z-50 bg-[#09261E]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E4D9BE] p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-xl font-semibold text-[#0D3B2E]">
                    Remove staff access?
                  </h3>
                  <p className="text-xs text-[#4A645B] mt-1 leading-relaxed">
                    <strong className="text-[#0D3B2E]">{staffDeleteTarget.email}</strong> will immediately lose access to all assigned admin pages.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStaffDeleteTarget(null)}
                className="p-1 rounded-lg border border-[#E4D9BE] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#ECE6D8]">
              <button
                type="button"
                onClick={() => setStaffDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-[#E4D9BE] text-xs font-semibold text-[#0D3B2E] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={staffSaving}
                onClick={() => void handleConfirmDeleteStaff()}
                className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {staffSaving ? 'Removing...' : 'Remove Access'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
