import React, { useEffect } from 'react';
import {
  Menu,
  X,
  Leaf,
  Home,
  Search,
  Stethoscope,
  Info,
  Mail,
  LogIn,
  LogOut,
  CalendarDays,
  FileText,
  User,
  LayoutDashboard,
  Users,
  Link2,
  ShieldCheck,
  UserCheck,
  Settings,
  Package,
  UserPlus,
  CreditCard,
  MoreHorizontal,
  Sparkles,
  HeartPulse,
  Pill,
  ShoppingBag,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useSiteConfig } from '../contexts/SiteConfigContext';
import { getMyAdminStaffAccess } from '../lib/firestoreService';
import { getCopy } from '../lib/i18n';
import type { AdminPageKey, AdminStaffRecord } from '../lib/types';

function routeForAdminPage(page: AdminPageKey): AppRoute {
  switch (page) {
    case 'dashboard':
      return { view: 'admin_dashboard', tab: 'overview' };
    case 'pending_doctors':
      return { view: 'admin_pending' };
    case 'all_doctors':
      return { view: 'admin_all' };
    case 'patients':
      return { view: 'admin_patients' };
    case 'payment_gateway':
      return { view: 'admin_dashboard', tab: 'payments' };
    case 'medicine_orders':
      return { view: 'admin_medicine_orders' };
    case 'medicine_catalog':
      return { view: 'admin_dashboard', tab: 'catalog' };
  }
}

function getFirstStaffRoute(staff: AdminStaffRecord): AppRoute | null {
  if (!staff.active || !staff.allowedPages.length) return null;
  return routeForAdminPage(staff.allowedPages[0]);
}

export type AppRoute =
  | { view: 'home'; section?: string }
  | { view: 'find_doctor' }
  | { view: 'join_doctor' }
  | { view: 'doctor_profile'; slug: string }
  | { view: 'checkout' }
  | { view: 'my_appointments' }
  | { view: 'my_prescriptions' }
  | { view: 'my_medications' }
  | { view: 'health_report'; bookingId?: string }
  | { view: 'view_prescription'; prescriptionId: string }
  | { view: 'profile' }
  | { view: 'doctor_dashboard' }
  | { view: 'doctor_queue' }
  | { view: 'doctor_prescriptions' }
  | { view: 'doctor_clinics' }
  | { view: 'doctor_link' }
  | { view: 'doctor_inventory' }
  | { view: 'doctor_team' }
  | { view: 'doctor_prescription_ai' }
  | { view: 'consultation'; appointmentId: string }
  | { view: 'admin_dashboard'; tab?: 'overview' | 'payments' | 'settings' | 'catalog' }
  | { view: 'admin_pending' }
  | { view: 'admin_all' }
  | { view: 'admin_patients' }
  | { view: 'admin_google_users' }
  | { view: 'admin_medicine_orders' }
  | { view: 'team_portal'; slug: string }
  | { view: 'contact' }
  | { view: 'privacy' }
  | { view: 'terms' };

interface ShellHeaderProps {
  route: AppRoute;
  menuOpen: boolean;
  setMenuOpen: (v: boolean) => void;
  navigate: (next: AppRoute) => void;
}

export const ShellHeader: React.FC<ShellHeaderProps> = ({
  route,
  menuOpen,
  setMenuOpen,
  navigate,
}) => {
  const { user, profile, staffAccess, isSuperAdmin, language, setLanguage, signInWithGoogle, logout } =
    useAuth();
  const { config, logoUrl } = useSiteConfig();
  const copy = getCopy(language);
  const brandName = (config.websiteName || '').trim() || copy.brand;
  const role = user && profile ? profile.role : 'visitor';
  const hasStaffPortal = Boolean(user && !isSuperAdmin && staffAccess?.active && staffAccess.allowedPages.length > 0);
  const [moreOpen, setMoreOpen] = React.useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen, setMenuOpen]);

  const go = (next: AppRoute) => {
    setMenuOpen(false);
    setMoreOpen(false);
    navigate(next);
  };

  const handleSignIn = async () => {
    setMenuOpen(false);
    const loaded = await signInWithGoogle('patient');
    if (loaded?.role === 'admin') {
      navigate({ view: 'admin_dashboard', tab: 'overview' });
    } else if (loaded?.role === 'doctor') {
      navigate({ view: 'doctor_dashboard' });
    } else if (loaded?.email) {
      try {
        const staff = await getMyAdminStaffAccess(loaded.email);
        const firstRoute = staff ? getFirstStaffRoute(staff) : null;
        if (firstRoute) navigate(firstRoute);
      } catch {
        // non-fatal
      }
    }
  };

  const handleSignOut = async () => {
    setMenuOpen(false);
    setMoreOpen(false);
    navigate({ view: 'home' });
    await logout();
  };

  return (
    <>
      {/* Clean Header: hamburger menu, logo text, Sign in button */}
      <header className="sticky top-0 z-40 h-16 bg-[#0D3B2E] text-[#FAF6EE] border-b border-[#C49A3B]/30 no-print">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Open menu"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-[#FAF6EE] hover:bg-[#134E3C] cursor-pointer transition-colors shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => go({ view: 'home' })}
              className="flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt={brandName}
                  referrerPolicy="no-referrer"
                  className="h-9 w-9 rounded-lg object-contain bg-[#FAF6EE]/95 p-0.5 border border-[#D8B45F]/40 shrink-0"
                />
              ) : (
                <Leaf className="w-5 h-5 text-[#D8B45F] shrink-0" />
              )}
              <span className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#FAF6EE]">
                {brandName}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => {
                  if (role === 'admin') go({ view: 'admin_dashboard', tab: 'overview' });
                  else if (hasStaffPortal && staffAccess) {
                    const next = getFirstStaffRoute(staffAccess);
                    go(next || { view: 'my_appointments' });
                  } else if (role === 'doctor') go({ view: 'doctor_dashboard' });
                  else go({ view: 'my_appointments' });
                }}
                className="px-4 py-2 rounded-xl bg-[#C49A3B] hover:bg-[#D8B45F] text-[#09261E] text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                {role === 'admin'
                  ? 'Admin'
                  : hasStaffPortal && staffAccess
                    ? staffAccess.roleLabel || (staffAccess.role === 'manager' ? 'Manager' : 'Staff')
                    : role === 'doctor'
                      ? 'Dashboard'
                      : profile?.displayName?.split(' ')[0] || 'Account'}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                className="px-4 py-2 rounded-xl bg-[#C49A3B] hover:bg-[#D8B45F] text-[#09261E] text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                {copy.signIn}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Role-aware Hamburger Menu Drawer */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-50 flex no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-[#09261E]/60 backdrop-blur-xs"
            onClick={() => setMenuOpen(false)}
          />
          <aside className="relative w-80 max-w-[85vw] h-full bg-[#FAF6EE] text-[#102A22] shadow-2xl flex flex-col border-r border-[#E4D9BE]">
            <div className="px-5 py-4 bg-[#0D3B2E] text-[#FAF6EE] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt={brandName}
                    referrerPolicy="no-referrer"
                    className="h-9 w-9 rounded-lg object-contain bg-[#FAF6EE]/95 p-0.5 border border-[#D8B45F]/40 shrink-0"
                  />
                ) : (
                  <Leaf className="w-5 h-5 text-[#D8B45F] shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="font-display text-xl font-semibold leading-tight truncate">
                    {brandName}
                  </div>
                  {user && profile?.email && (
                    <div className="text-[11px] text-[#D8B45F] truncate mt-0.5">
                      {profile.email}
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Close menu"
                className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-[#134E3C] cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {role === 'visitor' && (
                <>
                  <DrawerItem icon={<Home className="w-4 h-4" />} label="Home" onClick={() => go({ view: 'home' })} />
                  <DrawerItem icon={<Search className="w-4 h-4" />} label="Find a doctor" onClick={() => go({ view: 'find_doctor' })} />
                  <DrawerItem icon={<Stethoscope className="w-4 h-4" />} label="Join as doctor" onClick={() => go({ view: 'join_doctor' })} />
                  <DrawerItem icon={<Info className="w-4 h-4" />} label="About" onClick={() => go({ view: 'home', section: 'about' })} />
                  <DrawerItem icon={<Mail className="w-4 h-4" />} label="Contact Us" onClick={() => go({ view: 'contact' })} />
                  <div className="pt-2 mt-2 border-t border-[#E4D9BE]">
                    <DrawerItem icon={<LogIn className="w-4 h-4" />} label="Sign in" onClick={handleSignIn} accent />
                  </div>
                </>
              )}

              {role === 'patient' && (
                <>
                  <DrawerItem icon={<CalendarDays className="w-4 h-4" />} label="My appointments" onClick={() => go({ view: 'my_appointments' })} />
                  <DrawerItem icon={<FileText className="w-4 h-4" />} label="My prescriptions" onClick={() => go({ view: 'my_prescriptions' })} />
                  <DrawerItem icon={<Pill className="w-4 h-4" />} label="Medications" onClick={() => go({ view: 'my_medications' })} />
                  <DrawerItem icon={<HeartPulse className="w-4 h-4" />} label="Health Report" onClick={() => go({ view: 'health_report' })} />
                  <DrawerItem icon={<Search className="w-4 h-4" />} label="Find a doctor" onClick={() => go({ view: 'find_doctor' })} />
                  <DrawerItem icon={<Mail className="w-4 h-4" />} label="Contact Us" onClick={() => go({ view: 'contact' })} />
                  <div className="pt-2 mt-2 border-t border-[#E4D9BE]">
                    <DrawerItem icon={<LogOut className="w-4 h-4" />} label="Sign out" onClick={handleSignOut} />
                  </div>
                </>
              )}

              {role === 'doctor' && (
                <>
                  <DrawerItem icon={<LayoutDashboard className="w-4 h-4" />} label="Dashboard" onClick={() => go({ view: 'doctor_dashboard' })} />
                  <DrawerItem icon={<Users className="w-4 h-4" />} label="Today's queue" onClick={() => go({ view: 'doctor_queue' })} />
                  <DrawerItem icon={<Sparkles className="w-4 h-4" />} label="Prescription AI" onClick={() => go({ view: 'doctor_prescription_ai' })} />
                  <DrawerItem icon={<FileText className="w-4 h-4" />} label="Patients & Prescription" onClick={() => go({ view: 'doctor_prescriptions' })} />
                  <DrawerItem icon={<Package className="w-4 h-4" />} label="Inventory" onClick={() => go({ view: 'doctor_inventory' })} />
                  <DrawerItem icon={<UserPlus className="w-4 h-4" />} label="Team Manage" onClick={() => go({ view: 'doctor_team' })} />
                  <DrawerItem icon={<Link2 className="w-4 h-4" />} label="My Clinic & Link" onClick={() => go({ view: 'doctor_link' })} />
                  <DrawerItem icon={<User className="w-4 h-4" />} label="Profile" onClick={() => go({ view: 'profile' })} />
                  <div className="pt-2 mt-2 border-t border-[#E4D9BE]">
                    <DrawerItem icon={<LogOut className="w-4 h-4" />} label="Sign out" onClick={handleSignOut} />
                  </div>
                </>
              )}

              {role === 'admin' && (
                <>
                  <DrawerItem icon={<LayoutDashboard className="w-4 h-4" />} label="Dashboard" onClick={() => go({ view: 'admin_dashboard', tab: 'overview' })} />
                  <DrawerItem icon={<UserCheck className="w-4 h-4" />} label="Pending doctors" onClick={() => go({ view: 'admin_pending' })} />
                  <DrawerItem icon={<ShieldCheck className="w-4 h-4" />} label="All doctors" onClick={() => go({ view: 'admin_all' })} />
                  <DrawerItem icon={<Users className="w-4 h-4" />} label="Patients" onClick={() => go({ view: 'admin_patients' })} />
                  <DrawerItem icon={<User className="w-4 h-4" />} label="Google Sign-Ins" onClick={() => go({ view: 'admin_google_users' })} />
                  <DrawerItem icon={<CreditCard className="w-4 h-4" />} label="Payment Gateway" onClick={() => go({ view: 'admin_dashboard', tab: 'payments' })} />
                  <DrawerItem icon={<ShoppingBag className="w-4 h-4" />} label="Medicine Orders" onClick={() => go({ view: 'admin_medicine_orders' })} />
                  <DrawerItem icon={<Package className="w-4 h-4" />} label="Manage Catalogs" onClick={() => go({ view: 'admin_dashboard', tab: 'catalog' })} />
                  <DrawerItem icon={<Settings className="w-4 h-4" />} label="Settings" onClick={() => go({ view: 'admin_dashboard', tab: 'settings' })} />
                  <div className="pt-2 mt-2 border-t border-[#E4D9BE]">
                    <DrawerItem icon={<LogOut className="w-4 h-4" />} label="Sign out" onClick={handleSignOut} />
                  </div>
                </>
              )}

              {hasStaffPortal && staffAccess && (
                <div className="pt-2 mt-2 border-t border-[#E4D9BE] space-y-1">
                  <div className="px-4 pt-1 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#9E7420]">
                    {staffAccess.roleLabel || 'Staff'} · {staffAccess.role === 'manager' ? 'Manager' : 'Read Only'}
                  </div>
                  {staffAccess.allowedPages.includes('dashboard') && (
                    <DrawerItem icon={<LayoutDashboard className="w-4 h-4" />} label="Dashboard" onClick={() => go({ view: 'admin_dashboard', tab: 'overview' })} />
                  )}
                  {staffAccess.allowedPages.includes('pending_doctors') && (
                    <DrawerItem icon={<UserCheck className="w-4 h-4" />} label="Pending doctors" onClick={() => go({ view: 'admin_pending' })} />
                  )}
                  {staffAccess.allowedPages.includes('all_doctors') && (
                    <DrawerItem icon={<ShieldCheck className="w-4 h-4" />} label="All doctors" onClick={() => go({ view: 'admin_all' })} />
                  )}
                  {staffAccess.allowedPages.includes('patients') && (
                    <DrawerItem icon={<Users className="w-4 h-4" />} label="Patients" onClick={() => go({ view: 'admin_patients' })} />
                  )}
                  {staffAccess.allowedPages.includes('payment_gateway') && (
                    <DrawerItem icon={<CreditCard className="w-4 h-4" />} label="Payment Gateway" onClick={() => go({ view: 'admin_dashboard', tab: 'payments' })} />
                  )}
                  {staffAccess.allowedPages.includes('medicine_orders') && (
                    <DrawerItem icon={<ShoppingBag className="w-4 h-4" />} label="Medicine Orders" onClick={() => go({ view: 'admin_medicine_orders' })} />
                  )}
                  {staffAccess.allowedPages.includes('medicine_catalog') && (
                    <DrawerItem icon={<Package className="w-4 h-4" />} label="Medicine Catalog" onClick={() => go({ view: 'admin_dashboard', tab: 'catalog' })} />
                  )}
                </div>
              )}
            </nav>

            {/* English / Hindi Toggle inside drawer */}
            <div className="p-4 border-t border-[#E4D9BE] bg-[#F2EBD9]/50 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#355248]">Language / भाषा</span>
              <div className="flex rounded-lg overflow-hidden border border-[#0D3B2E]/20">
                <button
                  type="button"
                  onClick={() => setLanguage('en')}
                  className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    language === 'en' ? 'bg-[#0D3B2E] text-[#FAF6EE]' : 'bg-white text-[#0D3B2E]'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage('hi')}
                  className={`px-3 py-1.5 text-xs font-semibold cursor-pointer font-devanagari ${
                    language === 'hi' ? 'bg-[#0D3B2E] text-[#FAF6EE]' : 'bg-white text-[#0D3B2E]'
                  }`}
                >
                  हिंदी
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Doctor Mobile Bottom Navigation Bar (4 primary tabs) */}
      {role === 'doctor' && (
        <>
          <nav
            aria-label="Doctor mobile navigation"
            className="md:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-[#0D3B2E] text-[#FAF6EE] border-t border-[#C49A3B]/40 grid grid-cols-4 no-print shadow-[0_-4px_16px_rgba(9,38,30,0.18)]"
          >
            <button
              type="button"
              onClick={() => go({ view: 'doctor_dashboard' })}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer transition-colors ${
                route.view === 'doctor_dashboard'
                  ? 'text-[#D8B45F] bg-[#134E3C]/70'
                  : 'text-[#DCE8E3]'
              }`}
            >
              <LayoutDashboard className="w-5 h-5" />
              <span>Dashboard</span>
            </button>
            <button
              type="button"
              onClick={() => go({ view: 'doctor_queue' })}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer transition-colors ${
                route.view === 'doctor_queue'
                  ? 'text-[#D8B45F] bg-[#134E3C]/70'
                  : 'text-[#DCE8E3]'
              }`}
            >
              <Users className="w-5 h-5" />
              <span>Queue</span>
            </button>
            <button
              type="button"
              onClick={() => go({ view: 'doctor_inventory' })}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer transition-colors ${
                route.view === 'doctor_inventory'
                  ? 'text-[#D8B45F] bg-[#134E3C]/70'
                  : 'text-[#DCE8E3]'
              }`}
            >
              <Package className="w-5 h-5" />
              <span>Inventory</span>
            </button>
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer transition-colors ${
                moreOpen ||
                route.view === 'doctor_prescriptions' ||
                route.view === 'doctor_prescription_ai' ||
                route.view === 'doctor_team' ||
                route.view === 'doctor_link' ||
                route.view === 'profile'
                  ? 'text-[#D8B45F] bg-[#134E3C]/70'
                  : 'text-[#DCE8E3]'
              }`}
            >
              <MoreHorizontal className="w-5 h-5" />
              <span>More</span>
            </button>
          </nav>

          {/* Doctor "More" Bottom Sheet */}
          {moreOpen && (
            <div
              className="md:hidden fixed inset-0 z-50 flex items-end no-print"
              role="dialog"
              aria-modal="true"
              aria-label="More doctor options"
            >
              <div
                className="fixed inset-0 bg-[#09261E]/60 backdrop-blur-xs"
                onClick={() => setMoreOpen(false)}
              />
              <div className="relative w-full rounded-t-3xl bg-[#FAF6EE] text-[#102A22] border-t border-[#C49A3B]/40 p-4 pb-6 shadow-2xl space-y-2">
                <div className="w-10 h-1 rounded-full bg-[#D8CCA8] mx-auto mb-2" />
                <div className="flex items-center justify-between px-2 pb-2 border-b border-[#E4D9BE]">
                  <span className="font-display text-lg font-semibold text-[#0D3B2E]">
                    More Options
                  </span>
                  <button
                    type="button"
                    onClick={() => setMoreOpen(false)}
                    aria-label="Close more menu"
                    className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-[#E3EFEA] cursor-pointer"
                  >
                    <X className="w-4 h-4 text-[#0D3B2E]" />
                  </button>
                </div>
                <div className="space-y-1 pt-1">
                  <DrawerItem
                    icon={<Sparkles className="w-4 h-4" />}
                    label="Prescription AI (External Rx)"
                    onClick={() => go({ view: 'doctor_prescription_ai' })}
                  />
                  <DrawerItem
                    icon={<FileText className="w-4 h-4" />}
                    label="Patients & Prescription"
                    onClick={() => go({ view: 'doctor_prescriptions' })}
                  />
                  <DrawerItem
                    icon={<UserPlus className="w-4 h-4" />}
                    label="Team Manage"
                    onClick={() => go({ view: 'doctor_team' })}
                  />
                  <DrawerItem
                    icon={<Link2 className="w-4 h-4" />}
                    label="My Clinic & Link"
                    onClick={() => go({ view: 'doctor_link' })}
                  />
                  <DrawerItem
                    icon={<User className="w-4 h-4" />}
                    label="Profile & Clinics"
                    onClick={() => go({ view: 'profile' })}
                  />
                  <div className="pt-2 mt-2 border-t border-[#E4D9BE]">
                    <DrawerItem
                      icon={<LogOut className="w-4 h-4" />}
                      label="Sign out"
                      onClick={handleSignOut}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
};

const DrawerItem: React.FC<{
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  accent?: boolean;
}> = ({ icon, label, onClick, accent }) => (
  <button
    type="button"
    onClick={onClick}
    className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium text-left cursor-pointer transition-colors ${
      accent
        ? 'bg-[#0D3B2E] text-[#FAF6EE] hover:bg-[#134E3C]'
        : 'text-[#102A22] hover:bg-[#E3EFEA]'
    }`}
  >
    <span className={accent ? 'text-[#D8B45F]' : 'text-[#0D3B2E]'}>{icon}</span>
    <span>{label}</span>
  </button>
);
