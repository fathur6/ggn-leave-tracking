'use strict';
const { createGasEnv } = require('./mock-gas');

function createScenario(options = {}) {
  const env = createGasEnv({
    props: {
      SPREADSHEET_ID: 'test-spreadsheet',
      ADMIN_EMAILS: options.adminEmail || 'owner@unisza.edu.my',
      GMAIL_MAILBOX: 'owner@unisza.edu.my',
      GMAIL_SENDER_ALLOWLIST: 'ecuti-notify@example.unisza.edu.my',
      GMAIL_LABEL: options.label || 'GGN/Leave',
      ALLOWED_DOMAIN: 'unisza.edu.my'
    },
    activeEmail: options.adminEmail || 'owner@unisza.edu.my',
    effectiveEmail: options.adminEmail || 'owner@unisza.edu.my',
    gmailProfileEmail: 'owner@unisza.edu.my',
    gmailAuthorized: options.gmailAuthorized !== false
  });
  env.as(options.adminEmail || 'owner@unisza.edu.my');
  env.setEffectiveEmail(options.adminEmail || 'owner@unisza.edu.my');
  const init = env.call('initializeDatabase');
  if (!init.success) throw new Error('Database init failed: ' + init.message);
  const units = env.call('getUnits_', env.call('openDb_'));
  const unitByCode = {};
  units.forEach((u, i) => { unitByCode[i] = u; });
  const adminEmail = options.adminEmail || 'owner@unisza.edu.my';
  const staff1 = env.addStaff({
    fullName: 'DR. EXAMPLE BIN AHMAD', displayName: 'DR. EXAMPLE BIN AHMAD', staffNumber: 'S-001',
    email: 'example.ahmad@unisza.edu.my', designation: 'Pensyarah', unitId: units[2].unit_id, displayOrder: 1,
    aliases: ['DR. EXAMPLE AHMAD', 'EXAMPLE AHMAD']
  });
  const staff2 = env.addStaff({
    fullName: 'STAFF EXAMPLE', displayName: 'STAFF EXAMPLE', staffNumber: 'S-002',
    email: 'staff.example@unisza.edu.my', designation: 'Pentadbir', unitId: units[1].unit_id, displayOrder: 2,
    aliases: ['STAFF EX']
  });
  const staff3 = env.addStaff({
    fullName: 'DR. EXAMPLE', displayName: 'DR. EXAMPLE', staffNumber: 'S-003',
    email: 'dr.example@unisza.edu.my', designation: 'Pensyarah', unitId: units[2].unit_id, displayOrder: 3,
    aliases: []
  });
  const staff4 = env.addStaff({
    fullName: 'NUR SAMPLE BINTI ALI', displayName: 'NUR SAMPLE', staffNumber: 'S-004',
    email: 'nur.sample@unisza.edu.my', designation: 'Pegawai', unitId: units[0].unit_id, displayOrder: 4,
    aliases: ['NUR SAMPLE']
  });
  env.addUser('secretariat@unisza.edu.my', 'LEAVE_SECRETARIAT', true);
  env.addUser('manager@unisza.edu.my', 'MANAGEMENT', true);
  env.addUser('staff@unisza.edu.my', 'STAFF', true, { staffId: staff2.staffId, unitId: staff2.unitId });
  env.addUser('display@unisza.edu.my', 'DISPLAY_MODE', true);
  env.addUser('inactive@unisza.edu.my', 'LEAVE_SECRETARIAT', false);
  env.staff = { staff1, staff2, staff3, staff4 };
  env.units = units;
  env.adminEmail = adminEmail;
  env.setEffectiveEmail('owner@unisza.edu.my');
  env.as(adminEmail);
  return env;
}

function makeParsed(env, overrides) {
  const base = {
    sourceMessageId: 'msg-test-1',
    sourceThreadId: 'th-test-1',
    sourceMailboxId: 'owner@unisza.edu.my',
    notificationTimestamp: '2026-12-01T01:00:00.000Z',
    parserVersion: '1.0.0',
    detectedTemplate: 'LEAVE_APPLICATION_STANDARD',
    staffName: 'STAFF EXAMPLE',
    matchedStaffId: env.staff.staff2.staffId,
    leaveCategory: 'UNKNOWN',
    leaveSubtype: '',
    startDate: '2026-12-17',
    endDate: '2026-12-17',
    approvalStatus: 'PENDING',
    notificationType: 'APPLICATION',
    externalReference: '',
    validationResult: 'VALID',
    reviewReasons: [],
    deduplicationFingerprint: 'fp-default',
    sourceTextExcerpt: 'synthetic excerpt'
  };
  return Object.assign(base, overrides || {});
}

function addEventBaseline(env) {
  // no-op helper for readability
  return env;
}

module.exports = { createScenario, makeParsed, addEventBaseline };
