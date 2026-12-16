'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGasEnv } = require('../helpers/mock-gas');
const { fixtures } = require('../fixtures/emails');

const env = createGasEnv();
function parse(fixture, options) {
  return env.call('parseEmailNotification_', Object.assign({}, fixture, {
    mailboxId: 'owner@unisza.edu.my',
    options: Object.assign({ genericLeaveTypeMapping: '', enableUnverifiedTemplates: false }, options || {})
  }));
}

test('Pattern A — standard leave application', () => {
  const r = parse(fixtures.patternA_application);
  assert.equal(r.staffName, 'DR. EXAMPLE BIN AHMAD');
  assert.equal(r.startDate, '2026-12-15');
  assert.equal(r.endDate, '2026-12-15');
  assert.equal(r.approvalStatus, 'PENDING');
  assert.equal(r.notificationType, 'APPLICATION');
  assert.equal(r.leaveCategory, 'UNKNOWN');
  assert.equal(r.validationResult, 'VALID');
  assert.equal(r.detectedTemplate, 'LEAVE_APPLICATION_STANDARD');
});

test('Pattern B — supported application is not approved', () => {
  const r = parse(fixtures.patternB_supported);
  assert.equal(r.staffName, 'STAFF EXAMPLE');
  assert.equal(r.startDate, '2026-12-17');
  assert.equal(r.endDate, '2026-12-17');
  assert.equal(r.approvalStatus, 'SUPPORTED');
  assert.equal(r.notificationType, 'SUPPORT_NOTIFICATION');
  assert.notEqual(r.approvalStatus, 'APPROVED');
});

test('Pattern C — information-only notification stays UNKNOWN', () => {
  const r = parse(fixtures.patternC_information_only);
  assert.equal(r.notificationType, 'INFORMATION_ONLY');
  assert.equal(r.approvalStatus, 'UNKNOWN');
  assert.equal(r.staffName, 'STAFF EXAMPLE');
  assert.equal(r.startDate, '2026-12-17');
});

test('Amendment V2 — verified bilingual information-only creates one canonical event', () => {
  const r = parse(fixtures.amendment_info_only_bilingual);
  assert.equal(r.staffName, 'STAFF EXAMPLE');
  assert.equal(r.startDate, '2026-12-06');
  assert.equal(r.endDate, '2026-12-06');
  assert.equal(r.approvalStatus, 'UNKNOWN');
  assert.equal(r.notificationType, 'INFORMATION_ONLY');
  assert.equal(r.validationResult, 'VALID');
  assert.equal(r.languages, 'BILINGUAL');
});

test('Pattern D — approved leave (Malay)', () => {
  const r = parse(fixtures.patternD_approved);
  assert.equal(r.staffName, 'DR. EXAMPLE BIN AHMAD');
  assert.equal(r.approvalStatus, 'APPROVED');
  assert.equal(r.startDate, '2026-12-22');
  assert.equal(r.endDate, '2026-12-22');
  assert.equal(r.notificationType, 'APPROVAL_NOTIFICATION');
});

test('Pattern D — approved leave (English)', () => {
  const r = parse(fixtures.patternD_approved_english);
  assert.equal(r.staffName, 'DR. EXAMPLE BIN AHMAD');
  assert.equal(r.approvalStatus, 'APPROVED');
  assert.equal(r.startDate, '2026-12-22');
});

test('Pattern E — emergency leave is pending and not info-only', () => {
  const r = parse(fixtures.patternE_emergency);
  assert.equal(r.staffName, 'DR. EXAMPLE');
  assert.equal(r.leaveCategory, 'EL');
  assert.equal(r.startDate, '2026-11-22');
  assert.equal(r.approvalStatus, 'PENDING');
  assert.equal(r.notificationType, 'APPLICATION');
});

test('Pattern F — CTR application with date range and two-digit year', () => {
  const r = parse(fixtures.patternF_ctr_application);
  assert.equal(r.leaveCategory, 'CTR');
  assert.equal(r.leaveSubtype, 'CUTI MENGAMBIL PEPERIKSAAN');
  assert.equal(r.startDate, '2026-11-18');
  assert.equal(r.endDate, '2026-11-18');
  assert.equal(r.approvalStatus, 'PENDING');
  assert.equal(r.staffName, 'STAFF EXAMPLE');
  assert.equal(r.validationResult, 'VALID');
});

test('Pattern G — CTR approval updates category and status', () => {
  const r = parse(fixtures.patternG_ctr_approved);
  assert.equal(r.leaveCategory, 'CTR');
  assert.equal(r.leaveSubtype, 'CUTI MENGAMBIL PEPERIKSAAN');
  assert.equal(r.approvalStatus, 'APPROVED');
  assert.equal(r.startDate, '2026-11-18');
  assert.equal(r.endDate, '2026-11-18');
});

test('HTML notification is parsed and bilingual content deduplicated', () => {
  const r = parse(fixtures.html_bilingual_info_only);
  assert.equal(r.staffName, 'STAFF EXAMPLE');
  assert.equal(r.startDate, '2026-12-06');
  assert.equal(r.notificationType, 'INFORMATION_ONLY');
  assert.equal(r.approvalStatus, 'UNKNOWN');
  assert.equal(r.validationResult, 'VALID');
});

test('Extra whitespace and slash dates are handled', () => {
  const r = parse(fixtures.whitespace_and_slash_dates);
  assert.equal(r.staffName, 'DR. EXAMPLE BIN AHMAD');
  assert.equal(r.startDate, '2026-12-15');
  assert.equal(r.approvalStatus, 'PENDING');
});

test('Two-digit year resolves against notification context', () => {
  const r = parse(fixtures.two_digit_year);
  assert.equal(r.startDate, '2026-12-05');
  assert.equal(r.validationResult, 'VALID');
});

test('Ambiguous two-digit year is flagged for review rather than silently assigning century', () => {
  const r = parse(fixtures.ambiguous_two_digit_year);
  assert.equal(r.validationResult, 'REVIEW_REQUIRED');
  assert.ok(r.reviewReasons.includes('YEAR_AMBIGUOUS'));
});

test('Invalid date is rejected strictly', () => {
  const r = parse(fixtures.invalid_date);
  assert.equal(r.validationResult, 'REVIEW_REQUIRED');
  assert.ok(r.reviewReasons.includes('INVALID_DATE'));
  assert.equal(r.startDate, '');
});

test('Unknown template enters review queue reasons', () => {
  const r = parse(fixtures.unknown_template);
  assert.equal(r.detectedTemplate, 'UNKNOWN');
  assert.equal(r.validationResult, 'REVIEW_REQUIRED');
  assert.ok(r.reviewReasons.includes('UNKNOWN_NOTIFICATION_TEMPLATE'));
});

test('Quoted earlier approval does not establish approval', () => {
  const r = parse(fixtures.quoted_earlier_approval);
  assert.equal(r.approvalStatus, 'UNKNOWN');
  assert.equal(r.notificationType, 'INFORMATION_ONLY');
});

test('Negated approval phrase is not treated as approved', () => {
  const r = parse(fixtures.negated_approval_phrase);
  assert.notEqual(r.approvalStatus, 'APPROVED');
  assert.equal(r.validationResult, 'REVIEW_REQUIRED');
});

test('Conditional approval phrase is not treated as approved', () => {
  const r = parse(fixtures.conditional_approval_phrase);
  assert.notEqual(r.approvalStatus, 'APPROVED');
});

test('Bilingual disagreement is routed to review', () => {
  const r = parse(fixtures.bilingual_mismatch);
  assert.equal(r.validationResult, 'REVIEW_REQUIRED');
  assert.ok(r.reviewReasons.includes('BILINGUAL_MISMATCH'));
});

test('Explicit approval with info-only footer remains approved', () => {
  const r = parse(fixtures.info_only_with_approval);
  assert.equal(r.approvalStatus, 'APPROVED');
  assert.equal(r.notificationType, 'APPROVAL_NOTIFICATION');
});

test('Verified generic mapping classifies generic PERMOHONAN CUTI', () => {
  const r = parse(fixtures.patternA_application, { genericLeaveTypeMapping: 'AL' });
  assert.equal(r.leaveCategory, 'AL');
});

test('CTR multi-day range preserves start and end dates', () => {
  const r = parse(fixtures.ctr_range_multi_day);
  assert.equal(r.startDate, '2026-12-20');
  assert.equal(r.endDate, '2026-12-22');
  assert.equal(r.leaveCategory, 'CTR');
  assert.equal(r.leaveSubtype, 'KURSUS KHAS');
});

test('Rejection/cancellation extension templates stay review-only until enabled', () => {
  const email = {
    messageId: 'msg-rej-1', threadId: 'th-rej', subject: 'PERMOHONAN CUTI STAFF EXAMPLE',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: '2026-12-01T01:00:00.000Z',
    bodyText: 'Permohonan Cuti anda pada tarikh 22-12-2026 telah ditolak.'
  };
  const disabled = parse(email, { enableUnverifiedTemplates: false });
  assert.equal(disabled.detectedTemplate, 'UNKNOWN');
  assert.ok(disabled.reviewReasons.includes('UNKNOWN_NOTIFICATION_TEMPLATE'));
  const enabled = parse(email, { enableUnverifiedTemplates: true });
  assert.equal(enabled.approvalStatus, 'REJECTED');
  assert.equal(enabled.notificationType, 'REJECTION_NOTIFICATION');
});

test('Fingerprint is deterministic for same canonical fields', () => {
  const a = parse(fixtures.patternA_application);
  const b = parse(Object.assign({}, fixtures.patternA_application, { messageId: 'msg-a-2' }));
  assert.equal(a.deduplicationFingerprint, b.deduplicationFingerprint);
  assert.notEqual(a.messageFingerprint, b.messageFingerprint);
});
