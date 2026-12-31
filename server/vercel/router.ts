import {
  handleAdminSendPaymentEmail,
  handleAiSuggest,
  handleGatewaySync,
  handlePaymentQuote,
  handleSendPrescriptionEmail,
  handleSendWelcomeEmail,
  handleVerifyPaymentQuote,
  handleYoupiCreatePayment,
  handleYoupiGetPayment,
  handleYoupiListEvents,
  handleYoupiStatus,
  handleYoupiWebhook,
} from '../lib/handlers.ts';
import {
  handleAiProvidersStatus,
  handleGeminiAnalyzeImage,
  handleGeminiDiagnosticInterview,
  handleGeminiMedical,
  handleGeminiShlokaSearch,
  handleGeminiSuggestDiagnosis,
} from '../lib/geminiRoutes.ts';
import { sendJson, type ApiRequest, type ApiResponse } from '../lib/http.ts';

function resolveApiPath(req: ApiRequest): string {
  const fromQuery = req.query?.__path;
  if (typeof fromQuery === 'string' && fromQuery.trim()) {
    return `/api/${fromQuery.replace(/^\/+/, '').replace(/\/+$/, '')}`;
  }
  if (Array.isArray(fromQuery) && fromQuery.length > 0) {
    return `/api/${fromQuery.join('/').replace(/^\/+/, '').replace(/\/+$/, '')}`;
  }
  const raw = req.originalUrl || req.url || '';
  try {
    const parsedUrl = new URL(raw, 'http://localhost');
    const urlPathParam = parsedUrl.searchParams.get('__path');
    if (urlPathParam && urlPathParam.trim()) {
      return `/api/${urlPathParam.replace(/^\/+/, '').replace(/\/+$/, '')}`;
    }
    const urlAll = parsedUrl.searchParams.getAll('__path');
    if (urlAll.length > 0) {
      return `/api/${urlAll.join('/').replace(/^\/+/, '').replace(/\/+$/, '')}`;
    }
    const pathname = parsedUrl.pathname || '';
    return pathname.replace(/\/+$/, '') || '/api';
  } catch {
    const pathname = raw.split('?')[0] || '';
    return pathname.replace(/\/+$/, '') || '/api';
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if ((req.method || '').toUpperCase() === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const pathname = resolveApiPath(req);

  try {
    if (pathname === '/api/youpi/status') {
      await handleYoupiStatus(req, res);
      return;
    }
    if (pathname === '/api/youpi/events') {
      await handleYoupiListEvents(req, res);
      return;
    }
    if (pathname === '/api/youpi/create-payment') {
      await handleYoupiCreatePayment(req, res);
      return;
    }
    if (pathname === '/api/youpi/webhook') {
      await handleYoupiWebhook(req, res);
      return;
    }

    const paymentMatch = pathname.match(/^\/api\/youpi\/payment\/([^/]+)$/);
    if (paymentMatch && paymentMatch[1]) {
      let bookingId = paymentMatch[1];
      try {
        bookingId = decodeURIComponent(bookingId);
      } catch {
        // keep raw value
      }
      req.params = { ...(req.params || {}), bookingId };
      await handleYoupiGetPayment(req, res);
      return;
    }

    if (pathname === '/api/gateway/sync') {
      await handleGatewaySync(req, res);
      return;
    }
    if (pathname === '/api/payment-quote') {
      await handlePaymentQuote(req, res);
      return;
    }
    if (pathname === '/api/verify-payment-quote') {
      await handleVerifyPaymentQuote(req, res);
      return;
    }
    if (pathname === '/api/admin/send-payment-email') {
      await handleAdminSendPaymentEmail(req, res);
      return;
    }
    if (pathname === '/api/send-welcome-email') {
      await handleSendWelcomeEmail(req, res);
      return;
    }
    if (pathname === '/api/send-prescription-email') {
      await handleSendPrescriptionEmail(req, res);
      return;
    }
    if (pathname === '/api/ai-suggest') {
      await handleAiSuggest(req, res);
      return;
    }
    if (pathname === '/api/ai/status') {
      await handleAiProvidersStatus(req, res);
      return;
    }
    if (pathname === '/api/gemini/medical') {
      await handleGeminiMedical(req, res);
      return;
    }
    if (pathname === '/api/gemini/shloka-search') {
      await handleGeminiShlokaSearch(req, res);
      return;
    }
    if (pathname === '/api/gemini/diagnostic-interview') {
      await handleGeminiDiagnosticInterview(req, res);
      return;
    }
    if (pathname === '/api/gemini/analyze-image') {
      await handleGeminiAnalyzeImage(req, res);
      return;
    }
    if (pathname === '/api/gemini/suggest-diagnosis') {
      await handleGeminiSuggestDiagnosis(req, res);
      return;
    }

    sendJson(res, 404, { error: `API route not found: ${pathname}` });
  } catch (err) {
    console.error(`[api/router] Unhandled error on ${pathname}:`, err);
    const message = err instanceof Error ? err.message : 'Internal server error.';
    if (!res.headersSent) {
      sendJson(res, 500, { error: message });
    }
  }
}
