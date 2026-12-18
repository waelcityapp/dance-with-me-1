// Test fixture for writes from old clients. Never imported by the application.
import { editionKey } from '../shared/adEdition.js';
// This numeric delta is separate from the historical events.viewsCount baseline
// and from daily advertiser aggregates. Ad deletion already recursively removes
// ad_reports/{id}, including this document.
export const viewPath = (id: string, edition?: string) => edition
  ? `ad_reports/${id}/view_editions/${edition}` : `ad_reports/${id}/public/views`;

export async function commitView(origin: string, project: string, id: string, key: string, edition?: string) {
  const documents = `projects/${project}/databases/(default)/documents`;
  // Commit returns the post-increment value, so normal views need no read/listener.
  const response = await fetch(`${origin}/v1/${documents}:commit?key=${encodeURIComponent(key)}`, {
    method: 'POST', credentials: 'omit', keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({writes: [{
      update: { name: `${documents}/${viewPath(id, edition)}`, fields: {} },
      updateMask: { fieldPaths: [] },
      updateTransforms: [{ fieldPath: 'delta', increment: { integerValue: '1' } }],
    }]}),
  });
  if (!response.ok) throw new Error('VIEW_COMMIT_' + response.status);
  const result = await response.json();
  const count = Number(result.writeResults?.[0]?.transformResults?.[0]?.integerValue);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('INVALID_VIEW_RESULT');
  return count;
}

export function createViewSession(record: (id: string, edition?: string) => Promise<number>) {
  const seen = new Set<string>();
  const deltas = new Map<string, number>();
  const listeners = new Map<string, Set<() => void>>();
  return {
    async visit(eventId: string, edition?: string) {
      const id = editionKey(eventId, edition);
      if (!id || id.includes('/') || seen.has(id)) return;
      // Reserve synchronously across card, weekly banner and quick details.
      // Never replay an ambiguous commit after a lost response.
      seen.add(id);
      const delta = await record(eventId, edition);
      if (delta > 0) {
        deltas.set(id, delta);
        listeners.get(id)?.forEach(notify => notify());
      }
    },
    total(id: string, baseline: number) {
      return (Number(baseline) || 0) + (deltas.get(id) ?? 0);
    },
    subscribe(id: string, notify: () => void) {
      const group = listeners.get(id) ?? new Set<() => void>();
      group.add(notify);
      listeners.set(id, group);
      return () => {
        group.delete(notify);
        if (!group.size) listeners.delete(id);
      };
    },
  };
}
