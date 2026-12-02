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
  const mode = explicitMode(event?.contentLangMode);
  return !mode || mode === 'both' || mode === language;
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
