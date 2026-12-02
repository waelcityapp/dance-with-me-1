// Pure presentation: group only explicit record links, never assume ownership from a reference number.
export function summarizeAdScan(report) {
  const items = Array.isArray(report?.items) ? report.items : [];
  const groups = [];
  const submissionGroups = new Map();
  const eventGroups = new Map();
  const issuesOf = item => Array.isArray(item.issues) ? item.issues.filter(code => typeof code === 'string') : [];
  const add = (group, item) => {
    group.records.push(item);
    if (!group.title && item.title) group.title = item.title;
    if (group.reference == null && item.reference != null) group.reference = item.reference;
    if (item.inspectionError) group.inspectionFailed = true;
    for (const issue of issuesOf(item)) group.issues.add(issue);
    if (item.inspectionError) group.issues.add(item.inspectionError);
  };
  const create = item => {
    const group = { key: item.collection + ':' + item.id, title: item.title || '', reference: item.reference ?? null,
      records: [], issues: new Set(), inspectionFailed: false };
    groups.push(group);
    add(group, item);
    return group;
  };
  for (const item of items.filter(row => row.collection === 'ad_submissions')) {
    submissionGroups.set(item.id, create(item));
  }
  for (const item of items.filter(row => row.collection === 'events')) {
    if (item.placeholder && !issuesOf(item).length && !item.inspectionError) continue;
    const candidates = new Set();
    for (const id of [item.verifiedSubmissionId, item.claimedSubmissionId]) {
      if (submissionGroups.has(id)) candidates.add(submissionGroups.get(id));
    }
    for (const group of submissionGroups.values()) {
      const submission = group.records[0];
      if (submission.verifiedEventId === item.id || submission.recordedEventId === item.id) candidates.add(group);
    }
    // The match is for display only; competing links remain separate.
    const group = candidates.size === 1 ? [...candidates][0] : null;
    if (group) add(group, item);
    eventGroups.set(item.id, group || create(item));
  }
  for (const item of items.filter(row => row.collection === 'ad_change_requests')) {
    const byTarget = submissionGroups.get(item.targetId);
    const byEvent = eventGroups.get(item.eventId);
    const group = byTarget && byEvent && byTarget !== byEvent ? null : byTarget || byEvent;
    if (group) add(group, item);
    else create(item);
  }
  const ads = groups.filter(group => group.records.some(row => row.collection === 'ad_submissions' || (row.collection === 'events' && !row.placeholder)));
  const additional = groups.filter(group => !ads.includes(group));
  const problematic = ads.filter(group => group.issues.size > 0 || group.inspectionFailed);
  return {
    groups: groups.map(group => ({ ...group, issues: [...group.issues] })),
    adCount: ads.length,
    healthyCount: ads.length - problematic.length,
    problemCount: problematic.length,
    additionalIssueCount: additional.filter(group => group.issues.size || group.inspectionFailed).length,
    placeholderCount: items.filter(row => row.collection === 'events' && row.placeholder).length,
    scanned: items.length,
    complete: report?.complete === true,
  };
}
