import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { getPlatformSettings } from '../lib/firestoreService';
import {
  AYURVEEZ_PAY_CONFIG,
  AYURVEEZ_PAYMENT_DETAILS,
  AYURVEEZ_SUPPORT_WHATSAPP,
  normalizeDriveOrImageUrl,
  setActiveAdminWhatsapp,
  type PlatformSettings,
} from '../lib/types';

export const DEFAULT_SITE_CONFIG: PlatformSettings = {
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
};

interface SiteConfigContextValue {
  config: PlatformSettings;
  logoUrl: string;
  heroImageResolvedUrl: string;
  loaded: boolean;
  refreshSiteConfig: () => Promise<void>;
  updateSiteConfigLocal: (next: Partial<PlatformSettings>) => void;
}

const SiteConfigContext = createContext<SiteConfigContextValue | null>(null);

function applyRuntimeSideEffects(next: PlatformSettings) {
  setActiveAdminWhatsapp(next.adminWhatsappNumber || AYURVEEZ_SUPPORT_WHATSAPP);
  if (typeof document !== 'undefined') {
    const title = (next.websiteTitle || '').trim();
    if (title) {
      document.title = title;
    } else if (next.websiteName) {
      document.title = `${next.websiteName} — Ayurvedic care, from home.`;
    }
    const validTheme =
      next.websiteTheme === 'sandalwood' ||
      next.websiteTheme === 'tulsi' ||
      next.websiteTheme === 'lotus' ||
      next.websiteTheme === 'neem'
        ? next.websiteTheme
        : 'forest';
    document.documentElement.setAttribute('data-theme', validTheme);
  }
}

export const SiteConfigProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [config, setConfig] = useState<PlatformSettings>(DEFAULT_SITE_CONFIG);
  const [loaded, setLoaded] = useState(false);

  const refreshSiteConfig = useCallback(async () => {
    try {
      const next = await getPlatformSettings();
      setConfig(next);
      applyRuntimeSideEffects(next);
    } catch {
      applyRuntimeSideEffects(DEFAULT_SITE_CONFIG);
    } finally {
      setLoaded(true);
    }
  }, []);

  const updateSiteConfigLocal = useCallback((partial: Partial<PlatformSettings>) => {
    setConfig((prev) => {
      const merged = { ...prev, ...partial };
      applyRuntimeSideEffects(merged);
      return merged;
    });
  }, []);

  useEffect(() => {
    applyRuntimeSideEffects(DEFAULT_SITE_CONFIG);
    void refreshSiteConfig();
  }, [refreshSiteConfig]);

  const logoUrl = normalizeDriveOrImageUrl(config.websiteLogoUrl || '');
  const heroImageResolvedUrl = normalizeDriveOrImageUrl(config.heroImageUrl || '');

  return (
    <SiteConfigContext.Provider
      value={{
        config,
        logoUrl,
        heroImageResolvedUrl,
        loaded,
        refreshSiteConfig,
        updateSiteConfigLocal,
      }}
    >
      {children}
    </SiteConfigContext.Provider>
  );
};

export function useSiteConfig(): SiteConfigContextValue {
  const ctx = useContext(SiteConfigContext);
  if (!ctx) {
    return {
      config: DEFAULT_SITE_CONFIG,
      logoUrl: '',
      heroImageResolvedUrl: '',
      loaded: false,
      refreshSiteConfig: async () => {},
      updateSiteConfigLocal: () => {},
    };
  }
  return ctx;
}
