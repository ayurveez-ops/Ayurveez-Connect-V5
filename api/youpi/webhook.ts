import { handleYoupiWebhook } from '../../server/lib/handlers.js';
import { sendJson, type ApiRequest, type ApiResponse } from '../../server/lib/http.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    await handleYoupiWebhook(req, res);
  } catch (err) {
    console.error('[api/youpi/webhook] Unhandled error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : 'Webhook processing failed.',
      });
    }
  }
}
