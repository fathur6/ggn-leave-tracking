'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createScenario, makeParsed } = require('../helpers/scenario');

test('Calendar embed uses the existing page access and calendar permission', () => {
  const env = createScenario();
  env.as('staff@unisza.edu.my');
  const staffAccess = env.call('resolvePageAccess_');
  assert.equal(env.call('canAccessCalendarEmbed_', staffAccess), true);
  assert.ok(env.call('doGet', { parameter: { embed: 'calendar', lang: 'en' } }).getContent());

  env.as('display@unisza.edu.my');
  const displayAccess = env.call('resolvePageAccess_');
  assert.equal(env.call('canAccessCalendarEmbed_', displayAccess), true);
  assert.ok(env.call('doGet', { parameter: { embed: 'calendar' } }).getContent());

  env.as('external@gmail.com');
  assert.equal(env.call('resolvePageAccess_').ok, false);
  assert.equal(env.call('canAccessCalendarEmbed_', { ok: false }), false);

  env.as('');
  assert.equal(env.call('resolvePageAccess_').ok, false);
  assert.equal(env.call('canAccessCalendarEmbed_', { ok: false }), false);
});

test('Unauthenticated access is denied (no anonymous fallback)', () => {
  const env = createScenario();
  env.as('');
  const res = env.call('getBootstrapData');
  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'AUTH_NO_SESSION');
  const page = env.call('resolvePageAccess_');
  assert.equal(page.ok, false);
  assert.equal(page.reason, 'no_session');
});

test('Unauthorised institutional user and external account are denied', () => {
  const env = createScenario();
  env.as('someone@unisza.edu.my');
  const r1 = env.call('getDashboardSummary', {});
  assert.equal(r1.success, false);
  assert.equal(r1.errorCode, 'AUTH_UNAUTHORIZED');
  assert.equal(env.call('resolvePageAccess_').ok, false);

  env.as('external@gmail.com');
  const r2 = env.call('getDashboardSummary', {});
  assert.equal(r2.success, false);
  assert.equal(r2.errorCode, 'AUTH_WRONG_DOMAIN');
  const page = env.call('resolvePageAccess_');
  assert.equal(page.ok, false);
  assert.equal(page.reason, 'wrong_domain');
});

test('Disabled account is denied', () => {
  const env = createScenario();
  env.as('inactive@unisza.edu.my');
  const r = env.call('getBootstrapData');
  assert.equal(r.success, false);
  assert.equal(r.errorCode, 'AUTH_UNAUTHORIZED');
  const page = env.call('resolvePageAccess_');
  assert.equal(page.ok, false);
});

test('Missing active-user identity is denied even though execution account exists', () => {
  const env = createScenario();
  env.setActiveEmail('');
  env.setEffectiveEmail('owner@unisza.edu.my');
  const r = env.call('getWhiteboardData', {});
  assert.equal(r.success, false);
  assert.equal(r.errorCode, 'AUTH_NO_SESSION');
});

test('Normal user can view all permitted views but cannot mutate leaves or administer the system', () => {
  const env = createScenario();
  const today = env.call('localTodayIso_');
  env.as('secretariat@unisza.edu.my');
  const created = env.call('createLeaveRecord', { staffId: env.staff.staff1.staffId, leaveTypeCode: 'AL', startDate: today, endDate: today, approvalStatus: 'APPROVED', sourceType: 'MANUAL', verificationStatus: 'MANUALLY_VERIFIED' });
  assert.equal(created.success, true, created.message);

  env.as('staff@unisza.edu.my');
  // Read-only views remain available.
  [['getDashboardSummary', {}], ['getWhiteboardData', {}], ['getTimelineData', {}], ['getCalendarEvents', {}], ['listStaff', {}], ['listLeaveRecords', {}], ['generateReport', { reportType: 'monthly_staff_movement_summary' }]].forEach(([fn, arg]) => {
    const res = env.call(fn, arg);
    assert.equal(res.success, true, fn + ' should be readable by normal user: ' + res.message);
  });
  const attempts = [
    ['createLeaveRecord', { staffId: env.staff.staff2.staffId, leaveTypeCode: 'AL', startDate: today, endDate: today, approvalStatus: 'APPROVED', sourceType: 'MANUAL' }],
    ['updateLeaveRecord', { leaveId: created.data.leaveId, expectedVersion: 1, startDate: today, reason: 'test' }],
    ['cancelLeaveRecord', { leaveId: created.data.leaveId, expectedVersion: 1, scope: 'ENTIRE' }],
    ['restoreCancelledLeave', { leaveId: created.data.leaveId, reason: 'test', confirm: true }],
    ['createStaff', { fullName: 'X Y', displayName: 'X' }],
    ['updateSettings', { settings: { default_language: 'en' } }],
    ['installSyncTrigger', { intervalMinutes: 5 }],
    ['listReviewItems', { status: 'OPEN' }],
    ['getSyncStatus', {}],
    ['getSettings', {}],
    ['listAuditLog', {}],
    ['listCancelledRecords', {}],
    ['saveUserRole', { email: 'new@unisza.edu.my', role: 'USER' }],
    ['runMigrations', {}]
  ];
  attempts.forEach(([fn, arg]) => {
    const res = env.call(fn, arg);
    assert.equal(res.success, false, fn + ' should be forbidden');
    assert.equal(res.errorCode, 'FORBIDDEN', fn + ' should return FORBIDDEN');
  });
});

test('Normal user can view dashboard and reports but cannot administer the system', () => {
  const env = createScenario();
  env.as('manager@unisza.edu.my');
  assert.equal(env.call('getDashboardSummary', {}).success, true);
  assert.equal(env.call('generateReport', { reportType: 'unit_coverage' }).success, true);
  assert.equal(env.call('createStaff', { fullName: 'X', displayName: 'X' }).errorCode, 'FORBIDDEN');
  assert.equal(env.call('getSettings', {}).errorCode, 'FORBIDDEN');
  assert.equal(env.call('installSyncTrigger', { intervalMinutes: 5 }).errorCode, 'FORBIDDEN');
  assert.equal(env.call('listAuditLog', {}).errorCode, 'FORBIDDEN');
  assert.equal(env.call('listReviewItems', {}).errorCode, 'FORBIDDEN');
});

test('Admin can manage leaves, users, settings and migrations; normal user cannot', () => {
  const env = createScenario();
  env.as('secretariat@unisza.edu.my');
  assert.equal(env.call('listReviewItems', {}).success, true);
  assert.equal(env.call('getSyncStatus').success, true);
  assert.equal(env.call('getSettings', {}).success, true);
  assert.equal(env.call('updateSettings', { settings: { default_language: 'my' }, reason: 'role test' }).success, true);
  assert.equal(env.call('saveUserRole', { email: 'newuser@unisza.edu.my', role: 'USER', reason: 'role test' }).success, true);
  assert.equal(env.call('runMigrations', {}).success, true);
  env.as('staff@unisza.edu.my');
  assert.equal(env.call('getSettings', {}).errorCode, 'FORBIDDEN');
  assert.equal(env.call('saveUserRole', { email: 'x@unisza.edu.my', role: 'USER' }).errorCode, 'FORBIDDEN');
  assert.equal(env.call('updateSettings', { settings: { default_language: 'my' } }).errorCode, 'FORBIDDEN');
  assert.equal(env.call('runMigrations', {}).errorCode, 'FORBIDDEN');
});

test('Legacy role labels map to the two-level ADMIN and USER model', () => {
  const env = createScenario();
  assert.equal(env.call('normaliseStoredRole_', 'LEAVE_SECRETARIAT'), 'ADMIN');
  assert.equal(env.call('normaliseStoredRole_', 'SUPER_ADMIN'), 'USER');
  assert.equal(env.call('normaliseStoredRole_', 'MANAGEMENT'), 'USER');
  assert.equal(env.call('normaliseStoredRole_', 'STAFF'), 'USER');
  assert.equal(env.call('normaliseStoredRole_', 'DISPLAY_MODE'), 'USER');
  assert.equal(env.call('normaliseStoredRole_', 'ADMIN'), 'ADMIN');
  assert.equal(env.call('normaliseStoredRole_', 'USER'), 'USER');
  // A legacy LEAVE_SECRETARIAT row is treated as ADMIN; a legacy SUPER_ADMIN row is read-only USER.
  const ss = env.call('openDb_');
  const users = env.call('readTable_', ss, 'Users_Roles');
  const staffUser = users.find(u => u.email === 'staff@unisza.edu.my');
  env.call('updateTableRow_', ss, 'Users_Roles', staffUser.__row, { role: 'SUPER_ADMIN' });
  env.as('staff@unisza.edu.my');
  const boot = env.call('getBootstrapData');
  assert.equal(boot.success, true);
  assert.equal(boot.data.user.role, 'USER');
  assert.equal(env.call('createStaff', { fullName: 'X', displayName: 'X' }).errorCode, 'FORBIDDEN');
});

test('Active staff email receives Normal User access automatically; inactive staff loses access; Admin role unchanged', () => {
  const env = createScenario();
  env.as(env.adminEmail);
  const created = env.call('createStaff', {
    fullName: 'NEW STAFF EXAMPLE', displayName: 'NEW STAFF', email: 'new.staff@unisza.edu.my',
    designation: 'Pegawai Tadbir', unitId: env.units[1].unit_id, active: true, reason: 'Auto access test'
  });
  assert.equal(created.success, true, created.message);
  const ss = env.call('openDb_');
  let users = env.call('readTableObjects_', ss, 'Users_Roles');
  const newUser = users.find(u => u.email === 'new.staff@unisza.edu.my');
  assert.ok(newUser, 'normal user account should be provisioned');
  assert.equal(newUser.role, 'USER');
  assert.equal(newUser.staff_id, created.data.staffId);
  assert.equal(newUser.active, 'true');
  env.as('new.staff@unisza.edu.my');
  const boot = env.call('getBootstrapData');
  assert.equal(boot.success, true, boot.message);
  assert.equal(boot.data.user.role, 'USER');
  assert.equal(env.call('createLeaveRecord', { staffId: created.data.staffId, leaveTypeCode: 'AL', startDate: env.call('localTodayIso_'), endDate: env.call('localTodayIso_'), approvalStatus: 'APPROVED', sourceType: 'MANUAL' }).errorCode, 'FORBIDDEN');

  env.as(env.adminEmail);
  const deactivated = env.call('updateStaff', { staffId: created.data.staffId, active: false, employmentStatus: 'INACTIVE', reason: 'Auto access deactivation test' });
  assert.equal(deactivated.success, true, deactivated.message);
  env.as('new.staff@unisza.edu.my');
  assert.equal(env.call('getBootstrapData').errorCode, 'AUTH_UNAUTHORIZED');
  // Existing Admin account stays Admin.
  env.as('secretariat@unisza.edu.my');
  const adminBoot = env.call('getBootstrapData');
  assert.equal(adminBoot.data.user.role, 'ADMIN');
});

test('Migration 5 provisions normal user rows for active staff emails', () => {
  const env = createScenario();
  const ss = env.call('openDb_');
  const usersSheet = ss.getSheetByName('Users_Roles');
  const sampleIndex = usersSheet._data.findIndex(row => row[1] === 'nur.sample@unisza.edu.my');
  assert.ok(sampleIndex > 0);
  usersSheet._data.splice(sampleIndex, 1);
  const result = env.call('runMigration5_', ss, env.adminEmail);
  assert.equal(result.createdNormalUsers, 1);
  const users = env.call('readTableObjects_', ss, 'Users_Roles');
  const secretariat = users.find(u => u.email === 'secretariat@unisza.edu.my');
  assert.equal(secretariat.role, 'ADMIN');
  const sample = users.find(u => u.email === 'nur.sample@unisza.edu.my');
  assert.ok(sample);
  assert.equal(sample.role, 'USER');
  assert.equal(sample.staff_id, env.staff.staff4.staffId);
  assert.equal(sample.active, 'true');
  env.as('nur.sample@unisza.edu.my');
  const boot = env.call('getBootstrapData');
  assert.equal(boot.success, true);
  assert.equal(boot.data.user.role, 'USER');
  assert.equal(env.call('createLeaveRecord', { staffId: env.staff.staff4.staffId, leaveTypeCode: 'AL', startDate: env.call('localTodayIso_'), endDate: env.call('localTodayIso_'), approvalStatus: 'APPROVED', sourceType: 'MANUAL' }).errorCode, 'FORBIDDEN');
});

test('Bootstrap navigation is filtered by role', () => {
  const env = createScenario();
  env.as('staff@unisza.edu.my');
  const staffBoot = env.call('getBootstrapData');
  assert.equal(staffBoot.success, true);
  assert.equal(staffBoot.data.user.role, 'USER');
  const staffKeys = staffBoot.data.nav.map(n => n.key).sort();
  ['overview', 'whiteboard', 'timeline', 'calendar', 'records', 'staff', 'reports'].forEach(k => assert.ok(staffKeys.includes(k), 'normal user should see ' + k));
  ['cancelled', 'sync', 'review', 'audit', 'settings'].forEach(k => assert.ok(!staffKeys.includes(k), 'normal user should not see ' + k));

  env.as('display@unisza.edu.my');
  const displayBoot = env.call('getBootstrapData');
  assert.equal(displayBoot.data.user.role, 'USER');
  assert.equal(env.call('getDashboardSummary', {}).success, true);

  env.as('secretariat@unisza.edu.my');
  const secBoot = env.call('getBootstrapData');
  assert.equal(secBoot.data.user.role, 'ADMIN');
  const secKeys = secBoot.data.nav.map(n => n.key);
  ['review', 'sync', 'settings', 'audit', 'cancelled'].forEach(k => assert.ok(secKeys.includes(k), 'admin should see ' + k));
});

test('Sensitive leave categories are shown consistently to all authorised viewers; restricted notes stay private', () => {
  const env = createScenario();
  const today = env.call('localTodayIso_');
  env.as('secretariat@unisza.edu.my');
  const created = env.call('createLeaveRecord', {
    staffId: env.staff.staff4.staffId, leaveTypeCode: 'ML', startDate: today, endDate: today,
    approvalStatus: 'APPROVED', sourceType: 'MANUAL', verificationStatus: 'MANUALLY_VERIFIED',
    restrictedNote: 'SENSITIVE-MEDICAL-NOTE-XYZ', externalReference: 'MC-REF-999'
  });
  assert.equal(created.success, true, created.message);

  // Normal user sees the same category label/colour as admin, but never restricted notes or references
  env.as('staff@unisza.edu.my');
  const staffBoot = env.call('getBootstrapData');
  assert.ok(staffBoot.data.permissions.includes('VIEW_SENSITIVE_CATEGORIES'));
  assert.ok(!staffBoot.data.permissions.includes('VIEW_RESTRICTED_NOTES'));
  assert.ok(!staffBoot.data.permissions.includes('VIEW_SOURCE_EMAIL_REF'));
  const staffWb = env.call('getWhiteboardData', {});
  assert.equal(staffWb.success, true);
  const staffJson = JSON.stringify(staffWb.data);
  assert.ok(!staffJson.includes('SENSITIVE-MEDICAL-NOTE-XYZ'));
  assert.ok(!staffJson.includes('MC-REF-999'));
  const row = staffWb.data.rows.find(r => r.staffId === env.staff.staff4.staffId);
  assert.equal(row.cells.medical.length, 1);
  assert.equal(row.cells.medical[0].masked, false);
  assert.equal(row.cells.medical[0].leaveTypeCode, 'ML');
  assert.equal(row.cells.medical[0].labelEn, 'Medical Leave');
  assert.equal(row.cells.medical[0].labelMy, 'Cuti Sakit');

  // Management sees the same category label
  env.as('manager@unisza.edu.my');
  const mgrWb = env.call('getWhiteboardData', {});
  const mgrJson = JSON.stringify(mgrWb.data);
  assert.ok(!mgrJson.includes('SENSITIVE-MEDICAL-NOTE-XYZ'));
  assert.ok(mgrJson.includes('Medical Leave'));

  // Calendar and timeline for normal user show the real category like admin
  env.as('staff@unisza.edu.my');
  const cal = env.call('getCalendarEvents', { anchorDate: today });
  const calJson = JSON.stringify(cal.data);
  assert.ok(calJson.includes('Medical Leave'));
  assert.ok(!calJson.includes('SENSITIVE-MEDICAL-NOTE-XYZ'));
  const ev = cal.data.events.find(e => e.leaveId === created.data.leaveId);
  assert.equal(ev.masked, false);
  assert.equal(ev.labelEn, 'Medical Leave');
  assert.equal(ev.labelMy, 'Cuti Sakit');
  const tl = env.call('getTimelineData', { anchorDate: today });
  assert.ok(JSON.stringify(tl.data).includes('Medical Leave'));
  const seg = tl.data.rows.find(r => r.staffId === env.staff.staff4.staffId).segments.find(s => s.leaveId === created.data.leaveId);
  assert.equal(seg.masked, false);
  assert.equal(seg.leaveTypeCode, 'ML');

  // Secretariat sees the category and restricted note only in record details
  env.as('secretariat@unisza.edu.my');
  const secWb = env.call('getWhiteboardData', {});
  const secRow = secWb.data.rows.find(r => r.staffId === env.staff.staff4.staffId);
  assert.equal(secRow.cells.medical[0].masked, false);
  assert.equal(secRow.cells.medical[0].leaveTypeCode, 'ML');
  const details = env.call('getLeaveRecordDetails', created.data.leaveId);
  assert.equal(details.success, true);
  assert.equal(details.data.record.restrictedNote, 'SENSITIVE-MEDICAL-NOTE-XYZ');

  // Office display mode must still mask sensitive categories even when opened by secretariat
  const displayWb = env.call('getWhiteboardData', { displayMode: true });
  const displayJson = JSON.stringify(displayWb.data);
  assert.ok(!displayJson.includes('Medical Leave'));
  assert.ok(!displayJson.includes('SENSITIVE-MEDICAL-NOTE-XYZ'));
  const dRow = displayWb.data.rows.find(r => r.staffId === env.staff.staff4.staffId);
  assert.equal(dRow.cells.medical[0].masked, true);
  assert.equal(dRow.cells.medical[0].labelMy, 'Tidak Tersedia');
});

test('Normal user can view other staff leave records read-only; edit and cancel actions are disabled', () => {
  const env = createScenario();
  const today = env.call('localTodayIso_');
  env.as('secretariat@unisza.edu.my');
  const forOther = env.call('createLeaveRecord', {
    staffId: env.staff.staff4.staffId, leaveTypeCode: 'AL', startDate: today, endDate: today,
    approvalStatus: 'APPROVED', sourceType: 'MANUAL', verificationStatus: 'MANUALLY_VERIFIED'
  });
  const forSelf = env.call('createLeaveRecord', {
    staffId: env.staff.staff2.staffId, leaveTypeCode: 'AL', startDate: today, endDate: today,
    approvalStatus: 'APPROVED', sourceType: 'MANUAL', verificationStatus: 'MANUALLY_VERIFIED'
  });
  env.as('staff@unisza.edu.my');
  const details = env.call('getLeaveRecordDetails', forOther.data.leaveId);
  assert.equal(details.success, true, details.message);
  assert.equal(details.data.allowedActions.canEdit, false);
  assert.equal(details.data.allowedActions.canCancel, false);
  assert.equal(details.data.allowedActions.canRestore, false);
  const own = env.call('getLeaveRecordDetails', forSelf.data.leaveId);
  assert.equal(own.success, true);
  assert.equal(own.data.allowedActions.canEdit, false);
  const list = env.call('listLeaveRecords', { includeCancelled: true });
  assert.equal(list.success, true);
  assert.equal(list.data.items.length, 2);
});

test('Spreadsheet formula injection is neutralised when writing text cells', () => {
  const env = createScenario();
  const res = env.call('createStaff', {
    fullName: '=HYPERLINK("http://example.invalid","click")',
    displayName: '@SUM(A1:A2)',
    designation: '+cmd|calc',
    unitId: env.units[1].unit_id
  });
  assert.equal(res.success, true, res.message);
  const sheet = env.defaultSheet.getSheetByName('Staff');
  const values = sheet.getRange(sheet.getLastRow(), 1, 1, sheet.getLastColumn()).getValues()[0];
  const rowText = values.join('|');
  assert.ok(rowText.includes("'=HYPERLINK"));
  assert.ok(rowText.includes("'@SUM"));
  assert.ok(rowText.includes("'+cmd"));
});

test('Malicious HTML email content is sanitised and never stored as executable HTML', () => {
  const env = createScenario();
  const ss = env.call('openDb_');
  const malicious = {
    id: 'msg-xss', threadId: 'th-xss', internalDate: String(new Date('2026-12-01T01:00:00.000Z').getTime()),
    payload: {
      mimeType: 'text/html',
      headers: [
        { name: 'From', value: '<img src=x onerror=alert(1)> <ecuti-notify@example.unisza.edu.my>' },
        { name: 'Subject', value: 'PERMOHONAN CUTI STAFF EXAMPLE' },
        { name: 'Date', value: 'Mon, 01 Dec 2026 01:00:00 GMT' }
      ],
      body: { data: env.Utilities.base64WebSafeEncode(Buffer.from('<html><body><script>alert("xss")</script><p>Terdapat permohonan cuti dari: STAFF EXAMPLE pada 17-12-2026.</p><p>Untuk makluman pihak tuan/puan sahaja.</p></body></html>')) }
    }
  };
  const msg = env.call('normaliseGmailMessage_', malicious);
  const res = env.call('processNormalisedGmailMessage_', ss, msg, { actorEmail: env.adminEmail, mailboxId: 'owner@unisza.edu.my' });
  assert.equal(res.outcome, 'CREATED');
  const ev = env.call('readTableObjects_', ss, 'Leave_Events')[0];
  assert.ok(!String(ev.extracted_name || '').includes('<script'));
  assert.ok(!JSON.stringify(ev).includes('<script>'));
  const processed = env.call('readTableObjects_', ss, 'Processed_Emails')[0];
  assert.ok(!JSON.stringify(processed).includes('<script>'));
});

test('Cross-user cache safety: cached reference data never leaks staff/movement records across roles', () => {
  const env = createScenario();
  const today = env.call('localTodayIso_');
  env.as('secretariat@unisza.edu.my');
  env.call('createLeaveRecord', {
    staffId: env.staff.staff4.staffId, leaveTypeCode: 'ML', startDate: today, endDate: today,
    approvalStatus: 'APPROVED', sourceType: 'MANUAL', verificationStatus: 'MANUALLY_VERIFIED', restrictedNote: 'CACHE-SECRET-NOTE'
  });
  // Secretariat loads full whiteboard (and settings/reference caches)
  const sec = env.call('getWhiteboardData', {});
  assert.ok(JSON.stringify(sec.data).includes('"ML"') || JSON.stringify(sec.data).includes('Medical Leave'));
  // Staff loads whiteboard afterwards — category label is uniform, but cached restricted note never leaks
  env.as('staff@unisza.edu.my');
  const staff = env.call('getWhiteboardData', {});
  assert.ok(!JSON.stringify(staff.data).includes('CACHE-SECRET-NOTE'));
  assert.ok(JSON.stringify(staff.data).includes('Medical Leave'));
  // Office display mode after admin view must remain masked (no sensitive cache leak)
  const display = env.call('getWhiteboardData', { displayMode: true });
  assert.ok(!JSON.stringify(display.data).includes('Medical Leave'));
  assert.ok(!JSON.stringify(display.data).includes('CACHE-SECRET-NOTE'));
});

test('Report and ICS exports respect role permissions and privacy', () => {
  const env = createScenario();
  const today = env.call('localTodayIso_');
  env.as('secretariat@unisza.edu.my');
  const created = env.call('createLeaveRecord', {
    staffId: env.staff.staff4.staffId, leaveTypeCode: 'ML', startDate: today, endDate: today,
    approvalStatus: 'APPROVED', sourceType: 'MANUAL', verificationStatus: 'MANUALLY_VERIFIED', restrictedNote: 'SECRET-REPORT-NOTE'
  });
  assert.equal(created.success, true);

  // Normal user report shows the category label consistently with admin, but never restricted notes.
  env.as('staff@unisza.edu.my');
  const userReport = env.call('generateReport', { reportType: 'monthly_staff_movement_summary' });
  assert.equal(userReport.success, true, userReport.message);
  const userReportText = JSON.stringify(userReport.data);
  assert.ok(userReportText.includes('Medical Leave'));
  assert.ok(!userReportText.includes('SECRET-REPORT-NOTE'));

  // Management report also shows the category label and hides restricted notes
  env.as('manager@unisza.edu.my');
  const mgrReport = env.call('generateReport', { reportType: 'monthly_staff_movement_summary', month: today.slice(0, 7) });
  assert.equal(mgrReport.success, true);
  const mgrText = JSON.stringify(mgrReport.data);
  assert.ok(mgrText.includes('Medical Leave'));
  assert.ok(!mgrText.includes('SECRET-REPORT-NOTE'));

  // Normal user ICS export shows the category summary consistently with admin
  env.as('staff@unisza.edu.my');
  const ics = env.call('exportCalendarICS', { anchorDate: today });
  assert.equal(ics.success, true);
  assert.ok(ics.data.content.includes('BEGIN:VEVENT'));
  assert.ok(ics.data.content.includes('Medical Leave'));
  assert.ok(!ics.data.content.includes('SECRET-REPORT-NOTE'));
  assert.ok(!ics.data.content.includes('Unavailable'));

  // Admin sees full category in report
  env.as('secretariat@unisza.edu.my');
  const secReport = env.call('generateReport', { reportType: 'monthly_staff_movement_summary', month: today.slice(0, 7) });
  assert.ok(JSON.stringify(secReport.data).includes('Medical Leave'));
  assert.ok(!JSON.stringify(secReport.data).includes('SECRET-REPORT-NOTE'));
});

test('Integration summary requires authentication, exposes no medical details and no anonymous endpoint exists', () => {
  const env = createScenario();
  assert.equal(typeof env.context.doPost, 'undefined');
  env.as('');
  assert.equal(env.call('getIntegrationSummary').success, false);
  env.as('staff@unisza.edu.my');
  assert.equal(env.call('getIntegrationSummary').success, true);
  env.as('display@unisza.edu.my');
  assert.equal(env.call('getIntegrationSummary').success, true);
  env.as('manager@unisza.edu.my');
  const res = env.call('getIntegrationSummary');
  assert.equal(res.success, true, res.message);
  const keys = Object.keys(res.data);
  ['schemaVersion', 'date', 'totalActiveStaff', 'noRecordedAbsence', 'confirmedAbsentStaff', 'pendingApplicationStaff',
    'courseAttendanceStaff', 'officialDutyStaff', 'recordedAvailabilityPct', 'lastSuccessfulSync', 'dataFreshness', 'moduleUrl'].forEach(k => {
    assert.ok(keys.includes(k), 'missing integration field ' + k);
  });
  const text = JSON.stringify(res.data).toLowerCase();
  assert.ok(!text.includes('medical'));
  assert.ok(!text.includes('restricted'));
  assert.ok(!text.includes('diagnosis'));
});

test('Review resolution requires reason and records manual verification without routine confirmation', () => {
  const env = createScenario();
  const ss = env.call('openDb_');
  const fixture = {
    id: 'rev-msg-1', threadId: 'th-rev', internalDate: String(new Date('2026-12-01T01:00:00.000Z').getTime()),
    payload: {
      mimeType: 'text/plain',
      headers: [{ name: 'From', value: 'ecuti-notify@example.unisza.edu.my' }, { name: 'Subject', value: 'PERMOHONAN CUTI GHOST PERSON' }],
      body: { data: env.Utilities.base64WebSafeEncode(Buffer.from('Terdapat permohonan cuti dari: GHOST PERSON pada 17-12-2026.\n\nUntuk makluman pihak tuan/puan sahaja.')) }
    }
  };
  const msg = env.call('normaliseGmailMessage_', fixture);
  const res = env.call('processNormalisedGmailMessage_', ss, msg, { actorEmail: env.adminEmail, mailboxId: 'owner@unisza.edu.my' });
  assert.equal(res.outcome, 'REVIEW');
  const review = env.call('readTableObjects_', ss, 'Review_Queue')[0];
  assert.equal(review.review_reason, 'STAFF_NOT_FOUND');
  env.as('secretariat@unisza.edu.my');
  const noReason = env.call('resolveReviewItem', { reviewId: review.review_id, action: 'CONFIRM_STAFF', staffId: env.staff.staff2.staffId });
  assert.equal(noReason.success, false);
  const resolved = env.call('resolveReviewItem', { reviewId: review.review_id, action: 'CONFIRM_STAFF', staffId: env.staff.staff2.staffId, createAlias: true, reason: 'Confirmed identity from whiteboard' });
  assert.equal(resolved.success, true, resolved.message);
  const leave = env.call('readTableObjects_', ss, 'Leave_Records')[0];
  assert.equal(leave.staff_id, env.staff.staff2.staffId);
  assert.equal(leave.verification_status, 'MANUALLY_VERIFIED');
  assert.equal(leave.manual_override, 'true');
  const aliases = env.call('readTableObjects_', ss, 'Staff_Aliases').filter(a => a.staff_id === env.staff.staff2.staffId && a.normalised_alias === 'GHOST PERSON');
  assert.equal(aliases.length, 1);
  assert.equal(aliases[0].verified, 'true');
});
