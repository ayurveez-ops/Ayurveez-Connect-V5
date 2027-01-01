import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  ShieldAlert,
  LogIn,
  X,
  Lock,
  LogOut,
  MapPin,
  Phone,
  Mail,
  Leaf,
  Clock,
  MessageCircle,
  Instagram,
  Facebook,
  Youtube,
  Twitter,
  Linkedin,
  Send,
  Globe,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { SiteConfigProvider, useSiteConfig } from './contexts/SiteConfigContext';
import { ShellHeader, type AppRoute } from './components/ShellHeader';
import { HomePage } from './components/HomePage';
import { LegalPage } from './components/LegalPages';
import { getCopy } from './lib/i18n';
import {
  AYURVEEZ_SUPPORT_EMAIL,
  AYURVEEZ_SUPPORT_WHATSAPP,
  getDoctorProfilePath,
  isAppointmentConfirmed,
  type Appointment,
  type SocialPlatform,
} from './lib/types';

function renderSocialIcon(platform: SocialPlatform) {
  switch (platform) {
    case 'instagram':
      return <Instagram className="w-4 h-4" />;
    case 'facebook':
      return <Facebook className="w-4 h-4" />;
    case 'youtube':
      return <Youtube className="w-4 h-4" />;
    case 'twitter':
      return <Twitter className="w-4 h-4" />;
    case 'linkedin':
      return <Linkedin className="w-4 h-4" />;
    case 'telegram':
      return <Send className="w-4 h-4" />;
    default:
      return <Globe className="w-4 h-4" />;
  }
}

const FindDoctorView = lazy(() =>
  import('./components/FindDoctorView').then((m) => ({ default: m.FindDoctorView }))
);
const DoctorRegistrationView = lazy(() =>
  import('./components/DoctorRegistrationView').then((m) => ({ default: m.DoctorRegistrationView }))
);
const AdminDashboardView = lazy(() =>
  import('./components/AdminDashboardView').then((m) => ({ default: m.AdminDashboardView }))
);
const AdminGatewayConsole = lazy(() =>
  import('./components/AdminGatewayConsole').then((m) => ({ default: m.AdminGatewayConsole }))
);
const DoctorBookingPage = lazy(() =>
  import('./components/DoctorBookingPage').then((m) => ({ default: m.DoctorBookingPage }))
);
const DoctorDashboardView = lazy(() =>
  import('./components/DoctorDashboardView').then((m) => ({ default: m.DoctorDashboardView }))
);
const DoctorProfileView = lazy(() =>
  import('./components/DoctorProfileView').then((m) => ({ default: m.DoctorProfileView }))
);
const DoctorInventoryView = lazy(() =>
  import('./components/DoctorInventoryView').then((m) => ({ default: m.DoctorInventoryView }))
);
const DoctorTeamView = lazy(() =>
  import('./components/DoctorTeamView').then((m) => ({ default: m.DoctorTeamView }))
);
const TeamPortalView = lazy(() =>
  import('./components/TeamPortalView').then((m) => ({ default: m.TeamPortalView }))
);
const ConsultationView = lazy(() =>
  import('./components/ConsultationView').then((m) => ({ default: m.ConsultationView }))
);
const PrescriptionAiPage = lazy(() =>
  import('./components/PrescriptionAiPage').then((m) => ({ default: m.PrescriptionAiPage }))
);
const MyAppointmentsView = lazy(() =>
  import('./components/PatientViews').then((m) => ({ default: m.MyAppointmentsView }))
);
const MyPrescriptionsView = lazy(() =>
  import('./components/PatientViews').then((m) => ({ default: m.MyPrescriptionsView }))
);
const MyMedicationsView = lazy(() =>
  import('./components/PatientViews').then((m) => ({ default: m.MyMedicationsView }))
);
const HealthReportView = lazy(() =>
  import('./components/PatientViews').then((m) => ({ default: m.HealthReportView }))
);
const AdminMedicineOrdersView = lazy(() =>
  import('./components/AdminMedicineOrdersView').then((m) => ({ default: m.AdminMedicineOrdersView }))
);
const ContactFaqPage = lazy(() =>
  import('./components/ContactFaqPage').then((m) => ({ default: m.ContactFaqPage }))
);
const ProfileView = lazy(() =>
  import('./components/PatientViews').then((m) => ({ default: m.ProfileView }))
);
const SinglePrescriptionView = lazy(() =>
  import('./components/PatientViews').then((m) => ({ default: m.SinglePrescriptionView }))
);
const BuiltInCheckoutPage = lazy(() =>
  import('./components/BuiltInCheckoutPage').then((m) => ({ default: m.BuiltInCheckoutPage }))
);

const RouteLoadingFallback = (
  <div className="max-w-4xl mx-auto px-4 sm:px-6 py-14 space-y-4">
    <div className="h-10 w-56 rounded-xl bg-[#F2EBD9] animate-pulse" />
    <div className="h-44 rounded-2xl bg-[#F2EBD9] animate-pulse border border-[#E4D9BE]" />
  </div>
);

function parseRouteFromPath(pathname: string, search = '', hash = ''): AppRoute {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const rxParam = params.get('rx')?.trim();
  if (rxParam && /^[a-zA-Z0-9_-]+$/.test(rxParam)) {
    return { view: 'view_prescription', prescriptionId: rxParam };
  }
  const drMatch = cleanPath.match(/^\/dr\/([a-z0-9-]+)$/i);
  if (drMatch && drMatch[1]) {
    return { view: 'doctor_profile', slug: drMatch[1].toLowerCase() };
  }
  const singleDrMatch = cleanPath.match(/^\/(dr-[a-z0-9-]+)$/i);
  if (singleDrMatch && singleDrMatch[1]) {
    return { view: 'doctor_profile', slug: singleDrMatch[1].toLowerCase() };
  }
  const teamMatch = cleanPath.match(/^\/team\/([a-z0-9-]+)$/i);
  if (teamMatch && teamMatch[1]) {
    return { view: 'team_portal', slug: teamMatch[1].toLowerCase() };
  }
  const rxMatch = cleanPath.match(/^\/rx\/([a-zA-Z0-9_-]+)$/);
  if (rxMatch && rxMatch[1]) {
    return { view: 'view_prescription', prescriptionId: rxMatch[1] };
  }
  const drParam = params.get('dr')?.trim().toLowerCase();
  if (drParam && /^[a-z0-9-]+$/.test(drParam)) {
    return { view: 'doctor_profile', slug: drParam };
  }
  const teamParam = params.get('team')?.trim().toLowerCase();
  if (teamParam && /^[a-z0-9-]+$/.test(teamParam)) {
    return { view: 'team_portal', slug: teamParam };
  }
  const cleanHash = hash.replace(/^#/, '').replace(/\/+$/, '');
  const hashDrMatch = cleanHash.match(/^\/dr\/([a-z0-9-]+)$/i);
  if (hashDrMatch && hashDrMatch[1]) {
    return { view: 'doctor_profile', slug: hashDrMatch[1].toLowerCase() };
  }
  const hashSingleDrMatch = cleanHash.match(/^\/(dr-[a-z0-9-]+)$/i);
  if (hashSingleDrMatch && hashSingleDrMatch[1]) {
    return { view: 'doctor_profile', slug: hashSingleDrMatch[1].toLowerCase() };
  }
  const hashTeamMatch = cleanHash.match(/^\/team\/([a-z0-9-]+)$/i);
  if (hashTeamMatch && hashTeamMatch[1]) {
    return { view: 'team_portal', slug: hashTeamMatch[1].toLowerCase() };
  }
  const hashRxMatch = cleanHash.match(/^\/rx\/([a-zA-Z0-9_-]+)$/);
  if (hashRxMatch && hashRxMatch[1]) {
    return { view: 'view_prescription', prescriptionId: hashRxMatch[1] };
  }
  if (cleanHash === '/prescription-ai') return { view: 'doctor_prescription_ai' };
  if (cleanPath === '/find-doctor') return { view: 'find_doctor' };
  if (cleanPath === '/join-doctor') return { view: 'join_doctor' };
  if (cleanPath === '/checkout') return { view: 'checkout' };
  if (cleanPath === '/my-appointments') return { view: 'my_appointments' };
  if (cleanPath === '/my-prescriptions') return { view: 'my_prescriptions' };
  if (cleanPath === '/medications') return { view: 'my_medications' };
  if (cleanPath === '/health-report') {
    return { view: 'health_report', bookingId: params.get('booking')?.trim() || undefined };
  }
  if (cleanPath === '/admin-medicine-orders') return { view: 'admin_medicine_orders' };
  if (cleanPath === '/profile') return { view: 'profile' };
  if (cleanPath === '/doctor-dashboard') return { view: 'doctor_dashboard' };
  if (cleanPath === '/doctor-queue') return { view: 'doctor_queue' };
  if (cleanPath === '/doctor-prescriptions') return { view: 'doctor_prescriptions' };
  if (cleanPath === '/doctor-link') return { view: 'doctor_link' };
  if (cleanPath === '/doctor-inventory') return { view: 'doctor_inventory' };
  if (cleanPath === '/doctor-team') return { view: 'doctor_team' };
  if (cleanPath === '/prescription-ai') return { view: 'doctor_prescription_ai' };
  if (cleanPath === '/contact') return { view: 'contact' };
  if (cleanPath === '/privacy') return { view: 'privacy' };
  if (cleanPath === '/terms') return { view: 'terms' };
  return { view: 'home' };
}

function pathForRoute(route: AppRoute): string {
  if (route.view === 'doctor_profile') return getDoctorProfilePath(route.slug);
  if (route.view === 'team_portal') return `/team/${route.slug}`;
  if (route.view === 'view_prescription') return `/rx/${encodeURIComponent(route.prescriptionId)}`;
  if (route.view === 'find_doctor') return '/find-doctor';
  if (route.view === 'join_doctor') return '/join-doctor';
  if (route.view === 'checkout') return '/checkout';
  if (route.view === 'my_appointments') return '/my-appointments';
  if (route.view === 'my_prescriptions') return '/my-prescriptions';
  if (route.view === 'my_medications') return '/medications';
  if (route.view === 'health_report') {
    return route.bookingId
      ? `/health-report?booking=${encodeURIComponent(route.bookingId)}`
      : '/health-report';
  }
  if (route.view === 'admin_medicine_orders') return '/admin-medicine-orders';
  if (route.view === 'profile') return '/profile';
  if (route.view === 'doctor_dashboard') return '/doctor-dashboard';
  if (route.view === 'doctor_queue') return '/doctor-queue';
  if (route.view === 'doctor_prescriptions') return '/doctor-prescriptions';
  if (route.view === 'doctor_link') return '/doctor-link';
  if (route.view === 'doctor_inventory') return '/doctor-inventory';
  if (route.view === 'doctor_team') return '/doctor-team';
  if (route.view === 'doctor_prescription_ai') return '/prescription-ai';
  if (route.view === 'contact') return '/contact';
  if (route.view === 'privacy') return '/privacy';
  if (route.view === 'terms') return '/terms';
  return '/';
}

const AppShell: React.FC = () => {
  const {
    user,
    profile,
    doctorProfile,
    isSuperAdmin,
    canAccessAdminPage,
    canEditAdminPage,
    language,
    authReady,
    authError,
    clearAuthError,
    signInWithGoogle,
    logout,
  } = useAuth();
  const { config, logoUrl } = useSiteConfig();
  const copy = getCopy(language);
  const brandName = (config.websiteName || '').trim() || copy.brand;
  const footerWa =
    (config.adminWhatsappNumber || AYURVEEZ_SUPPORT_WHATSAPP).replace(/\D/g, '').slice(-10) ||
    AYURVEEZ_SUPPORT_WHATSAPP;
  const footerEmail = (config.supportEmail || '').trim() || AYURVEEZ_SUPPORT_EMAIL;
  const footerPhone = (config.contactPhone || '').trim() || `+91-${footerWa}`;
  const footerAddress =
    (config.contactAddress || '').trim() ||
    'Vishnupuri Colony, Near Bengali Ashram, Gaya (823001), Bihar, India';
  const footerHours = (config.contactHours || '').trim() || 'Mon – Sun · 9:00 AM – 8:00 PM IST';
  const footerTagline =
    (config.footerTagline || '').trim() ||
    'Verified Ayurvedic consultations, digital prescriptions, and holistic clinic care — from home.';
  const socialLinks = Array.isArray(config.socialLinks) ? config.socialLinks : [];
  const [route, setRoute] = useState<AppRoute>(() =>
    parseRouteFromPath(window.location.pathname, window.location.search, window.location.hash)
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeConsultation, setActiveConsultation] = useState<{
    appointment: Appointment;
    pastVisits: Appointment[];
  } | null>(null);
  const prevUidRef = useRef<string | null>(null);

  const navigate = useCallback((next: AppRoute) => {
    setRoute(next);
    const targetPath = pathForRoute(next);
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (currentFull !== targetPath || window.location.hash) {
      window.history.pushState({}, '', targetPath);
    }
    if (next.view !== 'home' || !next.section) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseRouteFromPath(window.location.pathname, window.location.search, window.location.hash));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Normalize legacy /dr/<slug> or duplicate /dr-dr-<slug> links to /dr-<slug> in place
  useEffect(() => {
    if (route.view !== 'doctor_profile') return;
    const canonicalPath = getDoctorProfilePath(route.slug);
    if (!canonicalPath) return;
    const params = new URLSearchParams(window.location.search);
    const hadDrParam = params.has('dr');
    if (hadDrParam) params.delete('dr');
    const searchStr = params.toString() ? `?${params.toString()}` : '';
    const currentFull = `${window.location.pathname}${window.location.search}`;
    const targetFull = `${canonicalPath}${searchStr}`;
    if (currentFull !== targetFull || window.location.hash) {
      window.history.replaceState({}, '', targetFull);
    }
  }, [route]);

  const role = profile?.role;

  // Automatically redirect ayurveez@gmail.com admin straight to the Admin Dashboard after Google login
  useEffect(() => {
    if (!authReady) return;
    const currentUid = user?.uid || null;
    const isFreshLogin = !prevUidRef.current && currentUid;
    if (currentUid && role === 'admin') {
      if (isFreshLogin && (route.view === 'home' || route.view === 'join_doctor' || route.view === 'find_doctor')) {
        navigate({ view: 'admin_dashboard', tab: 'overview' });
      }
      prevUidRef.current = currentUid;
    } else if (!currentUid) {
      prevUidRef.current = null;
    } else if (role) {
      prevUidRef.current = currentUid;
    }
  }, [authReady, user, role, route.view, navigate]);

  const requireSignInPrompt = (title: string, subtitle: string) => (
    <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-5">
      <div className="w-12 h-12 rounded-2xl bg-[#0D3B2E] text-[#D8B45F] flex items-center justify-center mx-auto">
        <LogIn className="w-6 h-6" />
      </div>
      <div className="space-y-2">
        <h1 className="font-display text-3xl font-semibold text-[#0D3B2E]">{title}</h1>
        <p className="text-sm text-[#355248]">{subtitle}</p>
      </div>
      <button
        type="button"
        onClick={() => void signInWithGoogle('patient')}
        className="px-7 py-3.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-sm font-semibold cursor-pointer transition-colors"
      >
        Sign in with Google
      </button>
    </div>
  );

  const renderUnauthorized = (message: string) => (
    <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
      <ShieldAlert className="w-10 h-10 text-[#9E7420] mx-auto" />
      <h1 className="font-display text-3xl font-semibold text-[#0D3B2E]">Access restricted</h1>
      <p className="text-sm text-[#355248]">{message}</p>
      <button
        type="button"
        onClick={() => navigate({ view: 'home' })}
        className="px-6 py-3 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-sm font-semibold cursor-pointer"
      >
        Back to Home
      </button>
    </div>
  );

  const renderView = () => {
    if (
      user &&
      role !== 'admin' &&
      (profile?.blocked === true || doctorProfile?.blocked === true)
    ) {
      const reason =
        profile?.blockedReason ||
        doctorProfile?.blockedReason ||
        'Your access has been locked by the Ayurveez Connect administrator.';
      return (
        <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-5">
          <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-800 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-3xl font-semibold text-[#0D3B2E]">Account locked</h1>
            <p className="text-sm text-[#355248]">{reason}</p>
            <p className="text-xs text-[#4A645B]">
              For assistance, contact{' '}
              <a href="mailto:ayurveez@gmail.com" className="text-[#0D3B2E] font-semibold underline">
                ayurveez@gmail.com
              </a>
              .
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              navigate({ view: 'home' });
              void logout();
            }}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-sm font-semibold cursor-pointer"
          >
            <LogOut className="w-4 h-4 text-[#D8B45F]" />
            <span>Sign out</span>
          </button>
        </div>
      );
    }

    if (!authReady && route.view !== 'home' && route.view !== 'checkout' && route.view !== 'privacy' && route.view !== 'terms') {
      return (
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-14 space-y-4">
          <div className="h-10 w-56 rounded-xl bg-[#F2EBD9] animate-pulse" />
          <div className="h-44 rounded-2xl bg-[#F2EBD9] animate-pulse border border-[#E4D9BE]" />
        </div>
      );
    }

    switch (route.view) {
      case 'home':
        return <HomePage navigate={navigate} scrollToSection={route.section} />;

      case 'find_doctor':
        return (
          <FindDoctorView
            onSelectDoctor={(slug) => navigate({ view: 'doctor_profile', slug })}
          />
        );

      case 'join_doctor':
        return <DoctorRegistrationView navigate={navigate} />;

      case 'doctor_profile':
        return <DoctorBookingPage slug={route.slug} navigate={navigate} />;

      case 'checkout':
        return (
          <BuiltInCheckoutPage
            onNavigateHome={() => navigate({ view: 'home' })}
            onNavigateAppointments={() => navigate({ view: 'my_appointments' })}
          />
        );

      case 'team_portal':
        return <TeamPortalView slug={route.slug} />;

      case 'my_appointments':
        if (!user) {
          return requireSignInPrompt(
            'Sign in to view appointments',
            'Use your Google account to see your booked teleconsultations and video links.'
          );
        }
        return <MyAppointmentsView navigate={navigate} />;

      case 'my_prescriptions':
        if (!user) {
          return requireSignInPrompt(
            'Sign in to view prescriptions',
            'Only doctor-approved prescriptions linked to your account are shown here.'
          );
        }
        return <MyPrescriptionsView />;

      case 'my_medications':
        if (!user) {
          return requireSignInPrompt(
            'Sign in to view medications',
            'View your consultation-wise prescribed medicines and order on WhatsApp.'
          );
        }
        return <MyMedicationsView />;

      case 'health_report':
        if (!user) {
          return requireSignInPrompt(
            'Sign in to view Health Report',
            'Sign in with your Google account to manage your health profile, view reports, and upload prescribed lab report links.'
          );
        }
        return <HealthReportView focusBookingId={route.bookingId} navigate={navigate} />;

      case 'view_prescription':
        if (!user) {
          return requireSignInPrompt(
            'Sign in to view your prescription',
            'Please sign in with the Google account registered for this consultation to open, download, or print your prescription.'
          );
        }
        return (
          <SinglePrescriptionView
            prescriptionId={route.prescriptionId}
            navigate={navigate}
          />
        );

      case 'profile':
        if (!user) {
          return requireSignInPrompt(
            'Sign in to manage profile',
            'Update your contact details, health profile, and preferred language.'
          );
        }
        return role === 'doctor' ? <DoctorProfileView /> : <HealthReportView navigate={navigate} />;

      case 'doctor_clinics':
        if (!user) {
          return requireSignInPrompt(
            'Doctor sign-in required',
            'Sign in with Google to manage your clinics and schedule from your profile.'
          );
        }
        return role === 'doctor' ? <DoctorProfileView /> : <ProfileView />;

      case 'doctor_dashboard':
      case 'doctor_queue':
      case 'doctor_prescriptions':
      case 'doctor_link': {
        if (!user) {
          return requireSignInPrompt(
            'Doctor sign-in required',
            'Sign in with Google to access your clinic queue, booking link, and prescriptions.'
          );
        }
        const tabMap = {
          doctor_dashboard: 'dashboard',
          doctor_queue: 'queue',
          doctor_prescriptions: 'prescriptions',
          doctor_link: 'link',
        } as const;
        return (
          <DoctorDashboardView
            tab={tabMap[route.view]}
            navigate={navigate}
            onOpenConsultation={(appointment, pastVisits) => {
              setActiveConsultation({ appointment, pastVisits });
              navigate({ view: 'consultation', appointmentId: appointment.appointmentId });
            }}
          />
        );
      }

      case 'doctor_inventory':
        if (!user) {
          return requireSignInPrompt(
            'Doctor sign-in required',
            'Sign in with Google to manage your clinic inventory, billing slips, and stock reports.'
          );
        }
        if (role !== 'doctor' || !doctorProfile) {
          return renderUnauthorized(
            'Clinic inventory and billing are available only to registered Ayurveez Connect doctors.'
          );
        }
        if (doctorProfile.approvalStatus !== 'approved') {
          return (
            <DoctorDashboardView
              tab="dashboard"
              navigate={navigate}
              onOpenConsultation={(appointment, pastVisits) => {
                setActiveConsultation({ appointment, pastVisits });
                navigate({ view: 'consultation', appointmentId: appointment.appointmentId });
              }}
            />
          );
        }
        return <DoctorInventoryView doctor={doctorProfile} />;

      case 'doctor_team':
        if (!user) {
          return requireSignInPrompt(
            'Doctor sign-in required',
            'Sign in with Google to manage your clinic team and salary records.'
          );
        }
        if (!doctorProfile) {
          return renderUnauthorized(
            'Only registered doctors can access Team Manage.'
          );
        }
        if (doctorProfile.approvalStatus !== 'approved') {
          return (
            <DoctorDashboardView
              tab="dashboard"
              navigate={navigate}
              onOpenConsultation={(appointment, pastVisits) => {
                setActiveConsultation({ appointment, pastVisits });
                navigate({ view: 'consultation', appointmentId: appointment.appointmentId });
              }}
            />
          );
        }
        return <DoctorTeamView doctor={doctorProfile} />;

      case 'doctor_prescription_ai':
        if (!user) {
          return requireSignInPrompt(
            'Doctor sign-in required',
            'Sign in with Google to use Prescription AI for external patient diagnosis and prescription image generation.'
          );
        }
        if (doctorProfile && doctorProfile.approvalStatus !== 'approved') {
          return renderUnauthorized(
            'Only approved doctors can open Prescription AI.'
          );
        }
        if (!doctorProfile && role !== 'admin') {
          return renderUnauthorized(
            'Only approved doctors can open Prescription AI.'
          );
        }
        return (
          <PrescriptionAiPage
            doctor={doctorProfile || undefined}
            onBackToQueue={() => navigate({ view: 'doctor_queue' })}
          />
        );

      case 'consultation':
        if (!user || !doctorProfile || doctorProfile.approvalStatus !== 'approved') {
          return renderUnauthorized(
            'Only approved doctors can open patient consultations and write prescriptions.'
          );
        }
        if (!activeConsultation) {
          return (
            <DoctorDashboardView
              tab="queue"
              navigate={navigate}
              onOpenConsultation={(appointment, pastVisits) => {
                setActiveConsultation({ appointment, pastVisits });
                navigate({ view: 'consultation', appointmentId: appointment.appointmentId });
              }}
            />
          );
        }
        if (!isAppointmentConfirmed(activeConsultation.appointment)) {
          return renderUnauthorized(
            'Consultation and prescription open only after payment is verified and the booking is confirmed by the Ayurveez admin team.'
          );
        }
        return (
          <ConsultationView
            appointment={activeConsultation.appointment}
            pastVisits={activeConsultation.pastVisits}
            doctor={doctorProfile}
            onBack={() => navigate({ view: 'doctor_queue' })}
            onApproved={() => {
              // Keep appointment status unchanged until the doctor marks Done in Queue Status.
            }}
          />
        );

      case 'admin_dashboard': {
        if (!user) {
          return requireSignInPrompt(
            'Admin sign-in required',
            'Sign in with your authorized Google account to open the Dashboard.'
          );
        }
        const activeTab = route.tab || 'overview';
        const canOpenSettings = isSuperAdmin;
        const canOpenDashboard = canAccessAdminPage('dashboard');
        const canOpenPayments = canAccessAdminPage('payment_gateway');
        const canOpenCatalog = canAccessAdminPage('medicine_catalog');
        const hasTabAccess =
          activeTab === 'settings'
            ? canOpenSettings
            : activeTab === 'payments'
              ? canOpenPayments
              : activeTab === 'catalog'
                ? canOpenCatalog
                : canOpenDashboard || canOpenPayments || canOpenCatalog || canOpenSettings;
        if (!hasTabAccess) {
          return renderUnauthorized(
            'You do not have permission to open this section. Please contact the administrator.'
          );
        }
        const effectiveTab =
          activeTab === 'overview' && !canOpenDashboard && !isSuperAdmin
            ? canOpenPayments
              ? 'payments'
              : canOpenCatalog
                ? 'catalog'
                : 'overview'
            : activeTab;
        return (
          <AdminGatewayConsole
            activeTab={effectiveTab}
            onChangeTab={(tab) => navigate({ view: 'admin_dashboard', tab })}
            onOpenDoctors={() => navigate({ view: 'admin_all' })}
            onOpenPendingDoctors={() => navigate({ view: 'admin_pending' })}
            onOpenPatients={() => navigate({ view: 'admin_patients' })}
            onOpenGoogleUsers={() => navigate({ view: 'admin_google_users' })}
            isSuperAdmin={isSuperAdmin}
            canAccessDashboard={canOpenDashboard}
            canAccessPayments={canOpenPayments}
            canAccessCatalog={canOpenCatalog}
            readOnlyPayment={!canEditAdminPage('payment_gateway')}
            readOnlyCatalog={!canEditAdminPage('medicine_catalog')}
            readOnlyDashboard={!canEditAdminPage('dashboard')}
          />
        );
      }

      case 'admin_pending':
      case 'admin_all':
      case 'admin_patients':
      case 'admin_google_users': {
        if (!user) {
          return requireSignInPrompt(
            'Admin sign-in required',
            'Sign in with your authorized Google account to open the admin portal.'
          );
        }
        const pageKey =
          route.view === 'admin_pending'
            ? 'pending_doctors'
            : route.view === 'admin_patients'
              ? 'patients'
              : route.view === 'admin_all'
                ? 'all_doctors'
                : null;
        const allowed = pageKey ? canAccessAdminPage(pageKey) : isSuperAdmin;
        if (!allowed) {
          return renderUnauthorized(
            'You do not have permission to access this admin page.'
          );
        }
        return (
          <AdminDashboardView
            mode={
              route.view === 'admin_pending'
                ? 'pending'
                : route.view === 'admin_patients'
                  ? 'patients'
                  : route.view === 'admin_google_users'
                    ? 'google_users'
                    : 'all'
            }
            readOnly={pageKey ? !canEditAdminPage(pageKey) : !isSuperAdmin}
            onSwitchMode={(nextMode) =>
              navigate({
                view:
                  nextMode === 'pending'
                    ? 'admin_pending'
                    : nextMode === 'patients'
                      ? 'admin_patients'
                      : nextMode === 'google_users'
                        ? 'admin_google_users'
                        : 'admin_all',
              })
            }
            onOpenPayments={() =>
              navigate({
                view: 'admin_dashboard',
                tab: canAccessAdminPage('dashboard') ? 'overview' : 'payments',
              })
            }
          />
        );
      }

      case 'admin_medicine_orders':
        if (!user) {
          return requireSignInPrompt(
            'Admin sign-in required',
            'Sign in with your authorized Google account to manage medicine orders.'
          );
        }
        if (!canAccessAdminPage('medicine_orders')) {
          return renderUnauthorized(
            'You do not have permission to access Medicine Orders.'
          );
        }
        return <AdminMedicineOrdersView readOnly={!canEditAdminPage('medicine_orders')} />;

      case 'contact':
        return <ContactFaqPage />;

      case 'privacy':
        return <LegalPage type="privacy" onBack={() => navigate({ view: 'home' })} />;

      case 'terms':
        return <LegalPage type="terms" onBack={() => navigate({ view: 'home' })} />;

      default:
        return <HomePage navigate={navigate} />;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF6EE] text-[#102A22]">
      <ShellHeader
        route={route}
        menuOpen={menuOpen}
        setMenuOpen={setMenuOpen}
        navigate={navigate}
      />

      {authError && (
        <div className="no-print bg-rose-50 border-b border-rose-200 px-4 py-3">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 text-sm text-rose-800">
            <span>{authError}</span>
            <button
              type="button"
              onClick={clearAuthError}
              aria-label="Dismiss error"
              className="p-1 rounded-lg hover:bg-rose-100 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <main className={`flex-1 ${user && profile?.role === 'doctor' ? 'pb-20 md:pb-0' : ''}`}>
        <Suspense fallback={RouteLoadingFallback}>{renderView()}</Suspense>
      </main>

      <footer
        id="contact"
        className="no-print bg-[#09261E] text-[#FAF6EE] border-t border-[#C49A3B]/35 pt-14 pb-8"
      >
        <div className="max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10">
          {/* Brand Column */}
          <div className="lg:col-span-4 space-y-4">
            <button
              type="button"
              onClick={() => navigate({ view: 'home' })}
              className="flex items-center gap-3 cursor-pointer text-left"
            >
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt={brandName}
                  referrerPolicy="no-referrer"
                  className="h-11 w-11 rounded-xl object-contain bg-[#FAF6EE] p-1 border border-[#D8B45F]/50 shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-xl bg-[#0D3B2E] border border-[#D8B45F]/40 flex items-center justify-center shrink-0">
                  <Leaf className="w-5 h-5 text-[#D8B45F]" />
                </div>
              )}
              <div>
                <div className="font-display text-2xl font-semibold text-[#FAF6EE] leading-tight">
                  {brandName}
                </div>
                <div className="text-[11px] uppercase tracking-[0.18em] text-[#D8B45F] font-medium">
                  Classical Ayurveda
                </div>
              </div>
            </button>
            <p className="text-sm text-[#C8DBD3] leading-relaxed max-w-sm">
              {footerTagline}
            </p>
            {socialLinks.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {socialLinks.map((item, idx) => (
                  <a
                    key={`${item.platform}-${idx}`}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={item.label || item.platform}
                    title={item.label || item.platform}
                    className="w-9 h-9 rounded-lg bg-[#0D3B2E] hover:bg-[#C49A3B] text-[#FAF6EE] hover:text-[#09261E] border border-[#C49A3B]/30 flex items-center justify-center transition-colors"
                  >
                    {renderSocialIcon(item.platform)}
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* Quick Links */}
          <div className="lg:col-span-2 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-[#D8B45F]">
              Explore
            </h3>
            <ul className="space-y-2.5 text-sm text-[#D6E4DE]">
              <li>
                <button
                  type="button"
                  onClick={() => navigate({ view: 'home' })}
                  className="hover:text-[#D8B45F] cursor-pointer transition-colors"
                >
                  Home
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => navigate({ view: 'find_doctor' })}
                  className="hover:text-[#D8B45F] cursor-pointer transition-colors"
                >
                  Find a Doctor
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => navigate({ view: 'join_doctor' })}
                  className="hover:text-[#D8B45F] cursor-pointer transition-colors"
                >
                  Join as Doctor
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => navigate({ view: 'contact' })}
                  className="hover:text-[#D8B45F] cursor-pointer transition-colors"
                >
                  Contact &amp; FAQ
                </button>
              </li>
            </ul>
          </div>

          {/* Patient & Legal */}
          <div className="lg:col-span-2 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-[#D8B45F]">
              Policies
            </h3>
            <ul className="space-y-2.5 text-sm text-[#D6E4DE]">
              <li>
                <button
                  type="button"
                  onClick={() => navigate({ view: 'privacy' })}
                  className="hover:text-[#D8B45F] cursor-pointer transition-colors"
                >
                  Privacy Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => navigate({ view: 'terms' })}
                  className="hover:text-[#D8B45F] cursor-pointer transition-colors"
                >
                  Terms &amp; Conditions
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => navigate({ view: 'home', section: 'about' })}
                  className="hover:text-[#D8B45F] cursor-pointer transition-colors"
                >
                  About Us
                </button>
              </li>
            </ul>
          </div>

          {/* Contact Column */}
          <div className="lg:col-span-4 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-[#D8B45F]">
              Contact &amp; Support
            </h3>
            <div className="space-y-2.5 text-sm text-[#E9F2EE]">
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[#D8B45F] mt-0.5 shrink-0" />
                <span className="leading-relaxed text-[#D6E4DE]">{footerAddress}</span>
              </div>
              <div className="flex items-center gap-2.5 tabular-nums">
                <Phone className="w-4 h-4 text-[#D8B45F] shrink-0" />
                <a
                  href={`tel:${footerPhone.replace(/[^\d+]/g, '')}`}
                  className="hover:text-[#D8B45F] transition-colors"
                >
                  {footerPhone}
                </a>
              </div>
              <div className="flex items-center gap-2.5 tabular-nums">
                <MessageCircle className="w-4 h-4 text-[#D8B45F] shrink-0" />
                <a
                  href={`https://wa.me/91${footerWa}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#D8B45F] transition-colors"
                >
                  WhatsApp: +91 {footerWa}
                </a>
              </div>
              <div className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-[#D8B45F] shrink-0" />
                <a
                  href={`mailto:${footerEmail}`}
                  className="hover:text-[#D8B45F] transition-colors break-all"
                >
                  {footerEmail}
                </a>
              </div>
              <div className="flex items-center gap-2.5">
                <Clock className="w-4 h-4 text-[#D8B45F] shrink-0" />
                <span className="text-[#C8DBD3] text-xs">{footerHours}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 mt-12 pt-6 border-t border-[#FAF6EE]/12 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#9CBAB0]">
          <span>
            © {new Date().getFullYear()} {brandName}. All rights reserved.
          </span>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => navigate({ view: 'privacy' })}
              className="hover:text-[#D8B45F] cursor-pointer transition-colors"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => navigate({ view: 'terms' })}
              className="hover:text-[#D8B45F] cursor-pointer transition-colors"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => navigate({ view: 'contact' })}
              className="hover:text-[#D8B45F] cursor-pointer transition-colors"
            >
              Support
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <SiteConfigProvider>
          <AppShell />
        </SiteConfigProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
