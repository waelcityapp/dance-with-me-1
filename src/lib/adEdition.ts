import { editionKey } from '../../shared/adEdition.js';
import { isCityEvePublicHost } from '../utils/seoUrl';
import { isLocalQa } from './localQa';
import type { DanceEvent } from '../types';

export const previewEditionMode = !isLocalQa && typeof window !== 'undefined' && !isCityEvePublicHost(window.location.hostname);
export const savedKey = (ad: Pick<DanceEvent, 'id' | 'edition'>) => editionKey(ad.id, ad.edition);

export const editionWarning = (lang: string) => lang === 'ar'
  ? 'عند اعتماد تغيير المحتوى ستبدأ المشاهدات والتفاعلات والاهتمامات من الصفر، وسيُزال الإعلان من المفضلة. هل تريد المتابعة؟'
  : 'Approving a content change resets views, reactions and interest and removes this ad from favorites. Continue?';
