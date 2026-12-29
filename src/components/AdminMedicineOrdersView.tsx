import React, { useEffect, useMemo, useState } from 'react';
import {
  ShoppingBag,
  Search,
  MessageCircle,
  Save,
  ExternalLink,
  CheckCircle2,
  CreditCard,
  Truck,
  RefreshCw,
  X,
  ChevronRight,
  Stethoscope,
} from 'lucide-react';
import {
  listAllApprovedPrescriptionsForAdmin,
  listAllAppointmentsForAdmin,
  listApprovedDoctors,
  listMedicineOrdersForAdmin,
  saveMedicineOrder,
} from '../lib/firestoreService';
import { buildBuiltInCheckoutUrl } from '../lib/pgTypes';
import {
  buildAdminDiscountOrderWhatsAppUrl,
  formatDisplayDate,
  formatInr,
  getMedicineOrderWhatsAppLabel,
  stripSampleDraftLabel,
  type Appointment,
  type DoctorPublic,
  type MedicineOrder,
  type MedicineOrderStatus,
  type Prescription,
} from '../lib/types';

interface DraftOrderFields {
  mrpAmount: string;
  discountAmount: string;
  trackingNumber: string;
  trackingUrl: string;
  courierName: string;
  adminNote: string;
  status: MedicineOrderStatus;
}

const ORDER_STATUS_OPTIONS: { value: MedicineOrderStatus; label: string }[] = [
  { value: 'pending', label: 'Pending Quote' },
  { value: 'quoted', label: 'Quoted (Link Sent)' },
  { value: 'paid', label: 'Paid' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
];

const STATUS_LABEL_MAP: Record<MedicineOrderStatus, string> = {
  pending: 'Pending Quote',
  quoted: 'Quoted (Link Sent)',
  paid: 'Paid',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const EMPTY_DRAFT: DraftOrderFields = {
  mrpAmount: '',
  discountAmount: '',
  trackingNumber: '',
  trackingUrl: '',
  courierName: '',
  adminNote: '',
  status: 'pending',
};

function normalizeOrderStatus(raw?: string): MedicineOrderStatus {
  if (
    raw === 'quoted' ||
    raw === 'paid' ||
    raw === 'shipped' ||
    raw === 'delivered' ||
    raw === 'cancelled'
  ) {
    return raw;
  }
  return 'pending';
}

export const AdminMedicineOrdersView: React.FC<{ readOnly?: boolean }> = ({ readOnly = false }) => {
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [doctors, setDoctors] = useState<DoctorPublic[]>([]);
  const [orders, setOrders] = useState<MedicineOrder[]>([]);
  const [drafts, setDrafts] = useState<Record<string, DraftOrderFields>>({});
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | MedicineOrderStatus>('all');
  const [selectedRxId, setSelectedRxId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [rxList, aptList, docList, orderList] = await Promise.all([
        listAllApprovedPrescriptionsForAdmin(),
        listAllAppointmentsForAdmin().catch(() => [] as Appointment[]),
        listApprovedDoctors({ includeHidden: true }).catch(() => [] as DoctorPublic[]),
        listMedicineOrdersForAdmin().catch((err) => {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.toLowerCase().includes('permission')) {
            setError(
              'Access to medicine orders is currently blocked by your live Firestore rules. Publish the latest firestore.rules in Firebase Console (project ninth-primer-r71nt) to enable saving and loading medicine orders.'
            );
          }
          return [] as MedicineOrder[];
        }),
      ]);
      setPrescriptions(rxList);
      setAppointments(aptList);
      setDoctors(docList);
      setOrders(orderList);

      const orderByRx = new Map<string, MedicineOrder>();
      orderList.forEach((o) => orderByRx.set(o.prescriptionId, o));

      const nextDrafts: Record<string, DraftOrderFields> = {};
      rxList.forEach((rx) => {
        const existing = orderByRx.get(rx.prescriptionId);
        nextDrafts[rx.prescriptionId] = {
          mrpAmount: existing?.mrpAmount ? String(existing.mrpAmount) : '',
          discountAmount: existing?.discountAmount ? String(existing.discountAmount) : '',
          trackingNumber: existing?.trackingNumber || '',
          trackingUrl: existing?.trackingUrl || '',
          courierName: existing?.courierName || '',
          adminNote: existing?.adminNote || '',
          status: normalizeOrderStatus(existing?.status),
        };
      });
      setDrafts(nextDrafts);
    } catch {
      setError('Could not load medicine orders right now.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const aptById = useMemo(() => {
    const map = new Map<string, Appointment>();
    appointments.forEach((a) => map.set(a.appointmentId, a));
    return map;
  }, [appointments]);

  const docById = useMemo(() => {
    const map = new Map<string, DoctorPublic>();
    doctors.forEach((d) => map.set(d.doctorId, d));
    return map;
  }, [doctors]);

  const orderByRxId = useMemo(() => {
    const map = new Map<string, MedicineOrder>();
    orders.forEach((o) => map.set(o.prescriptionId, o));
    return map;
  }, [orders]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return prescriptions
      .map((rx) => {
        const apt = aptById.get(rx.appointmentId);
        const doctor = docById.get(rx.doctorId);
        const order = orderByRxId.get(rx.prescriptionId);
        const draft = drafts[rx.prescriptionId] || EMPTY_DRAFT;
        const isDoctorSelfManaged = doctor?.medicineFulfillmentMode === 'self';
        return { rx, apt, doctor, order, draft, isDoctorSelfManaged };
      })
      .filter(({ rx, apt, order, draft }) => {
        const effectiveStatus = normalizeOrderStatus(order?.status || draft.status);
        if (statusFilter !== 'all' && effectiveStatus !== statusFilter) {
          return false;
        }
        if (!q) return true;
        const hay = [
          rx.patientName,
          apt?.whatsappNumber || apt?.patientMobile || '',
          apt?.patientEmail || '',
          rx.doctorName,
          rx.diagnosis,
          apt?.bookingId || rx.appointmentId,
          order?.trackingNumber || '',
          ...(rx.medicines || []).map((m) => m.name),
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
  }, [prescriptions, aptById, docById, orderByRxId, drafts, search, statusFilter]);

  const selectedRow = useMemo(
    () => (selectedRxId ? rows.find((r) => r.rx.prescriptionId === selectedRxId) || null : null),
    [selectedRxId, rows]
  );

  const updateDraft = (rxId: string, patch: Partial<DraftOrderFields>) => {
    setDrafts((prev) => ({
      ...prev,
      [rxId]: {
        ...(prev[rxId] || EMPTY_DRAFT),
        ...patch,
      },
    }));
  };

  const buildOrderObject = (
    rx: Prescription,
    apt: Appointment | undefined,
    draft: DraftOrderFields
  ): MedicineOrder => {
    const mrp = Math.max(0, Number(draft.mrpAmount) || 0);
    const discount = Math.max(0, Math.min(mrp, Number(draft.discountAmount) || 0));
    const finalAmt = Math.max(0, Math.round((mrp - discount) * 100) / 100);
    const orderId = `ord_${rx.prescriptionId}`;
    const bookingRef = apt?.bookingId || rx.appointmentId;
    const origin =
      typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
    const relativeCheckoutUrl =
      finalAmt > 0
        ? buildBuiltInCheckoutUrl({
            title: `Ayurvedic Medicines — ${rx.patientName} (${bookingRef})`,
            amountInr: finalAmt,
            category: 'physical',
            bookingId: bookingRef,
            name: rx.patientName,
            phone: apt?.whatsappNumber || apt?.patientMobile || '',
            email: apt?.patientEmail || '',
            exact: true,
            returnUrl: origin ? `${origin}/medications` : undefined,
          })
        : '';
    const paymentUrl =
      relativeCheckoutUrl && origin ? `${origin}${relativeCheckoutUrl}` : relativeCheckoutUrl;

    return {
      orderId,
      prescriptionId: rx.prescriptionId,
      appointmentId: rx.appointmentId,
      bookingId: bookingRef,
      patientId: rx.patientId,
      patientName: rx.patientName,
      patientPhone: apt?.whatsappNumber || apt?.patientMobile || '',
      patientEmail: apt?.patientEmail || '',
      doctorId: rx.doctorId,
      doctorName: rx.doctorName,
      doctorSlug: apt?.doctorSlug || '',
      diagnosis: stripSampleDraftLabel(rx.diagnosis),
      medicines: rx.medicines || [],
      mrpAmount: mrp,
      discountAmount: discount,
      finalAmount: finalAmt,
      paymentUrl,
      trackingNumber: draft.trackingNumber.trim(),
      trackingUrl: draft.trackingUrl.trim(),
      courierName: draft.courierName.trim(),
      adminNote: draft.adminNote.trim(),
      status: normalizeOrderStatus(draft.status),
    };
  };

  const handleSaveOrder = async (rx: Prescription, apt: Appointment | undefined) => {
    const draft = drafts[rx.prescriptionId];
    if (!draft) return;
    setSavingId(rx.prescriptionId);
    setError(null);
    setNotice(null);
    try {
      const built = buildOrderObject(rx, apt, draft);
      const saved = await saveMedicineOrder(built);
      setOrders((prev) => {
        const idx = prev.findIndex((o) => o.prescriptionId === rx.prescriptionId);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = saved;
          return next;
        }
        return [saved, ...prev];
      });
      setNotice(`Saved medicine order for ${rx.patientName}.`);
      setTimeout(() => setNotice(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save medicine order.');
    } finally {
      setSavingId(null);
    }
  };

  const stats = useMemo(() => {
    const total = prescriptions.length;
    const quoted = orders.filter((o) => o.status === 'quoted').length;
    const paid = orders.filter((o) => o.status === 'paid').length;
    const shipped = orders.filter((o) => o.status === 'shipped' || o.status === 'delivered').length;
    return { total, quoted, paid, shipped };
  }, [prescriptions, orders]);

  const inputCls =
    'w-full px-3 py-2.5 rounded-xl bg-white border border-[#E4D9BE] text-xs sm:text-sm text-[#102A22] focus:outline-none focus:ring-2 focus:ring-[#C49A3B]/45 focus:border-[#0D3B2E]';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9E7420]">
            Admin Medicine Desk
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#0D3B2E]">
            Medicine Orders
          </h1>
          <p className="text-xs sm:text-sm text-[#4A645B]">
            Tap any patient record to view medicines, set quotes or status, add shipping details, and message on WhatsApp.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-xs font-semibold cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5 text-[#D8B45F]" />
          <span>Refresh</span>
        </button>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-[#0D3B2E] text-[#FAF6EE]">
          <div className="text-[11px] text-[#C8DBD3]">Total Prescriptions</div>
          <div className="font-display text-2xl sm:text-3xl font-semibold tabular-nums">{stats.total}</div>
        </div>
        <div className="p-4 rounded-2xl bg-[#FDF4DF] border border-[#C49A3B]/50 text-[#0D3B2E]">
          <div className="text-[11px] text-[#9E7420]">Quoted</div>
          <div className="font-display text-2xl sm:text-3xl font-semibold tabular-nums">{stats.quoted}</div>
        </div>
        <div className="p-4 rounded-2xl bg-[#E3EFEA] border border-[#1B6650]/30 text-[#0D3B2E]">
          <div className="text-[11px] text-[#1B6650]">Paid</div>
          <div className="font-display text-2xl sm:text-3xl font-semibold tabular-nums">{stats.paid}</div>
        </div>
        <div className="p-4 rounded-2xl bg-[#FDFBF6] border border-[#E4D9BE] text-[#0D3B2E]">
          <div className="text-[11px] text-[#5A736A]">Shipped / Delivered</div>
          <div className="font-display text-2xl sm:text-3xl font-semibold tabular-nums">{stats.shipped}</div>
        </div>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl bg-[#E3EFEA] border border-[#1B6650]/30 text-xs sm:text-sm text-[#0D3B2E] font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#1B6650] shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs sm:text-sm text-rose-800 leading-relaxed">
          {error}
        </div>
      )}

      {/* Search & Status Filter */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#9E7420] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search patient, phone, doctor, medicine, booking ID, or tracking ID..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-[#E4D9BE] text-xs sm:text-sm text-[#102A22]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | MedicineOrderStatus)}
          className="px-3.5 py-2.5 rounded-xl bg-white border border-[#E4D9BE] text-xs font-semibold text-[#0D3B2E] cursor-pointer"
        >
          <option value="all">All Statuses</option>
          {ORDER_STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="h-44 rounded-2xl bg-[#F2EBD9] animate-pulse border border-[#E4D9BE]" />
      ) : rows.length === 0 ? (
        <div className="p-10 rounded-2xl bg-[#FDFBF6] border border-dashed border-[#C49A3B]/60 text-center space-y-2">
          <ShoppingBag className="w-8 h-8 text-[#9E7420] mx-auto" />
          <p className="font-display text-2xl font-semibold text-[#0D3B2E]">No medicine orders found</p>
          <p className="text-xs text-[#4A645B]">Approved patient prescriptions will automatically appear here.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map(({ rx, apt, order, draft, isDoctorSelfManaged }) => {
            const effectiveStatus = normalizeOrderStatus(order?.status || draft.status);
            const displayAmount =
              order?.finalAmount && order.finalAmount > 0
                ? order.finalAmount
                : Math.max(0, (Number(draft.mrpAmount) || 0) - (Number(draft.discountAmount) || 0));
            return (
              <button
                key={rx.prescriptionId}
                type="button"
                onClick={() => setSelectedRxId(rx.prescriptionId)}
                className="w-full text-left p-4 rounded-2xl bg-[#FDFBF6] hover:bg-[#FAF3E3] border border-[#E4D9BE] transition-colors cursor-pointer flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <h2 className="text-sm sm:text-base font-bold text-[#0D3B2E] truncate">
                      {rx.patientName}
                    </h2>
                    <span className="text-xs font-medium text-[#1B6650]">
                      · {STATUS_LABEL_MAP[effectiveStatus]}
                    </span>
                  </div>
                  <p className="text-xs text-[#4A645B] truncate">
                    {rx.doctorName} · {formatDisplayDate(rx.date)} · {rx.medicines.length}{' '}
                    {rx.medicines.length === 1 ? 'medicine' : 'medicines'}
                  </p>
                  <p className="text-[11px] text-[#5A736A] font-mono truncate">
                    ID: {apt?.bookingId || rx.appointmentId}
                    {apt?.whatsappNumber || apt?.patientMobile
                      ? ` · +91 ${apt.whatsappNumber || apt.patientMobile}`
                      : ''}
                  </p>
                  {isDoctorSelfManaged && (
                    <p className="text-xs font-semibold text-[#9E7420] inline-flex items-center gap-1 pt-0.5">
                      <Stethoscope className="w-3.5 h-3.5 shrink-0" />
                      <span>Managed by doctor themself</span>
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                  <div className="text-right">
                    {displayAmount > 0 ? (
                      <>
                        <div className="text-[10px] text-[#5A736A]">Payable</div>
                        <div className="font-display text-lg sm:text-xl font-bold text-[#0D3B2E] tabular-nums">
                          {formatInr(displayAmount)}
                        </div>
                      </>
                    ) : (
                      <div className="text-xs font-semibold text-[#9E7420]">Tap to manage</div>
                    )}
                  </div>
                  <ChevronRight className="w-5 h-5 text-[#9E7420]" />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Mobile-Friendly Manage Order Popup Modal */}
      {selectedRow && (() => {
        const { rx, apt, doctor, draft, isDoctorSelfManaged } = selectedRow;
        const previewOrder = buildOrderObject(rx, apt, draft);
        const waUrl = buildAdminDiscountOrderWhatsAppUrl({ order: previewOrder });
        const waLabel = getMedicineOrderWhatsAppLabel(draft.status);
        const docWaDigits = (doctor?.publicWhatsappNumber || '').replace(/\D/g, '').slice(-10);

        return (
          <div
            className="fixed inset-0 z-50 bg-[#0D3B2E]/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setSelectedRxId(null)}
          >
            <div
              className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-[#FAF6EE] border border-[#E4D9BE] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="sticky top-0 z-10 bg-[#0D3B2E] text-[#FAF6EE] px-4 sm:px-6 py-4 flex items-start justify-between gap-3 rounded-t-3xl sm:rounded-t-2xl">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-[11px] text-[#D8B45F] font-semibold">
                    Medicine Order Details
                  </p>
                  <h2 className="font-display text-xl sm:text-2xl font-semibold truncate">
                    {rx.patientName}
                  </h2>
                  <p className="text-xs text-[#C8DBD3]">
                    {rx.doctorName} · {formatDisplayDate(rx.date)} ·{' '}
                    <span className="font-mono">{apt?.bookingId || rx.appointmentId}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedRxId(null)}
                  aria-label="Close popup"
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-[#FAF6EE] cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 sm:p-6 space-y-4">
                {notice && (
                  <div className="p-3 rounded-xl bg-[#E3EFEA] border border-[#1B6650]/30 text-xs text-[#0D3B2E] font-medium flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#1B6650] shrink-0" />
                    <span>{notice}</span>
                  </div>
                )}

                {isDoctorSelfManaged && (
                  <div className="p-3.5 rounded-xl bg-[#FDF4DF] border border-[#C49A3B]/60 text-xs text-[#5E440C] space-y-1">
                    <p className="font-bold flex items-center gap-1.5">
                      <Stethoscope className="w-4 h-4 text-[#9E7420] shrink-0" />
                      <span>Managed by doctor themself</span>
                    </p>
                    <p>
                      {rx.doctorName} has selected direct clinic delivery for patients
                      {docWaDigits ? ` (WhatsApp: +91 ${docWaDigits})` : ''}. Ayurveez quoting is optional.
                    </p>
                  </div>
                )}

                {/* Patient Contact & Diagnosis Summary */}
                <div className="p-3.5 rounded-xl bg-white border border-[#E4D9BE] text-xs space-y-1.5">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="text-[#4A645B]">
                      <strong>Diagnosis:</strong> {stripSampleDraftLabel(rx.diagnosis) || '—'}
                    </span>
                    <span className="font-semibold text-[#0D3B2E] tabular-nums">
                      Final: {formatInr(previewOrder.finalAmount)}
                    </span>
                  </div>
                  {(apt?.whatsappNumber || apt?.patientMobile || apt?.patientEmail) && (
                    <p className="text-[#1B6650]">
                      {[
                        apt?.whatsappNumber || apt?.patientMobile
                          ? `WhatsApp: +91 ${apt.whatsappNumber || apt.patientMobile}`
                          : '',
                        apt?.patientEmail ? `Email: ${apt.patientEmail}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </div>

                {/* Medicines List */}
                <div className="rounded-xl bg-white border border-[#E4D9BE] overflow-hidden">
                  <div className="px-3.5 py-2.5 bg-[#F2EBD9]/60 border-b border-[#E4D9BE] text-[11px] font-bold text-[#0D3B2E]">
                    Prescribed Medicines ({rx.medicines.length})
                  </div>
                  {rx.medicines.length > 0 ? (
                    <div className="divide-y divide-[#E4D9BE]">
                      {rx.medicines.map((m, idx) => (
                        <div
                          key={`${m.name}_${idx}`}
                          className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                        >
                          <span className="font-semibold text-[#0D3B2E]">
                            {idx + 1}. {m.name}
                          </span>
                          <span className="text-[#4A645B]">
                            {[m.dose, m.timing, m.duration].filter(Boolean).join(' · ') || 'As directed'}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="px-3.5 py-3 text-xs text-[#5A736A]">No medicines listed on this prescription.</p>
                  )}
                </div>

                {/* Pricing & Order Status */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#355248] mb-1">
                      MRP / Subtotal (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={draft.mrpAmount}
                      onChange={(e) => updateDraft(rx.prescriptionId, { mrpAmount: e.target.value })}
                      placeholder="e.g. 1200"
                      className={`${inputCls} tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#355248] mb-1">
                      Discount (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={draft.discountAmount}
                      onChange={(e) => updateDraft(rx.prescriptionId, { discountAmount: e.target.value })}
                      placeholder="e.g. 200"
                      className={`${inputCls} tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#355248] mb-1">
                      Order Status
                    </label>
                    <select
                      value={draft.status}
                      onChange={(e) =>
                        updateDraft(rx.prescriptionId, {
                          status: e.target.value as MedicineOrderStatus,
                        })
                      }
                      className={`${inputCls} cursor-pointer`}
                    >
                      {ORDER_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Courier Details — shown ONLY when Order Status is Shipped */}
                {draft.status === 'shipped' && (
                  <div className="p-3.5 rounded-xl bg-[#FDFBF6] border border-[#C49A3B]/50 space-y-3">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#0D3B2E]">
                      <Truck className="w-4 h-4 text-[#9E7420]" />
                      <span>Courier &amp; Tracking Details (optional)</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#355248] mb-1">
                          Courier Name
                        </label>
                        <input
                          type="text"
                          value={draft.courierName}
                          onChange={(e) => updateDraft(rx.prescriptionId, { courierName: e.target.value })}
                          placeholder="e.g. Delhivery / India Post"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#355248] mb-1">
                          Tracking Number
                        </label>
                        <input
                          type="text"
                          value={draft.trackingNumber}
                          onChange={(e) => updateDraft(rx.prescriptionId, { trackingNumber: e.target.value })}
                          placeholder="AWB / Tracking ID"
                          className={`${inputCls} font-mono`}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#355248] mb-1">
                        Tracking URL (https://)
                      </label>
                      <input
                        type="url"
                        value={draft.trackingUrl}
                        onChange={(e) => updateDraft(rx.prescriptionId, { trackingUrl: e.target.value })}
                        placeholder="https://track.courier.com/..."
                        className={inputCls}
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-[#355248] mb-1">
                    Admin Note (optional)
                  </label>
                  <input
                    type="text"
                    value={draft.adminNote}
                    onChange={(e) => updateDraft(rx.prescriptionId, { adminNote: e.target.value })}
                    placeholder="Dispatch timeline, free delivery note, or cancellation reason..."
                    className={inputCls}
                  />
                </div>

                {/* Built-In Payment Link Preview (shown when amount > 0) */}
                {previewOrder.paymentUrl && (draft.status === 'pending' || draft.status === 'quoted') && (
                  <div className="p-3 rounded-xl bg-[#E3EFEA]/70 border border-[#1B6650]/30 space-y-1.5 text-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-2 text-[#0D3B2E]">
                        <CreditCard className="w-4 h-4 text-[#1B6650] shrink-0" />
                        <span className="truncate font-mono text-[11px]">{previewOrder.paymentUrl}</span>
                      </div>
                      <a
                        href={previewOrder.paymentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-bold text-[#1B6650] underline shrink-0"
                      >
                        Preview <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    <p className="text-[11px] text-[#355248]">
                      Opens delivery address form first — patient proceeds to payment options after filling their address.
                    </p>
                  </div>
                )}

                {/* Modal Action Bar */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-3 border-t border-[#E4D9BE]">
                  {draft.status === 'shipped' &&
                    draft.trackingUrl &&
                    /^https:\/\//i.test(draft.trackingUrl.trim()) && (
                      <a
                        href={draft.trackingUrl.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#E4D9BE] bg-white text-[#0D3B2E] text-xs font-semibold"
                      >
                        <Truck className="w-3.5 h-3.5" />
                        <span>Track</span>
                      </a>
                    )}
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1B6650] hover:bg-[#0D3B2E] text-white text-xs font-bold"
                  >
                    <MessageCircle className="w-4 h-4 text-[#D8B45F]" />
                    <span>{waLabel}</span>
                  </a>
                  {readOnly ? (
                    <span className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl border border-[#E4D9BE] bg-[#F2EBD9] text-[#4A645B] text-xs font-semibold">
                      View only access
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={savingId === rx.prescriptionId}
                      onClick={() => void handleSaveOrder(rx, apt)}
                      className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5 text-[#D8B45F]" />
                      <span>{savingId === rx.prescriptionId ? 'Saving...' : 'Save Order'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
