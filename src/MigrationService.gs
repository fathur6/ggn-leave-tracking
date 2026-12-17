/**
 * MigrationService — non-destructive, repeatable schema creation/migration
 * and administrator-only onboarding/whiteboard migration helpers.
 */

const MIGRATIONS_ = [
  {
    version: '1',
    description: 'Create base GGN Leave Tracking schema, seed reference data and initial administrator.'
  },
  {
    version: '2',
    description: 'Amendment V2 data migration: derive approval/tracking dimensions and legacy status fields.'
  },
  {
    version: '3',
    description: 'Operational policy: treat incoming e-Cuti notifications and recorded leave as approved automatically; normalise pending/unknown statuses.'
  },
  {
    version: '4',
    description: 'Simplify access control to two levels: Admin and Normal User; migrate legacy role values.'
  },
  {
    version: '5',
    description: 'Provision Normal User access for active staff directory email addresses.'
  }
];

function ensureTable_(ss, tableName, schemaColumns) {
  const columns = schemaColumns || TABLE_SCHEMAS_[tableName] || [];
  let sheet = ss.getSheetByName(tableName);
  let created = false;
  if (!sheet) {
    sheet = ss.insertSheet(tableName);
    created = true;
  }
  const headers = getSheetHeaders_(sheet);
  const headerExists = headers.some(function (h) { return clean_(h) !== ''; });
  const addedColumns = [];
  if (!headerExists) {
    sheet.getRange(1, 1, 1, columns.length).setValues([columns]);
    try {
      sheet.getRange(1, 1, Math.min(1000, Math.max(100, sheet.getMaxRows())), columns.length).setNumberFormat('@');
    } catch (e) { /* formatting is best effort */ }
  } else {
    const existingSet = {};
    headers.forEach(function (h) { if (h) existingSet[h] = true; });
    const missing = columns.filter(function (c) { return !existingSet[c]; });
    if (missing.length) {
      const startCol = headers.length + 1;
      sheet.getRange(1, startCol, 1, missing.length).setValues([missing]);
      try {
        sheet.getRange(1, startCol, Math.min(1000, Math.max(100, sheet.getMaxRows())), missing.length).setNumberFormat('@');
      } catch (e) { /* best effort */ }
      missing.forEach(function (c) { addedColumns.push(c); });
    }
  }
  return { created: created, addedColumns: addedColumns, columns: getSheetHeaders_(sheet) };
}

function seedReferenceDataIfEmpty_(ss) {
  const units = readTable_(ss, 'Units');
  if (!units.length) {
    UNIT_SEED_.forEach(function (u) {
      appendTableRow_(ss, 'Units', {
        unit_id: u.unit_id,
        unit_name_en: u.unit_name_en,
        unit_name_my: u.unit_name_my,
        parent_unit_id: u.parent_unit_id,
        minimum_staff_coverage: u.minimum_staff_coverage,
        display_order: u.display_order,
        active: boolToString_(u.active, 'true')
      });
    });
  }
  const leaveTypes = readTable_(ss, 'Leave_Types');
  if (!leaveTypes.length) {
    LEAVE_TYPE_SEED_.forEach(function (t) {
      appendTableRow_(ss, 'Leave_Types', {
        leave_type_id: t.leave_type_id,
        code: t.code,
        name_en: t.name_en,
        name_my: t.name_my,
        colour_token: t.colour_token,
        affects_physical_availability: boolToString_(t.affects_physical_availability),
        affects_working_availability: boolToString_(t.affects_working_availability),
        visible_to_general: boolToString_(t.visible_to_general),
        is_sensitive: boolToString_(t.is_sensitive),
        requires_manual_verification: boolToString_(t.requires_manual_verification),
        privacy_level: t.privacy_level,
        active: boolToString_(t.active),
        display_order: t.display_order
      });
    });
  }
  const settingsRows = readTable_(ss, 'Settings');
  const existingKeys = {};
  settingsRows.forEach(function (r) { existingKeys[clean_(r.setting_key)] = true; });
  Object.keys(DEFAULT_SETTINGS_).forEach(function (key) {
    if (existingKeys[key]) return;
    const def = DEFAULT_SETTINGS_[key];
    appendTableRow_(ss, 'Settings', {
      setting_key: key,
      setting_value: def.value,
      data_type: def.data_type,
      description: def.description,
      updated_by: 'system',
      updated_at: nowIso_()
    });
  });
}

function ensureInitialAdministrators_(ss, actorEmail) {
  const admins = getConfiguredAdminEmails_();
  if (!admins.length) return [];
  const users = readTable_(ss, 'Users_Roles');
  const existing = {};
  users.forEach(function (u) { existing[clean_(u.email).toLowerCase()] = true; });
  const created = [];
  admins.forEach(function (email) {
    if (existing[email]) return;
    appendTableRow_(ss, 'Users_Roles', {
      user_id: newId_('USR'),
      email: email,
      staff_id: '',
      role: ROLES_.ADMIN,
      unit_id: '',
      active: 'true',
      created_at: nowIso_(),
      updated_at: nowIso_()
    });
    created.push(email);
  });
  return created;
}

function runMigration1_(ss, actorEmail) {
  Object.keys(TABLE_SCHEMAS_).forEach(function (tableName) {
    ensureTable_(ss, tableName, TABLE_SCHEMAS_[tableName]);
  });
  seedReferenceDataIfEmpty_(ss);
  const createdAdmins = ensureInitialAdministrators_(ss, actorEmail);
  return { tables: Object.keys(TABLE_SCHEMAS_).length, createdAdmins: createdAdmins.length };
}

function runMigration2_(ss, actorEmail) {
  const leaveTypes = getLeaveTypes_(ss);
  const rows = readTable_(ss, 'Leave_Records');
  let migrated = 0;
  rows.forEach(function (row) {
    const patch = {};
    const legacyStatus = cleanUpper_(row.application_status);
    const currentApproval = cleanUpper_(row.approval_status);
    if (!currentApproval && legacyStatus) {
      const mapped = APPROVAL_STATUSES_.indexOf(legacyStatus) !== -1 ? legacyStatus : 'UNKNOWN';
      patch.approval_status = mapped;
    }
    const approval = patch.approval_status || currentApproval || 'UNKNOWN';
    if (!clean_(row.tracking_status)) {
      patch.tracking_status = approval === 'CANCELLED' ? 'CANCELLED' : 'ACTIVE';
    }
    if (!clean_(row.notification_type)) {
      if (approval === 'APPROVED') patch.notification_type = 'APPROVAL_NOTIFICATION';
      else if (approval === 'REJECTED') patch.notification_type = 'REJECTION_NOTIFICATION';
      else if (approval === 'CANCELLED') patch.notification_type = 'CANCELLATION_NOTIFICATION';
      else if (approval === 'UNKNOWN') patch.notification_type = 'INFORMATION_ONLY';
      else patch.notification_type = 'APPLICATION';
    }
    if (!clean_(row.original_start_date) && clean_(row.start_date)) patch.original_start_date = isoFromSheetValue_(row.start_date);
    if (!clean_(row.original_end_date) && clean_(row.end_date)) patch.original_end_date = isoFromSheetValue_(row.end_date);
    if (!Array.isArray(row.cancelled_dates) && !clean_(row.cancelled_dates)) patch.cancelled_dates = '';
    if (!clean_(row.verification_status)) patch.verification_status = 'UNVERIFIED';
    if (!clean_(row.source_type)) patch.source_type = 'MANUAL';
    if (clean_(row.archived) === '') patch.archived = 'false';
    if (clean_(row.version) === '') patch.version = 1;
    if (!clean_(row.leave_type_code)) {
      const lt = leaveTypeById_(leaveTypes, row.leave_type_id) || leaveTypeByCode_(leaveTypes, 'UNKNOWN');
      if (lt) {
        patch.leave_type_code = lt.code;
        if (!clean_(row.leave_type_id)) patch.leave_type_id = lt.leave_type_id;
      }
    }
    if (Object.keys(patch).length) {
      updateTableRow_(ss, 'Leave_Records', row.__row, patch);
      migrated++;
    }
  });
  return { migratedRecords: migrated };
}

function runMigration3_(ss, actorEmail) {
  // Ensure the policy setting exists
  var settingsRows = readTable_(ss, 'Settings');
  if (!settingsRows.some(function (r) { return clean_(r.setting_key) === 'email_auto_approve'; })) {
    appendTableRow_(ss, 'Settings', {
      setting_key: 'email_auto_approve',
      setting_value: 'true',
      data_type: 'boolean',
      description: DEFAULT_SETTINGS_.email_auto_approve.description,
      updated_by: actorEmail || 'system',
      updated_at: nowIso_()
    });
  }
  var rows = readTable_(ss, 'Leave_Records');
  var updated = 0;
  var now = nowIso_();
  rows.forEach(function (r) {
    if (isTruthy_(r.archived)) return;
    var st = cleanUpper_(r.approval_status);
    if (st === 'UNKNOWN' || st === 'PENDING' || st === 'SUPPORTED' || st === '') {
      updateTableRow_(ss, 'Leave_Records', r.__row, {
        approval_status: 'APPROVED',
        updated_by: actorEmail || 'system',
        updated_at: now,
        version: (Number(r.version) || 1) + 1
      });
      updated++;
    }
  });
  return { normalisedRecords: updated };
}

function runMigration4_(ss, actorEmail) {
  const rows = readTable_(ss, 'Users_Roles');
  let changed = 0;
  const now = nowIso_();
  rows.forEach(function (row) {
    const before = cleanUpper_(row.role);
    const mapped = normaliseStoredRole_(before);
    const after = (mapped === ROLES_.ADMIN || mapped === ROLES_.USER) ? mapped : ROLES_.USER;
    if (after !== before) {
      updateTableRow_(ss, 'Users_Roles', row.__row, { role: after, updated_at: now });
      changed++;
    }
  });
  const afterRows = readTable_(ss, 'Users_Roles');
  const activeAdmins = afterRows.filter(function (row) {
    return normaliseStoredRole_(row.role) === ROLES_.ADMIN && isTruthy_(row.active);
  });
  if (afterRows.length && !activeAdmins.length) {
    throw appError_('MIGRATION_FAILED', 'At least one active Admin is required for the two-level access model.');
  }
  return {
    roleChanges: changed,
    activeAdmins: activeAdmins.length,
    activeUsers: afterRows.filter(function (row) { return isTruthy_(row.active); }).length
  };
}

function runMigration5_(ss, actorEmail) {
  const staffRows = readTable_(ss, 'Staff');
  const userRows = readTable_(ss, 'Users_Roles');
  const byEmail = {};
  userRows.forEach(function (user) { byEmail[clean_(user.email).toLowerCase()] = user; });
  const now = nowIso_();
  let created = 0;
  let linked = 0;
  staffRows.forEach(function (staff) {
    if (!isTruthy_(staff.active)) return;
    const email = clean_(staff.email).toLowerCase();
    if (!email || !isPlainEmail_(email) || !isInAllowedDomain_(email)) return;
    const existing = byEmail[email];
    if (existing) {
      const patch = {};
      if (clean_(existing.staff_id) !== clean_(staff.staff_id)) patch.staff_id = clean_(staff.staff_id);
      if (clean_(existing.unit_id) !== clean_(staff.unit_id)) patch.unit_id = clean_(staff.unit_id);
      if (Object.keys(patch).length) {
        patch.updated_at = now;
        updateTableRow_(ss, 'Users_Roles', existing.__row, patch);
        linked++;
      }
      return;
    }
    const userId = newId_('USR');
    const record = {
      user_id: userId,
      email: email,
      staff_id: clean_(staff.staff_id),
      role: ROLES_.USER,
      unit_id: clean_(staff.unit_id),
      active: 'true',
      created_at: now,
      updated_at: now
    };
    appendTableRow_(ss, 'Users_Roles', record);
    byEmail[email] = Object.assign({ __row: null }, record);
    created++;
  });
  return { createdNormalUsers: created, linkedUsers: linked };
}

function runMigrationsInternal_(ss, actorEmail) {
  ensureTable_(ss, 'Schema_Migrations', TABLE_SCHEMAS_.Schema_Migrations);
  const appliedRows = readTable_(ss, 'Schema_Migrations');
  const appliedVersions = {};
  appliedRows.forEach(function (r) {
    if (clean_(r.status) === 'SUCCESS') appliedVersions[clean_(r.migration_version)] = true;
  });
  const applied = [];
  const already = [];
  MIGRATIONS_.forEach(function (migration) {
    if (appliedVersions[migration.version]) {
      already.push(migration.version);
      return;
    }
    let result = null;
    try {
      if (migration.version === '1') result = runMigration1_(ss, actorEmail);
      else if (migration.version === '2') result = runMigration2_(ss, actorEmail);
      else if (migration.version === '3') result = runMigration3_(ss, actorEmail);
      else if (migration.version === '4') result = runMigration4_(ss, actorEmail);
      else if (migration.version === '5') result = runMigration5_(ss, actorEmail);
      appendTableRow_(ss, 'Schema_Migrations', {
        migration_id: newId_('MIG'),
        migration_version: migration.version,
        migration_description: migration.description,
        executed_at: nowIso_(),
        executed_by: actorEmail || 'system',
        status: 'SUCCESS'
      });
      applied.push({ version: migration.version, description: migration.description, result: result });
    } catch (error) {
      appendTableRow_(ss, 'Schema_Migrations', {
        migration_id: newId_('MIG'),
        migration_version: migration.version,
        migration_description: migration.description,
        executed_at: nowIso_(),
        executed_by: actorEmail || 'system',
        status: 'FAILED: ' + truncate_(error.message, 200)
      });
      throw error;
    }
  });
  return { applied: applied, alreadyApplied: already, schemaVersion: APP_META_.schemaVersion };
}

function initializeDatabase() {
  return apiResponse_({ allowBootstrap: true }, function (actor, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const result = runMigrationsInternal_(ss, actor.email);
      ensureTable_(ss, 'Audit_Log', TABLE_SCHEMAS_.Audit_Log);
      writeAudit_(ss, actor.email, 'INITIALIZE_DATABASE', 'Schema', 'Schema_Migrations', {
        applied: result.applied.map(function (a) { return a.version; })
      }, 'Database initialisation/migration run', requestId);
      bumpRevision_(ss, actor.email);
      return Object.assign({ initialized: true }, result);
    });
  });
}

function runMigrations() {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_MIGRATION }, function (actor, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const result = runMigrationsInternal_(ss, actor.email);
      if (result.applied.length) {
        writeAudit_(ss, actor.email, 'RUN_MIGRATIONS', 'Schema', 'Schema_Migrations', {
          applied: result.applied.map(function (a) { return a.version; })
        }, 'Schema migrations applied', requestId);
        bumpRevision_(ss, actor.email);
      }
      return result;
    });
  });
}

function auditSpreadsheetStructure() {
  return apiResponse_({ allowBootstrap: true }, function (actor) {
    if (!actor.bootstrap && !hasPermission_(actor, PERMISSIONS_.MANAGE_MIGRATION)) {
      throw appError_('FORBIDDEN', 'Only a super administrator may audit the spreadsheet structure.');
    }
    const ss = openDb_();
    const schemaByTable = TABLE_SCHEMAS_;
    const existingSheets = ss.getSheets();
    const sheets = existingSheets.map(function (sheet) {
      const name = sheet.getName();
      const headers = getSheetHeaders_(sheet);
      const rowCount = Math.max(0, sheet.getLastRow() - 1);
      const expected = schemaByTable[name] || [];
      const present = {};
      headers.forEach(function (h) { if (h) present[h] = true; });
      const expectedPresent = {};
      expected.forEach(function (c) { expectedPresent[c] = true; });
      return {
        name: name,
        rowCount: rowCount,
        headers: headers.filter(Boolean),
        missingSchemaColumns: expected.filter(function (c) { return !present[c]; }),
        extraColumns: headers.filter(function (h) { return h && !expectedPresent[h]; }),
        hasData: rowCount > 0
      };
    });
    const existingNames = existingSheets.map(function (s) { return s.getName(); });
    const missingTables = Object.keys(schemaByTable).filter(function (name) { return existingNames.indexOf(name) === -1; });
    return {
      spreadsheetTitle: ss.getName(),
      existingSheetNames: existingNames,
      missingTables: missingTables,
      sheets: sheets,
      scriptPropertyKeys: (function () {
        try { return Object.keys(PropertiesService.getScriptProperties().getProperties() || {}); } catch (e) { return []; }
      })(),
      destructiveChangesRequired: false,
      inspectedAt: nowIso_()
    };
  });
}

/* -------------------------------------------------------------------------- *
 * Handwritten whiteboard date parsing & migration
 * -------------------------------------------------------------------------- */

function yearForWhiteboardMonth_(month, reference) {
  if (month === 12) return reference.decemberYear;
  // The reference period is December (decYear) → January..November (janYear).
  return reference.januaryYear;
}

function parseHandwrittenDateCell_(raw, reference) {
  const text = normaliseUnicode_(raw).replace(/[–—]/g, '-').trim();
  const result = { ok: true, segments: [], errors: [] };
  if (!text) return result;
  const tokens = text.split(/[,;\n|]+/).map(function (t) { return t.trim(); }).filter(Boolean);
  tokens.forEach(function (tokenRaw) {
    const token = tokenRaw.replace(/\s+/g, '');
    let m;
    // d1-d2/m (range within one month)
    m = token.match(/^(\d{1,2})-(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
    if (m) {
      const d1 = Number(m[1]);
      const d2 = Number(m[2]);
      const month = Number(m[3]);
      const year = m[4] ? Number(m[4]) : yearForWhiteboardMonth_(month, reference);
      const start = isoFromParts_(year, month, d1);
      const end = isoFromParts_(year, month, d2);
      if (!start || !end || end < start) {
        result.ok = false;
        result.errors.push({ token: tokenRaw, reason: 'INVALID_DATE' });
        return;
      }
      result.segments.push({ startDate: start, endDate: end, token: tokenRaw });
      return;
    }
    // d/m-d/m (range across days/months)
    m = token.match(/^(\d{1,2})\/(\d{1,2})-(\d{1,2})\/(\d{1,2})$/);
    if (m) {
      const d1 = Number(m[1]);
      const mo1 = Number(m[2]);
      const d2 = Number(m[3]);
      const mo2 = Number(m[4]);
      const y1 = yearForWhiteboardMonth_(mo1, reference);
      let y2 = yearForWhiteboardMonth_(mo2, reference);
      if (mo2 < mo1) y2 = y1 + 1;
      const start = isoFromParts_(y1, mo1, d1);
      const end = isoFromParts_(y2, mo2, d2);
      if (!start || !end || end < start) {
        result.ok = false;
        result.errors.push({ token: tokenRaw, reason: 'INVALID_DATE' });
        return;
      }
      result.segments.push({ startDate: start, endDate: end, token: tokenRaw });
      return;
    }
    // d/m or d/m/yyyy
    m = token.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
    if (m) {
      const d = Number(m[1]);
      const mo = Number(m[2]);
      const y = m[3] ? Number(m[3]) : yearForWhiteboardMonth_(mo, reference);
      const iso = isoFromParts_(y, mo, d);
      if (!iso) {
        result.ok = false;
        result.errors.push({ token: tokenRaw, reason: 'INVALID_DATE' });
        return;
      }
      result.segments.push({ startDate: iso, endDate: iso, token: tokenRaw });
      return;
    }
    result.ok = false;
    result.errors.push({ token: tokenRaw, reason: 'UNPARSEABLE_DATE' });
  });
  return result;
}

function resolveWhiteboardStaff_(ss, row, nextOrder) {
  const staffRows = readTable_(ss, 'Staff');
  const aliasRows = readTable_(ss, 'Staff_Aliases');
  const targetNumber = clean_(row.staffNumber).toLowerCase();
  const targetFull = normaliseName_(row.fullName || row.displayName);
  const targetDisplay = normaliseName_(row.displayName);
  let found = null;
  if (targetNumber) {
    found = staffRows.find(function (s) { return clean_(s.staff_number).toLowerCase() === targetNumber; }) || null;
  }
  if (!found && targetFull) {
    found = staffRows.find(function (s) { return normaliseName_(s.full_name) === targetFull; }) || null;
  }
  if (!found && targetDisplay) {
    found = staffRows.find(function (s) { return normaliseName_(s.display_name) === targetDisplay; }) || null;
  }
  if (!found && targetDisplay) {
    const alias = aliasRows.find(function (a) { return clean_(a.normalised_alias) === targetDisplay; });
    if (alias) found = staffRows.find(function (s) { return clean_(s.staff_id) === clean_(alias.staff_id); }) || null;
  }
  return found;
}

function processWhiteboardImport_(actor, payload, dryRun) {
  const p = payload || {};
  const decYear = Number(p.decemberYear);
  const janYear = Number(p.januaryYear);
  if (!isFinite(decYear) || !isFinite(janYear) || decYear < 2000 || decYear > 2200 || janYear !== decYear + 1) {
    throw appError_('VALIDATION_ERROR', 'Please confirm the reference December year and the following January year (for example December 2026 and January 2027) before importing handwritten dates.');
  }
  const rows = Array.isArray(p.rows) ? p.rows : [];
  if (!rows.length) throw appError_('VALIDATION_ERROR', 'At least one whiteboard staff row is required.');
  if (!dryRun && p.confirm !== true) {
    throw appError_('VALIDATION_ERROR', 'Administrator confirmation (confirm=true) is required before saving the whiteboard migration.');
  }
  const ss = openDb_();
  const leaveTypes = getLeaveTypes_(ss);
  const units = getUnits_(ss);
  const calendar = getWorkingCalendar_(ss);
  const existingLeaves = readTable_(ss, 'Leave_Records');
  const existingStaff = readTable_(ss, 'Staff');
  const categoryMap = [
    { key: 'annual', code: 'AL', labelField: 'annual' },
    { key: 'medical', code: 'ML', labelField: 'medical' },
    { key: 'ctr', code: 'CTR', labelField: 'ctr' },
    { key: 'course', code: 'TR', labelField: 'course' },
    { key: 'duty', code: 'OD', labelField: 'duty' }
  ];
  const reference = { decemberYear: decYear, januaryYear: janYear };
  let nextOrder = existingStaff.reduce(function (max, s) { return Math.max(max, Number(s.display_order) || 0); }, 0) + 1;
  const previewRows = [];
  const parsedRecords = [];
  const newStaff = [];
  const errors = [];
  const possibleDuplicates = [];

  rows.forEach(function (row, index) {
    const displayName = clean_(row.displayName || row.fullName);
    if (!displayName) {
      errors.push({ row: index + 1, reason: 'DISPLAY_NAME_REQUIRED' });
      return;
    }
    let staffRow = resolveWhiteboardStaff_(ss, row, nextOrder);
    let staffId = staffRow ? clean_(staffRow.staff_id) : '';
    let staffIsNew = false;
    if (!staffId) {
      staffIsNew = true;
      staffId = 'PROPOSED-' + (index + 1);
      newStaff.push({
        displayName: displayName,
        fullName: clean_(row.fullName) || displayName,
        staffNumber: clean_(row.staffNumber),
        email: clean_(row.email).toLowerCase(),
        designation: clean_(row.designation),
        unitId: clean_(row.unitId)
      });
    }
    const unitId = clean_(row.unitId);
    if (unitId && !unitById_(units, unitId)) {
      errors.push({ row: index + 1, reason: 'UNKNOWN_UNIT', unitId: unitId });
      return;
    }
    const rowPreview = {
      row: index + 1,
      displayName: displayName,
      staffId: staffIsNew ? '' : staffId,
      newStaff: staffIsNew,
      categories: {},
      errors: []
    };
    categoryMap.forEach(function (cat) {
      const rawCell = clean_(row[cat.labelField]);
      if (!rawCell) return;
      const parsed = parseHandwrittenDateCell_(rawCell, reference);
      if (parsed.errors.length) {
        rowPreview.errors = rowPreview.errors.concat(parsed.errors);
        errors.push({ row: index + 1, displayName: displayName, category: cat.key, errors: parsed.errors });
      }
      if (!parsed.segments.length) return;
      const lt = leaveTypeByCode_(leaveTypes, cat.code);
      if (!lt) {
        errors.push({ row: index + 1, reason: 'LEAVE_TYPE_MISSING', code: cat.code });
        return;
      }
      rowPreview.categories[cat.key] = parsed.segments.map(function (seg) {
        const dates = eachDateIso_(seg.startDate, seg.endDate);
        return {
          startDate: seg.startDate,
          endDate: seg.endDate,
          display: formatDateRangesLong_(dates)
        };
      });
      parsed.segments.forEach(function (seg) {
        const dates = eachDateIso_(seg.startDate, seg.endDate);
        parsedRecords.push({
          rowIndex: index + 1,
          displayName: displayName,
          staffId: staffId,
          staffIsNew: staffIsNew,
          staffSourceRow: row,
          leaveType: lt,
          startDate: seg.startDate,
          endDate: seg.endDate,
          dates: dates,
          calendarDays: dates.length,
          workingDays: countWorkingDays_(dates, calendar)
        });
      });
    });
    previewRows.push(rowPreview);
  });

  // Detect possible duplicate matches against existing imported notifications/records.
  parsedRecords.forEach(function (rec) {
    const existing = existingLeaves.filter(function (lv) {
      if (isTruthy_(lv.archived)) return false;
      const lt = leaveTypeById_(leaveTypes, lv.leave_type_id) || leaveTypeByCode_(leaveTypes, lv.leave_type_code);
      const existingCode = lt ? lt.code : cleanUpper_(lv.leave_type_code);
      const compatibleCategory = existingCode === 'UNKNOWN' || existingCode === rec.leaveType.code;
      if (!compatibleCategory) return false;
      const lvStart = isoFromSheetValue_(lv.start_date);
      const lvEnd = isoFromSheetValue_(lv.end_date);
      if (!lvStart || !lvEnd) return false;
      return lvStart <= rec.endDate && lvEnd >= rec.startDate;
    });
    let matched = existing;
    if (!rec.staffIsNew) {
      matched = existing.filter(function (lv) { return clean_(lv.staff_id) === clean_(rec.staffId); });
    } else {
      // Match by name/alias when staff not yet created.
      const staffMatches = existingStaff.filter(function (s) {
        return normaliseName_(s.display_name) === normaliseName_(rec.displayName) || normaliseName_(s.full_name) === normaliseName_(rec.displayName);
      }).map(function (s) { return clean_(s.staff_id); });
      matched = existing.filter(function (lv) { return staffMatches.indexOf(clean_(lv.staff_id)) !== -1; });
    }
    matched = matched.filter(function (lv) {
      if (isTruthy_(lv.archived)) return false;
      const lt = leaveTypeById_(leaveTypes, lv.leave_type_id) || leaveTypeByCode_(leaveTypes, lv.leave_type_code);
      const existingCode = lt ? lt.code : cleanUpper_(lv.leave_type_code);
      if (!(existingCode === 'UNKNOWN' || existingCode === rec.leaveType.code)) return false;
      const lvStart = isoFromSheetValue_(lv.start_date);
      const lvEnd = isoFromSheetValue_(lv.end_date);
      return lvStart && lvEnd && lvStart <= rec.endDate && lvEnd >= rec.startDate;
    });
    if (matched.length) {
      rec.duplicateMatches = matched.map(function (lv) { return clean_(lv.leave_id); });
      possibleDuplicates.push({
        displayName: rec.displayName,
        category: rec.leaveType.code,
        startDate: rec.startDate,
        endDate: rec.endDate,
        existingLeaveIds: rec.duplicateMatches
      });
    }
  });

  if (dryRun) {
    return {
      dryRun: true,
      reference: reference,
      rows: previewRows,
      newStaffCount: newStaff.length,
      newStaff: newStaff,
      proposedRecordCount: parsedRecords.length,
      proposedRecords: parsedRecords.map(function (r) {
        return { displayName: r.displayName, category: r.leaveType.code, startDate: r.startDate, endDate: r.endDate, workingDays: r.workingDays };
      }),
      possibleDuplicates: possibleDuplicates,
      errors: errors,
      canCommit: errors.length === 0
    };
  }

  if (errors.length) {
    throw appError_('VALIDATION_ERROR', 'Whiteboard import contains invalid dates or rows. Fix them before committing.');
  }

  return withDbLock_(function () {
    // Re-read inside the lock to avoid concurrent duplicates.
    const ss2 = openDb_();
    const freshLeaves = readTable_(ss2, 'Leave_Records');
    const freshStaff = readTable_(ss2, 'Staff');
    const createdStaffIds = {};
    const staffIdMap = {};
    let order = freshStaff.reduce(function (max, s) { return Math.max(max, Number(s.display_order) || 0); }, 0) + 1;
    const createdStaff = [];
    const createdRecords = [];
    let skippedDuplicates = 0;
    const now = nowIso_();
    const defaultUnit = clean_(p.defaultUnitId);

    newStaff.forEach(function (ns) {
      const matchKey = normaliseName_(ns.displayName) + '|' + normaliseName_(ns.fullName);
      if (createdStaffIds[matchKey]) {
        staffIdMap[ns.displayName] = createdStaffIds[matchKey];
        return;
      }
      const staffId = newId_('STF');
      const unitId = ns.unitId && unitById_(units, ns.unitId) ? ns.unitId : (defaultUnit && unitById_(units, defaultUnit) ? defaultUnit : '');
      const record = {
        staff_id: staffId,
        staff_number: ns.staffNumber,
        full_name: ns.fullName,
        display_name: ns.displayName,
        email: ns.email && isPlainEmail_(ns.email) ? ns.email : '',
        designation: ns.designation,
        unit_id: unitId,
        display_order: order++,
        employment_status: 'ACTIVE',
        active: 'true',
        effective_start_date: localTodayIso_(),
        effective_end_date: '',
        created_at: now,
        updated_at: now
      };
      appendTableRow_(ss2, 'Staff', record);
      if (ns.displayName && normaliseName_(ns.displayName) !== normaliseName_(ns.fullName)) {
        appendTableRow_(ss2, 'Staff_Aliases', {
          alias_id: newId_('ALI'),
          staff_id: staffId,
          alias_name: ns.displayName,
          normalised_alias: normaliseName_(ns.displayName),
          verified: 'true',
          created_by: actor.email,
          created_at: now
        });
      }
      createdStaffIds[matchKey] = staffId;
      staffIdMap[ns.displayName] = staffId;
      createdStaff.push({ staffId: staffId, displayName: ns.displayName });
    });

    parsedRecords.forEach(function (rec) {
      const staffId = rec.staffIsNew ? staffIdMap[rec.displayName] : rec.staffId;
      const duplicate = freshLeaves.concat(createdRecords).some(function (lv) {
        if (isTruthy_(lv.archived)) return false;
        if (clean_(lv.staff_id) !== clean_(staffId)) return false;
        const lvStart = isoFromSheetValue_(lv.start_date);
        const lvEnd = isoFromSheetValue_(lv.end_date);
        if (!(lvStart <= rec.endDate && lvEnd >= rec.startDate)) return false;
        const lt = leaveTypeById_(leaveTypes, lv.leave_type_id) || leaveTypeByCode_(leaveTypes, lv.leave_type_code);
        const code = lt ? lt.code : cleanUpper_(lv.leave_type_code);
        return code === 'UNKNOWN' || code === rec.leaveType.code;
      });
      if (duplicate) {
        skippedDuplicates++;
        return;
      }
      const leaveId = newId_('LV');
      const leaveRecord = {
        leave_id: leaveId,
        staff_id: staffId,
        leave_type_id: rec.leaveType.leave_type_id,
        leave_type_code: rec.leaveType.code,
        leave_subtype: '',
        start_date: rec.startDate,
        end_date: rec.endDate,
        original_start_date: rec.startDate,
        original_end_date: rec.endDate,
        cancelled_dates: '',
        duration_type: 'FULL_DAY',
        start_time: '',
        end_time: '',
        calendar_days: rec.calendarDays,
        working_days: rec.workingDays,
        tracking_status: 'ACTIVE',
        notification_type: 'UNCLASSIFIED_NOTIFICATION',
        approval_status: 'APPROVED',
        verification_status: 'UNVERIFIED',
        source_type: 'PHYSICAL_WHITEBOARD_MIGRATION',
        external_reference: '',
        latest_event_id: '',
        first_notification_at: '',
        last_notification_at: '',
        restricted_note: '',
        manual_override: '',
        created_by: actor.email,
        created_at: now,
        updated_by: actor.email,
        updated_at: now,
        version: 1,
        archived: 'false',
        cancelled_at: '',
        cancelled_by: '',
        cancellation_reason: '',
        restored_at: '',
        restored_by: ''
      };
      appendTableRow_(ss2, 'Leave_Records', leaveRecord);
      createdRecords.push(leaveRecord);
    });
    writeAudit_(ss2, actor.email, 'WHITEBOARD_MIGRATION', 'Leave_Records', 'whiteboard', {
      reference: reference,
      createdStaff: createdStaff.length,
      createdRecords: createdRecords.length,
      skippedDuplicates: skippedDuplicates,
      rowCount: rows.length
    }, clean_(p.reason) || 'Physical whiteboard migration', '');
    bumpRevision_(ss2, actor.email);
    return {
      dryRun: false,
      reference: reference,
      createdStaff: createdStaff,
      createdRecords: createdRecords.length,
      skippedDuplicates: skippedDuplicates,
      possibleDuplicates: possibleDuplicates
    };
  }, 30000);
}

function previewWhiteboardImport(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_MIGRATION }, function (actor) {
    return processWhiteboardImport_(actor, payload, true);
  });
}

function importWhiteboard(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_MIGRATION }, function (actor, requestId) {
    return processWhiteboardImport_(actor, payload, false);
  });
}
