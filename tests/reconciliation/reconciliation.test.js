'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createScenario, makeParsed } = require('../helpers/scenario');
const { fixtures } = require('../fixtures/emails');

function reconcile(env, overrides) {
  const ss = env.call('openDb_');
  const parsed = makeParsed(env, overrides);
  return env.call('reconcileParsedEmail_', ss, parsed, { actorEmail: env.adminEmail, requestId: 'req-test' });
}
function leaves(env) {
  const ss = env.call('openDb_');
  return env.call('readTableObjects_', ss, 'Leave_Records');
}
function events(env) {
  const ss = env.call('openDb_');
  return env.call('readTableObjects_', ss, 'Leave_Events');
}
function reviews(env) {
  const ss = env.call('openDb_');
  return env.call('readTableObjects_', ss, 'Review_Queue');
}
function normaliseMessage(env, fixture) {
  const opts = Object.assign({}, fixture);
  if (!opts.dateIso && opts.notificationTimestamp) opts.dateIso = opts.notificationTimestamp;
  return env.call('normaliseGmailMessage_', env.makeGmailMessage(opts));
}

test('Automatic information-only notification creates an ACTIVE leave record without routine review', () => {
  const env = createScenario();
  const msg = normaliseMessage(env, fixtures.amendment_info_only_bilingual);
  const result = env.call('processNormalisedGmailMessage_', env.call('openDb_'), msg, {
    actorEmail: env.adminEmail, mailboxId: 'owner@unisza.edu.my', requestId: 'req-sync-1'
  });
  assert.equal(result.outcome, 'CREATED');
  const rows = leaves(env);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].tracking_status, 'ACTIVE');
  assert.equal(rows[0].approval_status, 'APPROVED');
  assert.equal(rows[0].notification_type, 'INFORMATION_ONLY');
  assert.equal(rows[0].source_type, 'GMAIL_AUTO');
  assert.equal(rows[0].start_date, '2026-12-06');
  assert.equal(rows[0].end_date, '2026-12-06');
  assert.equal(rows[0].staff_id, env.staff.staff2.staffId);
  assert.equal(reviews(env).length, 0);
  // Leave date is 06-12-2026, not the email received date 10-12-2026
  assert.notEqual(rows[0].start_date, '2026-12-10');
});

test('Processing the same email/message twice does not create duplicate records or events', () => {
  const env = createScenario();
  const ss = env.call('openDb_');
  const msg = normaliseMessage(env, fixtures.patternC_information_only);
  const first = env.call('processNormalisedGmailMessage_', ss, msg, { actorEmail: env.adminEmail, mailboxId: 'owner@unisza.edu.my' });
  const second = env.call('processNormalisedGmailMessage_', ss, msg, { actorEmail: env.adminEmail, mailboxId: 'owner@unisza.edu.my' });
  assert.equal(first.outcome, 'CREATED');
  assert.equal(second.outcome, 'DUPLICATE');
  assert.equal(leaves(env).length, 1);
  assert.equal(events(env).length, 1);
});

test('Processing the same Gmail thread twice with distinct messages keeps independent events', () => {
  const env = createScenario();
  const ss = env.call('openDb_');
  const msg1 = normaliseMessage(env, Object.assign({}, fixtures.patternA_application, { messageId: 'm1', threadId: 'thread-same' }));
  const msg2 = normaliseMessage(env, Object.assign({}, fixtures.patternA_application, { messageId: 'm2', threadId: 'thread-same', bodyText: 'Terdapat permohonan cuti dari: DR. EXAMPLE BIN AHMAD pada 16-12-2026.\n\nSila log masuk ke Sistem E-Cuti.' }));
  const r1 = env.call('processNormalisedGmailMessage_', ss, msg1, { actorEmail: env.adminEmail, mailboxId: 'owner@unisza.edu.my' });
  const r2 = env.call('processNormalisedGmailMessage_', ss, msg2, { actorEmail: env.adminEmail, mailboxId: 'owner@unisza.edu.my' });
  assert.equal(r1.outcome, 'CREATED');
  assert.equal(r2.outcome, 'CREATED');
  assert.equal(leaves(env).length, 2);
});

test('Application then approval email treats the leave as approved on arrival and preserves event history', () => {
  const env = createScenario();
  const first = reconcile(env, { sourceMessageId: 'm-app-1', deduplicationFingerprint: 'fp-app', approvalStatus: 'PENDING', notificationType: 'APPLICATION' });
  assert.equal(first.outcome, 'CREATED');
  assert.equal(leaves(env)[0].approval_status, 'APPROVED');
  const approval = reconcile(env, {
    sourceMessageId: 'm-appr-1', deduplicationFingerprint: 'fp-appr', approvalStatus: 'APPROVED',
    notificationType: 'APPROVAL_NOTIFICATION', detectedTemplate: 'LEAVE_APPROVED',
    notificationTimestamp: '2026-12-02T01:00:00.000Z'
  });
  assert.equal(approval.outcome, 'DUPLICATE');
  assert.equal(approval.resultCode, 'DUPLICATE_STATUS');
  assert.equal(approval.leaveId, first.leaveId);
  const rows = leaves(env);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].leave_id, first.leaveId);
  assert.equal(rows[0].approval_status, 'APPROVED');
  assert.equal(rows[0].first_notification_at, '2026-12-01T01:00:00.000Z');
  assert.equal(events(env).length, 2);
  assert.equal(events(env).map(e => e.processing_result).sort().join(','), 'DUPLICATE_STATUS,RECORD_CREATED');
  assert.equal(events(env).find(e => e.source_message_id === 'm-app-1').extracted_status, 'PENDING');
  assert.equal(events(env).find(e => e.source_message_id === 'm-appr-1').extracted_status, 'APPROVED');
});

test('Approval processed before the application is not downgraded by an older pending email', () => {
  const env = createScenario();
  const approval = reconcile(env, { sourceMessageId: 'm-appr-first', deduplicationFingerprint: 'fp-appr', approvalStatus: 'APPROVED', notificationType: 'APPROVAL_NOTIFICATION', notificationTimestamp: '2026-12-05T01:00:00.000Z' });
  assert.equal(approval.outcome, 'CREATED');
  const olderPending = reconcile(env, { sourceMessageId: 'm-pending-later', deduplicationFingerprint: 'fp-pending', approvalStatus: 'PENDING', notificationType: 'APPLICATION', notificationTimestamp: '2026-12-01T01:00:00.000Z' });
  assert.equal(olderPending.outcome, 'DUPLICATE');
  assert.equal(olderPending.resultCode, 'DUPLICATE_STATUS');
  const rows = leaves(env);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].approval_status, 'APPROVED');
  assert.equal(events(env).length, 2);
});

test('Older pending email processed after approval preserves APPROVED status', () => {
  const env = createScenario();
  reconcile(env, { sourceMessageId: 'a1', deduplicationFingerprint: 'fp-a', approvalStatus: 'APPROVED', notificationType: 'APPROVAL_NOTIFICATION' });
  const result = reconcile(env, { sourceMessageId: 'a2', deduplicationFingerprint: 'fp-p', approvalStatus: 'PENDING', notificationType: 'APPLICATION', notificationTimestamp: '2026-11-30T01:00:00.000Z' });
  assert.equal(result.outcome, 'DUPLICATE');
  assert.equal(result.resultCode, 'DUPLICATE_STATUS');
  assert.equal(leaves(env)[0].approval_status, 'APPROVED');
});

test('Information-only notification keeps leave auto-approved and never downgrades the record', () => {
  const env = createScenario();
  reconcile(env, { sourceMessageId: 'm1', deduplicationFingerprint: 'fp-pending', approvalStatus: 'PENDING', notificationType: 'APPLICATION' });
  const info = reconcile(env, { sourceMessageId: 'm2', deduplicationFingerprint: 'fp-info', approvalStatus: 'UNKNOWN', notificationType: 'INFORMATION_ONLY', detectedTemplate: 'LEAVE_INFORMATION_ONLY' });
  assert.equal(info.outcome, 'DUPLICATE');
  assert.equal(leaves(env)[0].approval_status, 'APPROVED');
  assert.equal(events(env).length, 2);
});

test('Info-only email creates an active auto-approved record automatically and later approval is duplicate history', () => {
  const env = createScenario();
  const info = reconcile(env, { sourceMessageId: 'm-info', deduplicationFingerprint: 'fp-info', approvalStatus: 'UNKNOWN', notificationType: 'INFORMATION_ONLY' });
  assert.equal(info.outcome, 'CREATED');
  assert.equal(leaves(env)[0].approval_status, 'APPROVED');
  assert.equal(leaves(env)[0].tracking_status, 'ACTIVE');
  const appr = reconcile(env, { sourceMessageId: 'm-appr', deduplicationFingerprint: 'fp-appr', approvalStatus: 'APPROVED', notificationType: 'APPROVAL_NOTIFICATION' });
  assert.equal(appr.outcome, 'DUPLICATE');
  assert.equal(leaves(env).length, 1);
  assert.equal(leaves(env)[0].approval_status, 'APPROVED');
});

test('Forwarded and direct copies with different message IDs do not create duplicate visible records', () => {
  const env = createScenario();
  const a = reconcile(env, { sourceMessageId: 'copy-1', deduplicationFingerprint: 'fp-copy', notificationTimestamp: '2026-12-01T01:00:00.000Z' });
  const b = reconcile(env, { sourceMessageId: 'copy-2', deduplicationFingerprint: 'fp-copy', notificationTimestamp: '2026-12-01T03:00:00.000Z' });
  assert.equal(a.outcome, 'CREATED');
  assert.equal(b.outcome, 'DUPLICATE');
  assert.equal(b.resultCode, 'DUPLICATE_COPY');
  assert.equal(leaves(env).length, 1);
  assert.equal(events(env).length, 2);
});

test('Repeated identical-subject notification beyond copy window is recorded as duplicate status history', () => {
  const env = createScenario();
  reconcile(env, { sourceMessageId: 'same-subject-1', deduplicationFingerprint: 'fp-same', notificationTimestamp: '2026-12-01T01:00:00.000Z' });
  const second = reconcile(env, { sourceMessageId: 'same-subject-2', deduplicationFingerprint: 'fp-same', notificationTimestamp: '2026-12-20T01:00:00.000Z' });
  assert.equal(second.outcome, 'DUPLICATE');
  assert.equal(second.resultCode, 'DUPLICATE_STATUS');
  assert.equal(leaves(env).length, 1);
  assert.equal(leaves(env)[0].approval_status, 'APPROVED');
});

test('Overlapping date ranges enter the review queue', () => {
  const env = createScenario();
  reconcile(env, { sourceMessageId: 'ov-1', startDate: '2026-12-17', endDate: '2026-12-17', deduplicationFingerprint: 'fp-ov1' });
  const overlap = reconcile(env, { sourceMessageId: 'ov-2', startDate: '2026-12-17', endDate: '2026-12-19', deduplicationFingerprint: 'fp-ov2' });
  assert.equal(overlap.outcome, 'REVIEW');
  assert.equal(overlap.resultCode, 'OVERLAPPING_LEAVE_APPLICATIONS');
});

test('Conflicting terminal statuses route to review without changing the record', () => {
  const env = createScenario();
  reconcile(env, { sourceMessageId: 'term-1', approvalStatus: 'APPROVED', notificationType: 'APPROVAL_NOTIFICATION', deduplicationFingerprint: 'fp-approved' });
  const reject = reconcile(env, { sourceMessageId: 'term-2', approvalStatus: 'REJECTED', notificationType: 'REJECTION_NOTIFICATION', deduplicationFingerprint: 'fp-rejected', notificationTimestamp: '2026-12-03T01:00:00.000Z' });
  assert.equal(reject.outcome, 'REVIEW');
  assert.equal(reject.resultCode, 'CONFLICTING_APPROVAL_STATUS');
  assert.equal(leaves(env)[0].approval_status, 'APPROVED');
});

test('Manual override is never silently overwritten by automated ingestion', () => {
  const env = createScenario();
  reconcile(env, { sourceMessageId: 'mo-1', deduplicationFingerprint: 'fp-mo1' });
  const ss = env.call('openDb_');
  const leave = env.call('readTableObjects_', ss, 'Leave_Records')[0];
  env.call('updateTableRow_', ss, 'Leave_Records', env.call('readTable_', ss, 'Leave_Records')[0].__row, { manual_override: 'true', restricted_note: 'Corrected by secretariat' });
  const approval = reconcile(env, { sourceMessageId: 'mo-2', deduplicationFingerprint: 'fp-mo2', approvalStatus: 'APPROVED', notificationType: 'APPROVAL_NOTIFICATION' });
  assert.equal(approval.outcome, 'REVIEW');
  assert.equal(approval.resultCode, 'MANUAL_AUTOMATIC_CONFLICT');
  assert.equal(leaves(env)[0].approval_status, 'APPROVED');
});

test('Manual cancellation creates tombstone; reprocessing original email does not restore cancelled leave', () => {
  const env = createScenario();
  const created = reconcile(env, { sourceMessageId: 'cancel-1', deduplicationFingerprint: 'fp-cancel1', startDate: '2026-12-17', endDate: '2026-12-17' });
  env.as('secretariat@unisza.edu.my');
  const cancel = env.call('cancelLeaveRecord', { leaveId: created.leaveId, expectedVersion: 1, scope: 'ENTIRE', reason: 'Staff cancelled leave' });
  assert.equal(cancel.success, true);
  assert.equal(cancel.data.trackingStatus, 'CANCELLED');
  assert.equal(leaves(env)[0].tracking_status, 'CANCELLED');
  const tombstones = env.call('readTableObjects_', env.call('openDb_'), 'Cancellation_Registry');
  assert.equal(tombstones.length, 1);
  assert.equal(tombstones[0].status, 'ACTIVE');

  // Reprocess the original application notification (same message + a new forwarded copy)
  env.as(env.adminEmail);
  const replaySame = reconcile(env, { sourceMessageId: 'cancel-1', deduplicationFingerprint: 'fp-cancel1' });
  assert.equal(replaySame.outcome, 'IGNORED');
  const replayCopy = reconcile(env, { sourceMessageId: 'cancel-copy-2', deduplicationFingerprint: 'fp-cancel1', notificationTimestamp: '2026-12-02T01:00:00.000Z' });
  assert.equal(replayCopy.outcome, 'IGNORED');
  assert.equal(replayCopy.resultCode, 'TOMBSTONE_BLOCKED');

  // Older approval notification arriving later must not restore cancelled leave
  const lateApproval = reconcile(env, { sourceMessageId: 'cancel-appr-3', deduplicationFingerprint: 'fp-cancel-appr', approvalStatus: 'APPROVED', notificationType: 'APPROVAL_NOTIFICATION', notificationTimestamp: '2026-12-03T01:00:00.000Z' });
  assert.equal(lateApproval.outcome, 'IGNORED');
  const activeLeaves = leaves(env).filter(l => l.tracking_status === 'ACTIVE');
  assert.equal(activeLeaves.length, 0);
});

test('Legitimate new application after cancellation is tracked separately', () => {
  const env = createScenario();
  const created = reconcile(env, { sourceMessageId: 'new-1', notificationTimestamp: '2026-12-01T01:00:00.000Z' });
  env.as('secretariat@unisza.edu.my');
  const cancel = env.call('cancelLeaveRecord', { leaveId: created.leaveId, expectedVersion: 1, scope: 'ENTIRE', reason: 'Cancelled' });
  assert.equal(cancel.success, true);
  env.as(env.adminEmail);
  const fresh = reconcile(env, { sourceMessageId: 'new-app-after-cancel', deduplicationFingerprint: 'fp-new-app', notificationTimestamp: new Date(Date.now() + 3600000).toISOString() });
  assert.equal(fresh.outcome, 'CREATED');
  assert.notEqual(fresh.leaveId, created.leaveId);
  const rows = leaves(env);
  assert.equal(rows.length, 2);
  assert.equal(rows.filter(l => l.tracking_status === 'ACTIVE').length, 1);
});

test('Partial cancellation preserves unaffected dates and blocks restoration of cancelled dates', () => {
  const env = createScenario();
  const created = reconcile(env, { sourceMessageId: 'partial-1', startDate: '2026-12-20', endDate: '2026-12-22', deduplicationFingerprint: 'fp-partial-1' });
  env.as('secretariat@unisza.edu.my');
  const cancel = env.call('cancelLeaveRecord', { leaveId: created.leaveId, expectedVersion: 1, scope: 'DATES', dates: ['2026-12-21'], reason: 'Cancel middle day' });
  assert.equal(cancel.success, true);
  assert.deepEqual(cancel.data.remainingDates, ['2026-12-20', '2026-12-22']);
  const row = leaves(env)[0];
  assert.equal(row.tracking_status, 'ACTIVE');
  assert.equal(row.start_date, '2026-12-20');
  assert.equal(row.end_date, '2026-12-22');
  assert.deepEqual(JSON.parse(row.cancelled_dates), ['2026-12-21']);

  // Later approval updates status but must not restore the cancelled date
  env.as(env.adminEmail);
  const approval = reconcile(env, { sourceMessageId: 'partial-appr', startDate: '2026-12-20', endDate: '2026-12-22', approvalStatus: 'APPROVED', notificationType: 'APPROVAL_NOTIFICATION', deduplicationFingerprint: 'fp-partial-appr', notificationTimestamp: '2026-12-03T01:00:00.000Z' });
  assert.equal(approval.outcome, 'DUPLICATE');
  const updated = leaves(env)[0];
  assert.equal(updated.approval_status, 'APPROVED');
  assert.deepEqual(JSON.parse(updated.cancelled_dates), ['2026-12-21']);
});

test('Restoring cancelled leave requires confirmation, is audited and updates tombstones', () => {
  const env = createScenario();
  const created = reconcile(env, { sourceMessageId: 'restore-1', deduplicationFingerprint: 'fp-restore' });
  env.as('secretariat@unisza.edu.my');
  const cancel = env.call('cancelLeaveRecord', { leaveId: created.leaveId, expectedVersion: 1, scope: 'ENTIRE', reason: 'Mistake' });
  assert.equal(cancel.success, true);
  const noConfirm = env.call('restoreCancelledLeave', { leaveId: created.leaveId, reason: 'Wrong cancellation', confirm: false });
  assert.equal(noConfirm.success, false);
  const noReason = env.call('restoreCancelledLeave', { leaveId: created.leaveId, reason: '', confirm: true });
  assert.equal(noReason.success, false);
  const restored = env.call('restoreCancelledLeave', { leaveId: created.leaveId, reason: 'Cancelled in error', confirm: true, expectedVersion: 2 });
  assert.equal(restored.success, true);
  assert.equal(restored.data.trackingStatus, 'ACTIVE');
  const ss = env.call('openDb_');
  const tomb = env.call('readTableObjects_', ss, 'Cancellation_Registry')[0];
  assert.equal(tomb.status, 'RESTORED');
  assert.equal(tomb.restored_by, 'secretariat@unisza.edu.my');
  const auditRows = env.call('readTableObjects_', ss, 'Audit_Log');
  assert.ok(auditRows.some(a => a.action === 'RESTORE_CANCELLED_LEAVE' && a.reason === 'Cancelled in error'));
});

test('Full pipeline: Gmail sync creates automatic records, updates on approval and skips duplicates', () => {
  const env = createScenario();
  const t1 = new Date('2026-12-01T01:00:00.000Z').getTime();
  const t2 = new Date('2026-12-02T01:00:00.000Z').getTime();
  env.gmailStore.messages.push(env.makeGmailMessage({
    id: 'gmail-app-1', threadId: 'th-1', from: 'ecuti-notify@example.unisza.edu.my', subject: 'PERMOHONAN CUTI STAFF EXAMPLE',
    bodyText: 'Terdapat permohonan cuti dari: STAFF EXAMPLE pada 17-12-2026.\n\nUntuk makluman pihak tuan/puan sahaja.',
    dateIso: new Date(t1).toISOString(), internalDateMs: t1
  }));
  env.gmailStore.messages.push(env.makeGmailMessage({
    id: 'gmail-appr-1', threadId: 'th-2', from: 'ecuti-notify@example.unisza.edu.my', subject: 'PERMOHONAN CUTI STAFF EXAMPLE',
    bodyText: 'Permohonan Cuti anda pada tarikh 17-12-2026 TELAH DILULUSKAN.',
    dateIso: new Date(t2).toISOString(), internalDateMs: t2
  }));
  env.as('owner@unisza.edu.my'); env.setEffectiveEmail('owner@unisza.edu.my');
  const first = env.call('runSyncNow');
  assert.equal(first.success, true, first.message);
  assert.equal(first.data.status, 'SUCCESS');
  assert.equal(first.data.recordsCreated, 1);
  assert.equal(first.data.recordsUpdated, 0);
  const rows = leaves(env);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].approval_status, 'APPROVED');
  assert.equal(rows[0].start_date, '2026-12-17');
  assert.equal(rows[0].source_type, 'GMAIL_AUTO');
  // Second run skips processed messages
  const second = env.call('runSyncNow');
  assert.equal(second.success, true);
  assert.equal(second.data.duplicatesSkipped, 2);
  assert.equal(leaves(env).length, 1);
  assert.equal(events(env).length, 2);
});

test('Unexpected sender and manually forwarded notifications are sent to review, not auto-imported', () => {
  const env = createScenario();
  const msg1 = normaliseMessage(env, Object.assign({}, fixtures.patternA_application, { messageId: 'unexpected-1', from: 'unknown@example.com' }));
  const r1 = env.call('processNormalisedGmailMessage_', env.call('openDb_'), msg1, { actorEmail: env.adminEmail, mailboxId: 'owner@unisza.edu.my' });
  assert.equal(r1.outcome, 'REVIEW');
  assert.equal(r1.resultCode, 'UNEXPECTED_SENDER');
  const msg2 = normaliseMessage(env, Object.assign({}, fixtures.patternA_application, { messageId: 'manual-fwd-1', bodyText: '---------- Forwarded message ---------\nFrom: ecuti-notify@example.unisza.edu.my\nSubject: PERMOHONAN CUTI DR. EXAMPLE BIN AHMAD\n\n' + fixtures.patternA_application.bodyText }));
  const r2 = env.call('processNormalisedGmailMessage_', env.call('openDb_'), msg2, { actorEmail: env.adminEmail, mailboxId: 'owner@unisza.edu.my' });
  assert.equal(r2.outcome, 'REVIEW');
  assert.equal(r2.resultCode, 'MANUAL_FORWARDED_MESSAGE');
  assert.equal(leaves(env).length, 0);
  assert.equal(reviews(env).length, 2);
});

test('Unknown staff and ambiguous dates enter review queue', () => {
  const env = createScenario();
  const ss = env.call('openDb_');
  const unknownStaff = normaliseMessage(env, Object.assign({}, fixtures.patternA_application, { messageId: 'unknown-staff-1', bodyText: 'Terdapat permohonan cuti dari: UNKNOWN PERSON XYZ pada 15-12-2026.' }));
  const r1 = env.call('processNormalisedGmailMessage_', ss, unknownStaff, { actorEmail: env.adminEmail, mailboxId: 'owner@unisza.edu.my' });
  assert.equal(r1.outcome, 'REVIEW');
  assert.equal(r1.resultCode, 'STAFF_NOT_FOUND');
  const badDate = normaliseMessage(env, Object.assign({}, fixtures.invalid_date, { messageId: 'bad-date-1' }));
  const r2 = env.call('processNormalisedGmailMessage_', ss, badDate, { actorEmail: env.adminEmail, mailboxId: 'owner@unisza.edu.my' });
  assert.equal(r2.outcome, 'REVIEW');
  assert.equal(r2.resultCode, 'INVALID_DATE');
  assert.equal(leaves(env).length, 0);
  assert.equal(reviews(env).length, 2);
});

test('Sync trigger installation keeps one active trigger and validated interval', () => {
  const env = createScenario();
  env.as('secretariat@unisza.edu.my');
  const invalid = env.call('installSyncTrigger', { intervalMinutes: 7 });
  assert.equal(invalid.success, false);
  const first = env.call('installSyncTrigger', { intervalMinutes: 5 });
  assert.equal(first.success, true);
  assert.equal(env.triggers.length, 1);
  const second = env.call('installSyncTrigger', { intervalMinutes: 15 });
  assert.equal(second.success, true);
  assert.equal(env.triggers.length, 1);
  assert.equal(env.triggers[0].minutes, 15);
  env.as('manager@unisza.edu.my');
  const forbidden = env.call('installSyncTrigger', { intervalMinutes: 5 });
  assert.equal(forbidden.success, false);
  assert.equal(forbidden.errorCode, 'FORBIDDEN');
});

test('Sync status reports freshness and does not fabricate exact trigger time', () => {
  const env = createScenario();
  env.as('secretariat@unisza.edu.my');
  env.call('installSyncTrigger', { intervalMinutes: 5 });
  const status = env.call('getSyncStatus');
  assert.equal(status.success, true);
  assert.equal(status.data.trigger.installed, true);
  assert.equal(status.data.trigger.count, 1);
  assert.ok(/approximately/i.test(status.data.nextExpectedWindow));
  assert.equal(status.data.freshness.status, 'NEVER');
});

test('Partial write recovery completes missing event without duplicating the visible record', () => {
  const env = createScenario();
  reconcile(env, { sourceMessageId: 'partial-write-1', deduplicationFingerprint: 'fp-pw1' });
  const ss = env.call('openDb_');
  // Simulate interrupted event write: clear Leave_Events while leaving Leave_Records intact
  const eventsSheet = ss.getSheetByName('Leave_Events'); eventsSheet._data = [eventsSheet._data[0]];
  const repaired = reconcile(env, { sourceMessageId: 'partial-write-1', deduplicationFingerprint: 'fp-pw1' });
  assert.equal(repaired.outcome, 'UPDATED');
  assert.equal(repaired.resultCode, 'RECOVERED_PARTIAL_WRITE');
  assert.equal(leaves(env).length, 1);
  assert.equal(events(env).length, 1);
  assert.equal(events(env)[0].processing_result, 'RECORD_CREATED_RECOVERED');
});

test('Concurrent synchronisation jobs are prevented by the script lock', () => {
  const env = createScenario();
  env.as('owner@unisza.edu.my');
  env.setEffectiveEmail('owner@unisza.edu.my');
  env.setScriptLockAvailable(false);
  const res = env.call('runSyncNow');
  assert.equal(res.success, false);
  assert.equal(res.errorCode, 'SYNC_IN_PROGRESS');
  env.setScriptLockAvailable(true);
  const ok = env.call('runSyncNow');
  assert.equal(ok.success, true);
});

test('Notification date range contained within an existing active multi-day record links automatically', () => {
  const env = createScenario();
  const parent = reconcile(env, { sourceMessageId: 'parent-1', startDate: '2026-12-20', endDate: '2026-12-21', deduplicationFingerprint: 'fp-parent' });
  assert.equal(parent.outcome, 'CREATED');
  const child = reconcile(env, { sourceMessageId: 'child-1', startDate: '2026-12-21', endDate: '2026-12-21', deduplicationFingerprint: 'fp-child' });
  assert.equal(child.outcome, 'DUPLICATE');
  assert.equal(child.leaveId, parent.leaveId);
  assert.equal(leaves(env).length, 1);
  assert.equal(leaves(env)[0].approval_status, 'APPROVED');
  assert.equal(events(env).length, 2);
  assert.equal(reviews(env).length, 0);
});
