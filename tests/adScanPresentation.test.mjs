import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeAdScan } from '../shared/adScanPresentation.js';

test('full scan presents six ads once and excludes twelve empty records', () => {
  const submissions = [3878, 1015, 1022, 3879, 3880, 3881].map((reference, index) => ({
    collection: 'ad_submissions', id: 's' + reference, reference, title: 'Ad ' + reference,
    recordedEventId: 'e' + reference, issues: index < 3 ? ['PUBLICATION_NOT_VERIFIED', 'PUBLICATION_RECORD_EXISTS'] : [],
  }));
  const events = [3878, 3879, 3880, 3881].map(reference => ({
    collection: 'events', id: 'e' + reference, reference,
    issues: reference === 3878 ? ['INSPECTION_FAILED'] : [],
    ...(reference === 3878 ? { inspectionError: 'AD_PUBLICATION_OR_LINK_UNVERIFIED' } : {}),
  }));
  const placeholders = Array.from({ length: 12 }, (_, index) => ({
    collection: 'events', id: 'placeholder' + index, placeholder: true, issues: [],
  }));
  const report = { complete: false, items: [...events, ...placeholders, ...submissions] };
  const result = summarizeAdScan(report);
  assert.equal(result.adCount, 6);
  assert.equal(result.healthyCount, 3);
  assert.equal(result.problemCount, 3);
  assert.equal(result.placeholderCount, 12);
  assert.equal(result.scanned, 22);
  assert.equal(result.complete, false);
  assert.equal(result.groups.find(group => group.reference === 3878).records.length, 2);
  assert.equal(report.items.length, 22);
});

test('conflicting IDs and equal reference numbers are not merged by reference alone', () => {
  const items = [
    { collection: 'ad_submissions', id: 'a', reference: 1, recordedEventId: 'ev', issues: [] },
    { collection: 'ad_submissions', id: 'b', reference: 1, recordedEventId: 'ev', issues: [] },
    { collection: 'events', id: 'ev', reference: 1, issues: ['PUBLICATION_NOT_VERIFIED'] },
    { collection: 'events', id: 'unlinked', reference: 1, issues: [] },
    { collection: 'ad_change_requests', id: 'change', targetId: 'missing', issues: ['CHANGE_TARGET_MISSING'] },
  ];
  const result = summarizeAdScan({ complete: true, items });
  assert.equal(result.adCount, 4);
  assert.equal(result.problemCount, 1);
  assert.equal(result.additionalIssueCount, 1);
  assert.equal(result.groups.length, 5);
});
