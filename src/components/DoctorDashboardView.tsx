import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Check,
  Share2,
  Clock,
  Users,
  Video,
  Stethoscope,
  Lock,
  Search,
  MessageCircle,
  CalendarDays,
  FileText,
  User,
  Filter,
  ArrowUpDown,
  X,
  UserPlus,
  Trash2,
  ChevronDown,
  ChevronUp,
  LayoutGrid,
  List,
  Package,
  Phone,
  Mail,
  Sparkles,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  createDemoAppointmentForDoctor,
  deleteDemoAppointmentForDoctor,
  getBookedSlotsForDate,
  getDoctorPrivate,
  isLocalDemoAppointment,
  listDoctorAppointments,
  listDoctorInventoryItems,
  listDoctorInventorySlips,
  listDoctorPrescriptions,
  listDoctorTeamMembers,
  listDoctorTeamPayments,
  listLocalDemoAppointments,
  rescheduleAppointmentByDoctor,
  updateAppointmentByDoctor,
  updateDoctorScheduleAndClinics,
  updateLocalDemoAppointment,
  updatePrescriptionFollowUp,
} from '../lib/firestoreService';
import {
  buildAppointmentReminderWhatsAppUrl,
  buildDoctorRescheduleWhatsAppUrl,
  buildFollowUpReminderWhatsAppUrl,
  buildPatientFollowUpWhatsAppUrl,
  buildReportCheckedFollowUpWhatsAppUrl,
  canDoctorRescheduleAppointment,
  computeFollowUpDateIso,
  daysUntilDate,
  formatConsultationModeLabel,
  formatDisplayDate,
  formatInr,
  getAllConfiguredDoctorSlots,
  getCurrentMonthKey,
  getDoctorProfilePath,
  getDoctorBlockedSlotsForDate,
  getDoctorFacingStatusLabel,
  getScheduleForMode,
  getTeamMemberDueStatus,
  getTodayIso,
  isAppointmentConfirmed,
  isDoctorDateUnavailable,
  isSafeHttpsUrl,
  loadTeamPayrollMetaMap,
  mergeTeamMemberWithPayrollMeta,
  parseAppointmentStartDate,
  stripSampleDraftLabel,
  type Appointment,
  type AppointmentStatus,
  type InventoryItem,
  type InventorySlip,
  type Prescription,
} from '../lib/types';
import type { AppRoute } from './ShellHeader';
import { PrescriptionPrintModal } from './PrescriptionPrintModal';

interface DoctorDashboardViewProps {
  tab: 'dashboard' | 'queue' | 'prescriptions' | 'clinics' | 'link';
  navigate: (next: AppRoute) => void;
  onOpenConsultation: (appointment: Appointment, allForPatient: Appointment[]) => void;
}

interface TreatedPatientRow {
  key: string;
  appointmentId?: string;
  appointment?: Appointment;
  patientName: string;
  patientPhone: string;
  patientEmail?: string;
  patientAge?: number;
  patientGender?: string;
  bookingId?: string;
  visitDate: string;
  diagnosis: string;
  complaint: string;
  rx?: Prescription;
  reportUrls?: string[];
  followUpDays?: number;
  followUpDuration?: string;
  followUpDueIso?: string;
}

export const DoctorDashboardView: React.FC<DoctorDashboardViewProps> = ({
  tab,
  navigate,
  onOpenConsultation,
}) => {
  const { user, profile, doctorProfile, refreshProfile } = useAuth();
  const canUseDemoPatient = user?.email?.toLowerCase() === 'rk867000@gmail.com';
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [creatingDemo, setCreatingDemo] = useState(false);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [doctorWhatsApp, setDoctorWhatsApp] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [linkInputs, setLinkInputs] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [printRx, setPrintRx] = useState<Prescription | null>(null);
  const [patientSearch, setPatientSearch] = useState('');
  const [patientFilter, setPatientFilter] = useState<
    | 'all'
    | 'overdue'
    | 'due_today'
    | 'due_7d'
    | 'no_timer'
    | 'rx_approved'
    | 'rx_saved'
    | 'consulted'
    | 'reports_uploaded'
  >('all');
  const [patientSort, setPatientSort] = useState<
    'latest' | 'oldest' | 'due_soonest' | 'name_asc' | 'name_desc'
  >('latest');
  const [savingTimerRxId, setSavingTimerRxId] = useState<string | null>(null);
  const [teamDueCount, setTeamDueCount] = useState(0);
  const [teamDueTotal, setTeamDueTotal] = useState(0);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [inventorySlips, setInventorySlips] = useState<InventorySlip[]>([]);
  const [patientReportOpen, setPatientReportOpen] = useState(false);
  const [inventoryReportOpen, setInventoryReportOpen] = useState(false);
  const [selectedQueueApt, setSelectedQueueApt] = useState<Appointment | null>(null);
  const [reportModalRow, setReportModalRow] = useState<TreatedPatientRow | null>(null);
  const [rescheduleApt, setRescheduleApt] = useState<Appointment | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleSlot, setRescheduleSlot] = useState('');
  const [rescheduleBookedSlots, setRescheduleBookedSlots] = useState<Set<string>>(new Set());
  const [loadingRescheduleSlots, setLoadingRescheduleSlots] = useState(false);
  const [savingReschedule, setSavingReschedule] = useState(false);
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);
  const [rescheduledResult, setRescheduledResult] = useState<{
    appointment: Appointment;
    oldDate: string;
    oldSlot: string;
  } | null>(null);
  const [queueViewMode, setQueueViewMode] = useState<'list' | 'grid'>(() => {
    try {
      return window.localStorage.getItem('avz_doc_queue_view') === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });

  const changeQueueViewMode = (mode: 'list' | 'grid') => {
    setQueueViewMode(mode);
    try {
      window.localStorage.setItem('avz_doc_queue_view', mode);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    if (!doctorProfile || doctorProfile.approvalStatus !== 'approved') {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    Promise.all([
      listDoctorAppointments(doctorProfile.doctorId),
      listDoctorPrescriptions(doctorProfile.doctorId),
      getDoctorPrivate(doctorProfile.doctorId).catch(() => null),
      listDoctorTeamMembers(doctorProfile.doctorId).catch(() => []),
      listDoctorTeamPayments(doctorProfile.doctorId).catch(() => []),
      listDoctorInventoryItems(doctorProfile.doctorId).catch(() => []),
      listDoctorInventorySlips(doctorProfile.doctorId).catch(() => []),
    ])
      .then(([apts, rxs, priv, team, payments, invItems, invSlips]) => {
        if (!active) return;
        const localDemos = listLocalDemoAppointments(doctorProfile.doctorId);
        const mergedApts = [...localDemos, ...apts];
        setAppointments(mergedApts);
        setPrescriptions(rxs);
        setInventoryItems(invItems);
        setInventorySlips(invSlips);
        setDoctorWhatsApp(priv?.whatsappNumber || priv?.mobile || '');
        const monthKey = getCurrentMonthKey();
        const metaMap = loadTeamPayrollMetaMap(doctorProfile.doctorId);
        const dueMembers = team
          .map((m) => getTeamMemberDueStatus(mergeTeamMemberWithPayrollMeta(m, metaMap), payments, monthKey))
          .filter(
            (s) => s.status === 'overdue' || s.status === 'due_today' || s.status === 'due_soon'
          );
        setTeamDueCount(dueMembers.length);
        setTeamDueTotal(dueMembers.reduce((sum, s) => sum + s.remainingAmount, 0));
        const initLinks: Record<string, string> = {};
        mergedApts.forEach((a) => {
          initLinks[a.appointmentId] = a.consultationLink || '';
        });
        setLinkInputs(initLinks);
        setError(null);
      })
      .catch(() => {
        if (active) setError('Could not load clinic queue right now.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [doctorProfile]);

  useEffect(() => {
    if (!doctorProfile || !rescheduleApt || !rescheduleDate || rescheduledResult) return;
    let active = true;
    setLoadingRescheduleSlots(true);
    getBookedSlotsForDate(doctorProfile.doctorId, rescheduleDate)
      .then((slots) => {
        if (active) setRescheduleBookedSlots(new Set(slots));
      })
      .catch(() => {
        if (active) setRescheduleBookedSlots(new Set());
      })
      .finally(() => {
        if (active) setLoadingRescheduleSlots(false);
      });
    return () => {
      active = false;
    };
  }, [doctorProfile, rescheduleApt, rescheduleDate, rescheduledResult]);

  // Doctor Leave / Unavailable Dates & Slots (inside My Clinic & Link)
  const [blockDateInput, setBlockDateInput] = useState<string>(() => getTodayIso());
  const [unavailableDatesDraft, setUnavailableDatesDraft] = useState<string[]>([]);
  const [unavailableSlotsDraft, setUnavailableSlotsDraft] = useState<Record<string, string[]>>({});
  const [availabilityDirty, setAvailabilityDirty] = useState(false);
  const [savingAvailability, setSavingAvailability] = useState(false);
  const [availabilityMsg, setAvailabilityMsg] = useState<string | null>(null);
  const [availabilityErr, setAvailabilityErr] = useState<string | null>(null);

  useEffect(() => {
    if (!doctorProfile || availabilityDirty) return;
    setUnavailableDatesDraft(
      Array.isArray(doctorProfile.unavailableDates) ? doctorProfile.unavailableDates : []
    );
    const rawMap = doctorProfile.unavailableSlotsByDate;
    const cleanMap: Record<string, string[]> = {};
    if (rawMap && typeof rawMap === 'object') {
      Object.entries(rawMap).forEach(([k, v]) => {
        if (Array.isArray(v) && v.length > 0) cleanMap[k] = [...v];
      });
    }
    setUnavailableSlotsDraft(cleanMap);
  }, [doctorProfile, availabilityDirty]);

  const allDoctorSlots = useMemo(
    () => (doctorProfile ? getAllConfiguredDoctorSlots(doctorProfile) : []),
    [doctorProfile]
  );

  const isBlockDateFullDay = unavailableDatesDraft.includes(blockDateInput);
  const blockedSlotsForSelectedDate = unavailableSlotsDraft[blockDateInput] || [];

  const toggleBlockFullDay = (dateIso: string) => {
    if (!dateIso) return;
    setAvailabilityDirty(true);
    setAvailabilityMsg(null);
    setAvailabilityErr(null);
    setUnavailableDatesDraft((prev) =>
      prev.includes(dateIso) ? prev.filter((d) => d !== dateIso) : [...prev, dateIso].sort()
    );
  };

  const toggleBlockSlotForDate = (dateIso: string, slot: string) => {
    if (!dateIso || !slot) return;
    setAvailabilityDirty(true);
    setAvailabilityMsg(null);
    setAvailabilityErr(null);
    setUnavailableSlotsDraft((prev) => {
      const current = prev[dateIso] || [];
      const next = current.includes(slot)
        ? current.filter((s) => s !== slot)
        : [...current, slot];
      const copy = { ...prev };
      if (next.length === 0) {
        delete copy[dateIso];
      } else {
        copy[dateIso] = next;
      }
      return copy;
    });
  };

  const setAllSlotsBlockedForDate = (dateIso: string, blockAll: boolean) => {
    if (!dateIso) return;
    setAvailabilityDirty(true);
    setAvailabilityMsg(null);
    setAvailabilityErr(null);
    setUnavailableSlotsDraft((prev) => {
      const copy = { ...prev };
      if (!blockAll) {
        delete copy[dateIso];
      } else {
        copy[dateIso] = [...allDoctorSlots];
      }
      return copy;
    });
  };

  const removeBlockedDateEntry = (dateIso: string) => {
    setAvailabilityDirty(true);
    setAvailabilityMsg(null);
    setAvailabilityErr(null);
    setUnavailableDatesDraft((prev) => prev.filter((d) => d !== dateIso));
    setUnavailableSlotsDraft((prev) => {
      const copy = { ...prev };
      delete copy[dateIso];
      return copy;
    });
  };

  const handleSaveAvailability = async () => {
    if (!doctorProfile) return;
    setSavingAvailability(true);
    setAvailabilityErr(null);
    setAvailabilityMsg(null);
    try {
      const futureFullDates = unavailableDatesDraft.filter((d) => d >= getTodayIso()).sort();
      const futureSlotMap: Record<string, string[]> = {};
      Object.entries(unavailableSlotsDraft).forEach(([d, slots]) => {
        if (d >= getTodayIso() && !futureFullDates.includes(d) && slots.length > 0) {
          futureSlotMap[d] = [...slots];
        }
      });
      await updateDoctorScheduleAndClinics(doctorProfile.doctorId, {
        unavailableDates: futureFullDates,
        unavailableSlotsByDate: futureSlotMap,
      });
      setUnavailableDatesDraft(futureFullDates);
      setUnavailableSlotsDraft(futureSlotMap);
      setAvailabilityDirty(false);
      await refreshProfile();
      setAvailabilityMsg(
        'Saved! Patients will now see these dates and time slots as unavailable when booking or rescheduling.'
      );
      setTimeout(() => setAvailabilityMsg(null), 4500);
    } catch (err) {
      setAvailabilityErr(
        err instanceof Error ? err.message : 'Could not save unavailable dates/slots.'
      );
    } finally {
      setSavingAvailability(false);
    }
  };

  const treatedPatients = useMemo<TreatedPatientRow[]>(() => {
    const aptById = new Map<string, Appointment>();
    appointments.forEach((a) => aptById.set(a.appointmentId, a));
    const seenAptIds = new Set<string>();
    const rows: TreatedPatientRow[] = [];

    prescriptions.forEach((rx) => {
      const apt = aptById.get(rx.appointmentId);
      if (rx.appointmentId) seenAptIds.add(rx.appointmentId);
      const followUpDueIso =
        rx.followUpDays && rx.followUpDays > 0
          ? computeFollowUpDateIso(rx.date, rx.followUpDays)
          : undefined;
      rows.push({
        key: `rx_${rx.prescriptionId}`,
        appointmentId: rx.appointmentId,
        appointment: apt,
        patientName: rx.patientName,
        patientPhone: apt?.whatsappNumber || apt?.patientMobile || '',
        patientEmail: apt?.patientEmail || '',
        patientAge: rx.patientAge ?? apt?.patientAge,
        patientGender: rx.patientGender || apt?.patientGender,
        bookingId: apt?.bookingId,
        visitDate: rx.date,
        diagnosis: rx.diagnosis || '',
        complaint: apt?.symptoms || '',
        rx,
        reportUrls: (apt?.investigationReportUrls || []).filter((u) => isSafeHttpsUrl(u)),
        followUpDays: rx.followUpDays,
        followUpDuration: rx.followUpDuration,
        followUpDueIso: followUpDueIso || undefined,
      });
    });

    appointments.forEach((apt) => {
      if (seenAptIds.has(apt.appointmentId)) return;
      if (
        apt.status === 'done' ||
        apt.status === 'in_consultation' ||
        (apt.investigationReportUrls && apt.investigationReportUrls.length > 0)
      ) {
        rows.push({
          key: `apt_${apt.appointmentId}`,
          appointmentId: apt.appointmentId,
          appointment: apt,
          patientName: apt.patientName,
          patientPhone: apt.whatsappNumber || apt.patientMobile || '',
          patientEmail: apt.patientEmail || '',
          patientAge: apt.patientAge,
          patientGender: apt.patientGender,
          bookingId: apt.bookingId,
          visitDate: apt.date,
          diagnosis: '',
          complaint: apt.symptoms || '',
          reportUrls: (apt.investigationReportUrls || []).filter((u) => isSafeHttpsUrl(u)),
        });
      }
    });

    return rows.sort((a, b) => b.visitDate.localeCompare(a.visitDate));
  }, [appointments, prescriptions]);

  const filteredTreatedPatients = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    const filtered = treatedPatients.filter((p) => {
      if (q) {
        const hay = [
          p.patientName,
          p.patientPhone,
          p.diagnosis,
          p.complaint,
          p.bookingId || '',
          p.visitDate,
          p.followUpDuration || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const daysLeft = p.followUpDueIso ? daysUntilDate(p.followUpDueIso) : null;
      switch (patientFilter) {
        case 'overdue':
          return daysLeft !== null && daysLeft < 0;
        case 'due_today':
          return daysLeft !== null && daysLeft === 0;
        case 'due_7d':
          return daysLeft !== null && daysLeft >= 0 && daysLeft <= 7;
        case 'no_timer':
          return !p.followUpDueIso;
        case 'rx_approved':
          return p.rx?.status === 'approved';
        case 'rx_saved':
          return p.rx?.status === 'draft';
        case 'consulted':
          return !p.rx;
        case 'reports_uploaded':
          return Boolean(p.reportUrls && p.reportUrls.length > 0);
        default:
          return true;
      }
    });

    return [...filtered].sort((a, b) => {
      if (patientSort === 'oldest') {
        return a.visitDate.localeCompare(b.visitDate);
      }
      if (patientSort === 'due_soonest') {
        if (!a.followUpDueIso && !b.followUpDueIso) {
          return b.visitDate.localeCompare(a.visitDate);
        }
        if (!a.followUpDueIso) return 1;
        if (!b.followUpDueIso) return -1;
        return a.followUpDueIso.localeCompare(b.followUpDueIso);
      }
      if (patientSort === 'name_asc') {
        return a.patientName.localeCompare(b.patientName);
      }
      if (patientSort === 'name_desc') {
        return b.patientName.localeCompare(a.patientName);
      }
      return b.visitDate.localeCompare(a.visitDate);
    });
  }, [treatedPatients, patientSearch, patientFilter, patientSort]);

  if (!doctorProfile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-14 text-center space-y-4">
        <h1 className="font-display text-3xl font-semibold text-[#0D3B2E]">
          Complete doctor registration
        </h1>
        <p className="text-sm text-[#355248]">
          Submit your BAMS credentials and clinic details to activate your doctor dashboard.
        </p>
        <button
          type="button"
          onClick={() => navigate({ view: 'join_doctor' })}
          className="px-6 py-3.5 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-sm font-semibold cursor-pointer"
        >
          Start 3-Step Registration
        </button>
      </div>
    );
  }

  if (doctorProfile.approvalStatus !== 'approved') {
    return (
      <div className="max-w-xl mx-auto px-4 py-14 text-center space-y-4">
        <Clock className="w-10 h-10 text-[#C49A3B] mx-auto" />
        <h1 className="font-display text-3xl font-semibold text-[#0D3B2E]">
          {doctorProfile.approvalStatus === 'pending'
            ? 'Approval pending'
            : 'Application needs attention'}
        </h1>
        <p className="text-sm text-[#355248]">
          {doctorProfile.approvalStatus === 'pending'
            ? 'Unapproved doctors cannot view patients or appear publicly. Once an admin approves your certificate, your dashboard and booking link will open automatically.'
            : doctorProfile.rejectionReason || 'Please update and resubmit your doctor registration.'}
        </p>
        {doctorProfile.approvalStatus === 'rejected' && (
          <button
            type="button"
            onClick={() => navigate({ view: 'join_doctor' })}
            className="px-6 py-3.5 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-sm font-semibold cursor-pointer"
          >
            Update Application
          </button>
        )}
      </div>
    );
  }

  const today = getTodayIso();
  const todayApts = appointments.filter((a) => a.date === today && a.status !== 'cancelled');
  const waitingCount = todayApts.filter((a) => a.status === 'waiting').length;
  const bookingUrl = `${window.location.origin}${getDoctorProfilePath(doctorProfile.slug)}`;

  const copyLink = () => {
    navigator.clipboard?.writeText(bookingUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const shareLink = async () => {
    if (navigator.share) {
      await navigator
        .share({
          title: `${doctorProfile.name} — Ayurveez Connect`,
          text: `Book an Ayurvedic teleconsultation with ${doctorProfile.name}`,
          url: bookingUrl,
        })
        .catch(() => copyLink());
    } else {
      copyLink();
    }
  };

  const handleStatusChange = async (aptId: string, status: AppointmentStatus) => {
    setSavingId(aptId);
    try {
      if (isLocalDemoAppointment(aptId)) {
        updateLocalDemoAppointment(doctorProfile.doctorId, aptId, { status });
      } else {
        await updateAppointmentByDoctor(aptId, { status });
      }
      setAppointments((prev) =>
        prev.map((a) => (a.appointmentId === aptId ? { ...a, status } : a))
      );
    } catch {
      setError('Could not update status.');
    } finally {
      setSavingId(null);
    }
  };

  const linkInputRef = useRef<HTMLInputElement | null>(null);

  const handleSaveLink = async (aptId: string) => {
    setSavingId(aptId);
    try {
      const link = (linkInputs[aptId] || '').trim();
      if (isLocalDemoAppointment(aptId)) {
        updateLocalDemoAppointment(doctorProfile.doctorId, aptId, { consultationLink: link });
      } else {
        await updateAppointmentByDoctor(aptId, { consultationLink: link });
      }
      setAppointments((prev) =>
        prev.map((a) => (a.appointmentId === aptId ? { ...a, consultationLink: link } : a))
      );
      setLinkInputs((prev) => ({ ...prev, [aptId]: link }));
      setSelectedQueueApt((prev) =>
        prev && prev.appointmentId === aptId ? { ...prev, consultationLink: link } : prev
      );
      linkInputRef.current?.blur();
      setSavedMsg('Consultation link saved for patient.');
      setTimeout(() => setSavedMsg(null), 2500);
    } catch {
      setError('Could not save consultation link.');
    } finally {
      setSavingId(null);
    }
  };

  const openDoctorReschedule = (apt: Appointment) => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowIso = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
    const defaultDate = apt.date > tomorrowIso ? apt.date : tomorrowIso;
    setRescheduleApt(apt);
    setRescheduleDate(defaultDate);
    setRescheduleSlot('');
    setRescheduleBookedSlots(new Set());
    setRescheduleError(null);
    setRescheduledResult(null);
  };

  const handleConfirmDoctorReschedule = async () => {
    if (!rescheduleApt || !rescheduleDate || !rescheduleSlot) {
      setRescheduleError('Please choose a new date and available time slot.');
      return;
    }
    const targetStart = parseAppointmentStartDate(rescheduleDate, rescheduleSlot);
    if (!targetStart || targetStart.getTime() - Date.now() < 24 * 60 * 60 * 1000) {
      setRescheduleError('Please choose a new slot at least 24 hours (1 day) from now.');
      return;
    }
    setSavingReschedule(true);
    setRescheduleError(null);
    const oldDate = rescheduleApt.date;
    const oldSlot = rescheduleApt.slot;
    try {
      const updated = await rescheduleAppointmentByDoctor({
        appointment: rescheduleApt,
        newDate: rescheduleDate,
        newSlot: rescheduleSlot,
      });
      setAppointments((prev) =>
        prev.map((a) => (a.appointmentId === updated.appointmentId ? updated : a))
      );
      setSelectedQueueApt((prev) =>
        prev && prev.appointmentId === updated.appointmentId ? updated : prev
      );
      setRescheduledResult({ appointment: updated, oldDate, oldSlot });
      setSavedMsg(
        `Appointment rescheduled to ${formatDisplayDate(updated.date)} at ${updated.slot}. Please notify the patient on WhatsApp.`
      );
      setTimeout(() => setSavedMsg(null), 4000);
    } catch (err) {
      setRescheduleError(
        err instanceof Error ? err.message : 'Unable to reschedule appointment right now.'
      );
    } finally {
      setSavingReschedule(false);
    }
  };

  const handleQuickFollowUp = async (rx: Prescription, days: number, label: string) => {
    setSavingTimerRxId(rx.prescriptionId);
    setError(null);
    try {
      await updatePrescriptionFollowUp(rx.prescriptionId, days, label);
      setPrescriptions((prev) =>
        prev.map((item) =>
          item.prescriptionId === rx.prescriptionId
            ? { ...item, followUpDays: days, followUpDuration: label }
            : item
        )
      );
      setSavedMsg(`Revisit reminder set to ${label} for ${rx.patientName}.`);
      setTimeout(() => setSavedMsg(null), 2500);
    } catch {
      setError('Could not update revisit reminder timer.');
    } finally {
      setSavingTimerRxId(null);
    }
  };

  const handleAddDemoPatient = async () => {
    if (!doctorProfile || !user?.email) return;
    setCreatingDemo(true);
    setError(null);
    try {
      const demoApt = await createDemoAppointmentForDoctor(doctorProfile, user.email);
      setAppointments((prev) => [demoApt, ...prev]);
      const diseaseLabel = demoApt.symptoms.split(':')[0] || demoApt.symptoms.slice(0, 60);
      if (isLocalDemoAppointment(demoApt.appointmentId)) {
        setSavedMsg(
          `Demo patient "${demoApt.patientName}" added locally with ${diseaseLabel}. Click "Consult / Rx" to test. (Publish firestore.rules in Firebase Console to sync demo cases to Firestore.)`
        );
      } else {
        setSavedMsg(`Demo patient "${demoApt.patientName}" added with ${diseaseLabel}. Click "Consult / Rx" to test.`);
      }
      setTimeout(() => setSavedMsg(null), 6500);
    } catch (err) {
      let detail = err instanceof Error ? err.message : '';
      try {
        const parsed = JSON.parse(detail) as { error?: string };
        if (parsed?.error) detail = parsed.error;
      } catch {
        // leave plain message
      }
      setError(
        detail
          ? `Could not add demo patient: ${detail}`
          : 'Could not add demo patient right now. Please refresh and try again.'
      );
    } finally {
      setCreatingDemo(false);
    }
  };

  const handleDeleteDemoPatient = async (aptId: string) => {
    setSavingId(aptId);
    setError(null);
    try {
      await deleteDemoAppointmentForDoctor(aptId);
      setAppointments((prev) => prev.filter((a) => a.appointmentId !== aptId));
      setPrescriptions((prev) => prev.filter((r) => r.appointmentId !== aptId));
      setSelectedQueueApt((prev) => (prev?.appointmentId === aptId ? null : prev));
      setReportModalRow((prev) => (prev?.appointmentId === aptId ? null : prev));
      setSavedMsg('Demo patient removed.');
      setTimeout(() => setSavedMsg(null), 2500);
    } catch {
      setError('Could not remove demo patient.');
    } finally {
      setSavingId(null);
    }
  };

  const patientStats = useMemo(() => {
    const approvedRx = prescriptions.filter((r) => r.status === 'approved').length;
    const draftRx = prescriptions.filter((r) => r.status !== 'approved').length;
    const doneApts = appointments.filter((a) => a.status === 'done').length;
    const overdueFollowUps = treatedPatients.filter((r) => {
      if (!r.followUpDueIso) return false;
      const d = daysUntilDate(r.followUpDueIso);
      return d !== null && d < 0;
    }).length;
    const dueTodayFollowUps = treatedPatients.filter((r) => {
      if (!r.followUpDueIso) return false;
      return daysUntilDate(r.followUpDueIso) === 0;
    }).length;
    return {
      treatedTotal: treatedPatients.length,
      approvedRx,
      draftRx,
      doneApts,
      overdueFollowUps,
      dueTodayFollowUps,
    };
  }, [appointments, prescriptions, treatedPatients]);

  const inventoryStats = useMemo(() => {
    const totalItems = inventoryItems.length;
    const totalUnits = inventoryItems.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
    const stockCostValue = inventoryItems.reduce(
      (s, it) => s + (Number(it.quantity) || 0) * (Number(it.purchasePrice) || 0),
      0
    );
    const stockMrpValue = inventoryItems.reduce(
      (s, it) => s + (Number(it.quantity) || 0) * (Number(it.sellingPrice) || 0),
      0
    );
    const outOfStock = inventoryItems.filter((it) => (Number(it.quantity) || 0) <= 0).length;
    const lowStock = inventoryItems.filter((it) => {
      const q = Number(it.quantity) || 0;
      const r = Number(it.reorderLevel) || 0;
      return q > 0 && q <= r;
    }).length;
    let expired = 0;
    let exp30 = 0;
    let exp60 = 0;
    let exp90 = 0;
    inventoryItems.forEach((it) => {
      if (!it.expiryDate) return;
      const d = daysUntilDate(it.expiryDate);
      if (d === null) return;
      if (d < 0) expired += 1;
      else if (d <= 30) exp30 += 1;
      else if (d <= 60) exp60 += 1;
      else if (d <= 90) exp90 += 1;
    });
    const monthKey = getCurrentMonthKey();
    const todaySales = inventorySlips
      .filter((sl) => sl.date === today)
      .reduce((s, sl) => s + (Number(sl.grandTotal) || 0), 0);
    const monthSales = inventorySlips
      .filter((sl) => (sl.date || '').startsWith(monthKey))
      .reduce((s, sl) => s + (Number(sl.grandTotal) || 0), 0);
    return {
      totalItems,
      totalUnits,
      stockCostValue,
      stockMrpValue,
      outOfStock,
      lowStock,
      expired,
      exp30,
      exp60,
      exp90,
      todaySales,
      monthSales,
      totalSlips: inventorySlips.length,
    };
  }, [inventoryItems, inventorySlips, today]);

  const queueToShow =
    tab === 'queue'
      ? todayApts.filter((a) => a.status !== 'done' && a.status !== 'cancelled')
      : appointments.filter((a) => a.status !== 'cancelled');

  const activeSelectedApt = selectedQueueApt
    ? appointments.find((a) => a.appointmentId === selectedQueueApt.appointmentId) || selectedQueueApt
    : null;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9E7420]">
          {doctorProfile.name} · {doctorProfile.degree}
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#0D3B2E]">
          {tab === 'dashboard'
            ? 'Doctor Dashboard'
            : tab === 'queue'
              ? "Today's queue"
              : tab === 'prescriptions'
                ? 'Patients & Prescription'
                : tab === 'clinics'
                  ? 'My Clinics'
                  : 'My Clinic & Link'}
        </h1>
      </div>

      {savedMsg && (
        <div className="p-3.5 rounded-xl bg-[#E3EFEA] border border-[#1B6650]/30 text-sm text-[#0D3B2E] font-medium">
          {savedMsg}
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Dashboard KPIs & Booking Link */}
      {(tab === 'dashboard' || tab === 'link') && (
        <div className="space-y-5">
          {tab === 'dashboard' && (
            <div className="space-y-3.5">
              {(() => {
                const uploadedReportCount = treatedPatients.filter(
                  (r) => r.reportUrls && r.reportUrls.length > 0
                ).length;
                if (uploadedReportCount === 0) return null;
                return (
                  <div className="p-3.5 rounded-2xl bg-[#FDF4DF] border border-[#C49A3B]/60 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-xl bg-[#0D3B2E] text-[#D8B45F] flex items-center justify-center shrink-0 font-bold text-xs tabular-nums">
                        {uploadedReportCount}
                      </span>
                      <div className="text-xs sm:text-sm text-[#0D3B2E] font-semibold leading-snug">
                        {uploadedReportCount} patient{uploadedReportCount > 1 ? 's have' : ' has'}{' '}
                        uploaded investigation report(s) for your review.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPatientFilter('reports_uploaded');
                        navigate({ view: 'doctor_prescriptions' });
                      }}
                      className="px-3.5 py-2 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-bold cursor-pointer shrink-0"
                    >
                      Review Reports
                    </button>
                  </div>
                );
              })()}
              {/* Collapsible Patient Data Section (horizontal bar + bottom dropdown arrow) */}
              <div className="rounded-2xl bg-[#0D3B2E] text-[#FAF6EE] border border-[#0D3B2E] overflow-hidden shadow-xs">
                <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#D8B45F] block">
                      Patient Data
                    </span>
                    <div className="mt-1.5 grid grid-cols-3 gap-4 sm:gap-8">
                      <div>
                        <div className="text-[10.5px] text-[#C8DBD3]">Treated Till Now</div>
                        <div className="font-display text-2xl sm:text-3xl font-semibold tabular-nums leading-tight">
                          {patientStats.treatedTotal}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10.5px] text-[#C8DBD3]">Waiting Now</div>
                        <div className="font-display text-2xl sm:text-3xl font-semibold tabular-nums leading-tight text-[#D8B45F]">
                          {waitingCount}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10.5px] text-[#C8DBD3]">Today's Total</div>
                        <div className="font-display text-2xl sm:text-3xl font-semibold tabular-nums leading-tight">
                          {todayApts.length}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                {patientReportOpen && (
                  <div className="px-4 sm:px-5 pb-4 pt-3 border-t border-[#FAF6EE]/15 bg-[#09261E]/55 space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                      <div className="p-3 rounded-xl bg-[#FAF6EE]/10 border border-[#FAF6EE]/15">
                        <span className="text-[10px] uppercase text-[#C8DBD3] block">Approved Rx</span>
                        <strong className="text-lg font-display text-[#FAF6EE] tabular-nums">
                          {patientStats.approvedRx}
                        </strong>
                      </div>
                      <div className="p-3 rounded-xl bg-[#FAF6EE]/10 border border-[#FAF6EE]/15">
                        <span className="text-[10px] uppercase text-[#C8DBD3] block">Draft Rx</span>
                        <strong className="text-lg font-display text-[#D8B45F] tabular-nums">
                          {patientStats.draftRx}
                        </strong>
                      </div>
                      <div className="p-3 rounded-xl bg-[#FAF6EE]/10 border border-[#FAF6EE]/15">
                        <span className="text-[10px] uppercase text-[#C8DBD3] block">Overdue Follow-up</span>
                        <strong className="text-lg font-display text-rose-300 tabular-nums">
                          {patientStats.overdueFollowUps}
                        </strong>
                      </div>
                      <div className="p-3 rounded-xl bg-[#FAF6EE]/10 border border-[#FAF6EE]/15">
                        <span className="text-[10px] uppercase text-[#C8DBD3] block">Due Today</span>
                        <strong className="text-lg font-display text-amber-200 tabular-nums">
                          {patientStats.dueTodayFollowUps}
                        </strong>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#C8DBD3]">
                      <span>Completed Consultations: {patientStats.doneApts} · Total Queue Records: {appointments.length}</span>
                      <button
                        type="button"
                        onClick={() => navigate({ view: 'doctor_prescriptions' })}
                        className="px-3.5 py-1.5 rounded-lg bg-[#C49A3B] hover:bg-[#D8B45F] text-[#09261E] font-bold text-xs cursor-pointer"
                      >
                        Open Patients &amp; Rx
                      </button>
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setPatientReportOpen((v) => !v)}
                  className="w-full py-2 px-4 bg-[#134E3C]/80 hover:bg-[#1B6650] text-[#D8B45F] text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <span>{patientReportOpen ? 'Hide Patient Report' : 'View Patient Report'}</span>
                  {patientReportOpen ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {/* Collapsible Inventory Data Section (matches Patient Data dark green & gold design) */}
              <div className="rounded-2xl bg-[#0D3B2E] text-[#FAF6EE] border border-[#0D3B2E] overflow-hidden shadow-xs">
                <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#D8B45F] inline-flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5" />
                      Inventory Data
                    </span>
                    <div className="mt-1.5 grid grid-cols-3 gap-4 sm:gap-8">
                      <div>
                        <div className="text-[10.5px] text-[#C8DBD3]">Products / Units</div>
                        <div className="font-display text-2xl sm:text-3xl font-semibold tabular-nums leading-tight">
                          {inventoryStats.totalItems}
                          <span className="text-xs font-sans font-medium text-[#C8DBD3] ml-1">
                            ({inventoryStats.totalUnits})
                          </span>
                        </div>
                      </div>
                      <div>
                        <div className="text-[10.5px] text-[#C8DBD3]">Stock Value</div>
                        <div className="font-display text-xl sm:text-3xl font-semibold tabular-nums leading-tight text-[#D8B45F]">
                          {formatInr(inventoryStats.stockCostValue)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10.5px] text-[#C8DBD3]">Low / Out</div>
                        <div className={`font-display text-2xl sm:text-3xl font-semibold tabular-nums leading-tight ${
                          inventoryStats.outOfStock + inventoryStats.lowStock > 0
                            ? 'text-rose-300'
                            : 'text-[#FAF6EE]'
                        }`}>
                          {inventoryStats.lowStock + inventoryStats.outOfStock}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                {inventoryReportOpen && (
                  <div className="px-4 sm:px-5 pb-4 pt-3 border-t border-[#FAF6EE]/15 bg-[#09261E]/55 space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                      <div className="p-3 rounded-xl bg-[#FAF6EE]/10 border border-[#FAF6EE]/15">
                        <span className="text-[10px] uppercase text-[#C8DBD3] block">MRP Value</span>
                        <strong className="text-sm sm:text-base font-display text-[#FAF6EE] tabular-nums">
                          {formatInr(inventoryStats.stockMrpValue)}
                        </strong>
                      </div>
                      <div className="p-3 rounded-xl bg-[#FAF6EE]/10 border border-[#FAF6EE]/15">
                        <span className="text-[10px] uppercase text-[#C8DBD3] block">Out / Low Stock</span>
                        <strong className="text-sm sm:text-base font-display text-rose-300 tabular-nums">
                          {inventoryStats.outOfStock} out · {inventoryStats.lowStock} low
                        </strong>
                      </div>
                      <div className="p-3 rounded-xl bg-[#FAF6EE]/10 border border-[#FAF6EE]/15">
                        <span className="text-[10px] uppercase text-[#C8DBD3] block">Expiry Alerts</span>
                        <strong className="text-sm sm:text-base font-display text-amber-200 tabular-nums">
                          {inventoryStats.expired} exp · {inventoryStats.exp30} (30d)
                        </strong>
                      </div>
                      <div className="p-3 rounded-xl bg-[#FAF6EE]/10 border border-[#FAF6EE]/15">
                        <span className="text-[10px] uppercase text-[#C8DBD3] block">Month Billing</span>
                        <strong className="text-sm sm:text-base font-display text-[#D8B45F] tabular-nums">
                          {formatInr(inventoryStats.monthSales)}
                        </strong>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#C8DBD3]">
                      <span>
                        Today's Bills: {formatInr(inventoryStats.todaySales)} · 60d Exp: {inventoryStats.exp60} · 90d Exp: {inventoryStats.exp90} · Total Slips: {inventoryStats.totalSlips}
                      </span>
                      <button
                        type="button"
                        onClick={() => navigate({ view: 'doctor_inventory' })}
                        className="px-3.5 py-1.5 rounded-lg bg-[#C49A3B] hover:bg-[#D8B45F] text-[#09261E] font-bold text-xs cursor-pointer"
                      >
                        Open Inventory &amp; Billing
                      </button>
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setInventoryReportOpen((v) => !v)}
                  className="w-full py-2 px-4 bg-[#134E3C]/80 hover:bg-[#1B6650] text-[#D8B45F] text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <span>{inventoryReportOpen ? 'Hide Inventory Report' : 'View Inventory Report'}</span>
                  {inventoryReportOpen ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {teamDueCount > 0 && (
                <button
                  type="button"
                  onClick={() => navigate({ view: 'doctor_team' })}
                  className="w-full p-4 rounded-2xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer hover:bg-amber-100/70 transition-colors"
                >
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-amber-900">
                      Team Salary Due Reminder
                    </div>
                    <p className="text-sm text-amber-950 font-medium mt-0.5">
                      {teamDueCount} team {teamDueCount === 1 ? 'member has' : 'members have'} salary due or overdue ({formatInr(teamDueTotal)} pending).
                    </p>
                  </div>
                  <span className="px-4 py-2 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-xs font-semibold shrink-0">
                    Open Team Manage
                  </span>
                </button>
              )}
            </div>
          )}

          <section className="p-5 sm:p-6 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] space-y-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#9E7420]">
                Your unique booking link
              </div>
              <p className="font-mono text-sm sm:text-base text-[#0D3B2E] break-all">
                {bookingUrl}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={copyLink}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-sm font-semibold cursor-pointer hover:bg-[#134E3C]"
              >
                {copied ? <Check className="w-4 h-4 text-[#D8B45F]" /> : <Copy className="w-4 h-4 text-[#D8B45F]" />}
                <span>{copied ? 'Copied' : 'Copy link'}</span>
              </button>
              <button
                type="button"
                onClick={() => void shareLink()}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-[#0D3B2E] text-[#0D3B2E] text-sm font-semibold cursor-pointer hover:bg-[#0D3B2E]/5"
              >
                <Share2 className="w-4 h-4" />
                <span>Share</span>
              </button>
            </div>
          </section>

          {tab === 'link' && (() => {
            const todayIsoLocal = getTodayIso();
            const upcomingFullDates = unavailableDatesDraft
              .filter((d) => d >= todayIsoLocal)
              .sort();
            const upcomingPartialDates = Object.entries(unavailableSlotsDraft)
              .filter(([d, slots]) => d >= todayIsoLocal && !upcomingFullDates.includes(d) && slots.length > 0)
              .sort(([a], [b]) => a.localeCompare(b));
            const hasBlockedEntries = upcomingFullDates.length > 0 || upcomingPartialDates.length > 0;

            return (
              <section className="p-5 sm:p-6 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-xs font-semibold uppercase tracking-wider text-[#9E7420] inline-flex items-center gap-1.5">
                      <CalendarDays className="w-3.5 h-3.5" />
                      <span>Unavailable Dates &amp; Slots</span>
                    </div>
                    <h2 className="font-display text-2xl font-semibold text-[#0D3B2E]">
                      Mark Leave or Block Time Slots
                    </h2>
                    <p className="text-xs sm:text-sm text-[#4A645B] max-w-2xl">
                      Choose any upcoming date to mark yourself unavailable for the full day or block specific slots. Blocked dates and slots are hidden from patient bookings and reschedule pickers immediately after saving.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingAvailability || !availabilityDirty}
                    onClick={() => void handleSaveAvailability()}
                    className="px-5 py-2.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                  >
                    {savingAvailability ? 'Saving...' : availabilityDirty ? 'Save Availability' : 'Saved'}
                  </button>
                </div>

                {availabilityMsg && (
                  <div className="p-3 rounded-xl bg-[#E3EFEA] border border-[#1B6650]/30 text-xs sm:text-sm text-[#0D3B2E] font-medium">
                    {availabilityMsg}
                  </div>
                )}
                {availabilityErr && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs sm:text-sm text-rose-800">
                    {availabilityErr}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-4 items-start">
                  <div className="space-y-3 p-4 rounded-xl bg-white border border-[#E4D9BE]">
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold uppercase tracking-wider text-[#355248] block">
                        Select Date
                      </label>
                      <input
                        type="date"
                        min={todayIsoLocal}
                        value={blockDateInput}
                        onChange={(e) => {
                          if (e.target.value) setBlockDateInput(e.target.value);
                        }}
                        className="w-full px-3 py-2.5 rounded-xl bg-[#FAF6EE] border border-[#E4D9BE] text-sm text-[#102A22]"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleBlockFullDay(blockDateInput)}
                      className={`w-full py-2.5 px-3 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                        isBlockDateFullDay
                          ? 'bg-rose-700 text-white border-rose-700 hover:bg-rose-800'
                          : 'bg-white text-rose-800 border-rose-300 hover:bg-rose-50'
                      }`}
                    >
                      {isBlockDateFullDay
                        ? 'Full Day Blocked (Click to Unblock)'
                        : 'Block Entire Day (Leave)'}
                    </button>

                    <p className="text-[11px] text-[#5A736A] leading-snug">
                      {formatDisplayDate(blockDateInput)}:{' '}
                      {isBlockDateFullDay
                        ? 'Unavailable all day.'
                        : blockedSlotsForSelectedDate.length > 0
                          ? `${blockedSlotsForSelectedDate.length} slot(s) blocked.`
                          : 'All regular slots open.'}
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-white border border-[#E4D9BE] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-bold uppercase tracking-wider text-[#355248]">
                          Slots for {formatDisplayDate(blockDateInput)}
                        </span>
                        <p className="text-[11px] text-[#5A736A]">
                          Tap a slot to toggle it between open and unavailable.
                        </p>
                      </div>
                      {!isBlockDateFullDay && allDoctorSlots.length > 0 && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setAllSlotsBlockedForDate(blockDateInput, true)}
                            className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 text-[11px] font-semibold cursor-pointer hover:bg-rose-100"
                          >
                            Block all
                          </button>
                          <button
                            type="button"
                            onClick={() => setAllSlotsBlockedForDate(blockDateInput, false)}
                            className="px-2.5 py-1.5 rounded-lg border border-[#E4D9BE] bg-[#FAF6EE] text-[#0D3B2E] text-[11px] font-semibold cursor-pointer hover:bg-[#E3EFEA]"
                          >
                            Clear date
                          </button>
                        </div>
                      )}
                    </div>

                    {isBlockDateFullDay ? (
                      <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900">
                        You marked <strong>{formatDisplayDate(blockDateInput)}</strong> as a full-day leave. Patients will not be able to book any slot on this date.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                        {allDoctorSlots.map((slot) => {
                          const blocked = blockedSlotsForSelectedDate.includes(slot);
                          return (
                            <button
                              key={slot}
                              type="button"
                              onClick={() => toggleBlockSlotForDate(blockDateInput, slot)}
                              className={`px-2.5 py-2 rounded-xl border text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                                blocked
                                  ? 'bg-rose-700 text-white border-rose-700 line-through'
                                  : 'bg-[#FAF6EE] text-[#0D3B2E] border-[#E4D9BE] hover:border-[#0D3B2E] hover:bg-[#E3EFEA]'
                              }`}
                            >
                              {slot}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {hasBlockedEntries && (
                  <div className="space-y-2.5 pt-3 border-t border-[#E4D9BE]">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#355248]">
                      Upcoming Blocked Dates &amp; Slots
                    </div>
                    <div className="space-y-2">
                      {upcomingFullDates.map((d) => (
                        <div
                          key={`full-${d}`}
                          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-rose-50/70 border border-rose-200 text-xs"
                        >
                          <div className="min-w-0">
                            <strong className="text-rose-900">{formatDisplayDate(d)}</strong>
                            <span className="ml-2 text-rose-700 font-medium">Full day unavailable (leave)</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeBlockedDateEntry(d)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-800 hover:bg-rose-100 cursor-pointer font-semibold"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        </div>
                      ))}
                      {upcomingPartialDates.map(([d, slots]) => (
                        <div
                          key={`part-${d}`}
                          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#FAF6EE] border border-[#E4D9BE] text-xs"
                        >
                          <div className="min-w-0">
                            <strong className="text-[#0D3B2E]">{formatDisplayDate(d)}</strong>
                            <span className="ml-2 text-[#5A736A]">
                              Blocked slots: <strong className="text-[#7A3E1D]">{slots.join(', ')}</strong>
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeBlockedDateEntry(d)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#E4D9BE] text-[#355248] hover:bg-[#E3EFEA] cursor-pointer font-semibold"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Clear</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-2 border-t border-[#E4D9BE] flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A736A]">
                  <span>Need to update your regular clinic timings or weekly schedule?</span>
                  <button
                    type="button"
                    onClick={() => navigate({ view: 'profile' })}
                    className="font-semibold text-[#0D3B2E] underline underline-offset-2 cursor-pointer hover:text-[#1B6650]"
                  >
                    Open Profile &amp; Clinics
                  </button>
                </div>
              </section>
            );
          })()}
        </div>
      )}

      {/* Queue List / Grid (Compact horizontal cards, click to open patient detail popup) */}
      {(tab === 'dashboard' || tab === 'queue') && (
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#0D3B2E] inline-flex items-center gap-2">
                <Users className="w-5 h-5 text-[#9E7420]" />
                {tab === 'queue' ? `Queue for ${today}` : 'Upcoming & recent queue'}
              </h2>
              <p className="text-[11px] text-[#5A736A]">
                Tap any patient card to view details, add meeting link, or start consultation
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="inline-flex rounded-xl border border-[#E4D9BE] bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => changeQueueViewMode('list')}
                  aria-label="List view"
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    queueViewMode === 'list'
                      ? 'bg-[#0D3B2E] text-[#FAF6EE]'
                      : 'text-[#355248] hover:bg-[#FAF6EE]'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>List</span>
                </button>
                <button
                  type="button"
                  onClick={() => changeQueueViewMode('grid')}
                  aria-label="Grid view"
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    queueViewMode === 'grid'
                      ? 'bg-[#0D3B2E] text-[#FAF6EE]'
                      : 'text-[#355248] hover:bg-[#FAF6EE]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Grid</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => navigate({ view: 'doctor_prescription_ai' })}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] border border-[#C49A3B]/60 text-xs font-bold cursor-pointer shrink-0 transition-colors shadow-xs"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#D8B45F]" />
                <span>Prescription AI</span>
              </button>
              {canUseDemoPatient && (
                <button
                  type="button"
                  disabled={creatingDemo}
                  onClick={() => void handleAddDemoPatient()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#C49A3B] hover:bg-[#D8B45F] text-[#09261E] text-xs font-bold cursor-pointer disabled:opacity-60 shrink-0 transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{creatingDemo ? 'Adding...' : '+ Add Demo'}</span>
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div className="h-32 rounded-2xl bg-[#F2EBD9] animate-pulse border border-[#E4D9BE]" />
          ) : queueToShow.length === 0 ? (
            <div className="p-10 rounded-2xl bg-[#FDFBF6] border border-dashed border-[#C49A3B]/60 text-center space-y-3 text-sm text-[#4A645B]">
              <p>No appointments booked yet. Share your booking link with patients.</p>
              {canUseDemoPatient && (
                <button
                  type="button"
                  disabled={creatingDemo}
                  onClick={() => void handleAddDemoPatient()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  <UserPlus className="w-3.5 h-3.5 text-[#D8B45F]" />
                  <span>{creatingDemo ? 'Adding demo...' : 'Create Demo Patient to Test Consultation'}</span>
                </button>
              )}
            </div>
          ) : (
            <div
              className={
                queueViewMode === 'grid'
                  ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3'
                  : 'space-y-2.5'
              }
            >
              {queueToShow.map((apt) => {
                const confirmed = isAppointmentConfirmed(apt);
                const statusBadge = getDoctorFacingStatusLabel(apt);
                const isDemo = apt.appointmentId.startsWith('demo_');
                return (
                  <div
                    key={apt.appointmentId}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedQueueApt(apt)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedQueueApt(apt);
                      }
                    }}
                    className={`w-full text-left rounded-2xl border transition-all cursor-pointer hover:border-[#0D3B2E] hover:shadow-sm ${
                      confirmed
                        ? 'bg-[#FDFBF6] border-[#E4D9BE]'
                        : 'bg-[#FDFBF6]/85 border-[#C49A3B]/45'
                    } ${
                      queueViewMode === 'grid'
                        ? 'p-4 flex flex-col justify-between gap-2.5'
                        : 'px-4 py-3 flex items-center justify-between gap-3'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm sm:text-base font-semibold text-[#0D3B2E] truncate">
                          {apt.patientName}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[9.5px] font-bold uppercase tracking-wider shrink-0 ${
                            confirmed
                              ? 'bg-[#E3EFEA] text-[#1B6650] border-[#1B6650]/30'
                              : 'bg-[#FDF4DF] text-[#9E7420] border-[#C49A3B]/40'
                          }`}
                        >
                          {statusBadge}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-md border text-[9.5px] font-bold uppercase bg-white text-[#0D3B2E] border-[#E4D9BE] shrink-0">
                          {apt.visitType === 'follow_up' ? 'Follow-up' : 'New'}
                        </span>
                        {isDemo && (
                          <span className="px-1.5 py-0.5 rounded-md border text-[9px] font-bold uppercase bg-amber-50 text-amber-800 border-amber-300 shrink-0">
                            Demo
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#355248] tabular-nums">
                        <span className="font-semibold text-[#1B6650]">
                          {apt.date} · {apt.slot}
                        </span>
                        <span>
                          {apt.patientAge}y · {apt.patientGender}
                        </span>
                        <span>
                          {apt.consultationMode === 'online'
                            ? 'Online'
                            : formatConsultationModeLabel(apt.consultationMode)}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#5A736A] line-clamp-1">
                        {apt.symptoms}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {confirmed ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-[11px] font-semibold">
                          <Stethoscope className="w-3 h-3 text-[#D8B45F]" />
                          <span>{queueViewMode === 'grid' ? 'Open Details / Rx' : 'Open'}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#F2EBD9] border border-[#E4D9BE] text-[10.5px] font-semibold text-[#7A570F]">
                          <Lock className="w-3 h-3" />
                          <span>Pending</span>
                        </span>
                      )}
                      {isDemo && (
                        <button
                          type="button"
                          disabled={savingId === apt.appointmentId}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteDemoPatient(apt.appointmentId);
                          }}
                          aria-label={`Delete demo appointment ${apt.patientName}`}
                          title="Delete demo appointment"
                          className="inline-flex items-center justify-center w-8 h-8 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer disabled:opacity-50 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Patient Queue Detail Popup Modal */}
      {activeSelectedApt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#09261E]/65 p-3 sm:p-5 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedQueueApt(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-[#FAF6EE] border border-[#E4D9BE] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#0D3B2E] text-[#FAF6EE] flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-xl sm:text-2xl font-semibold truncate">
                    {activeSelectedApt.patientName}
                  </h3>
                  <span className="px-2 py-0.5 rounded-md bg-[#C49A3B] text-[#09261E] text-[10px] font-bold uppercase">
                    {activeSelectedApt.visitType === 'follow_up' ? 'Follow-up' : 'New Registration'}
                  </span>
                </div>
                <p className="text-[11px] text-[#D8B45F] mt-0.5 tabular-nums">
                  {activeSelectedApt.bookingId ? `${activeSelectedApt.bookingId} · ` : ''}
                  {activeSelectedApt.date} · {activeSelectedApt.slot}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedQueueApt(null)}
                aria-label="Close patient popup"
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-[#134E3C] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs text-[#102A22]">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-white border border-[#E4D9BE]">
                  <span className="text-[10px] uppercase font-bold text-[#9E7420] block">Age &amp; Gender</span>
                  <span className="font-semibold text-[#0D3B2E]">
                    {activeSelectedApt.patientAge} yrs · {activeSelectedApt.patientGender}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-white border border-[#E4D9BE]">
                  <span className="text-[10px] uppercase font-bold text-[#9E7420] block">Mode &amp; Fee</span>
                  <span className="font-semibold text-[#0D3B2E]">
                    {activeSelectedApt.consultationMode === 'online'
                      ? `Online (${activeSelectedApt.onlineCallType === 'phone' ? 'Phone' : 'Video'})`
                      : formatConsultationModeLabel(activeSelectedApt.consultationMode)}
                    {activeSelectedApt.consultationFee && activeSelectedApt.consultationFee > 0
                      ? ` · ${formatInr(activeSelectedApt.consultationFee)}`
                      : ''}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-white border border-[#E4D9BE] col-span-2 flex flex-wrap gap-x-4 gap-y-1">
                  {activeSelectedApt.patientMobile && (
                    <span className="inline-flex items-center gap-1 font-semibold text-[#0D3B2E] tabular-nums">
                      <Phone className="w-3.5 h-3.5 text-[#1B6650]" />
                      {activeSelectedApt.patientMobile}
                    </span>
                  )}
                  {activeSelectedApt.patientEmail && (
                    <span className="inline-flex items-center gap-1 text-[#355248] break-all">
                      <Mail className="w-3.5 h-3.5 text-[#1B6650]" />
                      {activeSelectedApt.patientEmail}
                    </span>
                  )}
                  {(activeSelectedApt.patientWeightKg || activeSelectedApt.patientHeightCm || activeSelectedApt.patientBmi) && (
                    <span className="text-[#5A736A] tabular-nums">
                      {activeSelectedApt.patientWeightKg ? `${activeSelectedApt.patientWeightKg} kg` : ''}
                      {activeSelectedApt.patientWeightKg && activeSelectedApt.patientHeightCm ? ' · ' : ''}
                      {activeSelectedApt.patientHeightCm ? `${activeSelectedApt.patientHeightCm} cm` : ''}
                      {activeSelectedApt.patientBmi ? ` · BMI ${activeSelectedApt.patientBmi}` : ''}
                    </span>
                  )}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-white border border-[#E4D9BE] space-y-1.5">
                <span className="text-[10px] uppercase font-bold text-[#1B6650] block">
                  Chief Complaint &amp; Symptoms
                </span>
                <p className="text-xs leading-relaxed text-[#102A22]">{activeSelectedApt.symptoms}</p>
                {activeSelectedApt.symptomDuration && (
                  <p className="text-[11px] font-semibold text-[#9E7420]">
                    Duration: {activeSelectedApt.symptomDuration}
                  </p>
                )}
              </div>

              {activeSelectedApt.medicalHistory && (
                <div className="p-3.5 rounded-xl bg-white border border-[#E4D9BE] space-y-1">
                  <span className="text-[10px] uppercase font-bold text-[#1B6650] block">
                    Medical History / Past Medications
                  </span>
                  <p className="text-xs leading-relaxed text-[#355248]">{activeSelectedApt.medicalHistory}</p>
                </div>
              )}

              {isSafeHttpsUrl(activeSelectedApt.driveRecordsUrl) && (
                <div className="p-3.5 rounded-xl bg-[#EEF5F1] border border-[#1B6650]/30 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-[10px] uppercase font-bold text-[#1B6650] block">
                      Previous Prescriptions / Reports (Google Drive)
                    </span>
                    <p className="text-[11px] text-[#355248] truncate">
                      {activeSelectedApt.driveRecordsUrl}
                    </p>
                  </div>
                  <a
                    href={activeSelectedApt.driveRecordsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-[11px] font-semibold shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Link</span>
                  </a>
                </div>
              )}

              {isAppointmentConfirmed(activeSelectedApt) ? (
                <div className="space-y-3 pt-2 border-t border-[#E4D9BE]">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-[#355248] shrink-0">
                      Queue Status:
                    </label>
                    <select
                      value={activeSelectedApt.status === 'booked' ? 'confirmed' : activeSelectedApt.status}
                      disabled={savingId === activeSelectedApt.appointmentId || activeSelectedApt.status === 'done'}
                      onChange={(e) =>
                        void handleStatusChange(
                          activeSelectedApt.appointmentId,
                          e.target.value as AppointmentStatus
                        )
                      }
                      className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#E4D9BE] text-xs font-semibold text-[#0D3B2E] cursor-pointer"
                    >
                      <option value="confirmed">Confirmed</option>
                      <option value="waiting">Waiting</option>
                      <option value="in_consultation">In consultation</option>
                      <option value="done">Done</option>
                    </select>
                  </div>

                  {(() => {
                    const docPhone =
                      doctorWhatsApp ||
                      doctorProfile.clinics?.[0]?.phone ||
                      profile?.mobile ||
                      '';
                    if (activeSelectedApt.status === 'done') {
                      const matchingRx = prescriptions.find(
                        (p) => p.appointmentId === activeSelectedApt.appointmentId
                      );
                      const followUpDate = matchingRx
                        ? computeFollowUpDateIso(matchingRx.date, matchingRx.followUpDays) || ''
                        : '';
                      const followUpReminderUrl = buildFollowUpReminderWhatsAppUrl({
                        appointment: activeSelectedApt,
                        doctorName: doctorProfile.name,
                        doctorPhone: docPhone,
                        followUpDate,
                      });
                      return (
                        <div className="space-y-2.5">
                          <div className="p-3 rounded-xl bg-[#EEF5F1] border border-[#1B6650]/30 text-xs text-[#0D3B2E] space-y-1">
                            <div className="font-bold">Consultation Completed</div>
                            <p className="text-[11px] text-[#355248]">
                              {followUpDate
                                ? `Scheduled follow-up date: ${formatDisplayDate(followUpDate)}.`
                                : 'Send a gentle follow-up reminder so the patient continues recovery on time.'}
                            </p>
                          </div>
                          <a
                            href={followUpReminderUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1B6650] hover:bg-[#0D3B2E] text-white text-xs font-bold transition-colors"
                          >
                            <MessageCircle className="w-4 h-4" />
                            <span>Send Follow-up Reminder</span>
                          </a>
                        </div>
                      );
                    }

                    const savedLink = (activeSelectedApt.consultationLink || '').trim();
                    const draftLink =
                      linkInputs[activeSelectedApt.appointmentId] !== undefined
                        ? linkInputs[activeSelectedApt.appointmentId]
                        : savedLink;
                    const isDirty = draftLink.trim() !== savedLink;
                    const showSaveButton = isDirty && (draftLink.trim().length > 0 || savedLink.length > 0);
                    const reminderUrl = buildAppointmentReminderWhatsAppUrl({
                      appointment: activeSelectedApt,
                      doctorName: doctorProfile.name,
                      doctorPhone: docPhone,
                      meetingLinkOverride: draftLink.trim() || savedLink,
                    });
                    return (
                      <div className="space-y-2.5">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-[11px] font-bold uppercase tracking-wider text-[#355248] block">
                              Consultation Meeting Link / Call Number
                            </label>
                            {savedLink && !isDirty && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#E3EFEA] text-[#1B6650] text-[10px] font-bold">
                                <Check className="w-3 h-3" />
                                Saved
                              </span>
                            )}
                          </div>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <div className="relative flex-1">
                              <Video className="w-4 h-4 text-[#9E7420] absolute left-3 top-1/2 -translate-y-1/2" />
                              <input
                                ref={linkInputRef}
                                type="text"
                                value={draftLink}
                                onChange={(e) =>
                                  setLinkInputs((prev) => ({
                                    ...prev,
                                    [activeSelectedApt.appointmentId]: e.target.value,
                                  }))
                                }
                                placeholder="Add Meet / Zoom link or phone number..."
                                className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-[#E4D9BE] text-xs text-[#102A22]"
                              />
                            </div>
                            {showSaveButton && (
                              <button
                                type="button"
                                disabled={savingId === activeSelectedApt.appointmentId}
                                onClick={() => void handleSaveLink(activeSelectedApt.appointmentId)}
                                className="px-4 py-2 rounded-xl border border-[#0D3B2E] bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-60"
                              >
                                {savingId === activeSelectedApt.appointmentId ? 'Saving...' : 'Save Link'}
                              </button>
                            )}
                          </div>
                        </div>

                        <a
                          href={reminderUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1B6650] hover:bg-[#0D3B2E] text-white text-xs font-bold transition-colors"
                        >
                          <MessageCircle className="w-4 h-4" />
                          <span>Send WhatsApp Appointment Reminder</span>
                        </a>

                        {!isLocalDemoAppointment(activeSelectedApt.appointmentId) &&
                          activeSelectedApt.status !== 'in_consultation' && (
                            <div className="pt-2 border-t border-[#E4D9BE] space-y-2">
                              {canDoctorRescheduleAppointment(activeSelectedApt) ? (
                                <button
                                  type="button"
                                  onClick={() => openDoctorReschedule(activeSelectedApt)}
                                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#0D3B2E]/35 bg-white hover:bg-[#E3EFEA] text-[#0D3B2E] text-xs font-bold cursor-pointer transition-colors"
                                >
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  <span>Reschedule Appointment (≥ 24h prior)</span>
                                </button>
                              ) : (
                                <p className="text-[11px] text-[#789087] inline-flex items-center gap-1.5">
                                  <Clock className="w-3.5 h-3.5" />
                                  <span>Reschedule closed (must be at least 1 day / 24h prior)</span>
                                </p>
                              )}
                              {activeSelectedApt.rescheduledFrom && (
                                <a
                                  href={buildDoctorRescheduleWhatsAppUrl({
                                    appointment: activeSelectedApt,
                                    doctorName: doctorProfile.name,
                                    doctorPhone: docPhone,
                                    clinicName:
                                      activeSelectedApt.clinicName ||
                                      doctorProfile.clinics?.[0]?.name,
                                  })}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#C49A3B] hover:bg-[#D8B45F] text-[#09261E] text-xs font-bold transition-colors"
                                >
                                  <MessageCircle className="w-4 h-4" />
                                  <span>Notify Patient on WhatsApp (Rescheduled)</span>
                                </a>
                              )}
                            </div>
                          )}
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="p-3 rounded-xl bg-[#FDF4DF] border border-[#C49A3B]/50 text-[11px] text-[#7A570F]">
                    Payment verification is pending with Ayurveez admin. Consultation and meeting link unlock automatically once confirmed.
                  </div>
                  {!isLocalDemoAppointment(activeSelectedApt.appointmentId) &&
                    canDoctorRescheduleAppointment(activeSelectedApt) && (
                      <button
                        type="button"
                        onClick={() => openDoctorReschedule(activeSelectedApt)}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#0D3B2E]/35 bg-white hover:bg-[#E3EFEA] text-[#0D3B2E] text-xs font-bold cursor-pointer transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Reschedule Appointment (≥ 24h prior)</span>
                      </button>
                    )}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-[#F2EBD9]/60 border-t border-[#E4D9BE] flex flex-wrap items-center justify-between gap-2">
              {activeSelectedApt.appointmentId.startsWith('demo_') ? (
                <button
                  type="button"
                  disabled={savingId === activeSelectedApt.appointmentId}
                  onClick={() => void handleDeleteDemoPatient(activeSelectedApt.appointmentId)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove Demo</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setSelectedQueueApt(null)}
                  className="px-4 py-2 rounded-xl border border-[#E4D9BE] bg-white text-xs font-semibold text-[#0D3B2E] cursor-pointer"
                >
                  Close
                </button>
              )}

              {isAppointmentConfirmed(activeSelectedApt) && (
                <button
                  type="button"
                  onClick={() => {
                    const target = activeSelectedApt;
                    setSelectedQueueApt(null);
                    onOpenConsultation(
                      target,
                      appointments.filter((a) => a.patientId === target.patientId)
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-semibold cursor-pointer"
                >
                  <Stethoscope className="w-4 h-4 text-[#D8B45F]" />
                  <span>Start Consult / Rx</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Patients & Prescription Tab */}
      {tab === 'prescriptions' && (
        <section className="space-y-4">
          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#9E7420] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={patientSearch}
                onChange={(e) => setPatientSearch(e.target.value)}
                placeholder="Search patients by name, phone, diagnosis, complaint, or booking ID..."
                className="w-full pl-11 pr-4 py-3 rounded-xl bg-white border border-[#E4D9BE] text-sm text-[#102A22] focus:outline-none focus:ring-2 focus:ring-[#C49A3B]/50 focus:border-[#0D3B2E]"
              />
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
              <label className="relative inline-flex items-center flex-1 sm:flex-initial">
                <Filter className="w-3.5 h-3.5 text-[#9E7420] absolute left-3 pointer-events-none" />
                <span className="sr-only">Filter patients</span>
                <select
                  value={patientFilter}
                  onChange={(e) =>
                    setPatientFilter(
                      e.target.value as
                        | 'all'
                        | 'overdue'
                        | 'due_today'
                        | 'due_7d'
                        | 'no_timer'
                        | 'rx_approved'
                        | 'rx_saved'
                        | 'consulted'
                        | 'reports_uploaded'
                    )
                  }
                  className="w-full sm:w-auto pl-8 pr-7 py-3 rounded-xl bg-white border border-[#E4D9BE] text-xs font-semibold text-[#0D3B2E] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#C49A3B]/50"
                >
                  <option value="all">Filter: All ({treatedPatients.length})</option>
                  <option value="reports_uploaded">
                    Reports Uploaded ({treatedPatients.filter((r) => (r.reportUrls?.length || 0) > 0).length})
                  </option>
                  <option value="overdue">Overdue Revisit</option>
                  <option value="due_today">Due Today</option>
                  <option value="due_7d">Due in 7 Days</option>
                  <option value="no_timer">No Timer Set</option>
                  <option value="rx_approved">Rx Approved</option>
                  <option value="rx_saved">Rx Saved</option>
                  <option value="consulted">Consulted (No Rx)</option>
                </select>
              </label>

              <label className="relative inline-flex items-center flex-1 sm:flex-initial">
                <ArrowUpDown className="w-3.5 h-3.5 text-[#9E7420] absolute left-3 pointer-events-none" />
                <span className="sr-only">Sort patients</span>
                <select
                  value={patientSort}
                  onChange={(e) =>
                    setPatientSort(
                      e.target.value as
                        | 'latest'
                        | 'oldest'
                        | 'due_soonest'
                        | 'name_asc'
                        | 'name_desc'
                    )
                  }
                  className="w-full sm:w-auto pl-8 pr-7 py-3 rounded-xl bg-white border border-[#E4D9BE] text-xs font-semibold text-[#0D3B2E] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#C49A3B]/50"
                >
                  <option value="latest">Sort: Latest Visit First</option>
                  <option value="oldest">Oldest Visit First</option>
                  <option value="due_soonest">Due Date Soonest</option>
                  <option value="name_asc">Name A–Z</option>
                  <option value="name_desc">Name Z–A</option>
                </select>
              </label>

              {(patientFilter !== 'all' || patientSort !== 'latest' || patientSearch.trim()) && (
                <button
                  type="button"
                  onClick={() => {
                    setPatientFilter('all');
                    setPatientSort('latest');
                    setPatientSearch('');
                  }}
                  className="inline-flex items-center gap-1 px-3 py-3 rounded-xl border border-[#E4D9BE] bg-[#FAF6EE] text-[#0D3B2E] text-xs font-semibold cursor-pointer hover:bg-[#F2EBD9]"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-[#5A736A]">
            <span className="tabular-nums">
              Showing <strong className="text-[#0D3B2E]">{filteredTreatedPatients.length}</strong> of{' '}
              {treatedPatients.length} patient records
            </span>
            {patientFilter !== 'all' && (
              <span className="px-2 py-0.5 rounded-md bg-[#E3EFEA] text-[#1B6650] font-semibold">
                Filter active
              </span>
            )}
          </div>

          {loading ? (
            <div className="h-36 rounded-2xl bg-[#F2EBD9] animate-pulse border border-[#E4D9BE]" />
          ) : filteredTreatedPatients.length === 0 ? (
            <div className="p-10 rounded-2xl bg-[#FDFBF6] border border-dashed border-[#C49A3B]/60 text-center text-sm text-[#4A645B]">
              {patientSearch.trim() || patientFilter !== 'all'
                ? 'No patients match your current search or filter.'
                : 'No checked patients or prescriptions saved yet. Open a patient from your queue to consult.'}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredTreatedPatients.map((row) => {
                const daysLeft = row.followUpDueIso ? daysUntilDate(row.followUpDueIso) : null;
                const dueSoonOrOverdue = daysLeft !== null && daysLeft <= 3;
                const timerBadgeText =
                  daysLeft === null
                    ? null
                    : daysLeft < 0
                      ? `Overdue by ${Math.abs(daysLeft)}d`
                      : daysLeft === 0
                        ? 'Due today'
                        : `Due in ${daysLeft}d`;
                const origin =
                  typeof window !== 'undefined' && window.location?.origin
                    ? window.location.origin
                    : '';
                const cleanDx = stripSampleDraftLabel(row.diagnosis);
                const waUrl = row.patientPhone
                  ? buildPatientFollowUpWhatsAppUrl({
                      patientPhone: row.patientPhone,
                      patientName: row.patientName,
                      doctorName: doctorProfile.name,
                      doctorWhatsApp,
                      clinicName: doctorProfile.clinics?.[0]?.name || '',
                      visitDate: row.visitDate,
                      diagnosis: cleanDx || row.complaint,
                      followUpDuration: row.followUpDuration,
                      followUpDateIso: row.followUpDueIso,
                      bookingSlug: doctorProfile.slug,
                      origin,
                    })
                  : '';

                return (
                  <article
                    key={row.key}
                    className="p-5 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] space-y-3"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-semibold text-[#0D3B2E]">
                            {row.patientName}
                          </h3>
                          {row.rx ? (
                            <span
                              className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wider ${
                                row.rx.status === 'approved'
                                  ? 'bg-[#E3EFEA] text-[#1B6650] border-[#1B6650]/30'
                                  : 'bg-[#FDF4DF] text-[#9E7420] border-[#C49A3B]/40'
                              }`}
                            >
                              {row.rx.status === 'approved' ? 'Rx Approved' : 'Rx Saved'}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wider bg-[#F2EBD9] text-[#5A736A] border-[#E4D9BE]">
                              Consulted
                            </span>
                          )}
                          {timerBadgeText && (
                            <span
                              className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1 tabular-nums ${
                                daysLeft !== null && daysLeft < 0
                                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                                  : dueSoonOrOverdue
                                    ? 'bg-amber-50 text-amber-900 border-amber-300'
                                    : 'bg-[#E3EFEA] text-[#0D3B2E] border-[#1B6650]/30'
                              }`}
                            >
                              <Clock className="w-3 h-3" />
                              <span>{timerBadgeText}</span>
                            </span>
                          )}
                          {row.followUpDuration && (
                            <span className="px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1 bg-white text-[#0D3B2E] border-[#E4D9BE]">
                              <CalendarDays className="w-3 h-3" />
                              <span>
                                Revisit: {row.followUpDuration}
                                {row.followUpDueIso
                                  ? ` · ${formatDisplayDate(row.followUpDueIso)}`
                                  : ''}
                              </span>
                            </span>
                          )}
                        </div>

                        <p className="text-sm text-[#355248] font-medium">
                          {cleanDx || row.complaint || 'Ayurvedic consultation'}
                        </p>

                        <p className="text-xs text-[#4A645B] tabular-nums">
                          Visit: {formatDisplayDate(row.visitDate)}
                          {row.patientAge ? ` · ${row.patientAge} yrs` : ''}
                          {row.patientGender ? ` · ${row.patientGender}` : ''}
                          {row.patientPhone ? ` · +91 ${row.patientPhone}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {row.reportUrls && row.reportUrls.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setReportModalRow(row)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#FDF4DF] hover:bg-[#F5E4BC] border border-[#C49A3B]/60 text-[#0D3B2E] text-xs font-bold cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5 text-[#9E7420]" />
                            <span>View Reports ({row.reportUrls.length})</span>
                          </button>
                        )}
                        {row.rx && (
                          <button
                            type="button"
                            onClick={() => setPrintRx(row.rx!)}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-semibold cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5 text-[#D8B45F]" />
                            <span>View / Print</span>
                          </button>
                        )}
                        {waUrl ? (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1B6650] hover:bg-[#0D3B2E] text-[#FAF6EE] text-xs font-semibold transition-colors"
                          >
                            <MessageCircle className="w-3.5 h-3.5 text-[#D8B45F]" />
                            <span>WhatsApp Reminder</span>
                          </a>
                        ) : (
                          <span className="text-[11px] text-[#789087] px-2">
                            No patient WhatsApp saved
                          </span>
                        )}
                        {row.appointmentId &&
                          (row.appointmentId.startsWith('demo_') ||
                            isLocalDemoAppointment(row.appointmentId)) && (
                            <button
                              type="button"
                              disabled={savingId === row.appointmentId}
                              onClick={() => void handleDeleteDemoPatient(row.appointmentId!)}
                              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                              title="Delete demo patient"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete Demo</span>
                            </button>
                          )}
                      </div>
                    </div>

                    {row.rx && (
                      <div className="pt-3 border-t border-[#E4D9BE] flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A736A] mr-1">
                          Revisit timer:
                        </span>
                        {(
                          [
                            { days: 7, label: '7 days' },
                            { days: 14, label: '14 days' },
                            { days: 30, label: '1 month' },
                            { days: 90, label: '3 months' },
                          ] as const
                        ).map((preset) => {
                          const active = row.followUpDays === preset.days;
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              disabled={savingTimerRxId === row.rx!.prescriptionId}
                              onClick={() =>
                                void handleQuickFollowUp(row.rx!, preset.days, preset.label)
                              }
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors disabled:opacity-50 ${
                                active
                                  ? 'bg-[#0D3B2E] text-[#FAF6EE] border-[#0D3B2E]'
                                  : 'bg-white text-[#0D3B2E] border-[#E4D9BE] hover:border-[#0D3B2E]'
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Fallback if old clinics tab is ever rendered directly */}
      {tab === 'clinics' && (
        <section className="p-8 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] text-center space-y-4">
          <p className="text-sm text-[#355248]">
            My Clinics &amp; Available Slots have moved to your Doctor Profile page.
          </p>
          <button
            type="button"
            onClick={() => navigate({ view: 'profile' })}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-sm font-semibold cursor-pointer"
          >
            <User className="w-4 h-4 text-[#D8B45F]" />
            <span>Open Profile Page</span>
          </button>
        </section>
      )}

      {printRx && (
        <PrescriptionPrintModal prescription={printRx} onClose={() => setPrintRx(null)} />
      )}

      {reportModalRow && (
        <div
          className="fixed inset-0 z-50 bg-[#072019]/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setReportModalRow(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-[#FAF6EE] border border-[#E4D9BE] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#0D3B2E] text-[#FAF6EE] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#D8B45F] block">
                  Uploaded Investigation Reports
                </span>
                <h3 className="text-base font-semibold truncate">{reportModalRow.patientName}</h3>
              </div>
              <button
                type="button"
                onClick={() => setReportModalRow(null)}
                className="w-8 h-8 rounded-lg bg-[#FAF6EE]/10 hover:bg-[#FAF6EE]/20 flex items-center justify-center cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-[#4A645B]">
                Booking ID:{' '}
                <strong className="font-mono text-[#0D3B2E]">
                  {reportModalRow.bookingId || reportModalRow.appointmentId || '—'}
                </strong>{' '}
                · Visit: {formatDisplayDate(reportModalRow.visitDate)}
              </p>

              <div className="space-y-2">
                {(reportModalRow.reportUrls || []).map((url, idx) => (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-white border border-[#E4D9BE] hover:border-[#0D3B2E] transition-colors"
                  >
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-[#0D3B2E] block">
                        Investigation Report #{idx + 1}
                      </span>
                      <span className="text-[11px] text-[#4A645B] truncate block">{url}</span>
                    </div>
                    <ExternalLink className="w-4 h-4 text-[#1B6650] shrink-0" />
                  </a>
                ))}
              </div>

              <div className="pt-3 border-t border-[#E4D9BE] space-y-2">
                <p className="text-[11px] font-semibold text-[#5A736A]">
                  Notify patient that you checked the report &amp; invite for follow-up:
                </p>
                <div className="flex flex-wrap gap-2">
                  {reportModalRow.appointment && (
                    <a
                      href={buildReportCheckedFollowUpWhatsAppUrl({
                        appointment: reportModalRow.appointment,
                        doctorName: doctorProfile.name,
                        doctorSlug: doctorProfile.slug,
                      })}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1B6650] hover:bg-[#0D3B2E] text-white text-xs font-bold"
                    >
                      <MessageCircle className="w-4 h-4 text-[#D8B45F]" />
                      <span>Send WhatsApp</span>
                    </a>
                  )}
                  {reportModalRow.patientEmail && (
                    <a
                      href={`mailto:${encodeURIComponent(reportModalRow.patientEmail)}?subject=${encodeURIComponent(
                        `Report Checked — Please Book Follow-up with ${doctorProfile.name}`
                      )}&body=${encodeURIComponent(
                        `Namaste ${reportModalRow.patientName} ji,\n\nWe have checked your uploaded investigation report(s) for booking ${
                          reportModalRow.bookingId || reportModalRow.appointmentId || ''
                        }. Please book a follow-up consultation with ${doctorProfile.name} so we can review the findings and guide your next step.\n\nWarm regards,\n${doctorProfile.name}\nAyurveez Connect`
                      )}`}
                      className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-bold"
                    >
                      <Mail className="w-4 h-4 text-[#D8B45F]" />
                      <span>Send Email</span>
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Doctor Reschedule Modal (minimum 24 hours / 1 day prior + WhatsApp Notify) */}
      {rescheduleApt && (() => {
        const docPhone =
          doctorWhatsApp || doctorProfile.clinics?.[0]?.phone || profile?.mobile || '';
        const modeSchedule = getScheduleForMode(
          doctorProfile,
          rescheduleApt.consultationMode || 'online'
        );
        const modeSlots = modeSchedule.timeSlots?.length
          ? modeSchedule.timeSlots
          : doctorProfile.timeSlots || [];
        const tomorrowDate = new Date();
        tomorrowDate.setDate(tomorrowDate.getDate() + 1);
        const minRescheduleDate = `${tomorrowDate.getFullYear()}-${String(
          tomorrowDate.getMonth() + 1
        ).padStart(2, '0')}-${String(tomorrowDate.getDate()).padStart(2, '0')}`;
        const nowMs = Date.now();
        const oneDayMs = 24 * 60 * 60 * 1000;

        return (
          <div
            className="fixed inset-0 z-50 bg-[#072019]/65 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => {
              setRescheduleApt(null);
              setRescheduledResult(null);
            }}
          >
            <div
              className="w-full max-w-md rounded-2xl bg-[#FAF6EE] border border-[#E4D9BE] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 bg-[#0D3B2E] text-[#FAF6EE] flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#D8B45F] block">
                    {rescheduledResult ? 'Appointment Rescheduled' : 'Reschedule Appointment'}
                  </span>
                  <h3 className="text-base font-semibold truncate">{rescheduleApt.patientName}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRescheduleApt(null);
                    setRescheduledResult(null);
                  }}
                  aria-label="Close reschedule modal"
                  className="w-8 h-8 rounded-lg bg-[#FAF6EE]/10 hover:bg-[#FAF6EE]/20 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto">
                {rescheduledResult ? (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-[#E3EFEA] border border-[#1B6650]/40 text-xs sm:text-sm text-[#0D3B2E] space-y-1.5">
                      <p className="font-bold flex items-center gap-1.5 text-[#1B6650]">
                        <Check className="w-4 h-4 shrink-0" />
                        <span>Reschedule saved successfully!</span>
                      </p>
                      <p>
                        <strong>Previous:</strong> {formatDisplayDate(rescheduledResult.oldDate)} at{' '}
                        {rescheduledResult.oldSlot}
                      </p>
                      <p>
                        <strong>New Slot:</strong>{' '}
                        {formatDisplayDate(rescheduledResult.appointment.date)} at{' '}
                        {rescheduledResult.appointment.slot}
                      </p>
                    </div>
                    <p className="text-xs text-[#4A645B] leading-relaxed">
                      Tap <strong>Notify Patient on WhatsApp</strong> below to open WhatsApp with a prefilled reschedule message ready to send to{' '}
                      <strong>{rescheduledResult.appointment.patientName}</strong>.
                    </p>
                    <a
                      href={buildDoctorRescheduleWhatsAppUrl({
                        appointment: rescheduledResult.appointment,
                        doctorName: doctorProfile.name,
                        oldDate: rescheduledResult.oldDate,
                        oldSlot: rescheduledResult.oldSlot,
                        doctorPhone: docPhone,
                        clinicName:
                          rescheduledResult.appointment.clinicName ||
                          doctorProfile.clinics?.[0]?.name,
                      })}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#1B6650] hover:bg-[#0D3B2E] text-white text-sm font-bold transition-colors"
                    >
                      <MessageCircle className="w-4 h-4 text-[#D8B45F]" />
                      <span>Notify Patient on WhatsApp</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setRescheduleApt(null);
                        setRescheduledResult(null);
                      }}
                      className="w-full py-2.5 rounded-xl border border-[#E4D9BE] bg-white text-xs font-semibold text-[#355248] cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                ) : (
                  <>
                    <p className="text-xs text-[#4A645B]">
                      Current slot: <strong>{formatDisplayDate(rescheduleApt.date)}</strong> at{' '}
                      <strong>{rescheduleApt.slot}</strong> ·{' '}
                      {formatConsultationModeLabel(rescheduleApt.consultationMode)}. Choose a new slot at least 24 hours (1 day) ahead.
                    </p>

                    {rescheduleError && (
                      <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                        {rescheduleError}
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold uppercase tracking-wider text-[#355248] block">
                        New Date
                      </label>
                      <input
                        type="date"
                        min={minRescheduleDate}
                        value={rescheduleDate}
                        onChange={(e) => {
                          setRescheduleDate(e.target.value);
                          setRescheduleSlot('');
                          setRescheduleError(null);
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E4D9BE] text-sm text-[#102A22]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold uppercase tracking-wider text-[#355248] block">
                        Available Slots
                      </label>
                      {loadingRescheduleSlots ? (
                        <div className="h-20 rounded-xl bg-[#F2EBD9] animate-pulse" />
                      ) : isDoctorDateUnavailable(doctorProfile, rescheduleDate) ? (
                        <p className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-xl p-3">
                          You marked this date as unavailable (leave) in My Clinic &amp; Link. Pick another date.
                        </p>
                      ) : modeSlots.length === 0 ? (
                        <p className="text-xs text-[#789087]">
                          No slots configured for this consultation mode. Update slots in your Doctor Profile first.
                        </p>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {modeSlots.map((slot) => {
                            const isBooked = rescheduleBookedSlots.has(slot);
                            const isBlockedByDoc = getDoctorBlockedSlotsForDate(
                              doctorProfile,
                              rescheduleDate
                            ).includes(slot);
                            const isCurrent =
                              rescheduleDate === rescheduleApt.date && slot === rescheduleApt.slot;
                            const start = parseAppointmentStartDate(rescheduleDate, slot);
                            const tooSoon = !start || start.getTime() - nowMs < oneDayMs;
                            const disabled = isBooked || isBlockedByDoc || isCurrent || tooSoon;
                            const isSelected = rescheduleSlot === slot;
                            return (
                              <button
                                key={slot}
                                type="button"
                                disabled={disabled}
                                onClick={() => {
                                  setRescheduleSlot(slot);
                                  setRescheduleError(null);
                                }}
                                title={isBlockedByDoc ? 'Blocked in My Clinic & Link' : undefined}
                                className={`px-2.5 py-2 rounded-xl border text-xs font-semibold tabular-nums transition-colors ${
                                  isSelected
                                    ? 'bg-[#0D3B2E] text-[#FAF6EE] border-[#0D3B2E] cursor-pointer'
                                    : disabled
                                      ? 'bg-stone-100 text-stone-400 border-stone-200 cursor-not-allowed line-through'
                                      : 'bg-white text-[#0D3B2E] border-[#E4D9BE] hover:border-[#0D3B2E] cursor-pointer'
                                }`}
                              >
                                {slot}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E4D9BE]">
                      <button
                        type="button"
                        onClick={() => setRescheduleApt(null)}
                        className="px-4 py-2.5 rounded-xl border border-[#E4D9BE] text-xs font-semibold text-[#355248] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingReschedule || !rescheduleSlot}
                        onClick={() => void handleConfirmDoctorReschedule()}
                        className="px-5 py-2.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {savingReschedule ? 'Saving...' : 'Confirm Reschedule'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
