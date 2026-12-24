'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createScenario } = require('../helpers/scenario');
const { createGasEnv } = require('../helpers/mock-gas');

test('Default interface language is MY and remains admin-configurable', () => {
  const env = createScenario();
  let boot = env.call('getBootstrapData');
  assert.equal(boot.success, true);
  assert.equal(boot.data.settings.default_language, 'my');
  env.as('secretariat@unisza.edu.my');
  const updated = env.call('updateSettings', { settings: { default_language: 'en' }, reason: 'Default language test' });
  assert.equal(updated.success, true, updated.message);
  boot = env.call('getBootstrapData');
  assert.equal(boot.data.settings.default_language, 'en');
});

test('Admin-only Add Leave button and modal are wired on the whiteboard with Record Saved feedback', () => {
  const root = path.join(__dirname, '..', '..');
  const app = fs.readFileSync(path.join(root, 'src', 'App.html'), 'utf8');
  const translationsSource = fs.readFileSync(path.join(root, 'src', 'Translations.html'), 'utf8').replace(/<\/?script>/g, '');
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(translationsSource, ctx);
  const tr = ctx.window.GGN_TRANSLATIONS;
  assert.ok(app.includes("const canManageLeave = boot.permissions.indexOf('MANAGE_LEAVE') !== -1;"));
  const addButtonPattern = "{canManageLeave ? <Button variant=\"primary\" size=\"sm\" icon=\"plus\" onClick={function () { setAddOpen(true); }}>{t('records.addManual')}</Button> : null}";
  assert.ok(app.includes(addButtonPattern));
  assert.ok((app.split(addButtonPattern).length - 1) >= 2, 'whiteboard and calendar should both have the admin-only Add Leave button');
  assert.ok((app.split('<Modal title={t(\'records.createTitle\')} size="lg" onClose={function () { setAddOpen(false); }}>').length - 1) >= 2, 'whiteboard and calendar should both open the Add Leave modal');
  assert.ok(app.includes("function CalendarView(props)"));
  assert.ok(app.includes('function RotatingDayEvents(props)'));
  assert.ok(app.includes('evs.length > 3 ? ('));
  assert.ok(app.includes('CAL_ROTATE_ROW_H'));
  const embed = fs.readFileSync(path.join(root, 'src', 'CalendarEmbed.html'), 'utf8');
  assert.ok(embed.includes('.day-events.rotating'));
  assert.ok(embed.includes('startEventRotation'));
  assert.ok(embed.includes('calendar-legend'));
  assert.ok(embed.includes('ggn-leave-calendar-height'));
  assert.ok(embed.includes('listLeaveTypes()'));
  assert.ok(embed.includes('chip-marquee'));
  assert.ok(embed.includes('setupChipMarquees'));
  assert.ok(!embed.includes("split(' ').slice(0, 2)"), 'embed chips should show full staff names');
  assert.ok(app.includes('function MarqueeText'));
  assert.ok(app.includes('cal-marquee'));
  assert.ok(!app.includes("split(' ').slice(0, 2)"), 'calendar chips should show full staff names');
  const codeGs = fs.readFileSync(path.join(root, 'src', 'Code.gs'), 'utf8');
  assert.ok(codeGs.includes('XFrameOptionsMode.ALLOWALL'));
  assert.ok(app.includes("onSaved={function () { setAddOpen(false); props.notify('success', t('records.recordSaved')); setTick(function (x) { return x + 1; }); }}"));
  assert.ok(app.includes("G.safeStorageGet('ggn_lt_lang_pref', '')"));
  assert.ok(app.includes("return G.translate(key, lang || 'my', vars);"));
  assert.equal(tr.en['records.addManual'], 'Add Leave');
  assert.equal(tr.my['records.addManual'], 'Tambah Cuti');
  assert.equal(tr.en['records.createTitle'], 'Add Leave');
  assert.equal(tr.my['records.createTitle'], 'Tambah Cuti');
  assert.equal(tr.en['records.recordSaved'], 'Record Saved');
  assert.equal(tr.my['records.recordSaved'], 'Record Saved');
});

test('Whiteboard shows all active staff including those with no leave records', () => {
  const env = createScenario();
  env.as('staff@unisza.edu.my');
  const res = env.call('getWhiteboardData', {});
  assert.equal(res.success, true);
  assert.equal(res.data.rows.length, 4);
  assert.ok(res.data.rows.some(r => r.displayName === 'NUR SAMPLE' && Object.keys(r.cells).every(k => r.cells[k].length === 0)));
});

test('Dashboard KPIs count unique staff, not leave records, and compute coverage formula', () => {
  const env = createScenario();
  const today = env.call('localTodayIso_');
  env.as('secretariat@unisza.edu.my');
  // Two confirmed records for the same staff today (different categories)
  const r1 = env.call('createLeaveRecord', { staffId: env.staff.staff1.staffId, leaveTypeCode: 'AL', startDate: today, endDate: today, approvalStatus: 'APPROVED', sourceType: 'MANUAL', verificationStatus: 'MANUALLY_VERIFIED' });
  const r2 = env.call('createLeaveRecord', { staffId: env.staff.staff1.staffId, leaveTypeCode: 'OD', startDate: today, endDate: today, approvalStatus: 'APPROVED', sourceType: 'MANUAL', verificationStatus: 'MANUALLY_VERIFIED' });
  assert.equal(r1.success, true, r1.message);
  assert.equal(r2.success, true, r2.message);
  // One pending record for another staff
  const r3 = env.call('createLeaveRecord', { staffId: env.staff.staff2.staffId, leaveTypeCode: 'AL', startDate: today, endDate: today, approvalStatus: 'PENDING', sourceType: 'GMAIL_AUTO', verificationStatus: 'AUTO_VALIDATED' });
  assert.equal(r3.success, true, r3.message);

  env.as('manager@unisza.edu.my');
  const res = env.call('getDashboardSummary', { date: today });
  assert.equal(res.success, true, res.message);
  const k = res.data.kpis;
  assert.equal(k.totalActiveStaff, 4);
  assert.equal(k.confirmedAbsentStaff, 1); // unique staff despite 2 records
  assert.equal(k.noRecordedAbsence, 2); // staff3, staff4 have no active absence today (staff2 pending counts as recorded notice)
  assert.equal(k.onApprovedAnnualLeave, 1);
  assert.equal(k.onOfficialDuty, 1);
  assert.equal(k.pendingApplicationsStaff, 1);
  assert.equal(k.recordedAvailabilityPct, 75); // (4 - 1) / 4 * 100
  assert.equal(k.projectedAvailabilityPct, 50); // (4 - 2) / 4 * 100
});

test('Unit coverage warning uses configured minimum threshold and distinguishes projected coverage', () => {
  const env = createScenario();
  const today = env.call('localTodayIso_');
  env.as('owner@unisza.edu.my');
  // Academic unit has staff1 and staff3. Set threshold 1.
  const academic = env.units[2];
  const upd = env.call('updateUnit', { unitId: academic.unit_id, minimumStaffCoverage: 1, reason: 'Threshold test' });
  assert.equal(upd.success, true, upd.message);
  env.as('secretariat@unisza.edu.my');
  // staff1 confirmed absent, staff3 pending -> confirmed available = 1 (meets), projected available = 0 (below)
  env.call('createLeaveRecord', { staffId: env.staff.staff1.staffId, leaveTypeCode: 'AL', startDate: today, endDate: today, approvalStatus: 'APPROVED', sourceType: 'MANUAL', verificationStatus: 'MANUALLY_VERIFIED' });
  env.call('createLeaveRecord', { staffId: env.staff.staff3.staffId, leaveTypeCode: 'AL', startDate: today, endDate: today, approvalStatus: 'PENDING', sourceType: 'GMAIL_AUTO', verificationStatus: 'AUTO_VALIDATED' });
  env.as('manager@unisza.edu.my');
  const res = env.call('getDashboardSummary', { date: today });
  const unit = res.data.coverage.units.find(u => u.unitId === academic.unit_id);
  assert.equal(unit.activeStaff, 2);
  assert.equal(unit.availableConfirmed, 1);
  assert.equal(unit.availableProjected, 0);
  assert.equal(unit.confirmedShortage, false);
  assert.equal(unit.projectedShortage, true);
  assert.equal(unit.warning, true);
});

test('Manual leave CRUD validates partial-day movement, optimistic concurrency and reasons', () => {
  const env = createScenario();
  const today = env.call('localTodayIso_');
  env.as('secretariat@unisza.edu.my');
  const bad = env.call('createLeaveRecord', { staffId: env.staff.staff1.staffId, leaveTypeCode: 'TR', startDate: today, endDate: today, durationType: 'PARTIAL_DAY', startTime: '', endTime: '' });
  assert.equal(bad.success, false);
  const created = env.call('createLeaveRecord', {
    staffId: env.staff.staff1.staffId, leaveTypeCode: 'TR', leaveSubtype: 'Synthetic Course', startDate: today, endDate: today,
    durationType: 'PARTIAL_DAY', startTime: '09:00', endTime: '13:00', approvalStatus: 'APPROVED', sourceType: 'MANUAL', verificationStatus: 'MANUALLY_VERIFIED'
  });
  assert.equal(created.success, true, created.message);
  assert.equal(created.data.durationType, 'PARTIAL_DAY');
  assert.equal(created.data.startTime, '09:00');
  assert.equal(created.data.endTime, '13:00');
  assert.equal(created.data.workingDays, 1);

  const noReason = env.call('updateLeaveRecord', { leaveId: created.data.leaveId, expectedVersion: created.data.version, approvalStatus: 'PENDING' });
  assert.equal(noReason.success, false);
  assert.equal(noReason.errorCode, 'VALIDATION_ERROR');

  const stale = env.call('updateLeaveRecord', { leaveId: created.data.leaveId, expectedVersion: 999, approvalStatus: 'PENDING', reason: 'test' });
  assert.equal(stale.success, false);
  assert.equal(stale.errorCode, 'CONFLICT_VERSION');

  const updated = env.call('updateLeaveRecord', { leaveId: created.data.leaveId, expectedVersion: created.data.version, endDate: env.call('addDaysIso_', today, 1), reason: 'Course extended by one day' });
  assert.equal(updated.success, true, updated.message);
  assert.equal(updated.data.version, 2);
  assert.equal(updated.data.manualOverride, 'true');
  const audit = env.call('listAuditLog', { entityType: 'Leave_Records', pageSize: 50 });
  assert.equal(audit.success, true);
  assert.ok(audit.data.items.some(a => a.action === 'UPDATE_LEAVE_RECORD' && a.reason === 'Course extended by one day'));
});

test('Calendar ICS export uses stable UIDs and privacy-filtered summaries', () => {
  const env = createScenario();
  const today = env.call('localTodayIso_');
  env.as('secretariat@unisza.edu.my');
  env.call('createLeaveRecord', { staffId: env.staff.staff1.staffId, leaveTypeCode: 'AL', startDate: today, endDate: env.call('addDaysIso_', today, 1), approvalStatus: 'APPROVED', sourceType: 'MANUAL', verificationStatus: 'MANUALLY_VERIFIED' });
  const ics1 = env.call('exportCalendarICS', { anchorDate: today });
  assert.equal(ics1.success, true);
  const uidLine = ics1.data.content.split('\r\n').find(l => l.startsWith('UID:'));
  assert.ok(uidLine && uidLine.includes('@ggn-leave-tracking.unisza'));
  const ics2 = env.call('exportCalendarICS', { anchorDate: today });
  const uidLine2 = ics2.data.content.split('\r\n').find(l => l.startsWith('UID:'));
  assert.equal(uidLine, uidLine2);
  assert.ok(ics1.data.content.includes('DTSTART;VALUE=DATE:'));
  assert.ok(ics1.data.content.includes('DTEND;VALUE=DATE:'));
});

test('All eight reports generate successfully with recorded-data disclaimer', () => {
  const env = createScenario();
  const today = env.call('localTodayIso_');
  env.as('secretariat@unisza.edu.my');
  env.call('createLeaveRecord', { staffId: env.staff.staff1.staffId, leaveTypeCode: 'AL', startDate: today, endDate: today, approvalStatus: 'APPROVED', sourceType: 'MANUAL', verificationStatus: 'MANUALLY_VERIFIED' });
  env.as('manager@unisza.edu.my');
  const types = ['monthly_staff_movement_summary', 'upcoming_leave_movement', 'staff_availability', 'unit_coverage', 'pending_applications', 'unverified_records', 'gmail_sync_performance', 'annual_recorded_leave_summary'];
  types.forEach(type => {
    const res = env.call('generateReport', { reportType: type, month: today.slice(0, 7) });
    assert.equal(res.success, true, type + ': ' + res.message);
    assert.ok(Array.isArray(res.data.columns) && res.data.columns.length > 0, type + ' columns');
    assert.equal(res.data.meta.officialEntitlementBalance, false);
    if (type === 'annual_recorded_leave_summary') {
      assert.ok(/NOT official leave entitlement/i.test(res.data.meta.noteEn));
    }
  });
});

test('Office display mode uses privacy-filtered whiteboard for display role', () => {
  const env = createScenario();
  const today = env.call('localTodayIso_');
  env.as('secretariat@unisza.edu.my');
  env.call('createLeaveRecord', { staffId: env.staff.staff4.staffId, leaveTypeCode: 'ML', startDate: today, endDate: today, approvalStatus: 'APPROVED', sourceType: 'MANUAL', verificationStatus: 'MANUALLY_VERIFIED', restrictedNote: 'PRIVATE' });
  env.as('display@unisza.edu.my');
  const res = env.call('getWhiteboardData', { displayMode: true });
  assert.equal(res.success, true, res.message);
  assert.equal(res.data.displayMode, true);
  const text = JSON.stringify(res.data);
  assert.ok(!text.includes('Medical Leave'));
  assert.ok(!text.includes('PRIVATE'));
  const row = res.data.rows.find(r => r.staffId === env.staff.staff4.staffId);
  assert.equal(row.cells.medical[0].masked, true);
  assert.equal(row.cells.medical[0].labelMy, 'Tidak Tersedia');
});

test('Preview sync is a dry run and does not write records', () => {
  const env = createScenario();
  const t1 = new Date('2026-12-01T01:00:00.000Z').getTime();
  env.gmailStore.messages.push(env.makeGmailMessage({
    id: 'preview-msg-1', threadId: 'th-preview', subject: 'PERMOHONAN CUTI STAFF EXAMPLE',
    bodyText: 'Terdapat permohonan cuti dari: STAFF EXAMPLE pada 17-12-2026.\n\nUntuk makluman pihak tuan/puan sahaja.',
    internalDateMs: t1, dateIso: new Date(t1).toISOString()
  }));
  env.as('secretariat@unisza.edu.my');
  const preview = env.call('previewSync', { sampleSize: 5 });
  assert.equal(preview.success, true, preview.message);
  assert.equal(preview.data.ready, true);
  assert.equal(preview.data.sampledCount, 1);
  assert.equal(preview.data.items[0].projectedOutcome, 'CREATE_ACTIVE_RECORD');
  assert.equal(preview.data.summary.wouldCreate, 1);
  const ss = env.call('openDb_');
  assert.equal(env.call('readTableObjects_', ss, 'Leave_Records').length, 0);
  assert.equal(env.call('readTableObjects_', ss, 'Processed_Emails').length, 0);
});

test('Legacy application_status migration is non-destructive and idempotent', () => {
  const env = createGasEnv({
    props: { SPREADSHEET_ID: 'test-spreadsheet', ADMIN_EMAILS: 'owner@unisza.edu.my', ALLOWED_DOMAIN: 'unisza.edu.my', GMAIL_MAILBOX: 'owner@unisza.edu.my', GMAIL_SENDER_ALLOWLIST: 'ecuti-notify@example.unisza.edu.my' },
    activeEmail: 'owner@unisza.edu.my', effectiveEmail: 'owner@unisza.edu.my'
  });
  // Simulate an existing spreadsheet with legacy Leave_Records sheet and data
  const legacy = env.defaultSheet.insertSheet('Leave_Records');
  legacy.appendRow(['leave_id', 'staff_id', 'leave_type_id', 'start_date', 'end_date', 'application_status', 'existing_note']);
  legacy.appendRow(['LV-LEGACY-1', 'STF-1', '', '2026-12-10', '2026-12-11', 'approved', 'preserve me']);
  const init1 = env.call('initializeDatabase');
  assert.equal(init1.success, true, init1.message);
  const ss = env.call('openDb_');
  const rows = env.call('readTableObjects_', ss, 'Leave_Records');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].leave_id, 'LV-LEGACY-1');
  assert.equal(rows[0].existing_note, 'preserve me');
  assert.equal(rows[0].approval_status, 'APPROVED');
  assert.equal(rows[0].tracking_status, 'ACTIVE');
  assert.equal(rows[0].original_start_date, '2026-12-10');
  assert.equal(rows[0].verification_status, 'UNVERIFIED');
  assert.equal(rows[0].source_type, 'MANUAL');
  // existing legacy column preserved
  const headers = env.call('getSheetHeaders_', ss.getSheetByName('Leave_Records'));
  assert.ok(headers.includes('application_status'));
  assert.ok(headers.includes('approval_status'));
  assert.ok(headers.includes('tracking_status'));
  // Re-running migrations is idempotent
  const again = env.call('runMigrations');
  assert.equal(again.success, true);
  assert.equal(again.data.applied.length, 0);
  const migrations = env.call('readTableObjects_', ss, 'Schema_Migrations');
  assert.equal(migrations.filter(m => m.status === 'SUCCESS').length, 5);
});

test('Whiteboard migration wizard requires reference years, parses handwritten dates and never invents approval', () => {
  const env = createScenario();
  env.as('owner@unisza.edu.my');
  const missingYears = env.call('previewWhiteboardImport', { rows: [{ displayName: 'SYNTHETIC STAFF', annual: '4/1' }] });
  assert.equal(missingYears.success, false);
  assert.equal(missingYears.errorCode, 'VALIDATION_ERROR');

  const rows = [
    { displayName: 'SYNTHETIC STAFF ONE', fullName: 'SYNTHETIC STAFF ONE', unitId: env.units[2].unit_id, annual: '4/1, 24/12, 30/12, 12-14/12, 13-14/2, 30/12-2/1', medical: '', ctr: '', course: '' },
    { displayName: 'SYNTHETIC STAFF TWO', fullName: 'SYNTHETIC STAFF TWO', unitId: env.units[1].unit_id, annual: '29-31/12', ctr: '18/11' }
  ];
  const preview = env.call('previewWhiteboardImport', { decemberYear: 2026, januaryYear: 2027, defaultUnitId: env.units[2].unit_id, rows });
  assert.equal(preview.success, true, preview.message);
  assert.equal(preview.data.canCommit, true);
  assert.equal(preview.data.newStaffCount, 2);
  const staffOne = preview.data.rows[0];
  assert.deepEqual(Array.from(staffOne.categories.annual.map(c => c.startDate + '..' + c.endDate)), [
    '2027-01-04..2027-01-04', '2026-12-24..2026-12-24', '2026-12-30..2026-12-30',
    '2026-12-12..2026-12-14', '2027-02-13..2027-02-14', '2026-12-30..2027-01-02'
  ]);
  // invalid handwritten date rejected
  const invalid = env.call('previewWhiteboardImport', { decemberYear: 2026, januaryYear: 2027, rows: [{ displayName: 'BAD', annual: '31/2' }] });
  assert.equal(invalid.success, true);
  assert.equal(invalid.data.canCommit, false);
  assert.ok(invalid.data.errors.length > 0);
  const noConfirm = env.call('importWhiteboard', { decemberYear: 2026, januaryYear: 2027, rows, confirm: false });
  assert.equal(noConfirm.success, false);

  const commit = env.call('importWhiteboard', { decemberYear: 2026, januaryYear: 2027, defaultUnitId: env.units[2].unit_id, rows, confirm: true, reason: 'Synthetic test import' });
  assert.equal(commit.success, true, commit.message);
  assert.equal(commit.data.createdStaff.length, 2);
  assert.ok(commit.data.createdRecords >= 7);
  const ss = env.call('openDb_');
  const createdLeaves = env.call('readTableObjects_', ss, 'Leave_Records');
  assert.ok(createdLeaves.length >= 7);
  createdLeaves.forEach(l => {
    assert.equal(l.approval_status, 'APPROVED');
    assert.equal(l.verification_status, 'UNVERIFIED');
    assert.equal(l.source_type, 'PHYSICAL_WHITEBOARD_MIGRATION');
    assert.equal(l.tracking_status, 'ACTIVE');
  });
  const newStaff = env.call('readTableObjects_', ss, 'Staff').filter(s => s.display_name.indexOf('SYNTHETIC STAFF') === 0);
  assert.equal(newStaff.length, 2);

  // Compare with existing E-Cuti imported record: possible duplicate shown in dry-run and skipped on commit
  env.as('secretariat@unisza.edu.my');
  const existing = env.call('createLeaveRecord', { staffId: newStaff[0].staff_id, leaveTypeCode: 'AL', startDate: '2026-12-24', endDate: '2026-12-24', approvalStatus: 'APPROVED', sourceType: 'GMAIL_AUTO', verificationStatus: 'AUTO_VALIDATED' });
  assert.equal(existing.success, true, existing.message);
  env.as('owner@unisza.edu.my');
  const rePreview = env.call('previewWhiteboardImport', { decemberYear: 2026, januaryYear: 2027, rows: [{ displayName: 'SYNTHETIC STAFF ONE', fullName: 'SYNTHETIC STAFF ONE', annual: '24/12' }] });
  assert.ok(rePreview.data.possibleDuplicates.length >= 1);
  const reCommit = env.call('importWhiteboard', { decemberYear: 2026, januaryYear: 2027, rows: [{ displayName: 'SYNTHETIC STAFF ONE', fullName: 'SYNTHETIC STAFF ONE', annual: '24/12' }], confirm: true, reason: 'duplicate reimport test' });
  assert.equal(reCommit.success, true, reCommit.message);
  assert.ok(reCommit.data.skippedDuplicates >= 1);
});

test('Merging duplicate staff reassigns leave records and calendar uses canonical active staff name', () => {
  const env = createScenario();
  const today = env.call('localTodayIso_');
  env.as('owner@unisza.edu.my');
  const oldStaff = env.call('createStaff', { fullName: 'NORMAL', displayName: 'NORMAL', unitId: env.units[1].unit_id, displayOrder: 50 });
  assert.equal(oldStaff.success, true, oldStaff.message);
  env.as('secretariat@unisza.edu.my');
  const created = env.call('createLeaveRecord', {
    staffId: oldStaff.data.staffId, leaveTypeCode: 'AL', startDate: today, endDate: today,
    approvalStatus: 'APPROVED', sourceType: 'PHYSICAL_WHITEBOARD_MIGRATION', verificationStatus: 'UNVERIFIED'
  });
  assert.equal(created.success, true, created.message);
  const merged = env.call('mergeStaff', { sourceStaffId: oldStaff.data.staffId, targetStaffId: env.staff.staff1.staffId, reason: 'Duplicate name cleanup' });
  assert.equal(merged.success, true, merged.message);
  assert.equal(merged.data.movedLeaveRecords, 1);
  const ss = env.call('openDb_');
  const sourceRow = env.call('readTableObjects_', ss, 'Staff').find(s => s.staff_id === oldStaff.data.staffId);
  assert.equal(sourceRow.active, 'false');
  env.as('manager@unisza.edu.my');
  const cal = env.call('getCalendarEvents', { anchorDate: today });
  assert.equal(cal.success, true, cal.message);
  const ev = cal.data.events.find(e => e.leaveId === created.data.leaveId);
  assert.ok(ev, 'calendar event should remain after merge');
  assert.equal(ev.staffId, env.staff.staff1.staffId);
  assert.equal(ev.staffDisplayName, 'DR. EXAMPLE BIN AHMAD');
  env.as('secretariat@unisza.edu.my');
  const audit = env.call('listAuditLog', { action: 'MERGE_STAFF' });
  assert.equal(audit.success, true);
  assert.equal(audit.data.items.length, 1);
});
