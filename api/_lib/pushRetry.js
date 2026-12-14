import { setTimeout as sleep } from 'node:timers/promises';

// Retry only this endpoint, never the broadcast, database work or admin alert creation.
export async function deliverPush(send, wait = sleep) {
  for (let retries = 0; ; retries++) {
    try {
      return await send();
    } catch (error) {
      const transient = [429, 500, 502, 503, 504].includes(error?.statusCode)
        || ['EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH'].includes(error?.code);
      if (!transient || retries >= 2) throw error;
      const header = error.headers?.['retry-after'];
      const minimum = header == null ? 0 : /^\d+$/.test(header)
        ? Number(header) * 1000 : Date.parse(header) - Date.now();
      // Don't keep a serverless request waiting through long rate limits.
      if (!Number.isFinite(minimum) || minimum > 2000) throw error;
      await wait(Math.max(minimum, 250 * 2 ** retries + Math.random() * 100));
    }
  }
}
