import { adSubmissionId } from './eventExpiry.js';

/** @typedef {'ar' | 'en' | 'both'} AdContentLanguage */
/**
 * @typedef {{
 *   contentLangMode?: unknown, titleAr?: unknown, titleEn?: unknown,
 *   descriptionAr?: unknown, descriptionEn?: unknown, createdSource?: string,
 *   id?: string, adSubmissionId?: string, archiveSubmissionId?: string, creatorId?: string
 * }} AdLanguageFields
 * @typedef {AdLanguageFields & { advertiserId?: string, eventData?: AdLanguageFields }} SubmissionLanguageFields
 * @typedef {{ mode: AdContentLanguage, source: 'event' | 'submission' | 'content' }
 *   | { mode: null, source: 'unresolved' }} AdLanguageResolution
 */

// Exact values written by the legacy creation, checkout and approval paths.
const legacyTemplates = {
  ar: [
    { title: 'إعلان جديد', description: 'تفاصيل الإعلان والفعالية', source: 'approved_submission' },
    { title: 'فعالية جديدة', description: 'وصف الفعالية' },
    {
      title: 'سهرة سالسا وباتشاتا ملكية جديدة',
      description: 'انضموا إلينا في سهرة لاتينية فاخرة بمشاركة نخبة المدربين والمحترفين في الوطن العربي.',
      source: 'admin',
    },
    { title: 'إعلان تجريبي جديد', source: 'guest_submission' },
  ],
  en: [
    { title: 'new published ad', description: 'ad & event details', source: 'approved_submission' },
    { title: 'new event', description: 'event description' },
    {
      title: 'royal salsa & bachata night',
      description: 'join us for an exclusive latin night with top instructors and professionals from across the region.',
      source: 'admin',
    },
    { title: 'new event announcement', source: 'guest_submission' },
  ],
};

/** @param {unknown} value @returns {AdContentLanguage | null} */
function explicitMode(value) {
  return value === 'ar' || value === 'en' || value === 'both' ? value : null;
}

export function eventSupportsLanguage(event, language) {
  return Boolean(event && adLocales(event).includes(language));
}

/** @param {unknown} value */
function comparableText(value) {
  return typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase() : '';
}

/** @param {AdLanguageFields | undefined} record @param {'ar' | 'en'} language */
function languageEvidence(record, language, source = record?.createdSource) {
  const title = comparableText(language === 'ar' ? record?.titleAr : record?.titleEn);
  const description = comparableText(language === 'ar' ? record?.descriptionAr : record?.descriptionEn);
  const templates = legacyTemplates[language];
  const templateDescription = templates.some(template => template.description === description);
  const templateTitle = templates.some(template => template.title === title && (
    template.description === description
    || (!description && template.source && template.source === source)
  ));

  return { title: templateTitle ? '' : title, description: templateDescription ? '' : description };
}

/**
 * @param {AdLanguageFields | undefined} record
 * @param {AdLanguageFields} [fallback]
 * @returns {AdLanguageResolution}
 */
function inferLanguage(record, fallback) {
  const evidenceFor = (/** @type {'ar' | 'en'} */ language) => {
    const primary = languageEvidence(record, language, record?.createdSource ?? fallback?.createdSource);
    const secondary = languageEvidence(fallback, language);
    return { title: primary.title || secondary.title, description: primary.description || secondary.description };
  };

  const ar = evidenceFor('ar');
  const en = evidenceFor('en');
  // Identical values in both fields can be a copied title or a shared brand name.
  const hasArabic = (ar.title && ar.title !== en.title) || (ar.description && ar.description !== en.description);
  const hasEnglish = (en.title && en.title !== ar.title) || (en.description && en.description !== ar.description);
  if (hasArabic && hasEnglish) return { mode: 'both', source: 'content' };
  if (hasArabic) return { mode: 'ar', source: 'content' };
  if (hasEnglish) return { mode: 'en', source: 'content' };
  return { mode: null, source: 'unresolved' };
}

/** @param {AdLanguageFields} event @param {SubmissionLanguageFields} submission */
function isOriginalSubmission(event, submission) {
  if (!event.id || !submission.id) return false;
  if (event.creatorId && submission.advertiserId && event.creatorId !== submission.advertiserId) return false;
  const link = adSubmissionId(event);
  if (link) return link === submission.id;
  if (submission.eventData?.id) return event.id === submission.eventData.id;
  return event.id === submission.id;
}

/** @param {SubmissionLanguageFields} submission */
function submissionMode(submission) {
  return explicitMode(submission.contentLangMode) ?? explicitMode(submission.eventData?.contentLangMode);
}

/** @param {SubmissionLanguageFields} submission @returns {AdLanguageResolution} */
export function resolveSubmissionLanguage(submission) {
  const mode = submissionMode(submission);
  return mode ? { mode, source: 'submission' } : inferLanguage(submission.eventData, submission);
}

/**
 * Resolves a published record using a caller-supplied candidate for its original submission.
 * @param {AdLanguageFields} event
 * @param {SubmissionLanguageFields} [originalSubmission]
 * @returns {AdLanguageResolution}
 */
export function resolveEventLanguage(event, originalSubmission) {
  const mode = explicitMode(event.contentLangMode);
  if (mode) return { mode, source: 'event' };

  if (originalSubmission && isOriginalSubmission(event, originalSubmission)) {
    const originalMode = submissionMode(originalSubmission);
    if (originalMode) return { mode: originalMode, source: 'submission' };
  }

  return inferLanguage(event);
}

export const adContentLanguages = /** @type {const} */ (['ar', 'en', 'both']);
export const adTitleLimit = 180;
export const adDescriptionLimit = 1500;
export const adTextFields = /** @type {const} */ (['titleAr', 'titleEn', 'descriptionAr', 'descriptionEn']);

/** Returns the locales eligible for display. Unresolved historic ads retain their visibility. */
export function adLocales(event, originalSubmission) {
  const { mode } = resolveEventLanguage(event, originalSubmission);
  return mode === 'ar' || mode === 'en' ? [mode] : ['ar', 'en'];
}

export function adLanguageForDisplay(event, preferred) {
  const locales = adLocales(event);
  return locales.includes(preferred) ? preferred : locales[0];
}

export function adContentChanged(before, after) {
  return ['contentLangMode', ...adTextFields].some(key => before?.[key] !== after?.[key]);
}

/** Normalizes edited content without borrowing from another locale or an older revision. */
export function normalizeAdContent(mode, content) {
  const contentLangMode = explicitMode(mode);
  if (!contentLangMode) throw new Error('INVALID_AD_LANGUAGE');
  const result = { contentLangMode, titleAr: '', titleEn: '', descriptionAr: '', descriptionEn: '' };
  for (const key of adTextFields) {
    const locale = key.endsWith('Ar') ? 'ar' : 'en';
    if (contentLangMode !== 'both' && contentLangMode !== locale) continue;
    const raw = content?.[key];
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value || value.length > (key.startsWith('title') ? adTitleLimit : adDescriptionLimit)) {
      throw new Error('INVALID_AD_LANGUAGE_CONTENT');
    }
    result[key] = value;
  }
  return result;
}

/** Absent legacy nested keys may come from the original request. Empty keys stay empty. */
export function submissionAdContent(submission, mode = resolveSubmissionLanguage(submission).mode) {
  const content = Object.fromEntries(adTextFields.map(key => [
    key, submission.eventData?.[key] ?? submission[key],
  ]));
  return normalizeAdContent(mode, content);
}
