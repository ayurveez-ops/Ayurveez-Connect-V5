import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Video,
  CalendarDays,
  FileText,
  Save,
  ExternalLink,
  ArrowLeft,
  ShieldAlert,
  HeartPulse,
  Plus,
  Trash2,
  Upload,
  CheckCircle2,
  Clock,
  Pill,
  MessageCircle,
  RefreshCw,
  X,
  User,
  Truck,
  CreditCard,
  Search,
  ArrowUpDown,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  getBookedSlotsForDate,
  getDoctorPublicById,
  getPrescriptionByIdForViewer,
  listApprovedDoctors,
  listPatientApprovedPrescriptions,
  listPatientAppointments,
  listPatientMedicineOrders,
  rescheduleAppointmentByPatient,
  saveInvestigationReportsForAppointment,
  updateUserProfileFields,
} from '../lib/firestoreService';
import {
  AYURVEEZ_ADMIN_ORDER_WHATSAPP,
  buildAdminMedicineOrderWhatsAppUrl,
  canRescheduleAppointment,
  formatConsultationModeLabel,
  formatDisplayDate,
  formatInr,
  formatStatusLabel,
  getEffectiveFollowUpFee,
  getDoctorBlockedSlotsForDate,
  getDoctorProfilePath,
  getFreeFollowUpExpiryIso,
  getScheduleForMode,
  getTodayIso,
  isDoctorDateUnavailable,
  isEligibleForFreeFollowUp,
  isSafeHttpsUrl,
  stripSampleDraftLabel,
  type Appointment,
  type DoctorPublic,
  type MedicineOrder,
  type Prescription,
} from '../lib/types';
import { PrescriptionPrintModal } from './PrescriptionPrintModal';
import type { AppRoute } from './ShellHeader';

// -----------------------------------------------------------------------------
// My Appointments (with 3-hour Reschedule modal, free Follow-up CTA, hide link when done)
// -----------------------------------------------------------------------------
export const MyAppointmentsView: React.FC<{ navigate: (next: AppRoute) => void }> = ({ navigate }) => {
  const { user } = useAuth();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [rxs, setRxs] = useState<Prescription[]>([]);
  const [doctorsMap, setDoctorsMap] = useState<Map<string, DoctorPublic>>(() => new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Reschedule modal state
  const [rescheduleApt, setRescheduleApt] = useState<Appointment | null>(null);
  const [rescheduleDoc, setRescheduleDoc] = useState<DoctorPublic | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleSlot, setRescheduleSlot] = useState('');
  const [bookedSlots, setBookedSlots] = useState<Set<string>>(new Set());
  const [loadingReschedule, setLoadingReschedule] = useState(false);
  const [savingReschedule, setSavingReschedule] = useState(false);
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    setLoading(true);
    Promise.all([
      listPatientAppointments(user.uid),
      listPatientApprovedPrescriptions(user.uid).catch(() => [] as Prescription[]),
      listApprovedDoctors().catch(() => [] as DoctorPublic[]),
    ])
      .then(([aptList, rxList, docList]) => {
        if (!active) return;
        setAppointments(aptList);
        setRxs(rxList);
        const map = new Map<string, DoctorPublic>();
        docList.forEach((d) => map.set(d.doctorId, d));
        setDoctorsMap(map);
      })
      .catch(() => {
        if (active) setError('Could not load your appointments.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const rxByAptId = useMemo(() => {
    const map = new Map<string, Prescription>();
    rxs.forEach((rx) => {
      if (rx.appointmentId) map.set(rx.appointmentId, rx);
    });
    return map;
  }, [rxs]);

  const openReschedule = async (apt: Appointment) => {
    setRescheduleApt(apt);
    setRescheduleDoc(null);
    setRescheduleDate(apt.date >= getTodayIso() ? apt.date : getTodayIso());
    setRescheduleSlot('');
    setBookedSlots(new Set());
    setRescheduleError(null);
    setLoadingReschedule(true);
    try {
      const docData = await getDoctorPublicById(apt.doctorId);
      setRescheduleDoc(docData);
      if (!docData) {
        setRescheduleError('Could not load this doctor’s available slots right now.');
      }
    } catch {
      setRescheduleError('Could not load doctor schedule.');
    } finally {
      setLoadingReschedule(false);
    }
  };

  useEffect(() => {
    if (!rescheduleApt || !rescheduleDate) return;
    let active = true;
    getBookedSlotsForDate(rescheduleApt.doctorId, rescheduleDate)
      .then((slots) => {
        if (active) setBookedSlots(new Set(slots));
      })
      .catch(() => {
        if (active) setBookedSlots(new Set());
      });
    return () => {
      active = false;
    };
  }, [rescheduleApt, rescheduleDate]);

  const availableRescheduleSlots = useMemo(() => {
    if (!rescheduleDoc || !rescheduleApt) return [];
    const schedule = getScheduleForMode(rescheduleDoc, rescheduleApt.consultationMode || 'online');
    return schedule.timeSlots || rescheduleDoc.timeSlots || [];
  }, [rescheduleDoc, rescheduleApt]);

  const handleConfirmReschedule = async () => {
    if (!rescheduleApt || !rescheduleDate || !rescheduleSlot) {
      setRescheduleError('Please select a new date and time slot.');
      return;
    }
    setSavingReschedule(true);
    setRescheduleError(null);
    try {
      const updated = await rescheduleAppointmentByPatient({
        appointment: rescheduleApt,
        newDate: rescheduleDate,
        newSlot: rescheduleSlot,
      });
      setAppointments((prev) =>
        prev.map((a) => (a.appointmentId === updated.appointmentId ? updated : a))
      );
      setNotice(
        `Appointment rescheduled to ${formatDisplayDate(updated.date)} at ${updated.slot}.`
      );
      setRescheduleApt(null);
      setTimeout(() => setNotice(null), 4000);
    } catch (err) {
      setRescheduleError(err instanceof Error ? err.message : 'Unable to reschedule appointment.');
    } finally {
      setSavingReschedule(false);
    }
  };

  const handleBookFreeFollowUp = (apt: Appointment) => {
    const mode = apt.consultationMode || 'online';
    const targetUrl = `${getDoctorProfilePath(apt.doctorSlug)}?followUpOf=${encodeURIComponent(
      apt.appointmentId
    )}&mode=${encodeURIComponent(mode)}`;
    window.history.pushState({}, '', targetUrl);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9E7420]">
            Patient Portal
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#0D3B2E]">
            My appointments
          </h1>
        </div>
        <button
          type="button"
          onClick={() => navigate({ view: 'find_doctor' })}
          className="w-full sm:w-auto px-5 py-3 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-sm font-semibold cursor-pointer"
        >
          Book Appointment
        </button>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl bg-[#E3EFEA] border border-[#1B6650]/30 text-xs sm:text-sm text-[#0D3B2E] font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#1B6650] shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-36 rounded-2xl bg-[#F2EBD9] animate-pulse border border-[#E4D9BE]" />
      ) : appointments.length === 0 ? (
        <div className="p-8 sm:p-10 rounded-2xl bg-[#FDFBF6] border border-dashed border-[#C49A3B]/60 text-center space-y-3">
          <CalendarDays className="w-8 h-8 text-[#9E7420] mx-auto" />
          <p className="font-display text-2xl font-semibold text-[#0D3B2E]">No appointments yet</p>
          <p className="text-sm text-[#4A645B]">
            Choose a verified Ayurvedic doctor to book your first consultation.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {appointments.map((apt) => {
            const isDone = apt.status === 'done';
            const isPendingPay = apt.paymentStatus === 'pending' || apt.status === 'payment_pending';
            const isRejectedPay = apt.paymentStatus === 'rejected';
            const isActiveAppointment =
              apt.status === 'payment_pending' ||
              apt.status === 'confirmed' ||
              apt.status === 'booked' ||
              apt.status === 'waiting';
            const allowReschedule = canRescheduleAppointment(apt);
            const matchedRx = rxByAptId.get(apt.appointmentId) || null;
            const followUpEligible = isEligibleForFreeFollowUp(apt, matchedRx);
            const matchedDoc = doctorsMap.get(apt.doctorId);
            const isFollowUpPaid = matchedDoc?.followUpPolicy === 'paid';
            const followUpFeeAmt =
              matchedDoc && isFollowUpPaid
                ? getEffectiveFollowUpFee(
                    matchedDoc,
                    apt.consultationMode || 'online',
                    apt.onlineCallType
                  )
                : 0;
            const followUpExpiry = followUpEligible
              ? getFreeFollowUpExpiryIso(apt, matchedRx)
              : '';
            const hasInvestigations = Boolean(
              (matchedRx?.prescribedInvestigations && matchedRx.prescribedInvestigations.length > 0) ||
                (apt.prescribedInvestigations && apt.prescribedInvestigations.length > 0)
            );

            return (
              <article
                key={apt.appointmentId}
                className="p-4 sm:p-6 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#0D3B2E] leading-tight">
                        {apt.doctorName}
                      </h2>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wider ${
                          isRejectedPay
                            ? 'bg-rose-50 text-rose-800 border-rose-200'
                            : isPendingPay
                              ? 'bg-[#FDF4DF] text-[#9E7420] border-[#C49A3B]/40'
                              : apt.status === 'cancelled'
                                ? 'bg-stone-100 text-stone-600 border-stone-200'
                                : 'bg-[#E3EFEA] text-[#1B6650] border-[#1B6650]/30'
                        }`}
                      >
                        {isRejectedPay ? 'Payment rejected' : formatStatusLabel(apt.status)}
                      </span>
                      {apt.isFreeFollowUp && (
                        <span className="px-2 py-0.5 rounded-md bg-[#E3EFEA] border border-[#1B6650]/30 text-[10px] font-bold uppercase text-[#0D3B2E]">
                          Free Follow-up
                        </span>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-[#1B6650] tabular-nums">
                      {formatDisplayDate(apt.date)} · {apt.slot}
                      {apt.isFreeFollowUp
                        ? ' · ₹0 (Free Follow-up)'
                        : apt.totalPayable !== undefined
                          ? ` · Paid: ${formatInr(apt.totalPayable)}`
                          : ''}
                    </p>
                    <p className="text-[11px] font-mono text-[#5A736A] break-all">
                      Booking ID: {apt.bookingId || apt.appointmentId}
                    </p>
                    {apt.rescheduledFrom && (
                      <p className="text-[11px] text-[#9E7420]">
                        Rescheduled from: {apt.rescheduledFrom}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isActiveAppointment && allowReschedule && (
                      <button
                        type="button"
                        onClick={() => void openReschedule(apt)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#0D3B2E]/30 bg-white hover:bg-[#E3EFEA] text-[#0D3B2E] text-xs font-semibold cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Reschedule Appointment</span>
                      </button>
                    )}
                    {isActiveAppointment && !allowReschedule && (
                      <span className="text-[11px] text-[#789087] inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        Reschedule closed (&lt; 3h)
                      </span>
                    )}
                    {followUpEligible && (
                      <button
                        type="button"
                        onClick={() => handleBookFreeFollowUp(apt)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-bold cursor-pointer"
                      >
                        <CalendarDays className="w-3.5 h-3.5 text-[#D8B45F]" />
                        <span>
                          {isFollowUpPaid
                            ? `Book Follow-up (₹${followUpFeeAmt})`
                            : 'Free Follow-up'}
                        </span>
                      </button>
                    )}
                    {hasInvestigations && (
                      <button
                        type="button"
                        onClick={() =>
                          navigate({
                            view: 'health_report',
                            bookingId: apt.bookingId || apt.appointmentId,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FDF4DF] hover:bg-[#F5E4BC] border border-[#C49A3B]/60 text-[#0D3B2E] text-xs font-semibold cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#9E7420]" />
                        <span>Upload Report</span>
                      </button>
                    )}
                  </div>
                </div>

                {apt.consultationMode === 'clinic' || apt.consultationMode === 'panchkarma' ? (
                  <p className="text-xs text-[#4A645B]">
                    <span className="font-semibold text-[#0D3B2E]">
                      {formatConsultationModeLabel(apt.consultationMode)}:
                    </span>{' '}
                    {apt.clinicName || 'Clinic location TBD'}
                    {apt.clinicAddress ? ` — ${apt.clinicAddress}` : ''}
                  </p>
                ) : (
                  <p className="text-xs font-medium text-[#1B6650]">Online consultation</p>
                )}

                {followUpEligible && followUpExpiry && (
                  <div className="p-2.5 rounded-xl bg-[#E3EFEA]/70 border border-[#1B6650]/25 text-[11px] text-[#0D3B2E]">
                    {isFollowUpPaid ? (
                      <>
                        Follow-up available in the same{' '}
                        <strong>{formatConsultationModeLabel(apt.consultationMode)}</strong> mode until{' '}
                        <strong>{formatDisplayDate(followUpExpiry)}</strong> (Fee:{' '}
                        <strong>₹{followUpFeeAmt}</strong>).
                      </>
                    ) : (
                      <>
                        You are eligible for a <strong>Free Follow-up (₹0)</strong> in the same{' '}
                        <strong>{formatConsultationModeLabel(apt.consultationMode)}</strong> mode until{' '}
                        <strong>{formatDisplayDate(followUpExpiry)}</strong>.
                      </>
                    )}
                  </div>
                )}

                {/* Hide Consultation Meeting Link once consultation is done */}
                {!isDone && (
                  <>
                    {isPendingPay ? (
                      <div className="p-3.5 rounded-xl bg-[#FDF4DF] border border-[#C49A3B]/40 text-xs text-[#5E440C] leading-relaxed">
                        We are verifying your payment. This generally takes 3-4 hours. Your booking ID
                        and meeting link will be sent to your email and WhatsApp.
                      </div>
                    ) : isRejectedPay ? (
                      <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 leading-relaxed">
                        We could not verify this payment. If you transferred the amount, please contact{' '}
                        <a href="mailto:ayurveez@gmail.com" className="underline font-semibold">
                          ayurveez@gmail.com
                        </a>{' '}
                        with your booking ID ({apt.bookingId || apt.appointmentId}).
                      </div>
                    ) : apt.consultationLink ? (
                      <div className="p-3.5 rounded-xl bg-[#E3EFEA] border border-[#1B6650]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <span className="inline-flex items-center gap-2 text-xs font-medium text-[#0D3B2E] min-w-0">
                          <Video className="w-4 h-4 text-[#1B6650] shrink-0" />
                          <span className="truncate">{apt.consultationLink}</span>
                        </span>
                        {apt.consultationLink.startsWith('http') && (
                          <a
                            href={apt.consultationLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-1 px-3.5 py-2 rounded-lg bg-[#0D3B2E] text-[#FAF6EE] text-xs font-semibold shrink-0"
                          >
                            Join <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-[#789087]">
                        Consultation meeting link will appear here once added.
                      </p>
                    )}
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Reschedule Appointment Modal */}
      {rescheduleApt && (
        <div
          className="fixed inset-0 z-50 bg-[#072019]/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setRescheduleApt(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#FAF6EE] border border-[#E4D9BE] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#0D3B2E] text-[#FAF6EE] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#D8B45F] block">
                  Reschedule Appointment
                </span>
                <h3 className="text-base font-semibold truncate">{rescheduleApt.doctorName}</h3>
              </div>
              <button
                type="button"
                onClick={() => setRescheduleApt(null)}
                className="w-8 h-8 rounded-lg bg-[#FAF6EE]/10 hover:bg-[#FAF6EE]/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-[#4A645B]">
                Current slot: <strong>{formatDisplayDate(rescheduleApt.date)}</strong> at{' '}
                <strong>{rescheduleApt.slot}</strong>. Pick a new available date and slot with the same doctor.
              </p>

              {rescheduleError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  {rescheduleError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#355248] mb-1">
                  New Date
                </label>
                <input
                  type="date"
                  min={getTodayIso()}
                  value={rescheduleDate}
                  onChange={(e) => {
                    setRescheduleDate(e.target.value);
                    setRescheduleSlot('');
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E4D9BE] text-sm text-[#102A22]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#355248] mb-1.5">
                  Available Time Slots
                </label>
                {loadingReschedule ? (
                  <div className="h-20 rounded-xl bg-[#F2EBD9] animate-pulse" />
                ) : isDoctorDateUnavailable(rescheduleDoc, rescheduleDate) ? (
                  <p className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-xl p-3">
                    The doctor is unavailable on {formatDisplayDate(rescheduleDate)}. Please choose another date.
                  </p>
                ) : availableRescheduleSlots.length === 0 ? (
                  <p className="text-xs text-[#789087]">No slots listed for this doctor.</p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
                    {availableRescheduleSlots.map((slot) => {
                      const isCurrent =
                        rescheduleDate === rescheduleApt.date && slot === rescheduleApt.slot;
                      const isBlockedByDoc = getDoctorBlockedSlotsForDate(
                        rescheduleDoc,
                        rescheduleDate
                      ).includes(slot);
                      const isBooked = (bookedSlots.has(slot) || isBlockedByDoc) && !isCurrent;
                      const isSelected = rescheduleSlot === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          disabled={isBooked || isCurrent}
                          onClick={() => setRescheduleSlot(slot)}
                          title={isBlockedByDoc ? 'Doctor unavailable for this slot' : undefined}
                          className={`px-2.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                            isSelected
                              ? 'bg-[#0D3B2E] text-[#FAF6EE] border-[#0D3B2E] cursor-pointer'
                              : isBooked || isCurrent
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
                  Keep Current Slot
                </button>
                <button
                  type="button"
                  disabled={savingReschedule || !rescheduleSlot}
                  onClick={() => void handleConfirmReschedule()}
                  className="px-5 py-2.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingReschedule ? 'Saving...' : 'Confirm Reschedule'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// -----------------------------------------------------------------------------
// My Prescriptions
// -----------------------------------------------------------------------------
export const MyPrescriptionsView: React.FC = () => {
  const { user } = useAuth();
  const [rxs, setRxs] = useState<Prescription[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [printRx, setPrintRx] = useState<Prescription | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    setLoading(true);
    listPatientApprovedPrescriptions(user.uid)
      .then((list) => {
        if (active) setRxs(list);
      })
      .catch(() => {
        if (active) setError('Could not load prescriptions.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-5">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9E7420]">Patient Records</p>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#0D3B2E]">
          My prescriptions
        </h1>
        <p className="text-xs text-[#4A645B]">
          Only doctor-approved prescriptions appear here. Drafts remain strictly private to your doctor.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">{error}</div>
      )}

      {loading ? (
        <div className="h-36 rounded-2xl bg-[#F2EBD9] animate-pulse border border-[#E4D9BE]" />
      ) : rxs.length === 0 ? (
        <div className="p-8 sm:p-10 rounded-2xl bg-[#FDFBF6] border border-dashed border-[#C49A3B]/60 text-center space-y-2">
          <FileText className="w-8 h-8 text-[#9E7420] mx-auto" />
          <p className="font-display text-2xl font-semibold text-[#0D3B2E]">No prescriptions yet</p>
          <p className="text-sm text-[#4A645B]">Approved prescriptions from your consultations will show up here.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {rxs.map((rx) => (
            <div
              key={rx.prescriptionId}
              className="p-4 sm:p-6 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1 min-w-0">
                <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#0D3B2E] leading-snug">
                  {stripSampleDraftLabel(rx.diagnosis)}
                </h2>
                <p className="text-xs sm:text-sm text-[#1B6650]">
                  {rx.doctorName} · {rx.doctorDegree}
                </p>
                <p className="text-xs text-[#4A645B] tabular-nums">
                  {formatDisplayDate(rx.date)} · {rx.medicines.length} medicines
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPrintRx(rx)}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-sm font-semibold cursor-pointer shrink-0"
              >
                View / Print PDF
              </button>
            </div>
          ))}
        </div>
      )}

      {printRx && <PrescriptionPrintModal prescription={printRx} onClose={() => setPrintRx(null)} />}
    </div>
  );
};

// -----------------------------------------------------------------------------
// Patient Medications Page (consultation-wise Rx medicines + Buy via Admin WhatsApp)
// -----------------------------------------------------------------------------
export const MyMedicationsView: React.FC = () => {
  const { user, profile } = useAuth();
  const [rxs, setRxs] = useState<Prescription[]>([]);
  const [orders, setOrders] = useState<MedicineOrder[]>([]);
  const [doctors, setDoctors] = useState<DoctorPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'doctor_az' | 'status'>('newest');

  useEffect(() => {
    if (!user) return;
    let active = true;
    setLoading(true);
    Promise.all([
      listPatientApprovedPrescriptions(user.uid),
      listPatientMedicineOrders(user.uid).catch(() => [] as MedicineOrder[]),
      listApprovedDoctors().catch(() => [] as DoctorPublic[]),
    ])
      .then(([rxList, orderList, docList]) => {
        if (!active) return;
        setRxs(rxList);
        setOrders(orderList);
        setDoctors(docList);
      })
      .catch(() => {
        if (active) setError('Could not load your prescribed medications.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const orderByRxId = useMemo(() => {
    const map = new Map<string, MedicineOrder>();
    orders.forEach((o) => {
      if (o.prescriptionId) map.set(o.prescriptionId, o);
    });
    return map;
  }, [orders]);

  const docById = useMemo(() => {
    const map = new Map<string, DoctorPublic>();
    doctors.forEach((d) => map.set(d.doctorId, d));
    return map;
  }, [doctors]);

  const filteredAndSortedRxs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = rxs.filter((rx) => {
      if (!q) return true;
      const order = orderByRxId.get(rx.prescriptionId);
      const medNames = rx.medicines.map((m) => m.name).join(' ');
      const hay = [
        rx.diagnosis,
        rx.doctorName,
        rx.appointmentId,
        rx.date,
        medNames,
        order?.status || '',
        order?.bookingId || '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

    const statusRank: Record<string, number> = {
      pending: 1,
      quoted: 2,
      paid: 3,
      shipped: 4,
      delivered: 5,
      cancelled: 6,
    };

    return [...filtered].sort((a, b) => {
      if (sortBy === 'oldest') {
        return a.date.localeCompare(b.date) || a.prescriptionId.localeCompare(b.prescriptionId);
      }
      if (sortBy === 'doctor_az') {
        return (
          (a.doctorName || '').localeCompare(b.doctorName || '') ||
          b.date.localeCompare(a.date)
        );
      }
      if (sortBy === 'status') {
        const rankA = statusRank[orderByRxId.get(a.prescriptionId)?.status || ''] ?? 99;
        const rankB = statusRank[orderByRxId.get(b.prescriptionId)?.status || ''] ?? 99;
        return rankA - rankB || b.date.localeCompare(a.date);
      }
      return b.date.localeCompare(a.date) || b.prescriptionId.localeCompare(a.prescriptionId);
    });
  }, [rxs, orderByRxId, searchQuery, sortBy]);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-5">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9E7420]">
          Medicine Desk (+91 {AYURVEEZ_ADMIN_ORDER_WHATSAPP})
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#0D3B2E]">
          Medications
        </h1>
        <p className="text-xs sm:text-sm text-[#4A645B]">
          View your prescribed medicines consultation-wise and tap Buy to get the best discounted price on WhatsApp.
        </p>
      </div>

      {!loading && rxs.length > 0 && (
        <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#789087] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search medicine, doctor, diagnosis, booking ID, or status..."
              className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-white border border-[#E4D9BE] text-xs sm:text-sm text-[#102A22] focus:outline-none focus:ring-2 focus:ring-[#C49A3B]/40 focus:border-[#0D3B2E]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#789087] hover:text-[#0D3B2E] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="relative sm:w-48 shrink-0">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#9E7420] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              aria-label="Sort medications"
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as 'newest' | 'oldest' | 'doctor_az' | 'status')
              }
              className="w-full pl-8 pr-3 py-2.5 rounded-xl bg-white border border-[#E4D9BE] text-xs sm:text-sm font-semibold text-[#0D3B2E] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#C49A3B]/40 focus:border-[#0D3B2E]"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="doctor_az">Doctor A–Z</option>
              <option value="status">Order status</option>
            </select>
          </div>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">{error}</div>
      )}

      {loading ? (
        <div className="h-36 rounded-2xl bg-[#F2EBD9] animate-pulse border border-[#E4D9BE]" />
      ) : rxs.length === 0 ? (
        <div className="p-8 sm:p-10 rounded-2xl bg-[#FDFBF6] border border-dashed border-[#C49A3B]/60 text-center space-y-2">
          <Pill className="w-8 h-8 text-[#9E7420] mx-auto" />
          <p className="font-display text-2xl font-semibold text-[#0D3B2E]">No medications yet</p>
          <p className="text-sm text-[#4A645B]">
            Once your doctor approves a prescription, your medicines will appear here ready to order.
          </p>
        </div>
      ) : filteredAndSortedRxs.length === 0 ? (
        <div className="p-8 rounded-2xl bg-[#FDFBF6] border border-dashed border-[#E4D9BE] text-center space-y-3">
          <p className="font-display text-xl font-semibold text-[#0D3B2E]">No matching medications</p>
          <p className="text-xs sm:text-sm text-[#4A645B]">
            Try a different medicine name, doctor, or booking ID.
          </p>
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="px-4 py-2 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-xs font-semibold cursor-pointer"
          >
            Clear search
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredAndSortedRxs.map((rx) => {
            const order = orderByRxId.get(rx.prescriptionId);
            const doctor = docById.get(rx.doctorId);
            const docWa = (doctor?.publicWhatsappNumber || '').replace(/\D/g, '').slice(-10);
            const isSelfManaged = doctor?.medicineFulfillmentMode === 'self' && docWa.length === 10;
            const waBuyUrl = buildAdminMedicineOrderWhatsAppUrl({
              patientName: profile?.displayName || rx.patientName,
              patientPhone: profile?.mobile,
              doctorName: rx.doctorName,
              doctorWhatsapp: docWa,
              fulfillmentMode: isSelfManaged ? 'self' : 'ayurveez',
              bookingId: rx.appointmentId,
              diagnosis: stripSampleDraftLabel(rx.diagnosis),
              medicines: rx.medicines,
            });
            const statusText = order
              ? order.status === 'paid'
                ? 'Paid'
                : order.status === 'quoted'
                  ? 'Quoted'
                  : order.status === 'shipped'
                    ? 'Shipped'
                    : order.status === 'delivered'
                      ? 'Delivered'
                      : order.status === 'cancelled'
                        ? 'Cancelled'
                        : 'Pending Quote'
              : '';

            return (
              <article
                key={rx.prescriptionId}
                className="p-4 sm:p-6 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#0D3B2E]">
                        {stripSampleDraftLabel(rx.diagnosis)}
                      </h2>
                      {statusText && (
                        <span
                          className={`text-xs font-bold ${
                            order?.status === 'paid' || order?.status === 'delivered'
                              ? 'text-[#1B6650]'
                              : order?.status === 'cancelled'
                                ? 'text-rose-700'
                                : 'text-[#9E7420]'
                          }`}
                        >
                          · {statusText}
                        </span>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-[#1B6650]">
                      {rx.doctorName} · {formatDisplayDate(rx.date)}
                      {isSelfManaged ? ' · Fulfilled by doctor clinic' : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    {order?.paymentUrl && order.status === 'quoted' && (
                      <a
                        href={order.paymentUrl}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#C49A3B] hover:bg-[#D8B45F] text-[#09261E] text-xs font-bold"
                      >
                        <CreditCard className="w-4 h-4" />
                        <span>Pay {formatInr(order.finalAmount)}</span>
                      </a>
                    )}
                    <a
                      href={waBuyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-bold"
                    >
                      <MessageCircle className="w-4 h-4 text-[#D8B45F]" />
                      <span>{isSelfManaged ? 'Order from Doctor' : 'Buy on WhatsApp'}</span>
                    </a>
                  </div>
                </div>

                {rx.medicines.length > 0 ? (
                  <div className="divide-y divide-[#E4D9BE] rounded-xl bg-white border border-[#E4D9BE] overflow-hidden">
                    {rx.medicines.map((m, idx) => (
                      <div key={`${m.name}_${idx}`} className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                        <span className="font-bold text-[#0D3B2E]">
                          {idx + 1}. {m.name}
                        </span>
                        <span className="text-[#4A645B]">
                          {[m.dose, m.timing, m.duration].filter(Boolean).join(' · ') || 'As directed'}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[#789087]">No medicines listed on this prescription.</p>
                )}

                {order && (order.status === 'paid' || order.status === 'shipped' || order.status === 'delivered' || order.status === 'cancelled' || order.finalAmount > 0 || order.trackingNumber) && (
                  <div
                    className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                      order.status === 'paid'
                        ? 'bg-[#E3EFEA] border-[#1B6650]/40 text-[#0D3B2E]'
                        : order.status === 'cancelled'
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-[#E3EFEA]/70 border-[#1B6650]/30 text-[#0D3B2E]'
                    }`}
                  >
                    {order.status === 'paid' && (
                      <p className="font-bold flex items-center gap-1.5 text-[#1B6650]">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Paid — Payment verified. Your medicines are being processed and packaged for dispatch.</span>
                      </p>
                    )}
                    {order.status === 'cancelled' && (
                      <p className="font-bold">Order cancelled. Message us on WhatsApp if you need help reordering.</p>
                    )}
                    {order.finalAmount > 0 && (
                      <p>
                        <strong>{order.status === 'paid' || order.status === 'shipped' || order.status === 'delivered' ? 'Paid Total:' : 'Quoted Total:'}</strong>{' '}
                        {formatInr(order.finalAmount)}
                        {order.discountAmount > 0 ? ` (Discount saved: ${formatInr(order.discountAmount)})` : ''}
                      </p>
                    )}
                    {order.status === 'shipped' && (order.trackingNumber || order.courierName || order.trackingUrl) && (
                      <p className="inline-flex items-center gap-1.5 flex-wrap">
                        <Truck className="w-3.5 h-3.5 text-[#1B6650]" />
                        <span>
                          <strong>Tracking:</strong> {order.trackingNumber || 'In transit'}
                          {order.courierName ? ` (${order.courierName})` : ''}
                        </span>
                        {order.trackingUrl && isSafeHttpsUrl(order.trackingUrl) && (
                          <a
                            href={order.trackingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline font-bold text-[#1B6650]"
                          >
                            Track Package
                          </a>
                        )}
                      </p>
                    )}
                    {order.adminNote && (
                      <p className="text-[11px] opacity-90">
                        <strong>Note:</strong> {order.adminNote}
                      </p>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

// -----------------------------------------------------------------------------
// Patient Health Report Page (Health summary + Profile Edit + Lab Report Upload)
// -----------------------------------------------------------------------------
export const HealthReportView: React.FC<{
  focusBookingId?: string;
  navigate?: (next: AppRoute) => void;
}> = ({ focusBookingId }) => {
  const { user, profile, language, setLanguage, refreshProfile } = useAuth();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [rxs, setRxs] = useState<Prescription[]>([]);
  const [loading, setLoading] = useState(true);
  const [printRx, setPrintRx] = useState<Prescription | null>(null);

  // Per-appointment Drive link inputs (max 3 per appointment)
  const [driveDrafts, setDriveDrafts] = useState<Record<string, string[]>>({});
  const [savingReportAptId, setSavingReportAptId] = useState<string | null>(null);
  const [reportMsg, setReportMsg] = useState<{ aptId: string; type: 'ok' | 'err'; text: string } | null>(null);
  const focusRef = useRef<HTMLDivElement | null>(null);

  // Profile Edit state (moved here with extra health fields)
  const buildSnapshot = (p: typeof profile, lang: string) => ({
    displayName: p?.displayName || '',
    mobile: p?.mobile || '',
    age: p?.age ? String(p.age) : '',
    gender: (p?.gender || '') as '' | 'Female' | 'Male' | 'Other',
    address: p?.address || '',
    bloodGroup: p?.bloodGroup || '',
    allergies: p?.allergies || '',
    chronicConditions: p?.chronicConditions || '',
    heightCm: p?.heightCm ? String(p.heightCm) : '',
    weightKg: p?.weightKg ? String(p.weightKg) : '',
    emergencyContact: p?.emergencyContact || '',
    preferredLanguage: lang || 'en',
  });

  const [form, setForm] = useState(() => buildSnapshot(profile, language));
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(buildSnapshot(profile, language)));
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    const snap = buildSnapshot(profile, language);
    setForm(snap);
    setSavedSnapshot(JSON.stringify(snap));
  }, [profile, language]);

  const isProfileDirty = JSON.stringify(form) !== savedSnapshot;

  useEffect(() => {
    if (!user) return;
    let active = true;
    setLoading(true);
    Promise.all([
      listPatientAppointments(user.uid),
      listPatientApprovedPrescriptions(user.uid).catch(() => [] as Prescription[]),
    ])
      .then(([aptList, rxList]) => {
        if (!active) return;
        setAppointments(aptList);
        setRxs(rxList);
        const initDrafts: Record<string, string[]> = {};
        aptList.forEach((a) => {
          const existing = (a.investigationReportUrls || []).slice(0, 3);
          initDrafts[a.appointmentId] = existing.length > 0 ? existing : [''];
        });
        setDriveDrafts(initDrafts);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  useEffect(() => {
    if (focusBookingId && !loading && focusRef.current) {
      focusRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [focusBookingId, loading]);

  const rxByAptId = useMemo(() => {
    const map = new Map<string, Prescription>();
    rxs.forEach((rx) => {
      if (rx.appointmentId) map.set(rx.appointmentId, rx);
    });
    return map;
  }, [rxs]);

  // Only show Upload Investigation Report section for appointments with prescribed investigations
  const appointmentsWithInvestigations = useMemo(() => {
    return appointments.filter((apt) => {
      const rx = rxByAptId.get(apt.appointmentId);
      const list =
        (rx?.prescribedInvestigations && rx.prescribedInvestigations.length > 0
          ? rx.prescribedInvestigations
          : apt.prescribedInvestigations) || [];
      return list.length > 0;
    });
  }, [appointments, rxByAptId]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isProfileDirty) return;
    setSavingProfile(true);
    setProfileError(null);
    try {
      await updateUserProfileFields(user.uid, {
        displayName: form.displayName,
        mobile: form.mobile,
        age: form.age ? Number(form.age) : undefined,
        gender: form.gender,
        address: form.address,
        bloodGroup: form.bloodGroup,
        allergies: form.allergies,
        chronicConditions: form.chronicConditions,
        heightCm: form.heightCm ? Number(form.heightCm) : undefined,
        weightKg: form.weightKg ? Number(form.weightKg) : undefined,
        emergencyContact: form.emergencyContact,
        preferredLanguage: form.preferredLanguage,
      });
      if (form.preferredLanguage === 'en' || form.preferredLanguage === 'hi') {
        setLanguage(form.preferredLanguage);
      }
      await refreshProfile();
      setSavedSnapshot(JSON.stringify(form));
      setProfileSaved(true);
      setTimeout(() => setProfileSaved(false), 3000);
    } catch {
      setProfileError('Could not save your profile right now. Please try again.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveReports = async (apt: Appointment) => {
    const rawList = driveDrafts[apt.appointmentId] || [];
    const cleaned = rawList.map((u) => u.trim()).filter(Boolean);
    if (cleaned.length === 0) {
      setReportMsg({
        aptId: apt.appointmentId,
        type: 'err',
        text: 'Enter at least one Google Drive link starting with https://',
      });
      return;
    }
    if (cleaned.some((u) => !isSafeHttpsUrl(u))) {
      setReportMsg({
        aptId: apt.appointmentId,
        type: 'err',
        text: 'Every link must be a valid https:// URL (e.g., Google Drive share link).',
      });
      return;
    }
    setSavingReportAptId(apt.appointmentId);
    setReportMsg(null);
    try {
      const savedUrls = await saveInvestigationReportsForAppointment(apt.appointmentId, cleaned);
      setAppointments((prev) =>
        prev.map((a) =>
          a.appointmentId === apt.appointmentId
            ? { ...a, investigationReportUrls: savedUrls }
            : a
        )
      );
      setDriveDrafts((prev) => ({ ...prev, [apt.appointmentId]: savedUrls }));
      setReportMsg({
        aptId: apt.appointmentId,
        type: 'ok',
        text: `${savedUrls.length} report link(s) uploaded! Your doctor has been notified.`,
      });
    } catch (err) {
      setReportMsg({
        aptId: apt.appointmentId,
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save report links.',
      });
    } finally {
      setSavingReportAptId(null);
    }
  };

  const bmiValue = (() => {
    const h = Number(form.heightCm);
    const w = Number(form.weightKg);
    if (!h || !w || h <= 0) return '';
    return (w / Math.pow(h / 100, 2)).toFixed(1);
  })();

  const inputCls =
    'w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E4D9BE] text-sm text-[#102A22] focus:outline-none focus:ring-2 focus:ring-[#C49A3B]/50 focus:border-[#0D3B2E]';

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6">
      {/* Attractive Health Summary Banner */}
      <section className="rounded-3xl bg-[#0D3B2E] text-[#FAF6EE] p-5 sm:p-7 border border-[#C49A3B]/30 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#D8B45F] inline-flex items-center gap-1.5">
              <HeartPulse className="w-3.5 h-3.5" />
              Patient Health Report &amp; Profile
            </span>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold">
              {profile?.displayName || 'Your Health Summary'}
            </h1>
            <p className="text-xs text-[#C8DBD3]">{profile?.email}</p>
          </div>
          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="px-3 py-2 rounded-xl bg-[#FAF6EE]/10 border border-[#FAF6EE]/15">
              <div className="text-[10px] uppercase text-[#C8DBD3]">Blood Group</div>
              <div className="text-sm sm:text-base font-bold text-[#D8B45F]">
                {form.bloodGroup || '—'}
              </div>
            </div>
            <div className="px-3 py-2 rounded-xl bg-[#FAF6EE]/10 border border-[#FAF6EE]/15">
              <div className="text-[10px] uppercase text-[#C8DBD3]">BMI</div>
              <div className="text-sm sm:text-base font-bold text-[#FAF6EE] tabular-nums">
                {bmiValue || '—'}
              </div>
            </div>
            <div className="px-3 py-2 rounded-xl bg-[#FAF6EE]/10 border border-[#FAF6EE]/15">
              <div className="text-[10px] uppercase text-[#C8DBD3]">Reports</div>
              <div className="text-sm sm:text-base font-bold text-[#FAF6EE] tabular-nums">
                {rxs.length}
              </div>
            </div>
          </div>
        </div>
        {(form.allergies || form.chronicConditions) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs pt-2 border-t border-[#FAF6EE]/15">
            {form.allergies && (
              <div className="p-2.5 rounded-xl bg-[#FAF6EE]/10">
                <strong className="text-[#D8B45F]">Allergies:</strong> {form.allergies}
              </div>
            )}
            {form.chronicConditions && (
              <div className="p-2.5 rounded-xl bg-[#FAF6EE]/10">
                <strong className="text-[#D8B45F]">Conditions:</strong> {form.chronicConditions}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Investigation Report Upload (ONLY shown if doctor prescribed investigations) */}
      {appointmentsWithInvestigations.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Upload className="w-5 h-5 text-[#9E7420]" />
            <h2 className="font-display text-2xl font-semibold text-[#0D3B2E]">
              Upload Prescribed Investigation Reports
            </h2>
          </div>
          <p className="text-xs text-[#4A645B]">
            Add up to 3 Google Drive links per appointment so your doctor can review your test reports directly.
          </p>

          <div className="space-y-3">
            {appointmentsWithInvestigations.map((apt) => {
              const rx = rxByAptId.get(apt.appointmentId);
              const invList =
                (rx?.prescribedInvestigations && rx.prescribedInvestigations.length > 0
                  ? rx.prescribedInvestigations
                  : apt.prescribedInvestigations) || [];
              const draftUrls = driveDrafts[apt.appointmentId] || [''];
              const isFocused = Boolean(
                focusBookingId &&
                  (apt.bookingId === focusBookingId || apt.appointmentId === focusBookingId)
              );
              const msg = reportMsg?.aptId === apt.appointmentId ? reportMsg : null;

              return (
                <div
                  key={apt.appointmentId}
                  ref={isFocused ? focusRef : undefined}
                  className={`p-4 sm:p-5 rounded-2xl border space-y-3 transition-all ${
                    isFocused
                      ? 'bg-[#FDF4DF] border-[#C49A3B] ring-2 ring-[#C49A3B]/40'
                      : 'bg-[#FDFBF6] border-[#E4D9BE]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-[#0D3B2E]">{apt.doctorName}</h3>
                      <p className="text-xs text-[#4A645B] font-mono">
                        Booking: {apt.bookingId || apt.appointmentId} · {formatDisplayDate(apt.date)}
                      </p>
                    </div>
                    {apt.investigationReportUrls && apt.investigationReportUrls.length > 0 && (
                      <span className="px-2.5 py-1 rounded-md bg-[#E3EFEA] border border-[#1B6650]/30 text-[10px] font-bold uppercase text-[#0D3B2E]">
                        {apt.investigationReportUrls.length} Uploaded
                      </span>
                    )}
                  </div>

                  <div className="p-3 rounded-xl bg-white border border-[#E4D9BE] text-xs space-y-1">
                    <div className="font-bold text-[#0D3B2E] uppercase tracking-wider text-[10px]">
                      Prescribed Investigations:
                    </div>
                    <p className="text-[#355248]">{invList.join(', ')}</p>
                  </div>

                  <div className="space-y-2">
                    {draftUrls.map((urlVal, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="url"
                          value={urlVal}
                          onChange={(e) => {
                            const next = [...draftUrls];
                            next[idx] = e.target.value;
                            setDriveDrafts((prev) => ({ ...prev, [apt.appointmentId]: next }));
                          }}
                          placeholder={`Google Drive Report Link #${idx + 1} (https://drive.google.com/...)`}
                          className={inputCls}
                        />
                        {draftUrls.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = draftUrls.filter((_, i) => i !== idx);
                              setDriveDrafts((prev) => ({ ...prev, [apt.appointmentId]: next }));
                            }}
                            className="p-2.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 cursor-pointer shrink-0"
                            aria-label="Remove link"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {msg && (
                    <div
                      className={`p-2.5 rounded-xl text-xs font-medium ${
                        msg.type === 'ok'
                          ? 'bg-[#E3EFEA] text-[#0D3B2E] border border-[#1B6650]/30'
                          : 'bg-rose-50 text-rose-800 border border-rose-200'
                      }`}
                    >
                      {msg.text}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {draftUrls.length < 3 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setDriveDrafts((prev) => ({
                            ...prev,
                            [apt.appointmentId]: [...draftUrls, ''],
                          }));
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#0D3B2E]/30 hover:bg-[#E3EFEA] text-[#0D3B2E] text-xs font-bold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Drive URL ({draftUrls.length}/3)</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-[#5A736A]">Maximum 3 report links reached</span>
                    )}

                    <button
                      type="button"
                      disabled={savingReportAptId === apt.appointmentId}
                      onClick={() => void handleSaveReports(apt)}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#D8B45F]" />
                      <span>
                        {savingReportAptId === apt.appointmentId
                          ? 'Uploading...'
                          : 'Upload Investigation Report'}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Previous Consultation Reports */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <FileText className="w-5 h-5 text-[#9E7420]" />
          <h2 className="font-display text-2xl font-semibold text-[#0D3B2E]">
            Previous Consultation Reports
          </h2>
        </div>
        {loading ? (
          <div className="h-28 rounded-2xl bg-[#F2EBD9] animate-pulse border border-[#E4D9BE]" />
        ) : rxs.length === 0 ? (
          <div className="p-6 rounded-2xl bg-[#FDFBF6] border border-dashed border-[#C49A3B]/60 text-sm text-[#4A645B] text-center">
            No consultation reports yet. Your approved prescriptions will appear here.
          </div>
        ) : (
          <div className="space-y-2.5">
            {rxs.map((rx) => (
              <div
                key={rx.prescriptionId}
                className="p-4 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="text-sm sm:text-base font-bold text-[#0D3B2E] truncate">
                    {stripSampleDraftLabel(rx.diagnosis)}
                  </div>
                  <div className="text-xs text-[#4A645B]">
                    {rx.doctorName} · {formatDisplayDate(rx.date)} · {rx.medicines.length} medicines
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPrintRx(rx)}
                  className="w-full sm:w-auto px-4 py-2 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-xs font-semibold cursor-pointer shrink-0"
                >
                  View Report
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Profile Edit Form (moved inside Health Report page) */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <User className="w-5 h-5 text-[#9E7420]" />
          <h2 className="font-display text-2xl font-semibold text-[#0D3B2E]">
            Personal &amp; Health Profile
          </h2>
        </div>

        <form
          onSubmit={handleSaveProfile}
          className="p-4 sm:p-6 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] space-y-4"
        >
          {profileSaved && (
            <div className="p-3 rounded-xl bg-[#E3EFEA] border border-[#1B6650]/30 text-xs font-semibold text-[#0D3B2E] flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-[#1B6650]" />
              <span>Health profile saved.</span>
            </div>
          )}
          {profileError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {profileError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#355248] mb-1">
                Full Name
              </label>
              <input
                value={form.displayName}
                onChange={(e) => setForm((f) => ({ ...f, displayName: e.target.value }))}
                className={inputCls}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#355248] mb-1">
                Mobile / WhatsApp
              </label>
              <input
                value={form.mobile}
                onChange={(e) => setForm((f) => ({ ...f, mobile: e.target.value }))}
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#355248] mb-1">
                Age
              </label>
              <input
                type="number"
                min={0}
                max={120}
                value={form.age}
                onChange={(e) => setForm((f) => ({ ...f, age: e.target.value }))}
                className={`${inputCls} tabular-nums`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#355248] mb-1">
                Gender
              </label>
              <select
                value={form.gender}
                onChange={(e) =>
                  setForm((f) => ({ ...f, gender: e.target.value as '' | 'Female' | 'Male' | 'Other' }))
                }
                className={inputCls}
              >
                <option value="">Select</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#355248] mb-1">
                Blood Group
              </label>
              <select
                value={form.bloodGroup}
                onChange={(e) => setForm((f) => ({ ...f, bloodGroup: e.target.value }))}
                className={inputCls}
              >
                <option value="">Select</option>
                {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                  <option key={bg} value={bg}>
                    {bg}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#355248] mb-1">
                Emergency Contact
              </label>
              <input
                value={form.emergencyContact}
                onChange={(e) => setForm((f) => ({ ...f, emergencyContact: e.target.value }))}
                placeholder="Name / Phone"
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#355248] mb-1">
                Height (cm)
              </label>
              <input
                type="number"
                min={0}
                max={300}
                step="0.1"
                value={form.heightCm}
                onChange={(e) => setForm((f) => ({ ...f, heightCm: e.target.value }))}
                className={`${inputCls} tabular-nums`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#355248] mb-1">
                Weight (kg)
              </label>
              <input
                type="number"
                min={0}
                max={400}
                step="0.1"
                value={form.weightKg}
                onChange={(e) => setForm((f) => ({ ...f, weightKg: e.target.value }))}
                className={`${inputCls} tabular-nums`}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#355248] mb-1">
              Address
            </label>
            <textarea
              rows={2}
              value={form.address}
              onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
              placeholder="House / Street / City / State / PIN"
              className={inputCls}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#355248] mb-1">
                Known Allergies
              </label>
              <input
                value={form.allergies}
                onChange={(e) => setForm((f) => ({ ...f, allergies: e.target.value }))}
                placeholder="e.g., Penicillin, Peanuts, None"
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#355248] mb-1">
                Chronic Conditions / History
              </label>
              <input
                value={form.chronicConditions}
                onChange={(e) => setForm((f) => ({ ...f, chronicConditions: e.target.value }))}
                placeholder="e.g., Diabetes, Thyroid, Hypertension"
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#355248] mb-1">
              Preferred Language
            </label>
            <select
              value={form.preferredLanguage}
              onChange={(e) => setForm((f) => ({ ...f, preferredLanguage: e.target.value }))}
              className={inputCls}
            >
              <option value="en">English</option>
              <option value="hi">हिंदी (Hindi)</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={savingProfile || !isProfileDirty}
            className={`w-full py-3.5 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-sm sm:text-base font-semibold inline-flex items-center justify-center gap-2 transition-all ${
              !isProfileDirty || savingProfile
                ? 'opacity-45 blur-[0.5px] cursor-not-allowed'
                : 'hover:bg-[#134E3C] cursor-pointer'
            }`}
          >
            <Save className="w-4 h-4 text-[#D8B45F]" />
            <span>
              {savingProfile
                ? 'Saving...'
                : isProfileDirty
                  ? 'Save Health Profile'
                  : 'Saved (Edit a field to save again)'}
            </span>
          </button>
        </form>
      </section>

      {printRx && <PrescriptionPrintModal prescription={printRx} onClose={() => setPrintRx(null)} />}
    </div>
  );
};

// -----------------------------------------------------------------------------
// Single Prescription Viewer
// -----------------------------------------------------------------------------
export const SinglePrescriptionView: React.FC<{
  prescriptionId: string;
  navigate: (next: AppRoute) => void;
}> = ({ prescriptionId, navigate }) => {
  const { user, profile } = useAuth();
  const [rx, setRx] = useState<Prescription | null>(null);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);

  useEffect(() => {
    if (!user) return;
    let active = true;
    setLoading(true);
    setDenied(false);
    setError(null);
    getPrescriptionByIdForViewer(prescriptionId)
      .then((res) => {
        if (!active) return;
        setDenied(res.denied);
        setRx(res.prescription);
        if (res.prescription) setShowModal(true);
      })
      .catch(() => {
        if (active) setError('Could not load this prescription. Please try again.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user, prescriptionId]);

  const backRoute: AppRoute =
    profile?.role === 'admin'
      ? { view: 'admin_pending' }
      : profile?.role === 'doctor'
        ? { view: 'doctor_prescriptions' }
        : { view: 'my_prescriptions' };

  const backLabel =
    profile?.role === 'admin'
      ? 'Back to Admin'
      : profile?.role === 'doctor'
        ? 'Back to Prescriptions'
        : 'Back to My prescriptions';

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-4">
        <div className="h-8 w-44 rounded-xl bg-[#F2EBD9] animate-pulse" />
        <div className="h-56 rounded-2xl bg-[#F2EBD9] animate-pulse border border-[#E4D9BE]" />
      </div>
    );
  }

  if (error || denied || !rx) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-[#9E7420] mx-auto" />
        <h1 className="font-display text-3xl font-semibold text-[#0D3B2E]">
          {error ? 'Unable to load prescription' : denied ? 'Access restricted' : 'Prescription not found'}
        </h1>
        <p className="text-sm text-[#355248]">
          {error
            ? error
            : denied
              ? 'This prescription belongs to a different Google account or has not been approved yet. Please sign in with the patient email address that received this link.'
              : `No approved prescription was found for ID "${prescriptionId}".`}
        </p>
        <button
          type="button"
          onClick={() => navigate(backRoute)}
          className="px-6 py-3 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-sm font-semibold cursor-pointer"
        >
          {backLabel}
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      <button
        type="button"
        onClick={() => navigate(backRoute)}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B6650] hover:text-[#0D3B2E] cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>{backLabel}</span>
      </button>

      <section className="p-6 sm:p-8 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] space-y-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9E7420]">
            Ayurvedic Prescription
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#0D3B2E]">
            {stripSampleDraftLabel(rx.diagnosis)}
          </h1>
          <p className="text-sm text-[#1B6650]">
            {rx.doctorName} · {rx.doctorDegree} (Reg: {rx.doctorRegNumber})
          </p>
          <p className="text-xs text-[#4A645B] tabular-nums">
            Patient: {rx.patientName} · Date: {rx.date} · Rx ID:{' '}
            <span className="font-mono">{rx.prescriptionId}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowModal(true)}
          className="w-full sm:w-auto px-7 py-3.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-sm font-semibold cursor-pointer"
        >
          View / Download PDF &amp; Image
        </button>
      </section>

      {showModal && <PrescriptionPrintModal prescription={rx} onClose={() => setShowModal(false)} />}
    </div>
  );
};

// Keep ProfileView export pointing to HealthReportView so old imports remain safe
export const ProfileView: React.FC = () => <HealthReportView />;
