import test from 'node:test';
import assert from 'node:assert/strict';
import { isHeaderBroadcast, isStaffAlert } from '../shared/publicNotifications.js';
import { isNotificationForUser } from '../src/lib/liveNotifications.ts';

const general = { id:'notif_admin_123', date:'2026-12-15', publicAnnouncement:true, type:'system' };
const staff = { id:'owner', isAdmin:true };
const approval = { id:'notif_appr_adm_123_owner_3887', userId:'owner' };
test('only manual public sends enter the header for guests, members and admins', () => {
  const manual = {...general, id:'notif-push-123', type:'new_party', contentLangMode:'ar'};
  const mixed = [general, manual, approval, {...general, id:'notif-new-3887'},
    {...general, id:'notif_appr_123_3887', userId:'owner'}, {...general, adminTarget:{}},
    {...general, userId:'owner'}, {...general, publicAnnouncement:false}];
  for (const user of [{}, {id:'owner'}, staff]) {
    const visible = lang => mixed.filter(n => isHeaderBroadcast(n) && isNotificationForUser(n,user.id,lang));
    assert.deepEqual(visible('ar'), [general,manual]);
    assert.deepEqual(visible('en'), [general]);
  }
});
test('staff view separates request and publication alerts from personal approvals', () => {
  assert.ok(isStaffAlert(approval, staff));
  assert.ok(isStaffAlert({adminTarget:{kind:'ad'},userId:'owner'}, staff));
  assert.ok(!isStaffAlert(approval, {...staff,id:'other'}));
  assert.ok(!isStaffAlert(approval, {id:'owner'}));
  assert.ok(!isStaffAlert({...approval,id:'notif_appr_123_3887'}, staff));
});
