import { editionKey } from '../../shared/adEdition.js';
import { useCallback, useSyncExternalStore } from 'react';
import { doc, getDoc, increment, setDoc } from 'firebase/firestore';
import { db, resolvedFirebaseConfig } from './firebase';
import { isLocalQa } from './localQa';
import { isCampaignLanding, isCityEvePublicHost } from '../utils/seoUrl';
import { commitView, createViewSession, viewPath } from './viewCounter';

const session = createViewSession(async (id, edition) => {
  // Hosted preview shares live data. Only the public site and local emulator record.
  if (!isLocalQa && !isCityEvePublicHost(window.location.hostname)) return 0;
  const counter = doc(db, viewPath(id, edition));
  if (isCampaignLanding(window.location, id)) {
    // A campaign opening contributes to the campaign report, not the eye.
    return Number((await getDoc(counter)).data()?.delta ?? 0);
  }
  if (!navigator.onLine) {
    // Retain the SDK's offline write queue. Refresh the number once after commit.
    await setDoc(counter, { delta: increment(1) }, { merge: true });
    return Number((await getDoc(counter)).data()?.delta ?? 0);
  }
  const origin = isLocalQa ? 'http://127.0.0.1:8185' : 'https://firestore.googleapis.com';
  return commitView(origin, resolvedFirebaseConfig.projectId, id, resolvedFirebaseConfig.apiKey, edition);
});

export function recordEventView(id: string, edition?: string) {
  session.visit(id, edition).catch(error => console.warn('Unable to update eye counter', error));
}

export function useViewCount(eventId: string, baseline = 0, edition?: string) {
  const id = editionKey(eventId, edition);
  const subscribe = useCallback((notify: () => void) => session.subscribe(id, notify), [id]);
  const total = () => session.total(id, baseline);
  return useSyncExternalStore(subscribe, total, total);
}
