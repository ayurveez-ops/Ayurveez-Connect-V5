import React, { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  EyeOff,
  ImagePlus,
  LayoutGrid,
  List,
  Loader2,
  Mail,
  MessageCircle,
  Minus,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Trash2,
  Video,
  X,
  XCircle,
} from 'lucide-react';
import { adminResendPaymentEmail } from '../lib/firestoreService';
import { buildWhatsAppVerifyUrl, type Appointment } from '../lib/types';
import {
  clearVerifiedPgOrders,
  deletePgOrder,
  deletePgProduct,
  getPgSettings,
  importPgBackupForAdmin,
  listPgOrdersForAdmin,
  listPgProductsForAdmin,
  savePgProduct,
  savePgSettings,
  syncLinkedAppointmentPayment,
  updatePgOrderByAdmin,
  type SyncLinkedAppointmentResult,
} from '../lib/pgFirestoreService';
import {
  buildBuiltInCheckoutUrl,
  cleanPgPhone,
  compressImageFileToDataUrl,
  computePgCharges,
  DEFAULT_PG_SETTINGS,
  downloadPgCsv,
  fmtInrPaise,
  fmtPlainPaise,
  isPgProductOutOfStock,
  parseRupeesToPaise,
  pgCatLabel,
  pgStatusBadgeClass,
  pgUid,
  safeHttpUrl,
  safeImageUrl,
  type PgCategory,
  type PgFulfillmentStatus,
  type PgOrder,
  type PgPayMethod,
  type PgProduct,
  type PgSettings,
  type PgStoreData,
} from '../lib/pgTypes';

export type PgAdminMode = 'payments' | 'catalog';

export type PgAdminTab =
  | 'dashboard'
  | 'pending'
  | 'orders'
  | 'transactions'
  | 'catalog'
  | 'catalog_overview'
  | 'reports'
  | 'settings';

interface PaymentGatewayAdminProps {
  mode?: PgAdminMode;
  initialTab?: PgAdminTab;
  adminEmail?: string;
  onDataChange?: () => void;
  readOnly?: boolean;
  isSuperAdmin?: boolean;
}

export const PaymentGatewayAdmin: React.FC<PaymentGatewayAdminProps> = ({
  mode = 'payments',
  initialTab,
  adminEmail = 'ayurveez@gmail.com',
  onDataChange,
  readOnly = false,
  isSuperAdmin = true,
}) => {
  const defaultTab: PgAdminTab =
    initialTab || (mode === 'catalog' ? 'catalog' : 'dashboard');
  const [tab, setTab] = useState<PgAdminTab>(defaultTab);
  const [settings, setSettings] = useState<PgSettings>(DEFAULT_PG_SETTINGS);
  const [products, setProducts] = useState<PgProduct[]>([]);
  const [orders, setOrders] = useState<PgOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearingVerified, setClearingVerified] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PgOrder | null>(null);
  const [deletingOne, setDeletingOne] = useState(false);

  const handleConfirmDeleteOne = async () => {
    if (!deleteTarget) return;
    setDeletingOne(true);
    try {
      await deletePgOrder(deleteTarget.id);
      setOrders((prev) => prev.filter((o) => o.id !== deleteTarget.id));
      onDataChange?.();
      notify(`Deleted transaction ${deleteTarget.orderNumber}.`);
      setDeleteTarget(null);
    } catch {
      notify('Could not delete transaction. Please try again.', 'err');
    } finally {
      setDeletingOne(false);
    }
  };

  useEffect(() => {
    setTab(initialTab || (mode === 'catalog' ? 'catalog' : 'dashboard'));
  }, [initialTab, mode]);

  const notify = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ kind, text });
    window.setTimeout(() => setToast(null), 3000);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [s, p, o] = await Promise.all([
        getPgSettings(),
        listPgProductsForAdmin(),
        listPgOrdersForAdmin(),
      ]);
      setSettings(s);
      setProducts(p);
      setOrders(o);
    } catch {
      notify('Failed to load payment gateway data.', 'err');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const copyText = useCallback(
    (text: string, label = 'Copied to clipboard') => {
      navigator.clipboard?.writeText(text).catch(() => {});
      notify(label);
    },
    [notify]
  );

  const openCheckout = useCallback((productId?: string) => {
    const returnUrl = typeof window !== 'undefined' ? window.location.href : '';
    const url = productId
      ? buildBuiltInCheckoutUrl({ productId, returnUrl })
      : buildBuiltInCheckoutUrl({
          title: 'Quick Payment',
          amountInr: 500,
          category: 'service',
          returnUrl,
        });
    window.location.assign(url);
  }, []);

  const pendingCount = useMemo(
    () => orders.filter((o) => o.status === 'PAYMENT_VERIFICATION_PENDING').length,
    [orders]
  );
  const verifiedOrders = useMemo(
    () => orders.filter((o) => o.status === 'VERIFIED'),
    [orders]
  );
  const physicalCount = useMemo(
    () => orders.filter((o) => o.productCategory === 'physical').length,
    [orders]
  );

  const handleConfirmClearVerified = async () => {
    if (verifiedOrders.length === 0) {
      setClearModalOpen(false);
      return;
    }
    setClearingVerified(true);
    try {
      const ids = verifiedOrders.map((o) => o.id);
      const count = await clearVerifiedPgOrders(ids);
      setOrders((prev) => prev.filter((o) => !ids.includes(o.id)));
      setClearModalOpen(false);
      onDataChange?.();
      notify(`Cleared ${count} verified payment record${count === 1 ? '' : 's'}.`);
    } catch {
      notify('Could not clear verified payments. Please try again.', 'err');
    } finally {
      setClearingVerified(false);
    }
  };

  const tabs: Array<{ id: PgAdminTab; label: string; badge?: number }> =
    mode === 'catalog'
      ? [
          { id: 'catalog', label: 'Catalog & Services', badge: products.length },
          { id: 'catalog_overview', label: 'Overview & Reports' },
          { id: 'orders', label: 'Orders', badge: physicalCount },
        ]
      : [
          { id: 'dashboard', label: 'Overview' },
          { id: 'pending', label: 'Pending Verify', badge: pendingCount },
          { id: 'transactions', label: 'Transactions' },
          { id: 'reports', label: 'Payment Reports' },
          ...(isSuperAdmin ? [{ id: 'settings' as PgAdminTab, label: 'Gateway Settings' }] : []),
        ];

  return (
    <div className="space-y-5">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4D9BE] pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                tab === t.id
                  ? 'bg-[#0D3B2E] text-[#FAF6EE] border-[#0D3B2E]'
                  : 'bg-white text-[#355248] border-[#E4D9BE] hover:border-[#0D3B2E]/40'
              }`}
            >
              <span>{t.label}</span>
              {Boolean(t.badge && t.badge > 0) && (
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                    tab === t.id
                      ? 'bg-[#D8B45F] text-[#09261E]'
                      : 'bg-[#FDF4DF] text-[#9E7420] border border-[#C49A3B]/40'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#0D3B2E]/25 bg-white text-[#0D3B2E] text-xs font-semibold cursor-pointer hover:bg-[#FAF6EE]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Sync</span>
        </button>
      </div>

      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-lg border ${
            toast.kind === 'err'
              ? 'bg-rose-700 text-white border-rose-800'
              : 'bg-[#0D3B2E] text-[#FAF6EE] border-[#D8B45F]/40'
          }`}
        >
          {toast.text}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-[#E4D9BE] rounded-2xl p-12 flex items-center justify-center gap-2 text-sm text-[#4A645B]">
          <Loader2 className="w-5 h-5 animate-spin text-[#0D3B2E]" />
          <span>{mode === 'catalog' ? 'Loading catalog & services...' : 'Loading payment gateway...'}</span>
        </div>
      ) : tab === 'dashboard' ? (
        <DashboardSection
          orders={orders}
          verifiedCount={verifiedOrders.length}
          onNavigate={setTab}
          onOpenCheckout={() => openCheckout(products.find((p) => !isPgProductOutOfStock(p))?.id)}
          onOpenClearVerified={() => setClearModalOpen(true)}
        />
      ) : tab === 'pending' ? (
        <PendingSection
          orders={orders}
          settings={settings}
          readOnly={readOnly}
          onRequestDelete={(order) => setDeleteTarget(order)}
          onVerify={async (order, meetingLink) => {
            const now = new Date().toISOString();
            await updatePgOrderByAdmin(order.id, {
              status: 'VERIFIED',
              bankCreditConfirmed: true,
              verifiedAt: now,
            });
            const syncRes = await syncLinkedAppointmentPayment(
              order,
              'verify',
              undefined,
              meetingLink
            );
            setOrders((prev) =>
              prev.map((o) =>
                o.id === order.id
                  ? { ...o, status: 'VERIFIED', bankCreditConfirmed: true, verifiedAt: now, updatedAt: now }
                  : o
              )
            );
            onDataChange?.();
            if (syncRes.error) {
              notify(
                `Gateway payment verified, but could not update booking status: ${syncRes.error}`,
                'err'
              );
            } else if (syncRes.synced) {
              notify('Payment verified & consultation booking confirmed!');
            } else if (order.productCategory === 'consultation' || order.bookingId) {
              notify(
                'Gateway payment verified, but no matching consultation booking was found to sync.',
                'err'
              );
            } else {
              notify('Payment verified successfully.');
            }
            return syncRes;
          }}
          onReject={async (order, reason) => {
            const now = new Date().toISOString();
            const r = reason.trim() || 'Payment credit not found';
            await updatePgOrderByAdmin(order.id, {
              status: 'REJECTED',
              rejectionReason: r,
            });
            const syncRes = await syncLinkedAppointmentPayment(order, 'reject', r);
            setOrders((prev) =>
              prev.map((o) =>
                o.id === order.id ? { ...o, status: 'REJECTED', rejectionReason: r, updatedAt: now } : o
              )
            );
            onDataChange?.();
            if (syncRes.error) {
              notify(
                `Gateway payment rejected, but could not update booking status: ${syncRes.error}`,
                'err'
              );
            } else if (syncRes.synced) {
              notify('Payment rejected & consultation booking updated.');
            } else if (order.productCategory === 'consultation' || order.bookingId) {
              notify(
                'Gateway payment rejected, but no matching consultation booking was found to sync.',
                'err'
              );
            } else {
              notify('Payment marked rejected.');
            }
            return syncRes;
          }}
        />
      ) : tab === 'orders' ? (
        <OrderManagementSection
          orders={orders}
          settings={settings}
          readOnly={readOnly}
          onCopy={copyText}
          onRequestDelete={(order) => setDeleteTarget(order)}
          onUpdateShipping={async (orderId, patch) => {
            await updatePgOrderByAdmin(orderId, patch);
            setOrders((prev) =>
              prev.map((o) =>
                o.id === orderId ? { ...o, ...patch, updatedAt: new Date().toISOString() } : o
              )
            );
            onDataChange?.();
            notify('Order shipping details updated.');
          }}
        />
      ) : tab === 'transactions' ? (
        <TransactionsSection
          orders={orders}
          verifiedCount={verifiedOrders.length}
          readOnly={readOnly}
          onRequestDelete={(order) => setDeleteTarget(order)}
          onOpenClearVerified={() => setClearModalOpen(true)}
        />
      ) : tab === 'catalog' ? (
        <CatalogSection
          products={products}
          settings={settings}
          onCopy={copyText}
          onOpenCheckout={(id) => openCheckout(id)}
          onNotify={notify}
          onSaveProduct={async (prod) => {
            await savePgProduct(prod);
            setProducts((prev) => {
              const exists = prev.some((p) => p.id === prod.id);
              return exists ? prev.map((p) => (p.id === prod.id ? prod : p)) : [prod, ...prev];
            });
            onDataChange?.();
            notify('Catalog item saved.');
          }}
          onDeleteProduct={async (id) => {
            try {
              await deletePgProduct(id);
              setProducts((prev) => prev.filter((p) => p.id !== id));
              onDataChange?.();
              notify('Catalog item deleted.');
            } catch {
              notify('Could not delete catalog item. Please try again.', 'err');
            }
          }}
        />
      ) : tab === 'catalog_overview' ? (
        <CatalogReportsSection products={products} orders={orders} settings={settings} onNavigate={setTab} />
      ) : tab === 'reports' ? (
        <ReportsSection orders={orders} settings={settings} />
      ) : (
        <SettingsSection
          store={{ settings, products, orders }}
          onSaveSettings={async (nextSettings) => {
            await savePgSettings(nextSettings, adminEmail);
            setSettings(nextSettings);
            onDataChange?.();
            notify('Gateway settings saved.');
          }}
          onImport={async (data) => {
            await importPgBackupForAdmin(data);
            await loadAll();
            onDataChange?.();
            notify('Backup imported into database.');
          }}
          onNotify={notify}
        />
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-[#09261E]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E4D9BE] p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-xl font-semibold text-[#0D3B2E]">
                    Delete transaction {deleteTarget.orderNumber}?
                  </h3>
                  <p className="text-xs text-[#4A645B] mt-1 leading-relaxed">
                    This will permanently delete the payment record for{' '}
                    <strong className="text-[#0D3B2E]">{deleteTarget.customerName}</strong> (
                    {fmtInrPaise(deleteTarget.payableAmountPaise)}). This cannot be undone.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-8 w-8 rounded-lg border border-[#E4D9BE] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#ECE6D8]">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-9 px-4 rounded-xl border border-[#E4D9BE] text-xs font-semibold text-[#0D3B2E] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingOne}
                onClick={() => void handleConfirmDeleteOne()}
                className="h-9 px-4 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingOne ? 'Deleting...' : 'Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {clearModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#09261E]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E4D9BE] p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-xl font-semibold text-[#0D3B2E]">
                    Clear all verified payments?
                  </h3>
                  <p className="text-xs text-[#4A645B] mt-1 leading-relaxed">
                    This will permanently remove{' '}
                    <strong className="text-[#0D3B2E]">{verifiedOrders.length}</strong> verified
                    payment record{verifiedOrders.length === 1 ? '' : 's'} from the Payment Gateway
                    transactions database. Pending and rejected entries will stay untouched.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setClearModalOpen(false)}
                className="h-8 w-8 rounded-lg border border-[#E4D9BE] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#ECE6D8]">
              <button
                type="button"
                onClick={() => setClearModalOpen(false)}
                className="h-9 px-4 rounded-xl border border-[#E4D9BE] text-xs font-semibold text-[#0D3B2E] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearingVerified || verifiedOrders.length === 0}
                onClick={() => void handleConfirmClearVerified()}
                className="h-9 px-4 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {clearingVerified && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Clear {verifiedOrders.length} Verified</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 1. DASHBOARD OVERVIEW
 * ============================================================================ */

const DashboardSection: React.FC<{
  orders: PgOrder[];
  verifiedCount: number;
  onNavigate: (t: PgAdminTab) => void;
  onOpenCheckout: () => void;
  onOpenClearVerified: () => void;
}> = ({ orders, verifiedCount, onNavigate, onOpenCheckout, onOpenClearVerified }) => {
  const verifiedPaise = orders
    .filter((o) => o.status === 'VERIFIED')
    .reduce((sum, o) => sum + o.payableAmountPaise, 0);
  const pendingCount = orders.filter((o) => o.status === 'PAYMENT_VERIFICATION_PENDING').length;
  const rejectedCount = orders.filter((o) => o.status === 'REJECTED' || o.status === 'CANCELLED').length;
  const upiCount = orders.filter((o) => o.paymentMethod === 'UPI_QR').length;
  const bankCount = orders.filter((o) => o.paymentMethod === 'BANK_TRANSFER').length;

  const kpis = [
    { label: 'Verified Revenue', value: fmtInrPaise(verifiedPaise), sub: `${verifiedCount} confirmed`, tone: 'text-[#0D3B2E]' },
    { label: 'Pending Verify', value: String(pendingCount), sub: 'Awaiting bank check', tone: 'text-[#9E7420]' },
    { label: 'Rejected / Cancel', value: String(rejectedCount), sub: 'Unsuccessful attempts', tone: 'text-rose-700' },
    { label: 'UPI / QR Txns', value: String(upiCount), sub: 'Direct app & QR', tone: 'text-[#0D3B2E]' },
    { label: 'Bank Transfers', value: String(bankCount), sub: 'NEFT / IMPS + UTR', tone: 'text-[#0D3B2E]' },
    { label: 'Total Txns', value: String(orders.length), sub: 'All statuses', tone: 'text-[#0D3B2E]' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#0D3B2E]">
            Payment Gateway Overview
          </h2>
          <p className="text-xs text-[#4A645B]">
            Direct zero-fee UPI, Bank Transfer, EMI, and COD transactions synced live with Firestore.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {verifiedCount > 0 && (
            <button
              type="button"
              onClick={onOpenClearVerified}
              className="px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Verified ({verifiedCount})</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenCheckout}
            className="px-4 py-2 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-semibold cursor-pointer"
          >
            Open Checkout Page
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {kpis.map((k) => (
          <div key={k.label} className="bg-white border border-[#E4D9BE] rounded-xl p-3.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#5A736A] truncate">
              {k.label}
            </div>
            <div className={`mt-1 font-mono text-lg sm:text-xl font-bold tabular-nums ${k.tone}`}>
              {k.value}
            </div>
            <div className="text-[10px] text-[#5A736A] mt-0.5 truncate">{k.sub}</div>
          </div>
        ))}
      </div>

      <div className="grid sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('pending')}
          className="bg-white border border-[#E4D9BE] hover:border-[#0D3B2E]/50 rounded-2xl p-4 text-left cursor-pointer transition-colors"
        >
          <div className="text-sm font-semibold text-[#0D3B2E]">
            Pending Verification ({pendingCount})
          </div>
          <p className="text-xs text-[#4A645B] mt-1">
            Confirm exact bank credits, sync consultation bookings, and message via WhatsApp.
          </p>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('transactions')}
          className="bg-white border border-[#E4D9BE] hover:border-[#0D3B2E]/50 rounded-2xl p-4 text-left cursor-pointer transition-colors"
        >
          <div className="text-sm font-semibold text-[#0D3B2E]">
            Transactions Ledger ({orders.length})
          </div>
          <p className="text-xs text-[#4A645B] mt-1">
            Search orders, filter by status or payment method, export CSV, or clear verified records.
          </p>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className="bg-white border border-[#E4D9BE] hover:border-[#0D3B2E]/50 rounded-2xl p-4 text-left cursor-pointer transition-colors"
        >
          <div className="text-sm font-semibold text-[#0D3B2E]">
            Payment Reports
          </div>
          <p className="text-xs text-[#4A645B] mt-1">
            View revenue breakdown by payment method, print summaries, and download reports.
          </p>
        </button>
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. PENDING VERIFICATION QUEUE
 * ============================================================================ */

const PendingSection: React.FC<{
  orders: PgOrder[];
  settings: PgSettings;
  readOnly?: boolean;
  onRequestDelete: (order: PgOrder) => void;
  onVerify: (order: PgOrder, meetingLink?: string) => Promise<SyncLinkedAppointmentResult>;
  onReject: (order: PgOrder, reason: string) => Promise<SyncLinkedAppointmentResult>;
}> = ({ orders, settings, readOnly = false, onRequestDelete, onVerify, onReject }) => {
  const pending = orders.filter((o) => o.status === 'PAYMENT_VERIFICATION_PENDING');
  const [confirming, setConfirming] = useState<PgOrder | null>(null);
  const [bankChecked, setBankChecked] = useState(false);
  const [meetingLink, setMeetingLink] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [postAction, setPostAction] = useState<{
    order: PgOrder;
    decision: 'verified' | 'rejected';
    meetingLink: string;
    reason: string;
    appointment?: Appointment;
    emailResult?: { sent: boolean; configured: boolean; message: string };
    syncError?: string;
  } | null>(null);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-2xl font-semibold text-[#0D3B2E]">
          Pending Payment Verification
        </h2>
        <p className="text-xs text-[#4A645B]">
          Verify each payment ONLY after confirming the exact amount in your bank statement or UPI app.
        </p>
      </div>

      {pending.length === 0 ? (
        <div className="bg-white border border-[#E4D9BE] rounded-2xl p-10 text-center text-sm text-[#5A736A]">
          No payments waiting for verification right now.
        </div>
      ) : (
        <div className="grid gap-3">
          {pending.map((o) => {
            const waText = encodeURIComponent(
              `Namaste ${o.customerName},\nRegarding Order ${o.orderNumber} (${o.productName}) for ${fmtInrPaise(
                o.payableAmountPaise
              )} — please share your payment reference if needed.`
            );
            return (
              <div
                key={o.id}
                className="bg-white border border-[#E4D9BE] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#0D3B2E]">{o.orderNumber}</span>
                    <span className="rounded-md border border-[#C49A3B]/40 bg-[#FDF4DF] px-2 py-0.5 text-[10px] font-semibold text-[#9E7420]">
                      {o.paymentMethod === 'COD' ? 'COD Placed' : 'Pending Verification'}
                    </span>
                    {o.bookingId && (
                      <span className="rounded-md border border-[#1B6650]/25 bg-[#E3EFEA] px-2 py-0.5 text-[10px] font-semibold text-[#0D3B2E]">
                        Consultation Booking
                      </span>
                    )}
                    {o.discountPaise > 0 && (
                      <span className="text-[10px] text-[#1B6650] font-semibold">
                        −₹{(o.discountPaise / 100).toFixed(2)} decimal match
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-[#0D3B2E] truncate">{o.productName}</div>
                  <div className="text-xs text-[#4A645B]">
                    {o.customerName} · {o.customerPhone}
                    {o.customerUtr ? ` · UTR: ${o.customerUtr}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <div className="font-mono text-base font-bold text-[#0D3B2E] mr-2">
                    {fmtInrPaise(o.payableAmountPaise)}
                  </div>
                  {cleanPgPhone(o.customerPhone) && (
                    <a
                      href={`https://wa.me/${cleanPgPhone(o.customerPhone)}?text=${waText}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-8 px-2.5 rounded-lg border border-[#1B6650]/30 bg-[#E3EFEA] text-[#0D3B2E] text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WhatsApp</span>
                    </a>
                  )}
                  {!readOnly && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirming(o);
                          setBankChecked(false);
                          setMeetingLink('');
                          setRejectReason('');
                          setPostAction(null);
                        }}
                        className="h-8 px-3.5 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-semibold cursor-pointer"
                      >
                        Review
                      </button>
                      <button
                        type="button"
                        onClick={() => onRequestDelete(o)}
                        title="Delete transaction"
                        aria-label={`Delete ${o.orderNumber}`}
                        className="h-8 px-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {confirming && (() => {
        const isConsultationOrder =
          confirming.productCategory === 'consultation' || Boolean(confirming.bookingId);
        const closeModal = () => {
          setConfirming(null);
          setPostAction(null);
          setMeetingLink('');
          setRejectReason('');
          setBankChecked(false);
        };
        const waConfirmUrl = (() => {
          if (!postAction) return '';
          if (postAction.appointment && postAction.decision === 'verified') {
            return buildWhatsAppVerifyUrl(postAction.appointment) || '';
          }
          const phone = cleanPgPhone(postAction.order.customerPhone);
          if (!phone) return '';
          const msg =
            postAction.decision === 'verified'
              ? [
                  `Namaste ${postAction.order.customerName},`,
                  `Your payment of ${fmtInrPaise(postAction.order.payableAmountPaise)} for ${postAction.order.productName} (Ref: ${postAction.order.orderNumber}) has been verified and confirmed!`,
                  postAction.meetingLink ? `Note / Meeting Link: ${postAction.meetingLink}` : '',
                  `— ${settings.businessName}`,
                ]
                  .filter(Boolean)
                  .join('\n')
              : [
                  `Namaste ${postAction.order.customerName},`,
                  `We could not verify your payment of ${fmtInrPaise(postAction.order.payableAmountPaise)} for ${postAction.order.productName} (Ref: ${postAction.order.orderNumber}).`,
                  postAction.reason ? `Reason: ${postAction.reason}` : '',
                  `Please reply with your payment screenshot / UTR if you have already paid.`,
                  `— ${settings.businessName}`,
                ]
                  .filter(Boolean)
                  .join('\n');
          return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
        })();

        return (
          <div className="fixed inset-0 z-50 bg-[#09261E]/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-white rounded-2xl border border-[#E4D9BE] p-5 space-y-4 shadow-2xl">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-display text-xl font-semibold text-[#0D3B2E]">
                    {postAction
                      ? postAction.decision === 'verified'
                        ? `Verified ${postAction.order.orderNumber}`
                        : `Rejected ${postAction.order.orderNumber}`
                      : `Verify ${confirming.orderNumber}`}
                  </h3>
                  <p className="text-xs text-[#4A645B]">
                    {settings.businessName} · Expected credit:{' '}
                    <strong className="font-mono text-[#0D3B2E]">
                      {fmtInrPaise((postAction?.order || confirming).payableAmountPaise)}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeModal}
                  aria-label="Close modal"
                  className="h-8 w-8 rounded-lg border border-[#E4D9BE] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {postAction ? (
                <div className="space-y-3">
                  <div
                    className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                      postAction.decision === 'verified'
                        ? 'border-[#1B6650]/30 bg-[#E3EFEA] text-[#0D3B2E]'
                        : 'border-rose-200 bg-rose-50 text-rose-900'
                    }`}
                  >
                    <p className="font-semibold flex items-center gap-1.5">
                      {postAction.decision === 'verified' ? (
                        <CheckCircle2 className="w-4 h-4 text-[#1B6650] shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-700 shrink-0" />
                      )}
                      <span>
                        {postAction.decision === 'verified'
                          ? postAction.appointment
                            ? 'Payment verified & consultation booking confirmed!'
                            : 'Payment verified successfully.'
                          : postAction.appointment
                            ? 'Payment rejected & consultation booking updated.'
                            : 'Payment marked rejected.'}
                      </span>
                    </p>
                    {postAction.meetingLink && (
                      <p className="break-all">
                        <strong>Link / Note:</strong> {postAction.meetingLink}
                      </p>
                    )}
                    {postAction.reason && postAction.decision === 'rejected' && (
                      <p>
                        <strong>Reason:</strong> {postAction.reason}
                      </p>
                    )}
                    {postAction.syncError && (
                      <p className="text-rose-700 font-medium">
                        Booking sync error: {postAction.syncError}
                      </p>
                    )}
                    {postAction.emailResult && (
                      <p
                        className={`font-medium ${
                          postAction.emailResult.sent ? 'text-[#1B6650]' : 'text-rose-700'
                        }`}
                      >
                        Email:{' '}
                        {postAction.emailResult.sent
                          ? 'Sent'
                          : `Failed (${postAction.emailResult.message || 'error'})`}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2 justify-end">
                    {postAction.appointment &&
                      postAction.emailResult &&
                      !postAction.emailResult.sent && (
                        <button
                          type="button"
                          disabled={resending}
                          onClick={async () => {
                            if (!postAction.appointment) return;
                            setResending(true);
                            try {
                              const emailRes = await adminResendPaymentEmail(
                                postAction.appointment,
                                postAction.decision
                              );
                              setPostAction((prev) =>
                                prev ? { ...prev, emailResult: emailRes } : null
                              );
                            } finally {
                              setResending(false);
                            }
                          }}
                          className="h-9 px-3.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>{resending ? 'Sending...' : 'Resend Email'}</span>
                        </button>
                      )}
                    {waConfirmUrl && (
                      <a
                        href={waConfirmUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-9 px-4 rounded-xl bg-[#1B6650] hover:bg-[#0D3B2E] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>WhatsApp Patient</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={closeModal}
                      className="h-9 px-4 rounded-xl border border-[#D8CEB3] bg-[#FAF6EE] hover:bg-[#F2EBD9] text-[#0D3B2E] text-xs font-semibold cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <label className="flex items-start gap-2.5 rounded-xl border border-[#E4D9BE] bg-[#FAF6EE] p-3 text-xs text-[#355248]">
                    <input
                      type="checkbox"
                      checked={bankChecked}
                      onChange={(e) => setBankChecked(e.target.checked)}
                      className="mt-0.5 accent-[#0D3B2E]"
                    />
                    <span>
                      {confirming.paymentMethod === 'COD'
                        ? 'Cash payment was collected upon delivery.'
                        : `I checked my bank statement / UPI app and confirmed exact receipt of ${fmtInrPaise(
                            confirming.payableAmountPaise
                          )}.`}
                    </span>
                  </label>

                  {isConsultationOrder && (
                    <div className="relative">
                      <Video className="w-4 h-4 text-[#9E7420] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={meetingLink}
                        onChange={(e) => setMeetingLink(e.target.value)}
                        placeholder="Add meeting link or clinic note..."
                        className="w-full h-9 rounded-xl border border-[#D8CEB3] pl-9 pr-3 text-xs"
                      />
                    </div>
                  )}

                  <input
                    type="text"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Optional rejection reason..."
                    className="w-full h-9 rounded-xl border border-[#D8CEB3] px-3 text-xs"
                  />

                  <div className="flex flex-wrap gap-2 justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        const r = rejectReason.trim() || 'Payment credit not found';
                        try {
                          const res = await onReject(confirming, r);
                          setPostAction({
                            order: confirming,
                            decision: 'rejected',
                            meetingLink: '',
                            reason: r,
                            appointment: res.updatedAppointment,
                            emailResult: res.emailResult,
                            syncError: res.error,
                          });
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="h-9 px-3.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>Reject</span>
                    </button>
                    <button
                      type="button"
                      disabled={!bankChecked || busy}
                      onClick={async () => {
                        setBusy(true);
                        const cleanLink = meetingLink.trim();
                        try {
                          const res = await onVerify(confirming, cleanLink);
                          setPostAction({
                            order: confirming,
                            decision: 'verified',
                            meetingLink: cleanLink,
                            reason: '',
                            appointment: res.updatedAppointment,
                            emailResult: res.emailResult,
                            syncError: res.error,
                          });
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="h-9 px-4 rounded-xl bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                    >
                      <CheckCircle2 className="w-4 h-4 text-[#D8B45F]" />
                      <span>{busy ? 'Verifying...' : 'Verify & Confirm'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
};

/* ============================================================================
 * 3. ORDER MANAGEMENT (Physical Products & COD)
 * ============================================================================ */

const OrderManagementSection: React.FC<{
  orders: PgOrder[];
  settings: PgSettings;
  onCopy: (text: string, msg?: string) => void;
  readOnly?: boolean;
  onRequestDelete: (order: PgOrder) => void;
  onUpdateShipping: (orderId: string, patch: Partial<PgOrder>) => Promise<void>;
}> = ({ orders, settings, readOnly = false, onCopy, onRequestDelete, onUpdateShipping }) => {
  const physical = orders.filter((o) => o.productCategory === 'physical');
  const [editing, setEditing] = useState<PgOrder | null>(null);
  const [fStatus, setFStatus] = useState<PgFulfillmentStatus>('PLACED');
  const [courier, setCourier] = useState('');
  const [awb, setAwb] = useState('');
  const [trackUrl, setTrackUrl] = useState('');
  const [saving, setSaving] = useState(false);

  const openEditor = (o: PgOrder) => {
    setEditing(o);
    setFStatus(o.fulfillmentStatus || 'PLACED');
    setCourier(o.courierName || '');
    setAwb(o.trackingNumber || '');
    setTrackUrl(o.trackingUrl || '');
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-2xl font-semibold text-[#0D3B2E]">
          Order Details (Physical Products &amp; COD)
        </h2>
        <p className="text-xs text-[#4A645B]">
          Manage delivery addresses, shipping status, AWB tracking, and WhatsApp updates.
        </p>
      </div>

      {physical.length === 0 ? (
        <div className="bg-white border border-[#E4D9BE] rounded-2xl p-10 text-center text-sm text-[#5A736A]">
          No physical product orders placed yet.
        </div>
      ) : (
        <div className="grid gap-3">
          {physical.map((o) => {
            const address = [
              o.shippingAddressLine,
              o.shippingLandmark,
              o.shippingCity,
              o.shippingState,
              o.shippingPincode,
            ]
              .filter(Boolean)
              .join(', ');
            const safeTrack = safeHttpUrl(o.trackingUrl);
            const waMsg = encodeURIComponent(
              [
                `Namaste ${o.customerName},`,
                `Order update from *${settings.businessName}*`,
                `Order ID: ${o.orderNumber}`,
                `Product: ${o.productName}`,
                `Status: ${(o.fulfillmentStatus || 'PLACED').replace(/_/g, ' ')}`,
                o.courierName ? `Courier: ${o.courierName}` : '',
                o.trackingNumber ? `AWB: ${o.trackingNumber}` : '',
                safeTrack ? `Track: ${safeTrack}` : '',
                `Expected Delivery: ${o.expectedDelivery || '5–7 business days'}`,
              ]
                .filter(Boolean)
                .join('\n')
            );
            return (
              <div key={o.id} className="bg-white border border-[#E4D9BE] rounded-2xl p-4 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#0D3B2E]">{o.orderNumber}</span>
                      <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${pgStatusBadgeClass(o.status)}`}>
                        {o.paymentMethod === 'COD' ? 'COD' : o.status.replace(/_/g, ' ')}
                      </span>
                      <span className="rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                        {(o.fulfillmentStatus || 'PLACED').replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-[#0D3B2E] mt-1">{o.productName}</div>
                  </div>
                  <div className="font-mono font-bold text-sm text-[#0D3B2E]">
                    {fmtInrPaise(o.payableAmountPaise)}
                  </div>
                </div>
                <div className="text-xs text-[#355248]">
                  <strong>{o.customerName}</strong> ({o.customerPhone}) — {address || 'No address saved'}
                  {address && (
                    <button
                      type="button"
                      onClick={() => onCopy(address, 'Delivery address copied')}
                      className="ml-2 text-[#9E7420] font-semibold hover:underline cursor-pointer"
                    >
                      Copy
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openEditor(o)}
                    className="h-8 px-3 rounded-lg bg-[#0D3B2E] text-[#FAF6EE] text-xs font-semibold cursor-pointer"
                  >
                    Update Shipping
                  </button>
                  {cleanPgPhone(o.customerPhone) && (
                    <a
                      href={`https://wa.me/${cleanPgPhone(o.customerPhone)}?text=${waMsg}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-8 px-3 rounded-lg border border-[#1B6650]/30 bg-[#E3EFEA] text-[#0D3B2E] text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Send Tracking on WhatsApp</span>
                    </a>
                  )}
                  {safeTrack && (
                    <a
                      href={safeTrack}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold text-[#9E7420] hover:underline"
                    >
                      Open Tracking Link
                    </a>
                  )}
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => onRequestDelete(o)}
                      title="Delete order"
                      aria-label={`Delete order ${o.orderNumber}`}
                      className="h-8 px-3 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ml-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 bg-[#09261E]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              setSaving(true);
              try {
                await onUpdateShipping(editing.id, {
                  fulfillmentStatus: fStatus,
                  courierName: courier.trim(),
                  trackingNumber: awb.trim(),
                  trackingUrl: safeHttpUrl(trackUrl),
                });
                setEditing(null);
              } finally {
                setSaving(false);
              }
            }}
            className="w-full max-w-md bg-white rounded-2xl border border-[#E4D9BE] p-5 space-y-3 shadow-2xl"
          >
            <h3 className="font-display text-xl font-semibold text-[#0D3B2E]">
              Shipping — {editing.orderNumber}
            </h3>
            <select
              value={fStatus}
              onChange={(e) => setFStatus(e.target.value as PgFulfillmentStatus)}
              className="w-full h-9 rounded-xl border border-[#D8CEB3] px-2.5 text-xs"
            >
              {['PLACED', 'CONFIRMED', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'].map((s) => (
                <option key={s} value={s}>
                  {s.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
            <input
              value={courier}
              onChange={(e) => setCourier(e.target.value)}
              placeholder="Courier partner (e.g. Delhivery, India Post)"
              className="w-full h-9 rounded-xl border border-[#D8CEB3] px-3 text-xs"
            />
            <input
              value={awb}
              onChange={(e) => setAwb(e.target.value)}
              placeholder="AWB / Tracking number"
              className="w-full h-9 rounded-xl border border-[#D8CEB3] px-3 text-xs"
            />
            <input
              value={trackUrl}
              onChange={(e) => setTrackUrl(e.target.value)}
              placeholder="https:// tracking URL"
              className="w-full h-9 rounded-xl border border-[#D8CEB3] px-3 text-xs"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="h-9 px-3 rounded-xl border border-[#E4D9BE] text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-4 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 4. TRANSACTIONS LEDGER
 * ============================================================================ */

const TransactionsSection: React.FC<{
  orders: PgOrder[];
  verifiedCount: number;
  readOnly?: boolean;
  onRequestDelete: (order: PgOrder) => void;
  onOpenClearVerified: () => void;
}> = ({ orders, verifiedCount, readOnly = false, onRequestDelete, onOpenClearVerified }) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (methodFilter !== 'all' && o.paymentMethod !== methodFilter) return false;
      if (
        q &&
        !`${o.orderNumber} ${o.bookingId || ''} ${o.productName} ${o.customerName} ${o.customerPhone} ${o.customerUtr || ''}`
          .toLowerCase()
          .includes(q)
      )
        return false;
      return true;
    });
  }, [orders, search, statusFilter, methodFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-2xl font-semibold text-[#0D3B2E]">Transactions</h2>
        <div className="flex flex-wrap items-center gap-2">
          {verifiedCount > 0 && !readOnly && (
            <button
              type="button"
              onClick={onOpenClearVerified}
              className="h-8 px-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Verified ({verifiedCount})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              downloadPgCsv('ayurveez-transactions.csv', [
                ['Order Number', 'Booking ID', 'Date', 'Product', 'Customer', 'Phone', 'Method', 'Amount INR', 'Status', 'UTR'],
                ...filtered.map((o) => [
                  o.orderNumber,
                  o.bookingId || '',
                  o.createdAt,
                  o.productName,
                  o.customerName,
                  o.customerPhone,
                  o.paymentMethod,
                  fmtPlainPaise(o.payableAmountPaise),
                  o.status,
                  o.customerUtr || '',
                ]),
              ])
            }
            className="h-8 px-3 rounded-xl border border-[#0D3B2E]/25 bg-white text-[#0D3B2E] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search order, booking ID, name, phone, UTR..."
          className="h-9 rounded-xl border border-[#D8CEB3] bg-white px-3 text-xs"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-xl border border-[#D8CEB3] bg-white px-2.5 text-xs"
        >
          <option value="all">All Statuses</option>
          <option value="VERIFIED">Verified</option>
          <option value="PAYMENT_VERIFICATION_PENDING">Pending Verification</option>
          <option value="PAYMENT_PENDING">Payment Pending</option>
          <option value="REJECTED">Rejected</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
        <select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="h-9 rounded-xl border border-[#D8CEB3] bg-white px-2.5 text-xs"
        >
          <option value="all">All Methods</option>
          <option value="UPI_QR">UPI / QR</option>
          <option value="BANK_TRANSFER">Bank Transfer</option>
          <option value="COD">COD</option>
        </select>
      </div>

      <div className="bg-white border border-[#E4D9BE] rounded-2xl overflow-x-auto">
        <table className="w-full text-left text-xs min-w-[660px]">
          <thead className="bg-[#F2EBD9]/70 border-b border-[#E4D9BE] text-[#4A645B] uppercase text-[10px]">
            <tr>
              <th className="py-2.5 px-3">Order</th>
              <th className="py-2.5 px-3">Customer</th>
              <th className="py-2.5 px-3">Item</th>
              <th className="py-2.5 px-3">Method</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-3 text-right">Amount</th>
              {!readOnly && <th className="py-2.5 px-3 text-right">Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#ECE6D8]">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={readOnly ? 6 : 7} className="p-8 text-center text-[#5A736A]">
                  No transactions found.
                </td>
              </tr>
            ) : (
              filtered.map((o) => (
                <tr key={o.id} className="hover:bg-[#FAF6EE]">
                  <td className="py-2.5 px-3 font-mono font-semibold text-[#0D3B2E]">
                    {o.orderNumber}
                    {o.customerUtr && (
                      <div className="text-[10px] font-normal text-[#5A736A]">UTR: {o.customerUtr}</div>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    {o.customerName}
                    <div className="text-[10px] text-[#5A736A]">{o.customerPhone}</div>
                  </td>
                  <td className="py-2.5 px-3">{o.productName}</td>
                  <td className="py-2.5 px-3">{o.paymentMethod}</td>
                  <td className="py-2.5 px-3">
                    <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${pgStatusBadgeClass(o.status)}`}>
                      {o.status.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold text-[#0D3B2E]">
                    {fmtInrPaise(o.payableAmountPaise)}
                  </td>
                  {!readOnly && (
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => onRequestDelete(o)}
                        title="Delete transaction"
                        aria-label={`Delete ${o.orderNumber}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Delete</span>
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

/* ============================================================================
 * 5. CATALOG MANAGEMENT & DIRECT PAYMENT LINKS
 * ============================================================================ */

const CatalogSection: React.FC<{
  products: PgProduct[];
  settings: PgSettings;
  onCopy: (text: string, label?: string) => void;
  onOpenCheckout: (productId: string) => void;
  onNotify: (text: string, kind?: 'ok' | 'err') => void;
  onSaveProduct: (p: PgProduct) => Promise<void>;
  onDeleteProduct: (id: string) => Promise<void>;
}> = ({ products, settings, onCopy, onOpenCheckout, onNotify, onSaveProduct, onDeleteProduct }) => {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'updated' | 'price_asc' | 'price_desc' | 'name'>('updated');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [showAll, setShowAll] = useState(false);
  const [deleteProdTarget, setDeleteProdTarget] = useState<PgProduct | null>(null);
  const [deletingProd, setDeletingProd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const imgFileRef = useRef<HTMLInputElement | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [imgUrl, setImgUrl] = useState('');
  const [category, setCategory] = useState<PgCategory>('physical');
  const [baseRs, setBaseRs] = useState('');
  const [charges, setCharges] = useState<Array<{ label: string; type: 'fixed' | 'percent'; value: string }>>([]);
  const [stock, setStock] = useState('');
  const [mfgDate, setMfgDate] = useState('');
  const [expDate, setExpDate] = useState('');
  const [duration, setDuration] = useState('12');
  const [allowUpi, setAllowUpi] = useState(true);
  const [allowBank, setAllowBank] = useState(true);
  const [allowEmi, setAllowEmi] = useState(false);
  const [emiParts, setEmiParts] = useState<2 | 3>(3);
  const [allowCod, setAllowCod] = useState(true);

  const handleImageFileChange = async (file: File | null) => {
    if (!file) return;
    setUploadingImg(true);
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setImgUrl(dataUrl);
      onNotify('Image uploaded and optimized.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not process image file.', 'err');
    } finally {
      setUploadingImg(false);
      if (imgFileRef.current) imgFileRef.current.value = '';
    }
  };

  const openNew = () => {
    setEditId(null);
    setName('');
    setDesc('');
    setImgUrl('');
    setCategory('physical');
    setBaseRs('');
    setCharges([]);
    setStock('10');
    setMfgDate('');
    setExpDate('');
    setDuration('12');
    setAllowUpi(settings.allowUpi);
    setAllowBank(settings.allowBankTransfer);
    setAllowEmi(false);
    setEmiParts(3);
    setAllowCod(settings.allowCod);
    setModalOpen(true);
  };

  const openEdit = (p: PgProduct) => {
    setEditId(p.id);
    setName(p.name);
    setDesc(p.description);
    setImgUrl(p.imageUrl || '');
    setCategory(p.category);
    setBaseRs(fmtPlainPaise(p.baseAmountPaise));
    setCharges(p.charges.map((c) => ({ label: c.label, type: c.type, value: String(c.value) })));
    setStock(p.stockQuantity !== undefined ? String(p.stockQuantity) : '');
    setMfgDate(p.manufacturingDate || '');
    setExpDate(p.expiryDate || '');
    setDuration(String(p.durationMonths || 12));
    setAllowUpi(p.allowUpi);
    setAllowBank(p.allowBankTransfer);
    setAllowEmi(p.allowEmi);
    setEmiParts(p.emiInstallments);
    setAllowCod(p.allowCod);
    setModalOpen(true);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = products.filter((p) => {
      if (catFilter !== 'all' && p.category !== catFilter) return false;
      if (q && !`${p.name} ${p.description}`.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') return a.originalAmountPaise - b.originalAmountPaise;
      if (sortBy === 'price_desc') return b.originalAmountPaise - a.originalAmountPaise;
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [products, search, catFilter, sortBy]);

  const visible = showAll ? filtered : filtered.slice(0, 20);
  const directLink = (id: string) =>
    `${window.location.origin}${buildBuiltInCheckoutUrl({
      productId: id,
      returnUrl: window.location.origin,
    })}`;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const basePaise = parseRupeesToPaise(baseRs);
    if (!name.trim() || !basePaise) return;
    const calc = computePgCharges(
      basePaise,
      charges.map((c) => ({ label: c.label, type: c.type, value: Number(c.value) || 0 }))
    );
    const isPhys = category === 'physical';
    const parsedStock = stock.trim() !== '' ? Math.max(0, Math.round(Number(stock) || 0)) : undefined;
    setSaving(true);
    try {
      await onSaveProduct({
        id: editId || pgUid('prod'),
        name: name.trim(),
        description: desc.trim(),
        imageUrl: imgUrl.trim() || undefined,
        category,
        baseAmountPaise: basePaise,
        charges: calc.charges,
        totalChargesPaise: calc.totalChargesPaise,
        originalAmountPaise: calc.finalPaise,
        stockQuantity: isPhys ? parsedStock : undefined,
        manufacturingDate: isPhys ? mfgDate || undefined : undefined,
        expiryDate: isPhys ? expDate || undefined : undefined,
        durationMonths: !isPhys ? Math.max(1, Math.min(60, Number(duration) || 12)) : undefined,
        allowUpi,
        allowBankTransfer: allowBank,
        allowEmi: !isPhys && allowEmi,
        emiInstallments: emiParts,
        allowCod: isPhys && allowCod,
        active: editId ? products.find((p) => p.id === editId)?.active ?? true : true,
        updatedAt: new Date().toISOString(),
      });
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#E4D9BE] rounded-2xl p-3 flex flex-wrap items-center gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search catalog items..."
          className="flex-1 min-w-[160px] h-9 rounded-xl border border-[#D8CEB3] px-3 text-xs"
        />
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          className="h-9 rounded-xl border border-[#D8CEB3] px-2.5 text-xs"
        >
          <option value="all">All Types</option>
          <option value="physical">Physical</option>
          <option value="course">Course</option>
          <option value="subscription">Subscription</option>
          <option value="consultation">Consultation</option>
          <option value="service">Service</option>
        </select>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'updated' | 'price_asc' | 'price_desc' | 'name')}
          className="h-9 rounded-xl border border-[#D8CEB3] px-2.5 text-xs"
        >
          <option value="updated">Newest</option>
          <option value="price_asc">Price Low→High</option>
          <option value="price_desc">Price High→Low</option>
          <option value="name">Name A–Z</option>
        </select>
        <div className="inline-flex rounded-xl border border-[#D8CEB3] p-0.5 bg-[#FAF6EE]">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            aria-label="List view"
            className={`h-7 w-7 rounded-lg flex items-center justify-center cursor-pointer ${
              viewMode === 'list' ? 'bg-white shadow-xs text-[#0D3B2E]' : 'text-[#5A736A]'
            }`}
          >
            <List className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            aria-label="Grid view"
            className={`h-7 w-7 rounded-lg flex items-center justify-center cursor-pointer ${
              viewMode === 'grid' ? 'bg-white shadow-xs text-[#0D3B2E]' : 'text-[#5A736A]'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="h-9 px-3.5 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Item</span>
        </button>
      </div>

      {products.length === 0 ? (
        <div className="bg-white border border-[#E4D9BE] rounded-2xl p-10 text-center space-y-2">
          <p className="text-sm text-[#4A645B]">No catalog items yet. Add your first product or service to generate direct payment links.</p>
          <button
            type="button"
            onClick={openNew}
            className="px-4 py-2 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-xs font-semibold cursor-pointer"
          >
            + Add First Item
          </button>
        </div>
      ) : viewMode === 'list' ? (
        <div className="bg-white border border-[#E4D9BE] rounded-2xl overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[680px]">
            <thead className="bg-[#F2EBD9]/70 border-b border-[#E4D9BE] text-[#4A645B] uppercase text-[10px]">
              <tr>
                <th className="py-2.5 px-3">Item (Click title to open checkout)</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3">Stock</th>
                <th className="py-2.5 px-3 text-right">Price</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECE6D8]">
              {visible.map((p) => {
                const isOut = isPgProductOutOfStock(p);
                return (
                  <tr key={p.id} className={!p.active ? 'opacity-70 bg-[#FAF6EE]' : ''}>
                    <td className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => onOpenCheckout(p.id)}
                        className="font-semibold text-[#0D3B2E] hover:text-[#9E7420] hover:underline text-left cursor-pointer"
                      >
                        {p.name}
                      </button>
                      {isOut && (
                        <span className="ml-2 rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[9px] font-bold uppercase text-rose-700">
                          Out of Stock
                        </span>
                      )}
                      {(p.manufacturingDate || p.expiryDate) && (
                        <div className="text-[10px] text-[#5A736A] mt-0.5 font-mono tabular-nums">
                          {p.manufacturingDate ? `MFG: ${p.manufacturingDate}` : ''}
                          {p.manufacturingDate && p.expiryDate ? ' · ' : ''}
                          {p.expiryDate ? `EXP: ${p.expiryDate}` : ''}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3">{pgCatLabel(p.category)}</td>
                    <td className="py-2.5 px-3">
                      {!p.active ? (
                        <span className="text-rose-700 font-semibold text-[10px]">Hidden</span>
                      ) : p.stockQuantity === undefined ? (
                        'Unlimited'
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              void onSaveProduct({
                                ...p,
                                stockQuantity: Math.max(0, (p.stockQuantity || 0) - 1),
                                updatedAt: new Date().toISOString(),
                              })
                            }
                            className="h-6 w-6 rounded border border-[#E4D9BE] flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="min-w-[28px] text-center font-mono font-bold">{p.stockQuantity}</span>
                          <button
                            type="button"
                            onClick={() =>
                              void onSaveProduct({
                                ...p,
                                stockQuantity: (p.stockQuantity || 0) + 1,
                                updatedAt: new Date().toISOString(),
                              })
                            }
                            className="h-6 w-6 rounded border border-[#E4D9BE] flex items-center justify-center cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-[#0D3B2E]">
                      {fmtInrPaise(p.originalAmountPaise)}
                    </td>
                    <td className="py-2.5 px-3 text-right space-x-1 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onCopy(directLink(p.id), 'Payment link copied')}
                        className="h-7 px-2 rounded-lg border border-[#E4D9BE] text-[11px] font-semibold text-[#0D3B2E] cursor-pointer"
                      >
                        Link
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="h-7 w-7 rounded-lg border border-[#E4D9BE] inline-flex items-center justify-center cursor-pointer"
                        aria-label="Edit"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void onSaveProduct({ ...p, active: !p.active, updatedAt: new Date().toISOString() })
                        }
                        title={p.active ? 'Hide (mark Out of Stock)' : 'Show (mark In Stock)'}
                        className="h-7 w-7 rounded-lg border border-[#E4D9BE] inline-flex items-center justify-center cursor-pointer"
                      >
                        {p.active ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteProdTarget(p)}
                        title="Delete item"
                        className="h-7 w-7 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 inline-flex items-center justify-center cursor-pointer"
                        aria-label={`Delete ${p.name}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-3">
          {visible.map((p) => {
            const img = safeImageUrl(p.imageUrl);
            const isOut = isPgProductOutOfStock(p);
            return (
              <div
                key={p.id}
                className={`bg-white border border-[#E4D9BE] rounded-xl p-2 sm:p-3 flex flex-col justify-between gap-2 ${
                  !p.active ? 'opacity-75' : ''
                }`}
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="relative h-24 sm:h-32 rounded-lg bg-[#FAF6EE] border border-[#ECE6D8] overflow-hidden flex items-center justify-center">
                    {img ? (
                      <img
                        src={img}
                        alt={p.name}
                        className={`h-full w-full object-cover ${isOut ? 'grayscale opacity-60' : ''}`}
                      />
                    ) : (
                      <span className="text-[10px] text-[#5A736A]">{pgCatLabel(p.category)}</span>
                    )}
                    {isOut && (
                      <span className="absolute inset-x-1 bottom-1 rounded bg-rose-600 px-1 py-0.5 text-center text-[8px] sm:text-[9px] font-bold uppercase text-white">
                        Out of Stock
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenCheckout(p.id)}
                    className="text-left text-[11px] sm:text-xs font-semibold text-[#0D3B2E] leading-tight line-clamp-2 hover:text-[#9E7420] hover:underline cursor-pointer"
                  >
                    {p.name}
                  </button>
                  <div className="font-mono text-xs font-bold text-[#0D3B2E]">
                    {fmtInrPaise(p.originalAmountPaise)}
                  </div>
                  {(p.manufacturingDate || p.expiryDate) && (
                    <div className="text-[9px] text-[#5A736A] font-mono tabular-nums leading-tight">
                      {p.manufacturingDate ? `MFG ${p.manufacturingDate}` : ''}
                      {p.manufacturingDate && p.expiryDate ? ' · ' : ''}
                      {p.expiryDate ? `EXP ${p.expiryDate}` : ''}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1 pt-1 border-t border-[#ECE6D8]">
                  <button
                    type="button"
                    onClick={() => onCopy(directLink(p.id), 'Payment link copied')}
                    className="flex-1 h-7 rounded-lg border border-[#E4D9BE] text-[10px] font-semibold text-[#0D3B2E] cursor-pointer"
                  >
                    Link
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    className="h-7 w-7 rounded-lg border border-[#E4D9BE] flex items-center justify-center cursor-pointer"
                    aria-label="Edit"
                  >
                    <Edit3 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onSaveProduct({ ...p, active: !p.active, updatedAt: new Date().toISOString() })
                    }
                    className="hidden sm:flex h-7 w-7 rounded-lg border border-[#E4D9BE] items-center justify-center cursor-pointer"
                    title={p.active ? 'Hide' : 'Show'}
                  >
                    {p.active ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteProdTarget(p)}
                    className="h-7 w-7 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 flex items-center justify-center cursor-pointer"
                    title="Delete item"
                    aria-label={`Delete ${p.name}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {filtered.length > 20 && (
        <div className="text-center">
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="h-9 px-5 rounded-xl border border-[#D8CEB3] bg-white text-xs font-semibold text-[#0D3B2E] cursor-pointer"
          >
            {showAll ? 'Show First 20' : `View All (${filtered.length})`}
          </button>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-[#09261E]/60 backdrop-blur-xs flex items-center justify-center p-3">
          <form
            onSubmit={handleSave}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#E4D9BE] p-5 space-y-3 shadow-2xl"
          >
            <div className="flex justify-between items-center">
              <h3 className="font-display text-xl font-semibold text-[#0D3B2E]">
                {editId ? 'Edit Item' : 'Add Product / Service'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-8 w-8 rounded-lg border border-[#E4D9BE] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Product / Service title"
              className="w-full h-9 rounded-xl border border-[#D8CEB3] px-3 text-xs"
            />
            <textarea
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              rows={2}
              placeholder="Short description"
              className="w-full rounded-xl border border-[#D8CEB3] p-2.5 text-xs"
            />
            {/* Image Upload OR Google Drive Link */}
            <div className="rounded-xl border border-[#E4D9BE] bg-[#FAF6EE] p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-[#0D3B2E]">
                  Product / Service Image
                </label>
                <div className="flex items-center gap-2">
                  <input
                    ref={imgFileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => void handleImageFileChange(e.target.files?.[0] || null)}
                  />
                  <button
                    type="button"
                    disabled={uploadingImg}
                    onClick={() => imgFileRef.current?.click()}
                    className="h-8 px-3 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {uploadingImg ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="w-3.5 h-3.5" />
                    )}
                    <span>{uploadingImg ? 'Uploading...' : 'Upload Image'}</span>
                  </button>
                  {imgUrl && (
                    <button
                      type="button"
                      onClick={() => setImgUrl('')}
                      className="h-8 px-2.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-semibold cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-start gap-3">
                {safeImageUrl(imgUrl) ? (
                  <img
                    src={safeImageUrl(imgUrl)}
                    alt="Product preview"
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-lg object-cover border border-[#D8CEB3] bg-white shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-lg border border-dashed border-[#C49A3B]/50 bg-white flex items-center justify-center text-[10px] text-[#5A736A] shrink-0 text-center p-1">
                    No image
                  </div>
                )}
                <div className="flex-1 min-w-0 space-y-1">
                  <input
                    value={imgUrl.startsWith('data:') ? '' : imgUrl}
                    onChange={(e) => setImgUrl(e.target.value)}
                    placeholder={
                      imgUrl.startsWith('data:')
                        ? 'Image uploaded from device (paste URL here to replace)'
                        : 'Or paste image URL / Google Drive link...'
                    }
                    className="w-full h-9 rounded-xl border border-[#D8CEB3] bg-white px-3 text-xs"
                  />
                  <p className="text-[10px] text-[#5A736A]">
                    Upload directly (auto-optimized) or paste any public Google Drive link (set sharing to &ldquo;Anyone with the link&rdquo;).
                  </p>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as PgCategory)}
                className="h-9 rounded-xl border border-[#D8CEB3] px-2.5 text-xs"
              >
                <option value="physical">Physical Product</option>
                <option value="course">Course</option>
                <option value="subscription">Subscription</option>
                <option value="consultation">Consultation</option>
                <option value="service">Digital Service</option>
              </select>
              <input
                required
                type="number"
                step="0.01"
                min="1"
                value={baseRs}
                onChange={(e) => setBaseRs(e.target.value)}
                placeholder="Base Price / MRP (₹)"
                className="h-9 rounded-xl border border-[#D8CEB3] px-3 text-xs"
              />
            </div>

            <div className="space-y-1.5 rounded-xl border border-[#E4D9BE] p-3 bg-[#FAF6EE]">
              <div className="flex justify-between items-center text-xs font-semibold text-[#0D3B2E]">
                <span>Extra Charges (GST, Shipping, Fee)</span>
                <button
                  type="button"
                  onClick={() => setCharges((c) => [...c, { label: '', type: 'fixed', value: '' }])}
                  className="text-[#9E7420] hover:underline cursor-pointer"
                >
                  + Add Charge
                </button>
              </div>
              {charges.map((c, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_82px_74px_28px] gap-1.5">
                  <input
                    value={c.label}
                    onChange={(e) =>
                      setCharges((r) => r.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                    }
                    placeholder="Label"
                    className="h-8 rounded-lg border border-[#D8CEB3] bg-white px-2 text-xs"
                  />
                  <select
                    value={c.type}
                    onChange={(e) =>
                      setCharges((r) =>
                        r.map((x, i) => (i === idx ? { ...x, type: e.target.value as 'fixed' | 'percent' } : x))
                      )
                    }
                    className="h-8 rounded-lg border border-[#D8CEB3] bg-white px-1 text-xs"
                  >
                    <option value="fixed">₹ Fixed</option>
                    <option value="percent">% Pct</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    value={c.value}
                    onChange={(e) =>
                      setCharges((r) => r.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x)))
                    }
                    placeholder="Val"
                    className="h-8 rounded-lg border border-[#D8CEB3] bg-white px-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setCharges((r) => r.filter((_, i) => i !== idx))}
                    className="h-8 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>

            {category === 'physical' ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#5A736A] mb-1">
                    Stock Quantity
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={stock}
                    onChange={(e) => setStock(e.target.value)}
                    placeholder="e.g. 25"
                    className="w-full h-9 rounded-xl border border-[#D8CEB3] px-2.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#5A736A] mb-1">
                    MFG Date (Manufactured)
                  </label>
                  <input
                    type="date"
                    value={mfgDate}
                    onChange={(e) => setMfgDate(e.target.value)}
                    className="w-full h-9 rounded-xl border border-[#D8CEB3] px-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#5A736A] mb-1">
                    Expiry Date (EXP)
                  </label>
                  <input
                    type="date"
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="w-full h-9 rounded-xl border border-[#D8CEB3] px-2 text-xs"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min="1"
                  max="60"
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  placeholder="Duration (months)"
                  className="h-9 rounded-xl border border-[#D8CEB3] px-3 text-xs"
                />
                <select
                  value={emiParts}
                  onChange={(e) => setEmiParts(Number(e.target.value) === 2 ? 2 : 3)}
                  className="h-9 rounded-xl border border-[#D8CEB3] px-2.5 text-xs"
                >
                  <option value={2}>2 EMI Parts</option>
                  <option value={3}>3 EMI Parts</option>
                </select>
              </div>
            )}

            <div className="flex flex-wrap gap-3 text-xs pt-1 text-[#355248]">
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={allowUpi} onChange={(e) => setAllowUpi(e.target.checked)} className="accent-[#0D3B2E]" />
                UPI / QR
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={allowBank} onChange={(e) => setAllowBank(e.target.checked)} className="accent-[#0D3B2E]" />
                Bank Transfer
              </label>
              {category === 'physical' ? (
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={allowCod} onChange={(e) => setAllowCod(e.target.checked)} className="accent-[#0D3B2E]" />
                  COD
                </label>
              ) : (
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={allowEmi} onChange={(e) => setAllowEmi(e.target.checked)} className="accent-[#0D3B2E]" />
                  EMI
                </label>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#ECE6D8]">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-9 px-3 rounded-xl border border-[#E4D9BE] text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-4 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Item'}
              </button>
            </div>
          </form>
        </div>
      )}

      {deleteProdTarget && (
        <div className="fixed inset-0 z-50 bg-[#09261E]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E4D9BE] p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-xl font-semibold text-[#0D3B2E]">
                    Delete catalog item?
                  </h3>
                  <p className="text-xs text-[#4A645B] mt-1 leading-relaxed">
                    This will permanently remove{' '}
                    <strong className="text-[#0D3B2E]">{deleteProdTarget.name}</strong> (
                    {fmtInrPaise(deleteProdTarget.originalAmountPaise)}) from Catalog &amp; Services.
                    This cannot be undone.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeleteProdTarget(null)}
                className="h-8 w-8 rounded-lg border border-[#E4D9BE] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#ECE6D8]">
              <button
                type="button"
                onClick={() => setDeleteProdTarget(null)}
                className="h-9 px-4 rounded-xl border border-[#E4D9BE] text-xs font-semibold text-[#0D3B2E] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingProd}
                onClick={async () => {
                  setDeletingProd(true);
                  try {
                    await onDeleteProduct(deleteProdTarget.id);
                    setDeleteProdTarget(null);
                  } finally {
                    setDeletingProd(false);
                  }
                }}
                className="h-9 px-4 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingProd ? 'Deleting...' : 'Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 5B. CATALOG OVERVIEW & REPORTS
 * ============================================================================ */

const CatalogReportsSection: React.FC<{
  products: PgProduct[];
  orders: PgOrder[];
  settings: PgSettings;
  onNavigate: (t: PgAdminTab) => void;
}> = ({ products, orders, settings, onNavigate }) => {
  const activeCount = products.filter((p) => !isPgProductOutOfStock(p)).length;
  const outCount = products.filter((p) => isPgProductOutOfStock(p)).length;
  const physicalProducts = products.filter((p) => p.category === 'physical');
  const serviceProducts = products.filter((p) => p.category !== 'physical');
  const physicalOrders = orders.filter((o) => o.productCategory === 'physical');
  const inventoryValuePaise = physicalProducts.reduce(
    (sum, p) => sum + p.originalAmountPaise * Math.max(0, p.stockQuantity ?? 0),
    0
  );
  const categories: PgCategory[] = ['physical', 'course', 'subscription', 'consultation', 'service'];
  const todayIso = new Date().toISOString().slice(0, 10);
  const in60DaysIso = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
  const expiringSoon = physicalProducts.filter(
    (p) => p.expiryDate && p.expiryDate >= todayIso && p.expiryDate <= in60DaysIso
  );
  const expiredItems = physicalProducts.filter((p) => p.expiryDate && p.expiryDate < todayIso);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#0D3B2E]">
            Catalog Overview &amp; Reports
          </h2>
          <p className="text-xs text-[#4A645B]">
            Inventory health, category breakdown, expiry alerts, and physical orders for {settings.businessName}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="h-8 px-3 rounded-xl border border-[#D8CEB3] bg-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadPgCsv('ayurveez-catalog-report.csv', [
                ['ID', 'Name', 'Category', 'Base INR', 'Final INR', 'Stock', 'MFG Date', 'EXP Date', 'Status'],
                ...products.map((p) => [
                  p.id,
                  p.name,
                  p.category,
                  fmtPlainPaise(p.baseAmountPaise),
                  fmtPlainPaise(p.originalAmountPaise),
                  p.stockQuantity ?? 'Unlimited',
                  p.manufacturingDate || '',
                  p.expiryDate || '',
                  isPgProductOutOfStock(p) ? 'Out of Stock' : 'Active',
                ]),
              ])
            }
            className="h-8 px-3 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-xs font-semibold cursor-pointer"
          >
            Export Catalog CSV
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {[
          { label: 'Total Items', value: String(products.length), sub: 'Catalog & services', tone: 'text-[#0D3B2E]' },
          { label: 'Active / In Stock', value: String(activeCount), sub: 'Ready to order', tone: 'text-[#1B6650]' },
          { label: 'Out of Stock', value: String(outCount), sub: 'Hidden or 0 qty', tone: 'text-rose-700' },
          { label: 'Physical Items', value: String(physicalProducts.length), sub: `${physicalOrders.length} orders`, tone: 'text-[#0D3B2E]' },
          { label: 'Digital / Services', value: String(serviceProducts.length), sub: 'Courses & consults', tone: 'text-[#0D3B2E]' },
          { label: 'Stock Value', value: fmtInrPaise(inventoryValuePaise), sub: 'Tracked inventory', tone: 'text-[#9E7420]' },
        ].map((k) => (
          <div key={k.label} className="bg-white border border-[#E4D9BE] rounded-xl p-3.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#5A736A] truncate">
              {k.label}
            </div>
            <div className={`mt-1 font-mono text-lg sm:text-xl font-bold tabular-nums ${k.tone}`}>
              {k.value}
            </div>
            <div className="text-[10px] text-[#5A736A] mt-0.5 truncate">{k.sub}</div>
          </div>
        ))}
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {categories.map((cat) => {
          const list = products.filter((p) => p.category === cat);
          const inStock = list.filter((p) => !isPgProductOutOfStock(p)).length;
          return (
            <div key={cat} className="bg-white border border-[#E4D9BE] rounded-xl p-3.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#5A736A]">
                {pgCatLabel(cat)}
              </div>
              <div className="font-mono text-2xl font-bold text-[#0D3B2E] mt-1 tabular-nums">
                {list.length}
              </div>
              <div className="text-[11px] text-[#4A645B]">{inStock} active</div>
            </div>
          );
        })}
      </div>

      {(expiredItems.length > 0 || expiringSoon.length > 0) && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 space-y-2">
          <div className="text-sm font-semibold text-amber-900">
            Expiry Alerts ({expiredItems.length} expired · {expiringSoon.length} expiring within 60 days)
          </div>
          <div className="space-y-1 text-xs text-amber-900/90">
            {[...expiredItems, ...expiringSoon].map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-2">
                <span className="font-medium truncate">{p.name}</span>
                <span className="font-mono tabular-nums shrink-0">
                  {p.manufacturingDate ? `MFG ${p.manufacturingDate} · ` : ''}EXP {p.expiryDate}
                </span>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('catalog')}
            className="text-xs font-semibold text-[#0D3B2E] hover:underline cursor-pointer"
          >
            Update items in Catalog &amp; Services
          </button>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 6. REPORTS (Payment Reports Only)
 * ============================================================================ */

const ReportsSection: React.FC<{ orders: PgOrder[]; settings: PgSettings }> = ({ orders, settings }) => {
  const verified = orders.filter((o) => o.status === 'VERIFIED');
  const totalVerified = verified.reduce((s, o) => s + o.payableAmountPaise, 0);
  const byMethod = (['UPI_QR', 'BANK_TRANSFER', 'COD'] as PgPayMethod[]).map((m) => ({
    method: m,
    count: verified.filter((o) => o.paymentMethod === m).length,
    total: verified.filter((o) => o.paymentMethod === m).reduce((s, o) => s + o.payableAmountPaise, 0),
  }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-2xl font-semibold text-[#0D3B2E]">
          Reports — {settings.businessName}
        </h2>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="h-8 px-3 rounded-xl border border-[#D8CEB3] bg-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadPgCsv('ayurveez-revenue-report.csv', [
                ['Method', 'Verified Count', 'Verified INR'],
                ...byMethod.map((r) => [r.method, r.count, fmtPlainPaise(r.total)]),
              ])
            }
            className="h-8 px-3 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-xs font-semibold cursor-pointer"
          >
            Export Summary CSV
          </button>
        </div>
      </div>

      <div className="bg-white border border-[#E4D9BE] rounded-2xl p-5 space-y-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-[#5A736A]">
            Total Verified Collections
          </div>
          <div className="text-3xl font-bold font-mono text-[#0D3B2E] mt-1">
            {fmtInrPaise(totalVerified)}
          </div>
        </div>
        <div className="grid sm:grid-cols-3 gap-3 pt-4 border-t border-[#ECE6D8]">
          {byMethod.map((r) => (
            <div key={r.method} className="rounded-xl bg-[#FAF6EE] border border-[#E4D9BE] p-3.5">
              <div className="text-[10px] font-semibold uppercase text-[#5A736A]">{r.method}</div>
              <div className="font-mono font-bold text-lg text-[#0D3B2E] mt-1">
                {fmtInrPaise(r.total)}
              </div>
              <div className="text-[11px] text-[#5A736A]">{r.count} verified</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 7. SETTINGS (Read-only default + Edit / Save / Cancel UX + JSON Backup)
 * ============================================================================ */

const SettingsSection: React.FC<{
  store: PgStoreData;
  onSaveSettings: (s: PgSettings) => Promise<void>;
  onImport: (data: PgStoreData) => Promise<void>;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}> = ({ store, onSaveSettings, onImport, onNotify }) => {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<PgSettings>(store.settings);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraft(store.settings);
  }, [store.settings]);

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#0D3B2E]">Gateway Settings</h2>
          <p className="text-xs text-[#4A645B]">
            Configure UPI, bank transfer details, custom QR code, branding, and payment method toggles.
          </p>
        </div>
        {!editing && (
          <button
            type="button"
            onClick={() => {
              setDraft(store.settings);
              setEditing(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-xs font-semibold cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>Edit</span>
          </button>
        )}
      </div>

      <form
        onSubmit={async (e: FormEvent) => {
          e.preventDefault();
          setSaving(true);
          try {
            await onSaveSettings(draft);
            setEditing(false);
          } finally {
            setSaving(false);
          }
        }}
        className="bg-white border border-[#E4D9BE] rounded-2xl p-5 space-y-4"
      >
        <div className="grid sm:grid-cols-2 gap-3 text-xs">
          {[
            { label: 'Business Name', key: 'businessName' as const, placeholder: 'Ayurveez Connect' },
            { label: 'Tagline', key: 'tagline' as const, placeholder: 'Direct Zero-Fee UPI Checkout' },
            { label: 'UPI ID', key: 'upiId' as const, placeholder: 'name@upi', mono: true },
            { label: 'Payee Name', key: 'payeeName' as const, placeholder: 'Ayurveez Connect' },
            { label: 'Logo URL (optional)', key: 'logoUrl' as const, placeholder: 'https://...' },
            { label: 'Custom QR Image URL (optional)', key: 'customQrUrl' as const, placeholder: 'https://...' },
            { label: 'Bank Account Name', key: 'bankAccountName' as const, placeholder: 'Account holder name' },
            { label: 'Bank Account Number', key: 'bankAccountNumber' as const, placeholder: 'Account number', mono: true },
            { label: 'IFSC Code', key: 'bankIfsc' as const, placeholder: 'SBIN0000000', mono: true },
            { label: 'Bank Name', key: 'bankName' as const, placeholder: 'State Bank of India' },
            { label: 'Branch', key: 'bankBranch' as const, placeholder: 'Branch name' },
            { label: 'Support WhatsApp', key: 'supportWhatsapp' as const, placeholder: '918271890090', mono: true },
            { label: 'Support Email', key: 'supportEmail' as const, placeholder: 'ayurveez@gmail.com' },
          ].map((f) => (
            <div key={f.key}>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#5A736A] mb-1">
                {f.label}
              </label>
              <input
                disabled={!editing}
                value={draft[f.key] || ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    [f.key]: f.key === 'bankIfsc' ? e.target.value.toUpperCase() : e.target.value,
                  })
                }
                placeholder={f.placeholder}
                className={`w-full h-9 rounded-xl border border-[#D8CEB3] px-3 text-xs disabled:bg-[#FAF6EE] disabled:text-[#355248] ${
                  f.mono ? 'font-mono' : ''
                }`}
              />
            </div>
          ))}
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#5A736A] mb-1">
              Reservation Minutes
            </label>
            <input
              type="number"
              min={5}
              max={2880}
              disabled={!editing}
              value={draft.reservationMinutes}
              onChange={(e) => setDraft({ ...draft, reservationMinutes: Number(e.target.value) || 30 })}
              className="w-full h-9 rounded-xl border border-[#D8CEB3] px-3 text-xs font-mono disabled:bg-[#FAF6EE]"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-4 text-xs pt-2 text-[#355248]">
          <label className="inline-flex items-center gap-1.5">
            <input type="checkbox" disabled={!editing} checked={draft.allowUpi} onChange={(e) => setDraft({ ...draft, allowUpi: e.target.checked })} className="accent-[#0D3B2E]" />
            UPI / QR
          </label>
          <label className="inline-flex items-center gap-1.5">
            <input type="checkbox" disabled={!editing} checked={draft.allowBankTransfer} onChange={(e) => setDraft({ ...draft, allowBankTransfer: e.target.checked })} className="accent-[#0D3B2E]" />
            Bank Transfer
          </label>
          <label className="inline-flex items-center gap-1.5">
            <input type="checkbox" disabled={!editing} checked={draft.allowEmi} onChange={(e) => setDraft({ ...draft, allowEmi: e.target.checked })} className="accent-[#0D3B2E]" />
            EMI
          </label>
          <label className="inline-flex items-center gap-1.5">
            <input type="checkbox" disabled={!editing} checked={draft.allowCod} onChange={(e) => setDraft({ ...draft, allowCod: e.target.checked })} className="accent-[#0D3B2E]" />
            COD (Physical)
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#ECE6D8]">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                const blob = new Blob([JSON.stringify(store, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'ayurveez-payment-gateway-backup.json';
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="h-8 px-3 rounded-xl border border-[#D8CEB3] text-xs font-semibold text-[#0D3B2E] cursor-pointer"
            >
              Export JSON
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="h-8 px-3 rounded-xl border border-[#D8CEB3] text-xs font-semibold text-[#0D3B2E] cursor-pointer"
            >
              Import JSON
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                file.text().then((txt) => {
                  try {
                    const parsed = JSON.parse(txt) as PgStoreData;
                    if (parsed?.settings && Array.isArray(parsed.products) && Array.isArray(parsed.orders)) {
                      void onImport(parsed);
                    } else onNotify('Invalid backup file', 'err');
                  } catch {
                    onNotify('Could not parse JSON backup', 'err');
                  }
                });
              }}
            />
          </div>

          {editing && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setDraft(store.settings);
                  setEditing(false);
                }}
                className="h-9 px-3.5 rounded-xl border border-[#E4D9BE] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-5 rounded-xl bg-[#0D3B2E] text-[#FAF6EE] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>Save Settings</span>
              </button>
            </div>
          )}
        </div>
      </form>
    </div>
  );
};
