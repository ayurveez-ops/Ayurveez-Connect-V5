import React, { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  CreditCard,
  Loader2,
  Lock,
  QrCode,
  ShieldCheck,
  Smartphone,
  Truck,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  bookAppointmentAtomic,
  clearPendingBookingDraft,
  readPendingBookingDraft,
} from '../lib/firestoreService';
import { createPgOrder, getPgProduct, getPgSettings } from '../lib/pgFirestoreService';
import { QrSvg } from '../lib/pgQr';
import {
  buildUpiAppDeepLink,
  cleanPgPhone,
  computePgEmi,
  DEFAULT_PG_SETTINGS,
  fmtInrPaise,
  fmtPlainPaise,
  isPgProductOutOfStock,
  makePgOrderNumber,
  parseRupeesToPaise,
  pgCatLabel,
  pgUid,
  safeImageUrl,
  safeReturnUrl,
  type PgCategory,
  type PgOrder,
  type PgPayMethod,
  type PgProduct,
  type PgSettings,
  type UpiAppId,
} from '../lib/pgTypes';

interface BuiltInCheckoutPageProps {
  onNavigateHome: () => void;
  onNavigateAppointments: () => void;
}

type PayView = 'upi' | 'bank' | 'emi' | 'cod';

interface UpiAppButton {
  id: UpiAppId;
  name: string;
  subtitle: string;
  badgeText: string;
  badgeBg: string;
  badgeTextColor: string;
  borderHover: string;
}

const UPI_APPS: UpiAppButton[] = [
  {
    id: 'gpay',
    name: 'Google Pay',
    subtitle: 'GPay UPI',
    badgeText: 'G',
    badgeBg: 'bg-[#1A73E8]',
    badgeTextColor: 'text-white',
    borderHover: 'hover:border-[#1A73E8]/60 hover:bg-[#1A73E8]/[0.03]',
  },
  {
    id: 'phonepe',
    name: 'PhonePe',
    subtitle: 'Instant UPI',
    badgeText: 'Pe',
    badgeBg: 'bg-[#5F259F]',
    badgeTextColor: 'text-white',
    borderHover: 'hover:border-[#5F259F]/60 hover:bg-[#5F259F]/[0.03]',
  },
  {
    id: 'paytm',
    name: 'Paytm',
    subtitle: 'Paytm UPI',
    badgeText: 'Pt',
    badgeBg: 'bg-[#00BAF2]',
    badgeTextColor: 'text-[#002970]',
    borderHover: 'hover:border-[#00BAF2]/70 hover:bg-[#00BAF2]/[0.05]',
  },
  {
    id: 'bhim',
    name: 'BHIM UPI',
    subtitle: 'NPCI Official',
    badgeText: 'B>',
    badgeBg: 'bg-[#00796B]',
    badgeTextColor: 'text-white',
    borderHover: 'hover:border-[#00796B]/60 hover:bg-[#00796B]/[0.04]',
  },
  {
    id: 'amazon',
    name: 'Amazon Pay',
    subtitle: 'UPI Wallet',
    badgeText: 'az',
    badgeBg: 'bg-[#232F3E]',
    badgeTextColor: 'text-[#FF9900]',
    borderHover: 'hover:border-[#232F3E]/50 hover:bg-[#232F3E]/[0.03]',
  },
  {
    id: 'cred',
    name: 'CRED UPI',
    subtitle: 'Tap to pay',
    badgeText: 'CR',
    badgeBg: 'bg-[#111111]',
    badgeTextColor: 'text-white',
    borderHover: 'hover:border-[#111111]/50 hover:bg-[#111111]/[0.03]',
  },
];

export const BuiltInCheckoutPage: React.FC<BuiltInCheckoutPageProps> = ({
  onNavigateHome,
  onNavigateAppointments,
}) => {
  const { user, profile } = useAuth();

  const searchParams = useMemo(() => {
    if (typeof window === 'undefined') return new URLSearchParams();
    return new URLSearchParams(window.location.search);
  }, []);

  const productIdParam = searchParams.get('product')?.trim() || '';
  const bookingIdParam = searchParams.get('bookingId')?.trim() || '';
  const titleParam = searchParams.get('title')?.trim() || '';
  const amountParam = searchParams.get('amount')?.trim() || '';
  const categoryParam = (searchParams.get('category')?.trim().toLowerCase() || 'consultation') as PgCategory;
  const exactAmount = searchParams.get('exact') === '1';
  const returnUrl = useMemo(() => safeReturnUrl(searchParams.get('returnUrl') || ''), [searchParams]);

  const [settings, setSettings] = useState<PgSettings>(DEFAULT_PG_SETTINGS);
  const [product, setProduct] = useState<PgProduct | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Random 1-99 paise discount generated once per session for catalog/non-exact orders
  const [sessionDiscountPaise] = useState<number>(() => {
    if (exactAmount) return 0;
    return Math.max(1, (Math.floor(Math.random() * 99) % 99) + 1);
  });

  // Customer form state
  const [name, setName] = useState(searchParams.get('name') || '');
  const [phone, setPhone] = useState(searchParams.get('phone') || '');
  const [email, setEmail] = useState(searchParams.get('email') || '');
  const [address, setAddress] = useState(searchParams.get('address') || '');
  const [landmark, setLandmark] = useState(searchParams.get('landmark') || '');
  const [pincode, setPincode] = useState((searchParams.get('pincode') || '').replace(/\D/g, '').slice(0, 6));
  const [city, setCity] = useState(searchParams.get('city') || '');
  const [stateName, setStateName] = useState(searchParams.get('state') || '');
  const [pinLoading, setPinLoading] = useState(false);
  const lastPinRef = useRef('');

  const [step, setStep] = useState<'delivery' | 'pay'>(() =>
    categoryParam === 'physical' ? 'delivery' : 'pay'
  );
  const [payView, setPayView] = useState<PayView>('upi');
  const [showQrDesktopHint, setShowQrDesktopHint] = useState<string | null>(null);
  const [showQrExpanded, setShowQrExpanded] = useState(true);
  const [utr, setUtr] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [codConfirmOpen, setCodConfirmOpen] = useState(false);
  const [upiReturnModal, setUpiReturnModal] = useState<null | 'ask' | 'paid'>(null);
  const [pendingUpiAppName, setPendingUpiAppName] = useState('');
  const [upiModalError, setUpiModalError] = useState('');
  const [completedOrder, setCompletedOrder] = useState<PgOrder | null>(null);
  const [redirectSecs, setRedirectSecs] = useState<number | null>(null);
  const [copiedLabel, setCopiedLabel] = useState('');
  const [orderNumberPreview] = useState<string>(() => bookingIdParam || makePgOrderNumber());
  const upiPendingStorageKey = `avz_pg_pending_upi_${orderNumberPreview}`;
  const upiLeftPageRef = useRef(false);

  const isMobileDevice = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  }, []);

  // Pre-fill signed-in user profile if query params didn't supply them
  useEffect(() => {
    if (!name && profile?.displayName) setName(profile.displayName);
    if (!email && (profile?.email || user?.email)) setEmail(profile?.email || user?.email || '');
    if (!phone && profile?.mobile) setPhone(profile.mobile);
  }, [name, email, phone, profile, user]);

  // Load gateway settings & optional product from Firestore
  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setLoadError('');
      try {
        const [loadedSettings, loadedProduct] = await Promise.all([
          getPgSettings(),
          productIdParam ? getPgProduct(productIdParam) : Promise.resolve(null),
        ]);
        if (!active) return;
        setSettings(loadedSettings);
        if (productIdParam) {
          if (!loadedProduct) {
            setLoadError('This product or service could not be found.');
          } else {
            setProduct(loadedProduct);
            setStep(loadedProduct.category === 'physical' ? 'delivery' : 'pay');
          }
        }
      } catch {
        if (active) setLoadError('Could not load checkout details. Please refresh and try again.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [productIdParam]);

  // Live Indian pincode auto-fill
  useEffect(() => {
    const clean = pincode.replace(/\D/g, '');
    if (clean.length !== 6 || clean === lastPinRef.current) return;
    lastPinRef.current = clean;
    setPinLoading(true);
    fetch(`https://api.postalpincode.in/pincode/${clean}`)
      .then((r) => r.json())
      .then((json: Array<{ Status?: string; PostOffice?: Array<{ District?: string; State?: string }> }>) => {
        const po = json?.[0]?.Status === 'Success' ? json[0].PostOffice?.[0] : null;
        if (po?.District) setCity(po.District);
        if (po?.State) setStateName(po.State);
      })
      .catch(() => {})
      .finally(() => setPinLoading(false));
  }, [pincode]);

  const handleBack = useCallback(() => {
    if (returnUrl) {
      window.location.assign(returnUrl);
    } else if (bookingIdParam && user) {
      onNavigateAppointments();
    } else {
      onNavigateHome();
    }
  }, [returnUrl, bookingIdParam, user, onNavigateAppointments, onNavigateHome]);

  // 30-second COD auto-redirect
  useEffect(() => {
    if (completedOrder?.paymentMethod !== 'COD' || redirectSecs === null) return;
    if (redirectSecs <= 0) {
      handleBack();
      return;
    }
    const timer = window.setTimeout(() => setRedirectSecs((s) => (s === null ? null : s - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [completedOrder?.paymentMethod, redirectSecs, handleBack]);

  // Derive effective item metadata
  const customAmountPaise = !productIdParam ? parseRupeesToPaise(amountParam) : null;
  const effectiveCategory: PgCategory = product
    ? product.category
    : ['physical', 'course', 'subscription', 'consultation', 'service'].includes(categoryParam)
      ? categoryParam
      : 'consultation';
  const isPhysical = effectiveCategory === 'physical';
  const effectiveName = product
    ? product.name
    : titleParam || (bookingIdParam ? `Ayurvedic Consultation (${bookingIdParam})` : 'Ayurveez Connect Order');
  const baseOriginalPaise = product ? product.originalAmountPaise : customAmountPaise || 0;
  const isOut = product ? isPgProductOutOfStock(product) : false;

  const allowUpi = product ? settings.allowUpi && product.allowUpi : settings.allowUpi;
  const allowBank = product ? settings.allowBankTransfer && product.allowBankTransfer : settings.allowBankTransfer;
  const allowEmi = Boolean(product && settings.allowEmi && !isPhysical && product.allowEmi);
  const allowCod = Boolean(product && settings.allowCod && isPhysical && product.allowCod);

  useEffect(() => {
    if (payView === 'upi' && !allowUpi) {
      if (allowBank) setPayView('bank');
      else if (allowEmi) setPayView('emi');
      else if (allowCod) setPayView('cod');
    } else if (payView === 'bank' && !allowBank) {
      if (allowUpi) setPayView('upi');
      else if (allowEmi) setPayView('emi');
      else if (allowCod) setPayView('cod');
    } else if (payView === 'emi' && !allowEmi) {
      setPayView(allowUpi ? 'upi' : allowBank ? 'bank' : 'cod');
    } else if (payView === 'cod' && !allowCod) {
      setPayView(allowUpi ? 'upi' : allowBank ? 'bank' : 'emi');
    }
  }, [allowUpi, allowBank, allowEmi, allowCod, payView]);

  const emiPlan =
    allowEmi && product
      ? computePgEmi(product.originalAmountPaise, product.emiInstallments, product.durationMonths)
      : null;

  const currentBasePaise = payView === 'emi' && emiPlan ? emiPlan.installmentPaise : baseOriginalPaise;
  const activeDiscountPaise = payView === 'cod' || exactAmount ? 0 : sessionDiscountPaise;
  const payablePaise = completedOrder
    ? completedOrder.payableAmountPaise
    : Math.max(100, currentBasePaise - activeDiscountPaise);

  const txRef = completedOrder?.orderNumber || orderNumberPreview;
  const txNote = `${settings.businessName || 'Ayurveez Connect'} - ${txRef}`;
  const amountPlain = fmtPlainPaise(payablePaise);

  const upiUri = useMemo(
    () =>
      buildUpiAppDeepLink('generic', {
        upiId: settings.upiId,
        payeeName: settings.payeeName || settings.businessName,
        amountInrPlain: amountPlain,
        transactionNote: txNote,
        transactionRef: txRef,
      }),
    [settings.upiId, settings.payeeName, settings.businessName, amountPlain, txNote, txRef]
  );

  const getAppLink = (appId: UpiAppId) =>
    buildUpiAppDeepLink(appId, {
      upiId: settings.upiId,
      payeeName: settings.payeeName || settings.businessName,
      amountInrPlain: amountPlain,
      transactionNote: txNote,
      transactionRef: txRef,
    });

  const clearPendingUpiReturn = useCallback(() => {
    upiLeftPageRef.current = false;
    try {
      sessionStorage.removeItem(upiPendingStorageKey);
    } catch {
      // ignore storage errors
    }
  }, [upiPendingStorageKey]);

  const checkPendingUpiReturn = useCallback(
    (allowWithoutHide = false) => {
      if (completedOrder) return;
      try {
        const raw = sessionStorage.getItem(upiPendingStorageKey);
        if (!raw) return;
        const parsed = JSON.parse(raw) as { ts?: number; appName?: string };
        const ts = Number(parsed?.ts || 0);
        const elapsed = Date.now() - ts;
        if (!ts || elapsed > 30 * 60_000) {
          sessionStorage.removeItem(upiPendingStorageKey);
          return;
        }
        if (elapsed >= 800 && (allowWithoutHide || upiLeftPageRef.current)) {
          upiLeftPageRef.current = false;
          setPendingUpiAppName(parsed?.appName || 'your UPI app');
          setUpiModalError('');
          setUpiReturnModal((cur) => cur ?? 'ask');
        }
      } catch {
        // ignore storage errors
      }
    },
    [completedOrder, upiPendingStorageKey]
  );

  // Detect returning from UPI app via tab visibility, window focus, pageshow, or reload
  useEffect(() => {
    if (completedOrder) {
      clearPendingUpiReturn();
      setUpiReturnModal(null);
      return;
    }

    // Handle mobile browser reloading the tab when returning from UPI app
    checkPendingUpiReturn(true);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        upiLeftPageRef.current = true;
      } else if (document.visibilityState === 'visible') {
        checkPendingUpiReturn(false);
      }
    };
    const onBlur = () => {
      upiLeftPageRef.current = true;
    };
    const onFocus = () => {
      checkPendingUpiReturn(false);
    };
    const onPageShow = () => {
      checkPendingUpiReturn(true);
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [completedOrder, checkPendingUpiReturn, clearPendingUpiReturn]);

  useEffect(() => {
    if (!upiReturnModal || submitting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearPendingUpiReturn();
        setUpiModalError('');
        setUpiReturnModal(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [upiReturnModal, submitting, clearPendingUpiReturn]);

  const handleUpiAppClick = (app: { id: UpiAppId; name: string }) => {
    setShowQrDesktopHint(null);
    if (!isMobileDevice) {
      setShowQrExpanded(true);
      setShowQrDesktopHint(
        `On desktop browsers, open ${app.name} on your phone and scan the QR code below to pay ${fmtInrPaise(payablePaise)} with note "${txRef}".`
      );
      return;
    }
    upiLeftPageRef.current = false;
    setPendingUpiAppName(app.name);
    try {
      sessionStorage.setItem(
        upiPendingStorageKey,
        JSON.stringify({ ts: Date.now(), appName: app.name, ref: txRef })
      );
    } catch {
      // ignore storage errors
    }
  };

  const copyText = (value: string, label: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedLabel(label);
    window.setTimeout(() => setCopiedLabel(''), 2200);
  };

  const validateContact = (): boolean => {
    if (name.trim().length < 2) {
      setError('Please enter your full name.');
      return false;
    }
    if (!cleanPgPhone(phone)) {
      setError('Please enter a valid 10-digit mobile / WhatsApp number.');
      return false;
    }
    if (
      isPhysical &&
      (address.trim().length < 8 ||
        pincode.replace(/\D/g, '').length !== 6 ||
        !city.trim() ||
        !stateName.trim())
    ) {
      setError('Please complete your delivery address, 6-digit pincode, city, and state.');
      return false;
    }
    setError('');
    return true;
  };

  const submitOrder = async (method: PgPayMethod): Promise<string | null> => {
    if (!validateContact()) {
      return isPhysical
        ? 'Please complete your name, mobile number, and delivery address.'
        : 'Please enter your full name and a valid 10-digit mobile number.';
    }
    if (isOut) {
      const msg = 'This item is currently out of stock.';
      setError(msg);
      return msg;
    }
    if (currentBasePaise < 100) {
      const msg = 'Invalid payment amount.';
      setError(msg);
      return msg;
    }
    setSubmitting(true);
    setError('');
    try {
      const isEmiOrder = payView === 'emi' && Boolean(emiPlan) && method !== 'COD';
      const dPaise = method === 'COD' || exactAmount ? 0 : activeDiscountPaise;
      const nowIso = new Date().toISOString();
      const order: PgOrder = {
        id: pgUid('ord'),
        orderNumber: orderNumberPreview,
        productId: product?.id,
        bookingId: bookingIdParam || undefined,
        productName: effectiveName,
        productCategory: effectiveCategory,
        paymentMethod: method,
        originalAmountPaise: currentBasePaise,
        discountPaise: dPaise,
        payableAmountPaise: Math.max(100, currentBasePaise - dPaise),
        baseAmountPaise: product ? product.baseAmountPaise : currentBasePaise,
        totalChargesPaise: product ? product.totalChargesPaise : 0,
        chargesSummary: product?.charges?.length
          ? product.charges.map((c) => `${c.label} (${fmtInrPaise(c.amountPaise)})`).join(' + ')
          : undefined,
        customerUid: user?.uid || undefined,
        customerName: name.trim(),
        customerPhone: cleanPgPhone(phone),
        customerEmail: email.trim() || undefined,
        customerUtr: method === 'COD' ? undefined : utr.trim() || undefined,
        status: 'PAYMENT_VERIFICATION_PENDING',
        expiresAtMs: Date.now() + Math.max(5, settings.reservationMinutes) * 60_000,
        isEmi: isEmiOrder,
        emiInstallmentNumber: isEmiOrder ? 1 : undefined,
        emiTotalInstallments: isEmiOrder ? emiPlan?.totalInstallments : undefined,
        emiDurationMonths: isEmiOrder ? emiPlan?.durationMonths : undefined,
        emiAccessMonths: isEmiOrder ? emiPlan?.accessMonths : undefined,
        shippingAddressLine: isPhysical ? address.trim() : undefined,
        shippingLandmark: isPhysical && landmark.trim() ? landmark.trim() : undefined,
        shippingPincode: isPhysical ? pincode.replace(/\D/g, '') : undefined,
        shippingCity: isPhysical ? city.trim() : undefined,
        shippingState: isPhysical ? stateName.trim() : undefined,
        expectedDelivery: isPhysical ? '5–7 business days' : undefined,
        fulfillmentStatus: isPhysical ? 'PLACED' : undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      // Only create the appointment and lock the time slot when the user actually submits payment.
      const pendingBooking = bookingIdParam ? readPendingBookingDraft(bookingIdParam) : null;
      if (pendingBooking) {
        await bookAppointmentAtomic(pendingBooking);
        clearPendingBookingDraft(bookingIdParam);
      }
      await createPgOrder(order);
      clearPendingUpiReturn();
      setUpiReturnModal(null);
      setCompletedOrder(order);
      if (method === 'COD') setRedirectSecs(30);
      return null;
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err || '');
      let msg = raw.trim();
      let detail = '';
      if (msg.startsWith('{') && msg.endsWith('}')) {
        try {
          const parsed = JSON.parse(msg) as { error?: unknown; path?: unknown; operationType?: unknown };
          if (typeof parsed.error === 'string' && parsed.error.trim()) msg = parsed.error.trim();
          const op = typeof parsed.operationType === 'string' ? parsed.operationType : '';
          const p = typeof parsed.path === 'string' ? parsed.path : '';
          if (op || p) detail = ` (${[op, p].filter(Boolean).join(' ')})`;
        } catch {
          // keep raw message
        }
      }
      const lower = msg.toLowerCase();
      let friendly: string;
      if (lower.includes('permission') || lower.includes('missing or insufficient')) {
        friendly = `Could not verify payment submission permissions${detail}. Please sign out, sign back in with Google, and try again (or contact ${settings.supportEmail || 'ayurveez@gmail.com'}).`;
      } else if (lower.includes('offline') || lower.includes('network')) {
        friendly = 'Network connection interrupted while saving your order. Please check your internet and try again.';
      } else {
        friendly = msg ? `Could not save your order: ${msg}` : 'Could not save your order. Please check your connection and try again.';
      }
      setError(friendly);
      return friendly;
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-20 flex flex-col items-center gap-3 text-[#4A645B]">
        <Loader2 className="w-7 h-7 animate-spin text-[#0D3B2E]" />
        <span className="text-sm font-medium">Loading secure checkout...</span>
      </div>
    );
  }

  if (loadError || (!product && baseOriginalPaise < 100)) {
    return (
      <div className="max-w-md mx-auto px-4 py-16">
        <div className="bg-white rounded-xl border border-[#DCE2E8] p-8 text-center space-y-4 shadow-sm">
          <h1 className="font-display text-2xl font-semibold text-[#0F2437]">Checkout Unavailable</h1>
          <p className="text-sm text-[#4F6170]">
            {loadError || 'No valid product or payment amount was provided in this checkout link.'}
          </p>
          <button
            type="button"
            onClick={handleBack}
            className="px-6 py-2.5 rounded-lg bg-[#0D3B2E] text-[#FAF6EE] text-sm font-semibold cursor-pointer hover:bg-[#134E3C]"
          >
            Go Back
          </button>
        </div>
      </div>
    );
  }

  if (isOut && !completedOrder && product) {
    const prodImg = safeImageUrl(product.imageUrl);
    return (
      <div className="max-w-md mx-auto px-4 py-16">
        <div className="bg-white rounded-xl border border-[#DCE2E8] p-8 text-center space-y-4 shadow-sm">
          {prodImg && (
            <img
              src={prodImg}
              alt={product.name}
              className="w-32 h-32 mx-auto rounded-xl object-cover grayscale opacity-60 border border-[#DCE2E8]"
            />
          )}
          <span className="inline-block rounded-md border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-bold uppercase tracking-wider text-rose-700">
            Out of Stock
          </span>
          <h1 className="font-display text-2xl font-semibold text-[#0F2437]">{product.name}</h1>
          <p className="text-sm text-[#4F6170]">
            This item is currently unavailable for ordering. Please check back later.
          </p>
          <button
            type="button"
            onClick={handleBack}
            className="px-6 py-2.5 rounded-lg bg-[#0D3B2E] text-[#FAF6EE] text-sm font-semibold cursor-pointer hover:bg-[#134E3C]"
          >
            Cancel &amp; Go Back
          </button>
        </div>
      </div>
    );
  }

  // Success screen after COD placement
  if (completedOrder?.paymentMethod === 'COD') {
    return (
      <div className="max-w-md mx-auto px-4 py-14">
        <div className="bg-white rounded-xl border border-[#DCE2E8] p-8 text-center space-y-4 shadow-md">
          <div className="mx-auto w-14 h-14 rounded-full bg-[#E3EFEA] text-[#0D3B2E] flex items-center justify-center">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <h1 className="font-display text-3xl font-semibold text-[#0D3B2E]">Order Confirmed!</h1>
          <p className="text-sm text-[#355248]">
            Order ID: <strong className="font-mono text-[#0D3B2E]">{completedOrder.orderNumber}</strong>{' '}
            <button
              type="button"
              onClick={() => copyText(completedOrder.orderNumber, 'Order ID copied')}
              className="text-[#1A73E8] font-semibold underline cursor-pointer ml-1"
            >
              Copy
            </button>
          </p>
          {copiedLabel && <p className="text-xs text-[#1B6650] font-semibold">{copiedLabel}</p>}
          <p className="text-sm text-[#4A645B]">
            Pay <strong className="font-mono text-[#0D3B2E]">{fmtInrPaise(completedOrder.payableAmountPaise)}</strong> in cash on delivery. Expected delivery in <strong>5–7 business days</strong>.
          </p>
          {redirectSecs !== null && (
            <p className="text-xs text-[#5A736A]">
              Returning automatically in <strong className="font-mono">{redirectSecs}s</strong>...
            </p>
          )}
          <div className="pt-2">
            <button
              type="button"
              onClick={handleBack}
              className="px-6 py-2.5 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-sm font-semibold cursor-pointer"
            >
              {returnUrl ? 'Back to Store' : 'Done'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Success screen after UPI / Bank / EMI proof submission
  if (completedOrder) {
    return (
      <div className="max-w-lg mx-auto px-4 py-14">
        <div className="bg-white rounded-xl border border-[#DCE2E8] p-8 text-center space-y-4 shadow-md">
          <div className="mx-auto w-14 h-14 rounded-full bg-[#E3EFEA] text-[#0D3B2E] flex items-center justify-center">
            <Check className="w-8 h-8" />
          </div>
          <h1 className="font-display text-3xl font-semibold text-[#0D3B2E]">
            Payment Under Verification
          </h1>
          <p className="text-sm text-[#355248]">
            We recorded <strong className="font-mono text-[#0D3B2E]">{fmtInrPaise(completedOrder.payableAmountPaise)}</strong> for <strong>{completedOrder.productName}</strong>.
          </p>
          <div className="rounded-lg bg-[#F5F7FA] border border-[#DCE2E8] p-4 text-xs text-left space-y-1.5">
            <div className="flex justify-between gap-2">
              <span className="text-[#5E7080]">Order / Booking ID</span>
              <span className="font-mono font-bold text-[#0F2437]">{completedOrder.orderNumber}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#5E7080]">Payment Mode</span>
              <span className="font-semibold text-[#0F2437]">
                {completedOrder.paymentMethod === 'BANK_TRANSFER' ? 'Bank Transfer' : 'UPI / QR'}
                {completedOrder.isEmi ? ` (EMI 1/${completedOrder.emiTotalInstallments})` : ''}
              </span>
            </div>
            {completedOrder.customerUtr && (
              <div className="flex justify-between gap-2">
                <span className="text-[#5E7080]">UTR / Reference</span>
                <span className="font-mono font-semibold text-[#0F2437]">{completedOrder.customerUtr}</span>
              </div>
            )}
          </div>
          <p className="text-xs text-[#5E7080] leading-relaxed">
            Our finance team matches your transfer against our bank statement and confirms your{' '}
            {bookingIdParam ? 'appointment & WhatsApp receipt' : 'order & dispatch details'}.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => (bookingIdParam && user ? onNavigateAppointments() : handleBack())}
              className="px-6 py-2.5 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-[#FAF6EE] text-sm font-semibold cursor-pointer"
            >
              {bookingIdParam ? 'View My Appointments' : returnUrl ? 'Return to Previous Page' : 'Back to Home'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const productImg = safeImageUrl(product?.imageUrl);
  const customQr = safeImageUrl(settings.customQrUrl);
  const logoImg = safeImageUrl(settings.logoUrl);

  const allMethodTabs: Array<{
    id: PayView;
    label: string;
    sublabel: string;
    icon: React.ReactNode;
    enabled: boolean;
  }> = [
    {
      id: 'upi',
      label: 'UPI',
      sublabel: 'GPay, PhonePe, Paytm, BHIM',
      icon: <Smartphone className="w-4 h-4" />,
      enabled: allowUpi,
    },
    {
      id: 'bank',
      label: 'Netbanking / NEFT',
      sublabel: 'Direct IMPS / RTGS / Bank',
      icon: <Building2 className="w-4 h-4" />,
      enabled: allowBank,
    },
    {
      id: 'emi',
      label: 'EMI Plan',
      sublabel: emiPlan ? `${emiPlan.totalInstallments}× ${fmtInrPaise(emiPlan.installmentPaise)}` : 'Installments',
      icon: <CreditCard className="w-4 h-4" />,
      enabled: Boolean(allowEmi && emiPlan),
    },
    {
      id: 'cod',
      label: 'Cash on Delivery',
      sublabel: 'Pay cash at doorstep',
      icon: <Truck className="w-4 h-4" />,
      enabled: allowCod,
    },
  ];
  const methodTabs = allMethodTabs.filter((t) => t.enabled);

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#F2F5F9]">
      <div className="max-w-5xl mx-auto px-3 sm:px-6 py-5 sm:py-8 space-y-4">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#1B3146] hover:text-[#0D3B2E] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Cancel &amp; Go Back</span>
          </button>
          <div className="flex items-center gap-2">
            {copiedLabel && (
              <span className="text-xs font-semibold text-[#0D3B2E] bg-[#E3EFEA] px-2.5 py-1 rounded-md border border-[#1B6650]/25">
                {copiedLabel}
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#475C6E]">
              <Lock className="w-3.5 h-3.5 text-[#1B6650]" />
              <span>100% Secure Direct Checkout</span>
            </span>
          </div>
        </div>

        {/* Desktop: Payment Checkout LEFT, Order Summary RIGHT */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT: Razorpay-style Payment Gateway Card */}
          <section className="lg:col-span-7 bg-white rounded-xl border border-[#D4DCE6] shadow-[0_6px_28px_rgba(12,35,64,0.08)] overflow-hidden">
            {/* Merchant Header Bar */}
            <div className="bg-[#0B2D3E] text-white px-4 sm:px-6 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {logoImg ? (
                  <img
                    src={logoImg}
                    alt={settings.businessName}
                    className="w-11 h-11 rounded-lg object-cover border border-white/20 bg-white shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-lg bg-[#1B6650] border border-white/20 flex items-center justify-center font-display text-xl font-bold text-white shrink-0">
                    {settings.businessName.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h1 className="text-sm sm:text-base font-bold tracking-tight truncate">
                      {settings.businessName}
                    </h1>
                    <ShieldCheck className="w-4 h-4 text-[#4ADE80] shrink-0" aria-label="Verified Merchant" />
                  </div>
                  <p className="text-[11px] text-[#B7CBD6] truncate">
                    Verified Merchant · Order <span className="font-mono text-white/90">{txRef}</span>
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[10px] uppercase tracking-wider text-[#9BB4C2]">Amount Payable</div>
                <div className="font-mono text-lg sm:text-2xl font-bold tabular-nums leading-tight">
                  {fmtInrPaise(payablePaise)}
                </div>
              </div>
            </div>

            {/* Body */}
            <div className="p-4 sm:p-5 space-y-4">
              {error && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 font-medium">
                  {error}
                </div>
              )}

              {step === 'delivery' ? (
                <form
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    if (validateContact()) setStep('pay');
                  }}
                  className="space-y-3.5"
                >
                  <div className="border-b border-[#E5EBF2] pb-2.5">
                    <h2 className="text-sm font-bold text-[#0F2437]">Step 1 of 2 — Delivery Address</h2>
                    <p className="text-xs text-[#5E7080] mt-0.5">
                      Please enter your complete delivery address to continue to checkout. Expected delivery in 5–7 business days.
                    </p>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#33485C] mb-1">Full Name *</label>
                      <input
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Your full name"
                        className="w-full h-10 rounded-lg border border-[#CFD8E3] px-3 text-sm text-[#0F2437] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/30 focus:border-[#1A73E8]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#33485C] mb-1">Mobile / WhatsApp *</label>
                      <input
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="10-digit number"
                        className="w-full h-10 rounded-lg border border-[#CFD8E3] px-3 text-sm text-[#0F2437] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/30 focus:border-[#1A73E8]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#33485C] mb-1">Email (optional)</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full h-10 rounded-lg border border-[#CFD8E3] px-3 text-sm text-[#0F2437] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/30 focus:border-[#1A73E8]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#33485C] mb-1">Street Address *</label>
                    <textarea
                      required
                      rows={2}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="House/Flat No., Building, Street, Locality"
                      className="w-full rounded-lg border border-[#CFD8E3] p-3 text-sm text-[#0F2437] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/30 focus:border-[#1A73E8]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#33485C] mb-1">Landmark (optional)</label>
                      <input
                        value={landmark}
                        onChange={(e) => setLandmark(e.target.value)}
                        placeholder="Near temple / school"
                        className="w-full h-10 rounded-lg border border-[#CFD8E3] px-3 text-sm text-[#0F2437] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/30 focus:border-[#1A73E8]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#33485C] mb-1">
                        6-Digit Pincode * {pinLoading && <span className="text-[#1A73E8]">(fetching...)</span>}
                      </label>
                      <input
                        required
                        maxLength={6}
                        value={pincode}
                        onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))}
                        placeholder="823001"
                        className="w-full h-10 rounded-lg border border-[#CFD8E3] px-3 text-sm font-mono text-[#0F2437] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/30 focus:border-[#1A73E8]"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#33485C] mb-1">City / District *</label>
                      <input
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="City"
                        className="w-full h-10 rounded-lg border border-[#CFD8E3] px-3 text-sm text-[#0F2437] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/30 focus:border-[#1A73E8]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#33485C] mb-1">State *</label>
                      <input
                        required
                        value={stateName}
                        onChange={(e) => setStateName(e.target.value)}
                        placeholder="State"
                        className="w-full h-10 rounded-lg border border-[#CFD8E3] px-3 text-sm text-[#0F2437] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/30 focus:border-[#1A73E8]"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="w-full h-11 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-white text-sm font-semibold cursor-pointer transition-colors"
                  >
                    Save Address &amp; Continue to Checkout
                  </button>
                </form>
              ) : (
                <div className="space-y-4">
                  {/* Compact Customer Contact Row */}
                  {isPhysical ? (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold text-[#0D3B2E]">
                        Step 2 of 2 — Payment Options
                      </div>
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-[#DCE4EE] bg-[#F6F8FB] px-3.5 py-2.5 text-xs text-[#33485C]">
                        <div className="truncate">
                          <strong className="text-[#0F2437]">{name}</strong> · {phone} ·{' '}
                          {address ? `${address}, ` : ''}
                          {city}, {stateName} - {pincode}
                        </div>
                        <button
                          type="button"
                          onClick={() => setStep('delivery')}
                          className="text-[#1A73E8] font-semibold hover:underline shrink-0 cursor-pointer"
                        >
                          Change
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid sm:grid-cols-2 gap-3 bg-[#F6F8FB] p-3 rounded-lg border border-[#E2E8F0]">
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-[#526577] mb-1">
                          Full Name *
                        </label>
                        <input
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Your full name"
                          className="w-full h-9 rounded-md border border-[#CFD8E3] bg-white px-2.5 text-sm text-[#0F2437] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/25 focus:border-[#1A73E8]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-[#526577] mb-1">
                          Mobile / WhatsApp *
                        </label>
                        <input
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="10-digit number"
                          className="w-full h-9 rounded-md border border-[#CFD8E3] bg-white px-2.5 text-sm text-[#0F2437] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/25 focus:border-[#1A73E8]"
                        />
                      </div>
                    </div>
                  )}

                  {/* Razorpay-style split: Options menu LEFT, Method Panel RIGHT on sm+ */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 border border-[#DCE4EE] rounded-lg overflow-hidden">
                    <div className="sm:col-span-4 bg-[#F5F8FC] border-b sm:border-b-0 sm:border-r border-[#DCE4EE] divide-y divide-[#E4EBF3]">
                      <div className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-[#627588]">
                        Payment Options
                      </div>
                      {methodTabs.map((t) => {
                        const active = payView === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setPayView(t.id);
                              setShowQrDesktopHint(null);
                            }}
                            className={`w-full px-3 py-3 text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                              active
                                ? 'bg-white text-[#0B2D3E] border-l-[3px] border-l-[#0D3B2E]'
                                : 'text-[#44596C] hover:bg-white/70 border-l-[3px] border-l-transparent'
                            }`}
                          >
                            <span className={active ? 'text-[#0D3B2E]' : 'text-[#6A7F91]'}>{t.icon}</span>
                            <div className="min-w-0 flex-1">
                              <div className={`text-xs font-bold truncate ${active ? 'text-[#0B2D3E]' : ''}`}>
                                {t.label}
                              </div>
                              <div className="text-[10px] text-[#6B7D8F] truncate">{t.sublabel}</div>
                            </div>
                            <ChevronRight
                              className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#0D3B2E]' : 'text-[#9BAAB8]'}`}
                            />
                          </button>
                        );
                      })}
                    </div>

                    {/* Active Method Panel */}
                    <div className="sm:col-span-8 p-4 bg-white space-y-4">
                      {payView === 'cod' ? (
                        <div className="space-y-3 py-2">
                          <h3 className="text-sm font-bold text-[#0F2437]">Cash on Delivery</h3>
                          <p className="text-xs text-[#4F6170] leading-relaxed">
                            Pay <strong className="font-mono text-[#0F2437]">{fmtInrPaise(baseOriginalPaise)}</strong> in cash when your order is delivered (5–7 business days).
                          </p>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => {
                              if (validateContact()) setCodConfirmOpen(true);
                            }}
                            className="w-full h-11 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-white text-sm font-bold cursor-pointer disabled:opacity-50"
                          >
                            Confirm &amp; Place COD Order
                          </button>
                        </div>
                      ) : payView === 'bank' ? (
                        <div className="space-y-3.5">
                          <div className="text-xs font-bold text-[#0F2437]">Transfer via IMPS / NEFT / RTGS</div>
                          <div className="rounded-lg border border-[#DCE4EE] bg-[#F7FAFC] p-3.5 text-xs space-y-2">
                            <div className="flex justify-between gap-2">
                              <span className="text-[#5E7080]">Account Holder</span>
                              <span className="font-semibold text-[#0F2437]">{settings.bankAccountName || '—'}</span>
                            </div>
                            <div className="flex justify-between gap-2 items-center">
                              <span className="text-[#5E7080]">Account No.</span>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-bold text-[#0F2437]">
                                  {settings.bankAccountNumber || 'Configure in Settings'}
                                </span>
                                {settings.bankAccountNumber && (
                                  <button
                                    type="button"
                                    onClick={() => copyText(settings.bankAccountNumber, 'Account number copied')}
                                    className="p-1 text-[#1A73E8] hover:text-[#0B2D3E] cursor-pointer"
                                    aria-label="Copy account number"
                                  >
                                    <Copy className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="flex justify-between gap-2 items-center">
                              <span className="text-[#5E7080]">IFSC Code</span>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-bold text-[#0F2437]">{settings.bankIfsc || '—'}</span>
                                {settings.bankIfsc && (
                                  <button
                                    type="button"
                                    onClick={() => copyText(settings.bankIfsc, 'IFSC copied')}
                                    className="p-1 text-[#1A73E8] hover:text-[#0B2D3E] cursor-pointer"
                                    aria-label="Copy IFSC code"
                                  >
                                    <Copy className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-[#5E7080]">Bank</span>
                              <span className="text-[#0F2437] font-medium">
                                {settings.bankName || '—'} {settings.bankBranch}
                              </span>
                            </div>
                            <div className="flex justify-between gap-2 pt-1.5 border-t border-[#DCE4EE]">
                              <span className="text-[#5E7080]">Exact Amount</span>
                              <span className="font-mono font-bold text-[#0D3B2E] tabular-nums">
                                {fmtInrPaise(payablePaise)}
                              </span>
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-[#33485C] mb-1">
                              12-Digit UTR / Reference Number{' '}
                              <span className="font-normal text-[#6B7D8F]">(Optional — for faster verification)</span>
                            </label>
                            <input
                              value={utr}
                              onChange={(e) => setUtr(e.target.value)}
                              placeholder="Optional — enter bank transfer UTR / Ref No."
                              className="w-full h-10 rounded-lg border border-[#CFD8E3] px-3 text-sm font-mono text-[#0F2437] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/30 focus:border-[#1A73E8]"
                            />
                          </div>

                          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 leading-relaxed">
                            <strong>Important:</strong> After completing your bank transfer, please click{' '}
                            <strong>&ldquo;I Have Transferred&rdquo;</strong> below to confirm your order. UTR is optional.
                          </div>

                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void submitOrder('BANK_TRANSFER')}
                            className="w-full h-11 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-white text-sm font-bold cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
                          >
                            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                            <span>I Have Transferred {fmtInrPaise(payablePaise)}</span>
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-4">
                          {payView === 'emi' && emiPlan && (
                            <div className="rounded-lg border border-[#1B6650]/25 bg-[#E3EFEA] p-2.5 text-[11px] text-[#0D3B2E]">
                              EMI Plan: <strong>{fmtInrPaise(emiPlan.installmentPaise)}</strong> × {emiPlan.totalInstallments} installments ({emiPlan.accessMonths} mo access each; total {fmtInrPaise(emiPlan.totalScheduledPaise)} ≤ MRP).
                            </div>
                          )}

                          {/* Branded UPI App Direct Launchers */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold uppercase tracking-wider text-[#4F6170]">
                                Pay Using UPI App
                              </span>
                              <span className="text-[10px] font-semibold text-[#1B6650]">
                                Auto-fills ₹{amountPlain} &amp; ref
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              {UPI_APPS.map((app) => (
                                <a
                                  key={app.id}
                                  href={getAppLink(app.id)}
                                  onClick={() => handleUpiAppClick(app)}
                                  className={`flex items-center gap-2.5 px-2.5 py-2.5 rounded-lg border border-[#DCE4EE] bg-white transition-all ${app.borderHover}`}
                                >
                                  <span
                                    className={`w-8 h-8 rounded-lg ${app.badgeBg} ${app.badgeTextColor} text-[11px] font-extrabold flex items-center justify-center shrink-0`}
                                  >
                                    {app.badgeText}
                                  </span>
                                  <div className="min-w-0 leading-tight">
                                    <div className="text-xs font-bold text-[#0F2437] truncate">{app.name}</div>
                                    <div className="text-[10px] text-[#6B7D8F] truncate">{app.subtitle}</div>
                                  </div>
                                </a>
                              ))}
                            </div>

                            <a
                              href={upiUri}
                              onClick={() => handleUpiAppClick({ id: 'generic', name: 'your UPI app' })}
                              className="w-full h-9 rounded-lg border border-[#0D3B2E]/30 bg-[#F7FAF9] hover:bg-[#EAF2EF] text-[#0D3B2E] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                            >
                              <Smartphone className="w-3.5 h-3.5" />
                              <span>Open Any Other UPI App ({fmtInrPaise(payablePaise)})</span>
                            </a>

                            {showQrDesktopHint && (
                              <div className="rounded-lg border border-[#1A73E8]/30 bg-[#EFF6FF] px-3 py-2 text-[11px] text-[#1E3A8A] leading-relaxed">
                                {showQrDesktopHint}
                              </div>
                            )}
                          </div>

                          {/* QR Code Section */}
                          <div className="rounded-lg border border-[#DCE4EE] bg-[#F8FAFC] p-3.5 space-y-2.5">
                            <button
                              type="button"
                              onClick={() => setShowQrExpanded((v) => !v)}
                              className="w-full flex items-center justify-between text-xs font-bold text-[#0F2437] cursor-pointer"
                            >
                              <span className="inline-flex items-center gap-1.5">
                                <QrCode className="w-4 h-4 text-[#0D3B2E]" />
                                <span>Scan &amp; Pay with Any UPI QR</span>
                              </span>
                              <span className="text-[10px] font-semibold text-[#1A73E8]">
                                {showQrExpanded ? 'Hide QR' : 'Show QR'}
                              </span>
                            </button>

                            {showQrExpanded && (
                              <div className="flex flex-col items-center gap-2.5 pt-1">
                                <div className="p-2 rounded-lg bg-white border border-[#DCE4EE]">
                                  {customQr ? (
                                    <img
                                      src={customQr}
                                      alt="UPI Payment QR"
                                      className="h-44 w-44 object-contain"
                                    />
                                  ) : (
                                    <QrSvg value={upiUri} size={172} />
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] text-[#33485C] bg-white px-3 py-1.5 rounded-md border border-[#DCE4EE]">
                                  <span>UPI ID:</span>
                                  <strong className="font-mono text-[#0F2437]">{settings.upiId}</strong>
                                  <button
                                    type="button"
                                    onClick={() => copyText(settings.upiId, 'UPI ID copied')}
                                    className="text-[#1A73E8] hover:text-[#0B2D3E] font-semibold cursor-pointer inline-flex items-center gap-0.5 ml-0.5"
                                  >
                                    <Copy className="w-3 h-3" />
                                    <span>Copy</span>
                                  </button>
                                </div>
                                <p className="text-[11px] text-[#355248] text-center font-medium">
                                  After scanning and paying, click <strong>&ldquo;I Have Paid&rdquo;</strong> below to confirm.
                                </p>
                              </div>
                            )}
                          </div>

                          {/* UTR + Submit */}
                          <div className="space-y-2.5 pt-2 border-t border-[#E6ECF2]">
                            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 leading-relaxed">
                              <strong>Important:</strong> If you have completed the payment, please tap{' '}
                              <strong>&ldquo;I Have Paid&rdquo;</strong> below so we can verify and confirm your booking. UTR is optional.
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-[#33485C] mb-1">
                                12-Digit UTR / Transaction Ref{' '}
                                <span className="font-normal text-[#6B7D8F]">(Optional — for faster verification)</span>
                              </label>
                              <input
                                value={utr}
                                onChange={(e) => setUtr(e.target.value)}
                                placeholder="Optional — e.g. 436128901234"
                                className="w-full h-10 rounded-lg border border-[#CFD8E3] px-3 text-sm font-mono text-[#0F2437] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/30 focus:border-[#1A73E8]"
                              />
                            </div>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => void submitOrder('UPI_QR')}
                              className="w-full h-11 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-white text-sm font-bold cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2 shadow-sm"
                            >
                              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                              <span>I Have Paid {fmtInrPaise(payablePaise)}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Footer Trust Strip */}
            <div className="bg-[#F5F8FC] border-t border-[#DCE4EE] px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#55697C]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#1B6650] shrink-0" />
                <span>Direct zero-fee bank payment · Verified manually</span>
              </span>
              <span className="font-mono text-[10px] font-semibold text-[#3D5266] uppercase tracking-wider">
                UPI · GPay · PhonePe · Paytm · BHIM · NEFT
              </span>
            </div>
          </section>

          {/* RIGHT: Order Summary */}
          <aside className="lg:col-span-5 bg-white rounded-xl border border-[#D4DCE6] p-5 space-y-4 shadow-sm">
            <div className="flex items-center justify-between border-b border-[#E5EBF2] pb-3">
              <h2 className="text-sm font-bold uppercase tracking-wider text-[#0F2437]">Order Summary</h2>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#E3EFEA] text-[#0D3B2E]">
                {pgCatLabel(effectiveCategory)}
              </span>
            </div>

            <div className="flex items-start gap-3">
              {productImg && (
                <img
                  src={productImg}
                  alt={effectiveName}
                  className="w-16 h-16 rounded-lg object-cover border border-[#DCE4EE] shrink-0"
                />
              )}
              <div className="min-w-0 space-y-1">
                <div className="text-sm font-bold text-[#0F2437] leading-snug">{effectiveName}</div>
                {product?.description && (
                  <p className="text-xs text-[#5E7080] line-clamp-2">{product.description}</p>
                )}
                {(product?.manufacturingDate || product?.expiryDate) && (
                  <p className="text-[10px] font-medium text-[#5E7080]">
                    {product.manufacturingDate ? `MFG: ${product.manufacturingDate}` : ''}
                    {product.manufacturingDate && product.expiryDate ? ' · ' : ''}
                    {product.expiryDate ? `EXP: ${product.expiryDate}` : ''}
                  </p>
                )}
                <div className="text-[11px] font-mono text-[#627588]">Ref: {txRef}</div>
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-[#E5EBF2] text-sm">
              {product ? (
                <>
                  <div className="flex justify-between text-[#33485C]">
                    <span>Base Price</span>
                    <span className="font-mono tabular-nums">{fmtInrPaise(product.baseAmountPaise)}</span>
                  </div>
                  {product.charges.map((c, idx) => (
                    <div key={`${c.label}_${idx}`} className="flex justify-between text-xs text-[#5E7080]">
                      <span>
                        {c.label} {c.type === 'percent' ? `(${c.value}%)` : ''}
                      </span>
                      <span className="font-mono tabular-nums">+{fmtInrPaise(c.amountPaise)}</span>
                    </div>
                  ))}
                </>
              ) : (
                <div className="flex justify-between text-[#33485C]">
                  <span>Amount</span>
                  <span className="font-mono tabular-nums">{fmtInrPaise(currentBasePaise)}</span>
                </div>
              )}

              {activeDiscountPaise > 0 && (
                <div className="flex justify-between text-xs font-semibold text-[#1B6650]">
                  <span>Instant Match Discount</span>
                  <span className="font-mono tabular-nums">−{fmtInrPaise(activeDiscountPaise)}</span>
                </div>
              )}

              <div className="flex justify-between items-baseline pt-3 border-t border-[#CFD8E3] text-[#0F2437]">
                <span className="font-bold">Total Payable</span>
                <span className="font-mono text-2xl font-bold tabular-nums">{fmtInrPaise(payablePaise)}</span>
              </div>
            </div>

            {!exactAmount && activeDiscountPaise > 0 && (
              <p className="text-[11px] text-[#355248] bg-[#E3EFEA]/70 border border-[#1B6650]/15 rounded-lg p-3 leading-relaxed">
                We subtracted <strong>{activeDiscountPaise} paise</strong> as an instant discount so your exact transfer amount uniquely matches your order.
              </p>
            )}
            {exactAmount && (
              <p className="text-[11px] text-[#355248] bg-[#E3EFEA]/70 border border-[#1B6650]/15 rounded-lg p-3 leading-relaxed">
                Please pay the <strong>exact paise amount</strong> shown above so our team can match and confirm your booking immediately.
              </p>
            )}

            <div className="pt-2 border-t border-[#E5EBF2] space-y-1.5 text-[11px] text-[#5E7080]">
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#1B6650] shrink-0" />
                <span>Message &amp; order ref included in UPI app link</span>
              </div>
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#1B6650] shrink-0" />
                <span>No hidden platform charges or convenience fees</span>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* Post-UPI App Return Prompt Modal */}
      {upiReturnModal && (
        <div
          className="fixed inset-0 z-50 bg-[#0B2D3E]/65 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="upi-return-modal-title"
        >
          <div className="w-full max-w-md bg-white rounded-xl border border-[#DCE4EE] p-6 space-y-4 shadow-2xl">
            {upiReturnModal === 'ask' ? (
              <>
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-full bg-[#E3EFEA] text-[#0D3B2E] flex items-center justify-center shrink-0">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h3 id="upi-return-modal-title" className="text-lg font-bold text-[#0F2437]">
                      Did you complete the payment?
                    </h3>
                    <p className="text-xs sm:text-sm text-[#33485C] leading-relaxed">
                      You returned from <strong>{pendingUpiAppName || 'your UPI app'}</strong>. Please let us know if you finished paying{' '}
                      <strong className="font-mono text-[#0D3B2E]">{fmtInrPaise(payablePaise)}</strong> for{' '}
                      <span className="font-mono text-[#0F2437]">{txRef}</span>.
                    </p>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setUpiModalError('');
                      setUpiReturnModal('paid');
                    }}
                    className="flex-1 h-11 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-white text-sm font-bold cursor-pointer inline-flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Yes, I have paid</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearPendingUpiReturn();
                      setUpiModalError('');
                      setUpiReturnModal(null);
                    }}
                    className="flex-1 h-11 rounded-lg border border-[#CFD8E3] bg-white hover:bg-[#F5F8FC] text-[#0F2437] text-sm font-semibold cursor-pointer"
                  >
                    No, not paid
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1">
                  <h3 id="upi-return-modal-title" className="text-lg font-bold text-[#0F2437]">
                    Confirm Your Payment
                  </h3>
                  <p className="text-xs sm:text-sm text-[#33485C] leading-relaxed">
                    Enter your transaction number / UTR (optional) for faster verification, or submit now to wait for verification.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="upi-return-utr"
                    className="block text-[11px] font-semibold text-[#33485C]"
                  >
                    Transaction Number / UTR <span className="font-normal text-[#6B7D8F]">(Optional)</span>
                  </label>
                  <input
                    id="upi-return-utr"
                    value={utr}
                    onChange={(e) => setUtr(e.target.value)}
                    placeholder="e.g. 436128901234"
                    className="w-full h-11 rounded-lg border border-[#CFD8E3] px-3 text-sm font-mono text-[#0F2437] focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/30 focus:border-[#1A73E8]"
                  />
                </div>

                {upiModalError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 font-medium">
                    {upiModalError}
                  </div>
                )}

                <div className="flex flex-col gap-2 pt-1">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={async () => {
                      if (!validateContact()) {
                        setUpiModalError(
                          isPhysical
                            ? 'Please complete your name, mobile number, and delivery address on the checkout page first.'
                            : 'Please enter your full name and a valid 10-digit mobile number on the checkout page first.'
                        );
                        return;
                      }
                      setUpiModalError('');
                      const errMsg = await submitOrder('UPI_QR');
                      if (errMsg) {
                        setUpiModalError(errMsg);
                      }
                    }}
                    className="w-full h-11 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-white text-sm font-bold cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Yes, I Have Paid — Submit for Verification</span>
                  </button>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setUpiModalError('');
                        setUpiReturnModal('ask');
                      }}
                      className="flex-1 h-9 rounded-lg border border-[#CFD8E3] text-xs font-semibold text-[#33485C] hover:bg-[#F5F8FC] cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        clearPendingUpiReturn();
                        setUpiModalError('');
                        setUpiReturnModal(null);
                      }}
                      className="flex-1 h-9 rounded-lg border border-[#CFD8E3] text-xs font-semibold text-[#0F2437] hover:bg-[#F5F8FC] cursor-pointer"
                    >
                      Return to Checkout
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* COD Confirmation Modal */}
      {codConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-[#0B2D3E]/60 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-xl border border-[#DCE4EE] p-6 space-y-4 shadow-2xl">
            <h3 className="text-lg font-bold text-[#0F2437]">Confirm COD Order</h3>
            <p className="text-sm text-[#33485C] leading-relaxed">
              Place a Cash on Delivery order for <strong>{effectiveName}</strong> (
              <span className="font-mono font-semibold">{fmtInrPaise(baseOriginalPaise)}</span>) delivering to{' '}
              {city}, {stateName} - {pincode}?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCodConfirmOpen(false)}
                className="px-4 py-2 rounded-lg border border-[#CFD8E3] text-xs font-semibold text-[#0F2437] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setCodConfirmOpen(false);
                  void submitOrder('COD');
                }}
                className="px-5 py-2 rounded-lg bg-[#0D3B2E] hover:bg-[#134E3C] text-white text-xs font-semibold cursor-pointer"
              >
                Confirm &amp; Place Order
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
