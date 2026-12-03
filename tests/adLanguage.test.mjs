import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveEventLanguage, resolveSubmissionLanguage } from '../shared/adLanguage.js';

test('an explicit published language wins even when content or the original request disagrees', () => {
  const event = { id: 'event-1', archiveSubmissionId: 'request-1', titleAr: 'ورشة سالسا' };
  const submission = { id: 'request-1', contentLangMode: 'ar' };

  for (const mode of ['ar', 'en', 'both']) {
    assert.deepEqual(resolveEventLanguage({ ...event, contentLangMode: mode }, submission), { mode, source: 'event' });
  }
});

test('a legacy event uses the original request by archive link, event ID or shared document ID', () => {
  const event = { id: 'event-1', titleAr: 'ورشة سالسا', creatorId: 'advertiser-1' };
  const submission = { id: 'request-1', advertiserId: 'advertiser-1', contentLangMode: 'en' };
  const expected = { mode: 'en', source: 'submission' };

  assert.deepEqual(resolveEventLanguage({ ...event, archiveSubmissionId: 'request-1' }, submission), expected);
  assert.deepEqual(resolveEventLanguage(event, { ...submission, eventData: { id: 'event-1' } }), expected);
  assert.deepEqual(resolveEventLanguage(event, { ...submission, id: 'event-1' }), expected);
});

test('an unrelated request cannot override the legacy language through a title, reference or owner match', () => {
  const event = { id: 'event-1', titleAr: 'ورشة سالسا', eventRef: 1005, creatorId: 'advertiser-1' };
  const submission = { id: 'request-2', titleAr: event.titleAr, eventRef: 1005, advertiserId: 'advertiser-1', contentLangMode: 'en' };
  const expected = { mode: 'ar', source: 'content' };

  assert.deepEqual(resolveEventLanguage(event, submission), expected);
  assert.deepEqual(resolveEventLanguage({ ...event, archiveSubmissionId: 'request-1' }, {
    ...submission, eventData: { id: 'event-1' },
  }), expected);
  assert.deepEqual(resolveEventLanguage(event, {
    ...submission, advertiserId: 'advertiser-2', eventData: { id: 'event-1' },
  }), expected);
});

test('the request uses its valid saved language or an explicit mode in its event data', () => {
  const eventData = { titleAr: 'ورشة سالسا', contentLangMode: 'en' };

  assert.deepEqual(resolveSubmissionLanguage({ contentLangMode: 'ar', eventData }), { mode: 'ar', source: 'submission' });
  assert.deepEqual(resolveSubmissionLanguage({ contentLangMode: 'fr', eventData }), { mode: 'en', source: 'submission' });
  assert.deepEqual(resolveSubmissionLanguage({ contentLangMode: true, titleEn: 'Salsa Workshop' }), { mode: 'en', source: 'content' });
});

test('approval defaults and legacy checkout examples do not count as real content', () => {
  const arabic = {
    titleAr: 'ورشة سالسا', descriptionAr: 'تدريب للمبتدئين',
    titleEn: '  NEW Published Ad ', descriptionEn: 'Ad & Event   details',
  };
  const english = {
    titleAr: 'سهرة سالسا وباتشاتا ملكية جديدة',
    descriptionAr: 'انضموا إلينا في سهرة لاتينية فاخرة بمشاركة نخبة المدربين والمحترفين في الوطن العربي.',
    titleEn: 'Salsa Workshop', descriptionEn: 'A workshop for beginners.',
  };

  assert.deepEqual(resolveEventLanguage(arabic), { mode: 'ar', source: 'content' });
  assert.deepEqual(resolveEventLanguage(english), { mode: 'en', source: 'content' });
  assert.deepEqual(resolveEventLanguage({ titleAr: 'فعالية جديدة', descriptionAr: 'وصف الفعالية' }), {
    mode: null, source: 'unresolved',
  });
});

test('guest placeholders are ignored in both request representations without discarding an original title', () => {
  const submission = {
    createdSource: 'guest_submission',
    titleAr: 'ورشة سالسا',
    titleEn: 'New Event Announcement',
    eventData: { titleAr: 'إعلان تجريبي جديد', titleEn: 'New Event Announcement' },
  };

  assert.deepEqual(resolveSubmissionLanguage(submission), { mode: 'ar', source: 'content' });
  assert.equal(submission.eventData.titleAr, 'إعلان تجريبي جديد');
});

test('similar or identically named real ads retain their independent language evidence', () => {
  assert.deepEqual(resolveEventLanguage({ titleEn: 'New Event', descriptionEn: 'A community class for beginners.' }), {
    mode: 'en', source: 'content',
  });
  assert.deepEqual(resolveEventLanguage({ titleEn: 'New Published Ad for Cairo', descriptionEn: 'Ad & Event details' }), {
    mode: 'en', source: 'content',
  });
  assert.deepEqual(resolveEventLanguage({
    titleAr: 'Studio 7', titleEn: 'Studio 7', descriptionAr: 'دروس للمبتدئين', descriptionEn: 'Classes for beginners',
  }), { mode: 'both', source: 'content' });
});

test('empty, malformed or duplicated evidence does not default to bilingual', () => {
  const expected = { mode: null, source: 'unresolved' };

  assert.deepEqual(resolveEventLanguage({}), expected);
  assert.deepEqual(resolveSubmissionLanguage({ titleAr: ' ', titleEn: 1000, eventData: { descriptionAr: null } }), expected);
  assert.deepEqual(resolveEventLanguage({ titleAr: 'Studio 7', titleEn: ' studio  7 ' }), expected);
  assert.deepEqual(resolveEventLanguage({ titleAr: 'Studio 7', titleEn: 'Studio 7', descriptionEn: 'A beginner class.' }), {
    mode: 'en', source: 'content',
  });
});

test('required titles and descriptions are independent of plan, and excluded text is cleared', async () => {
  const { normalizeAdContent, eventSupportsLanguage, submissionAdContent } = await import('../shared/adLanguage.js');
  const text = { titleAr: ' عنوان ', descriptionAr: ' وصف ', titleEn: ' Old English ', descriptionEn: ' Old details ' };
  assert.deepEqual(normalizeAdContent('ar', text), { contentLangMode: 'ar', titleAr: 'عنوان', descriptionAr: 'وصف', titleEn: '', descriptionEn: '' });
  assert.throws(() => normalizeAdContent('en', { ...text, descriptionEn: '\u00a0' }), /INVALID_AD_LANGUAGE_CONTENT/);
  assert.throws(() => normalizeAdContent('both', { ...text, titleAr: 'x'.repeat(181) }), /INVALID_AD_LANGUAGE_CONTENT/);
  assert.throws(() => normalizeAdContent('fr', text), /INVALID_AD_LANGUAGE/);
  assert.throws(() => submissionAdContent({ ...text, contentLangMode: 'ar', eventData: { descriptionAr: '' } }), /INVALID_AD_LANGUAGE_CONTENT/);
  assert.equal(eventSupportsLanguage({ titleAr: 'QA Studio', titleEn: 'QA Studio' }, 'ar'), true);
  assert.equal(eventSupportsLanguage({ titleAr: 'QA Studio', titleEn: 'QA Studio' }, 'en'), true);
  assert.equal(eventSupportsLanguage(normalizeAdContent('ar', text), 'en'), false);
});
