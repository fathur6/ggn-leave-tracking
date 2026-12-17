/**
 * StaffService — staff directory, units and alias management.
 * Staff with historical leave records are deactivated/archived, never deleted.
 */

function staffRowToApi_(row, unitsById) {
  const unitId = clean_(row.unit_id);
  const unit = unitsById ? unitsById[unitId] : null;
  return {
    staffId: clean_(row.staff_id),
    staffNumber: clean_(row.staff_number),
    fullName: clean_(row.full_name),
    displayName: clean_(row.display_name),
    email: clean_(row.email),
    designation: clean_(row.designation),
    unitId: unitId,
    unitNameEn: unit ? unit.unit_name_en : '',
    unitNameMy: unit ? unit.unit_name_my : '',
    displayOrder: Number(row.display_order) || 0,
    employmentStatus: clean_(row.employment_status) || 'ACTIVE',
    active: isTruthy_(row.active),
    effectiveStartDate: isoFromSheetValue_(row.effective_start_date),
    effectiveEndDate: isoFromSheetValue_(row.effective_end_date),
    createdAt: timestampFromSheetValue_(row.created_at),
    updatedAt: timestampFromSheetValue_(row.updated_at)
  };
}

function indexUnitsById_(ss) {
  const map = {};
  getUnits_(ss).forEach(function (u) { map[u.unit_id] = u; });
  return map;
}

function listStaff(filters) {
  return apiResponse_({ anyPermission: [PERMISSIONS_.VIEW_STAFF_DIRECTORY, PERMISSIONS_.MANAGE_LEAVE, PERMISSIONS_.MANAGE_STAFF] }, function (act) {
    const ss = openDb_();
    const f = filters || {};
    const unitsById = indexUnitsById_(ss);
    let rows = readTable_(ss, 'Staff');
    if (!f.includeInactive) rows = rows.filter(function (r) { return isTruthy_(r.active); });
    if (f.unitId) rows = rows.filter(function (r) { return clean_(r.unit_id) === clean_(f.unitId); });
    if (f.search) {
      const q = clean_(f.search).toLowerCase();
      rows = rows.filter(function (r) {
        return [r.display_name, r.full_name, r.staff_number, r.email, r.designation].join(' ').toLowerCase().indexOf(q) !== -1;
      });
    }
    rows.sort(function (a, b) {
      return (Number(a.display_order) || 0) - (Number(b.display_order) || 0) || clean_(a.display_name).localeCompare(clean_(b.display_name));
    });
    let apiRows = rows.map(function (r) { return staffRowToApi_(r, unitsById); });
    if (!hasPermission_(act, PERMISSIONS_.MANAGE_STAFF)) {
      // Directory viewers can see names/units/designations; email is hidden for read-only viewers.
      apiRows = apiRows.map(function (r) { const copy = Object.assign({}, r); copy.email = ''; return copy; });
    }
    return { items: apiRows, total: apiRows.length };
  });
}

function getStaffDetails(staffId) {
  return apiResponse_({ anyPermission: [PERMISSIONS_.MANAGE_STAFF, PERMISSIONS_.VIEW_STAFF_DIRECTORY] }, function (act) {
    const ss = openDb_();
    const rows = readTable_(ss, 'Staff');
    const row = findRowObjectById_(rows, 'staff_id', staffId);
    if (!row) throw appError_('NOT_FOUND', 'Staff record not found.');
    const unitsById = indexUnitsById_(ss);
    const aliases = readTable_(ss, 'Staff_Aliases').filter(function (a) { return clean_(a.staff_id) === clean_(staffId); }).map(function (a) {
      return {
        aliasId: clean_(a.alias_id),
        staffId: clean_(a.staff_id),
        aliasName: clean_(a.alias_name),
        normalisedAlias: clean_(a.normalised_alias),
        verified: isTruthy_(a.verified),
        createdBy: clean_(a.created_by),
        createdAt: timestampFromSheetValue_(a.created_at)
      };
    });
    const api = staffRowToApi_(row, unitsById);
    if (!hasPermission_(act, PERMISSIONS_.MANAGE_STAFF)) api.email = '';
    return { staff: api, aliases: aliases };
  });
}

function validateStaffPayload_(ss, p, existing) {
  const units = getUnits_(ss);
  const fullName = requireText_(p.fullName, 'Full official name', 200).toUpperCase();
  const displayName = requireText_(p.displayName || p.fullName, 'Display name', 200).toUpperCase();
  const staffNumber = optionalText_(p.staffNumber, 80);
  const email = clean_(p.email) ? requireEmail_(p.email, 'Email') : '';
  const designation = optionalText_(p.designation, 200);
  const unitId = clean_(p.unitId);
  if (unitId && !unitById_(units, unitId)) throw appError_('VALIDATION_ERROR', 'Selected unit does not exist.');
  const employmentStatus = cleanUpper_(p.employmentStatus || (p.active === false || p.active === 'false' ? 'INACTIVE' : 'ACTIVE'));
  const validStatuses = ['ACTIVE', 'INACTIVE', 'AWAY', 'SECONDED', 'RETIRED'];
  if (validStatuses.indexOf(employmentStatus) === -1) throw appError_('VALIDATION_ERROR', 'Employment status is not valid.');
  const startDate = clean_(p.effectiveStartDate) || localTodayIso_();
  const endDate = clean_(p.effectiveEndDate);
  if (startDate && !isValidIsoDate_(startDate)) throw appError_('VALIDATION_ERROR', 'Effective start date must be YYYY-MM-DD.');
  if (endDate && !isValidIsoDate_(endDate)) throw appError_('VALIDATION_ERROR', 'Effective end date must be YYYY-MM-DD.');
  if (endDate && endDate < startDate) throw appError_('VALIDATION_ERROR', 'Effective end date cannot be before start date.');
  const active = p.active === undefined ? (employmentStatus === 'ACTIVE') : isTruthy_(p.active);
  const displayOrder = p.displayOrder === undefined || p.displayOrder === '' ? null : Number(p.displayOrder);
  if (displayOrder !== null && (!isFinite(displayOrder) || displayOrder < 0)) throw appError_('VALIDATION_ERROR', 'Display order must be a non-negative number.');

  if (staffNumber) {
    const duplicate = readTable_(ss, 'Staff').find(function (s) {
      return clean_(s.staff_number).toLowerCase() === staffNumber.toLowerCase() && (!existing || clean_(s.staff_id) !== clean_(existing.staff_id));
    });
    if (duplicate) throw appError_('VALIDATION_ERROR', 'Staff number already exists in the directory.');
  }
  const aliases = Array.isArray(p.aliases) ? p.aliases.map(clean_).filter(Boolean) : [];
  return { fullName, displayName, staffNumber, email, designation, unitId, employmentStatus, active, effectiveStartDate: startDate, effectiveEndDate: endDate, displayOrder, aliases };
}

function createStaff(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_STAFF }, function (act, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const p = payload || {};
      const v = validateStaffPayload_(ss, p, null);
      const staffRows = readTable_(ss, 'Staff');
      const nextOrder = v.displayOrder !== null ? v.displayOrder : staffRows.reduce(function (m, r) { return Math.max(m, Number(r.display_order) || 0); }, 0) + 1;
      const now = nowIso_();
      const staffId = newId_('STF');
      const record = {
        staff_id: staffId,
        staff_number: v.staffNumber,
        full_name: v.fullName,
        display_name: v.displayName,
        email: v.email,
        designation: v.designation,
        unit_id: v.unitId,
        display_order: nextOrder,
        employment_status: v.employmentStatus,
        active: boolToString_(v.active),
        effective_start_date: v.effectiveStartDate,
        effective_end_date: v.effectiveEndDate,
        created_at: now,
        updated_at: now
      };
      appendTableRow_(ss, 'Staff', record);
      createAliasesInternal_(ss, staffId, v.aliases, act.email, true);
      const access = syncNormalUserAccessForStaff_(ss, record);
      writeAudit_(ss, act.email, 'CREATE_STAFF', 'Staff', staffId, { fullName: v.fullName, displayName: v.displayName, unitId: v.unitId, normalUserAccountId: access ? access.userId : '' }, clean_(p.reason) || 'Staff created', requestId);
      bumpRevision_(ss, act.email);
      return staffRowToApi_(record, indexUnitsById_(ss));
    });
  });
}

function updateStaff(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_STAFF }, function (act, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const p = payload || {};
      const staffId = requireText_(p.staffId, 'Staff ID');
      const rows = readTable_(ss, 'Staff');
      const existing = findRowObjectById_(rows, 'staff_id', staffId);
      if (!existing) throw appError_('NOT_FOUND', 'Staff record not found.');
      if (p.expectedUpdatedAt && clean_(p.expectedUpdatedAt) !== timestampFromSheetValue_(existing.updated_at)) {
        throw appError_('CONFLICT_VERSION', 'This staff record changed since it was loaded. Refresh and try again.');
      }
      const mergedPayload = {
        fullName: p.fullName !== undefined ? p.fullName : existing.full_name,
        displayName: p.displayName !== undefined ? p.displayName : existing.display_name,
        staffNumber: p.staffNumber !== undefined ? p.staffNumber : existing.staff_number,
        email: p.email !== undefined ? p.email : existing.email,
        designation: p.designation !== undefined ? p.designation : existing.designation,
        unitId: p.unitId !== undefined ? p.unitId : existing.unit_id,
        employmentStatus: p.employmentStatus !== undefined ? p.employmentStatus : existing.employment_status,
        active: p.active !== undefined ? p.active : isTruthy_(existing.active),
        effectiveStartDate: p.effectiveStartDate !== undefined ? p.effectiveStartDate : isoFromSheetValue_(existing.effective_start_date),
        effectiveEndDate: p.effectiveEndDate !== undefined ? p.effectiveEndDate : isoFromSheetValue_(existing.effective_end_date),
        displayOrder: p.displayOrder !== undefined ? p.displayOrder : existing.display_order,
        aliases: []
      };
      const v = validateStaffPayload_(ss, mergedPayload, existing);
      const record = {
        staff_number: v.staffNumber,
        full_name: v.fullName,
        display_name: v.displayName,
        email: v.email,
        designation: v.designation,
        unit_id: v.unitId,
        display_order: v.displayOrder !== null ? v.displayOrder : (Number(existing.display_order) || 0),
        employment_status: v.employmentStatus,
        active: boolToString_(v.active),
        effective_start_date: v.effectiveStartDate,
        effective_end_date: v.effectiveEndDate,
        updated_at: nowIso_()
      };
      updateTableRow_(ss, 'Staff', existing.__row, record);
      if (Array.isArray(p.aliases)) createAliasesInternal_(ss, staffId, p.aliases, act.email, true);
      syncNormalUserAccessForStaff_(ss, Object.assign({}, existing, record));
      const changed = {};
      Object.keys(record).forEach(function (k) {
        const oldVal = k === 'updated_at' ? '' : (existing[k] === undefined ? '' : String(existing[k]));
        if (String(record[k]) !== oldVal) changed[k] = { from: oldVal, to: String(record[k]) };
      });
      if (changed.active || changed.employment_status) {
        if (!clean_(p.reason)) throw appError_('VALIDATION_ERROR', 'A reason is required for employment status changes.');
      }
      writeAudit_(ss, act.email, 'UPDATE_STAFF', 'Staff', staffId, changed, clean_(p.reason) || 'Staff updated', requestId);
      bumpRevision_(ss, act.email);
      return staffRowToApi_(Object.assign({}, existing, record), indexUnitsById_(ss));
    });
  });
}

function deactivateStaff(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_STAFF }, function (act, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const p = payload || {};
      const staffId = requireText_(p.staffId, 'Staff ID');
      const reason = requireText_(p.reason, 'Reason for deactivation');
      const rows = readTable_(ss, 'Staff');
      const existing = findRowObjectById_(rows, 'staff_id', staffId);
      if (!existing) throw appError_('NOT_FOUND', 'Staff record not found.');
      if (!isTruthy_(existing.active)) return staffRowToApi_(existing, indexUnitsById_(ss));
      const today = localTodayIso_();
      const endDate = clean_(p.effectiveEndDate) || isoFromSheetValue_(existing.effective_end_date) || today;
      updateTableRow_(ss, 'Staff', existing.__row, {
        active: 'false',
        employment_status: 'INACTIVE',
        effective_end_date: endDate,
        updated_at: nowIso_()
      });
      writeAudit_(ss, act.email, 'DEACTIVATE_STAFF', 'Staff', staffId, { active: { from: 'true', to: 'false' }, employment_status: { from: existing.employment_status || '', to: 'INACTIVE' } }, reason, requestId);
      bumpRevision_(ss, act.email);
      return staffRowToApi_(Object.assign({}, existing, { active: 'false', employment_status: 'INACTIVE', effective_end_date: endDate }), indexUnitsById_(ss));
    });
  });
}

/**
 * Keep the explicit Users_Roles allowlist aligned with active Staff Directory
 * email addresses. Active staff receive Normal User access; existing accounts
 * (including Admin accounts) keep their role. Inactive/blank-email staff are
 * not granted access; linked Normal User accounts are disabled on deactivation.
 */
function syncNormalUserAccessForStaff_(ss, staffRecord) {
  const staffId = clean_(staffRecord.staff_id);
  if (!staffId) return null;
  const users = readTable_(ss, 'Users_Roles');
  const email = clean_(staffRecord.email).toLowerCase();
  const validEmail = !!email && isPlainEmail_(email) && isInAllowedDomain_(email);
  const active = isTruthy_(staffRecord.active) && validEmail;
  const linked = users.find(function (user) {
    return clean_(user.staff_id) === staffId && normaliseStoredRole_(user.role) === ROLES_.USER;
  });
  const now = nowIso_();
  if (!active) {
    if (linked && isTruthy_(linked.active)) {
      updateTableRow_(ss, 'Users_Roles', linked.__row, { active: 'false', updated_at: now });
      return { userId: linked.user_id, created: false, updated: true };
    }
    return null;
  }
  const byEmail = users.find(function (user) { return clean_(user.email).toLowerCase() === email; });
  if (byEmail) {
    if (clean_(byEmail.staff_id) && clean_(byEmail.staff_id) !== staffId) {
      return { userId: byEmail.user_id, created: false, updated: false };
    }
    const patch = {};
    if (clean_(byEmail.staff_id) !== staffId) patch.staff_id = staffId;
    if (clean_(byEmail.unit_id) !== clean_(staffRecord.unit_id)) patch.unit_id = clean_(staffRecord.unit_id);
    if (Object.keys(patch).length) {
      patch.updated_at = now;
      updateTableRow_(ss, 'Users_Roles', byEmail.__row, patch);
      return { userId: byEmail.user_id, created: false, updated: true };
    }
    return { userId: byEmail.user_id, created: false, updated: false };
  }
  if (linked) {
    updateTableRow_(ss, 'Users_Roles', linked.__row, {
      email: email,
      staff_id: staffId,
      unit_id: clean_(staffRecord.unit_id),
      active: 'true',
      updated_at: now
    });
    return { userId: linked.user_id, created: false, updated: true };
  }
  const userId = newId_('USR');
  appendTableRow_(ss, 'Users_Roles', {
    user_id: userId,
    email: email,
    staff_id: staffId,
    role: ROLES_.USER,
    unit_id: clean_(staffRecord.unit_id),
    active: 'true',
    created_at: now,
    updated_at: now
  });
  return { userId: userId, created: true, updated: false };
}

function createAliasesInternal_(ss, staffId, aliasNames, actorEmail, verified) {
  const existing = readTable_(ss, 'Staff_Aliases');
  const existingKeys = {};
  existing.forEach(function (a) {
    if (clean_(a.staff_id) === clean_(staffId)) existingKeys[clean_(a.normalised_alias)] = true;
  });
  const created = [];
  (aliasNames || []).forEach(function (name) {
    const alias = normaliseWhitespace_(String(name || '')).toUpperCase();
    const norm = normaliseName_(alias);
    if (!alias || !norm || existingKeys[norm]) return;
    const record = {
      alias_id: newId_('ALI'),
      staff_id: staffId,
      alias_name: alias,
      normalised_alias: norm,
      verified: boolToString_(verified !== false),
      created_by: actorEmail || '',
      created_at: nowIso_()
    };
    appendTableRow_(ss, 'Staff_Aliases', record);
    existingKeys[norm] = true;
    created.push(record);
  });
  return created;
}

function saveStaffAlias(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_STAFF }, function (act, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const p = payload || {};
      const staffId = requireText_(p.staffId, 'Staff ID');
      const aliasName = requireText_(p.aliasName, 'Alias name', 200).toUpperCase();
      const verified = p.verified === undefined ? true : isTruthy_(p.verified);
      const staffRow = findRowObjectById_(readTable_(ss, 'Staff'), 'staff_id', staffId);
      if (!staffRow) throw appError_('NOT_FOUND', 'Staff record not found.');
      const norm = normaliseName_(aliasName);
      if (!norm) throw appError_('VALIDATION_ERROR', 'Alias name is invalid.');
      const rows = readTable_(ss, 'Staff_Aliases');
      const duplicate = rows.find(function (a) { return clean_(a.normalised_alias) === norm && clean_(a.staff_id) !== staffId; });
      if (duplicate) throw appError_('VALIDATION_ERROR', 'This alias is already linked to another staff member.');
      let aliasId = clean_(p.aliasId);
      if (aliasId) {
        const existing = findRowObjectById_(rows, 'alias_id', aliasId);
        if (!existing) throw appError_('NOT_FOUND', 'Alias not found.');
        updateTableRow_(ss, 'Staff_Aliases', existing.__row, {
          alias_name: aliasName,
          normalised_alias: norm,
          verified: boolToString_(verified)
        });
      } else {
        aliasId = newId_('ALI');
        appendTableRow_(ss, 'Staff_Aliases', {
          alias_id: aliasId,
          staff_id: staffId,
          alias_name: aliasName,
          normalised_alias: norm,
          verified: boolToString_(verified),
          created_by: act.email,
          created_at: nowIso_()
        });
      }
      writeAudit_(ss, act.email, 'SAVE_STAFF_ALIAS', 'Staff_Aliases', aliasId, { staffId: staffId, aliasName: aliasName, verified: verified }, clean_(p.reason) || 'Alias saved', requestId);
      bumpRevision_(ss, act.email);
      return { aliasId: aliasId, staffId: staffId, aliasName: aliasName, normalisedAlias: norm, verified: verified };
    });
  });
}

function deleteStaffAlias(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_STAFF }, function (act, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const p = payload || {};
      const aliasId = requireText_(p.aliasId, 'Alias ID');
      const rows = readTable_(ss, 'Staff_Aliases');
      const existing = findRowObjectById_(rows, 'alias_id', aliasId);
      if (!existing) throw appError_('NOT_FOUND', 'Alias not found.');
      // Soft-unverify rather than destructive row deletion keeps an audit trail.
      updateTableRow_(ss, 'Staff_Aliases', existing.__row, { verified: 'false' });
      writeAudit_(ss, act.email, 'DISABLE_STAFF_ALIAS', 'Staff_Aliases', aliasId, { verified: { from: 'true', to: 'false' } }, clean_(p.reason) || 'Alias disabled', requestId);
      bumpRevision_(ss, act.email);
      return { aliasId: aliasId, verified: false };
    });
  });
}

/**
 * Merge a duplicate/renamed staff identity into an active canonical staff record.
 * Historical leave records, aliases and user links are reassigned to the target;
 * the source staff row is retained (inactive) for audit history and never deleted.
 */
function mergeStaff(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_STAFF }, function (act, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const p = payload || {};
      const sourceId = requireText_(p.sourceStaffId, 'Source staff record');
      const targetId = requireText_(p.targetStaffId, 'Target staff record');
      const reason = requireText_(p.reason, 'Reason for merging staff records');
      if (sourceId === targetId) throw appError_('VALIDATION_ERROR', 'Source and target staff must be different records.');
      const staffRows = readTable_(ss, 'Staff');
      const source = findRowObjectById_(staffRows, 'staff_id', sourceId);
      const target = findRowObjectById_(staffRows, 'staff_id', targetId);
      if (!source) throw appError_('NOT_FOUND', 'Source staff record not found.');
      if (!target) throw appError_('NOT_FOUND', 'Target staff record not found.');
      if (!isTruthy_(target.active)) throw appError_('VALIDATION_ERROR', 'Target staff member must be active.');
      const now = nowIso_();
      let movedLeaveRecords = 0;
      readTable_(ss, 'Leave_Records').forEach(function (r) {
        if (clean_(r.staff_id) !== sourceId) return;
        updateTableRow_(ss, 'Leave_Records', r.__row, {
          staff_id: targetId,
          updated_by: act.email,
          updated_at: now,
          version: (Number(r.version) || 1) + 1
        });
        movedLeaveRecords++;
      });
      const aliasRows = readTable_(ss, 'Staff_Aliases');
      const targetNorms = {};
      aliasRows.forEach(function (a) { if (clean_(a.staff_id) === targetId) targetNorms[clean_(a.normalised_alias)] = true; });
      let movedAliases = 0;
      aliasRows.forEach(function (a) {
        if (clean_(a.staff_id) !== sourceId) return;
        const norm = clean_(a.normalised_alias);
        if (targetNorms[norm]) {
          updateTableRow_(ss, 'Staff_Aliases', a.__row, { verified: 'false' });
        } else {
          updateTableRow_(ss, 'Staff_Aliases', a.__row, { staff_id: targetId });
          targetNorms[norm] = true;
          movedAliases++;
        }
      });
      let movedUsers = 0;
      readTable_(ss, 'Users_Roles').forEach(function (u) {
        if (clean_(u.staff_id) !== sourceId) return;
        updateTableRow_(ss, 'Users_Roles', u.__row, { staff_id: targetId, updated_at: now });
        movedUsers++;
      });
      const endDate = isoFromSheetValue_(source.effective_end_date) || localTodayIso_();
      updateTableRow_(ss, 'Staff', source.__row, {
        active: 'false',
        employment_status: 'INACTIVE',
        effective_end_date: endDate,
        updated_at: now
      });
      writeAudit_(ss, act.email, 'MERGE_STAFF', 'Staff', sourceId, {
        targetStaffId: targetId,
        movedLeaveRecords: movedLeaveRecords,
        movedAliases: movedAliases,
        movedUsers: movedUsers,
        sourceDeactivated: true
      }, reason, requestId);
      bumpRevision_(ss, act.email);
      return {
        sourceStaffId: sourceId,
        targetStaffId: targetId,
        movedLeaveRecords: movedLeaveRecords,
        movedAliases: movedAliases,
        movedUsers: movedUsers
      };
    });
  });
}

/* -------------------------------------------------------------------------- *
 * Units
 * -------------------------------------------------------------------------- */

function listUnits() {
  return apiResponse_({ permission: PERMISSIONS_.VIEW_WORKSPACE }, function () {
    const ss = openDb_();
    return { items: getUnits_(ss) };
  });
}

function validateUnitPayload_(ss, p, existing) {
  const nameEn = requireText_(p.unitNameEn, 'Unit name (English)', 150);
  const nameMy = requireText_(p.unitNameMy || p.unitNameEn, 'Unit name (Bahasa Malaysia)', 150);
  const minCoverage = p.minimumStaffCoverage === undefined || p.minimumStaffCoverage === '' ? 0 : Number(p.minimumStaffCoverage);
  if (!isFinite(minCoverage) || minCoverage < 0) throw appError_('VALIDATION_ERROR', 'Minimum staff coverage must be a non-negative number.');
  const displayOrder = p.displayOrder === undefined || p.displayOrder === '' ? 0 : Number(p.displayOrder);
  if (!isFinite(displayOrder) || displayOrder < 0) throw appError_('VALIDATION_ERROR', 'Display order must be a non-negative number.');
  const active = p.active === undefined ? (existing ? isTruthy_(existing.active) : true) : isTruthy_(p.active);
  return { nameEn: nameEn, nameMy: nameMy, parentUnitId: clean_(p.parentUnitId), minCoverage: minCoverage, displayOrder: displayOrder, active: active };
}

function createUnit(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_UNITS }, function (act, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const v = validateUnitPayload_(ss, payload || {}, null);
      const unitId = newId_('UNT');
      const record = {
        unit_id: unitId, unit_name_en: v.nameEn, unit_name_my: v.nameMy, parent_unit_id: v.parentUnitId,
        minimum_staff_coverage: v.minCoverage, display_order: v.displayOrder, active: boolToString_(v.active)
      };
      appendTableRow_(ss, 'Units', record);
      writeAudit_(ss, act.email, 'CREATE_UNIT', 'Units', unitId, { unitNameEn: v.nameEn, minimumStaffCoverage: v.minCoverage }, clean_(payload && payload.reason) || 'Unit created', requestId);
      bumpRevision_(ss, act.email);
      return record;
    });
  });
}

function updateUnit(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_UNITS }, function (act, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const p = payload || {};
      const unitId = requireText_(p.unitId, 'Unit ID');
      const rows = readTable_(ss, 'Units');
      const existing = findRowObjectById_(rows, 'unit_id', unitId);
      if (!existing) throw appError_('NOT_FOUND', 'Unit not found.');
      const merged = {
        unitNameEn: p.unitNameEn !== undefined ? p.unitNameEn : existing.unit_name_en,
        unitNameMy: p.unitNameMy !== undefined ? p.unitNameMy : existing.unit_name_my,
        parentUnitId: p.parentUnitId !== undefined ? p.parentUnitId : existing.parent_unit_id,
        minimumStaffCoverage: p.minimumStaffCoverage !== undefined ? p.minimumStaffCoverage : existing.minimum_staff_coverage,
        displayOrder: p.displayOrder !== undefined ? p.displayOrder : existing.display_order,
        active: p.active !== undefined ? p.active : isTruthy_(existing.active)
      };
      const v = validateUnitPayload_(ss, merged, existing);
      const record = {
        unit_name_en: v.nameEn, unit_name_my: v.nameMy, parent_unit_id: v.parentUnitId,
        minimum_staff_coverage: v.minCoverage, display_order: v.displayOrder, active: boolToString_(v.active)
      };
      updateTableRow_(ss, 'Units', existing.__row, record);
      writeAudit_(ss, act.email, 'UPDATE_UNIT', 'Units', unitId, { unitNameEn: v.nameEn, minimumStaffCoverage: v.minCoverage, active: v.active }, clean_(p.reason) || 'Unit updated', requestId);
      bumpRevision_(ss, act.email);
      return Object.assign({ unit_id: unitId }, record);
    });
  });
}

/* -------------------------------------------------------------------------- *
 * Leave Types registry
 * -------------------------------------------------------------------------- */

function listLeaveTypes() {
  return apiResponse_({ permission: PERMISSIONS_.VIEW_WORKSPACE }, function () {
    const ss = openDb_();
    return { items: getLeaveTypes_(ss) };
  });
}

function createLeaveType(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_LEAVE_TYPES }, function (act, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const p = payload || {};
      const code = cleanUpper_(p.code).replace(/[^A-Z0-9_]/g, '');
      if (!code) throw appError_('VALIDATION_ERROR', 'Leave type code is required.');
      const rows = getLeaveTypes_(ss);
      if (leaveTypeByCode_(rows, code)) throw appError_('VALIDATION_ERROR', 'Leave type code already exists.');
      const nameEn = requireText_(p.nameEn, 'English label', 120);
      const nameMy = requireText_(p.nameMy || p.nameEn, 'Malay label', 120);
      const leaveTypeId = newId_('LT');
      const record = {
        leave_type_id: leaveTypeId,
        code: code,
        name_en: nameEn,
        name_my: nameMy,
        colour_token: clean_(p.colourToken) || 'slate',
        affects_physical_availability: boolToString_(p.affectsPhysicalAvailability !== undefined ? isTruthy_(p.affectsPhysicalAvailability) : true),
        affects_working_availability: boolToString_(p.affectsWorkingAvailability !== undefined ? isTruthy_(p.affectsWorkingAvailability) : true),
        visible_to_general: boolToString_(p.visibleToGeneral !== undefined ? isTruthy_(p.visibleToGeneral) : true),
        is_sensitive: boolToString_(isTruthy_(p.isSensitive)),
        requires_manual_verification: boolToString_(isTruthy_(p.requiresManualVerification)),
        privacy_level: clean_(p.privacyLevel) || (isTruthy_(p.isSensitive) ? 'SENSITIVE' : 'PUBLIC'),
        active: boolToString_(p.active === undefined ? true : isTruthy_(p.active)),
        display_order: Number(p.displayOrder) || (rows.length + 1)
      };
      appendTableRow_(ss, 'Leave_Types', record);
      writeAudit_(ss, act.email, 'CREATE_LEAVE_TYPE', 'Leave_Types', leaveTypeId, { code: code, nameEn: nameEn, isSensitive: isTruthy_(p.isSensitive) }, clean_(p.reason) || 'Leave type created', requestId);
      bumpRevision_(ss, act.email);
      return record;
    });
  });
}

function updateLeaveType(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_LEAVE_TYPES }, function (act, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const p = payload || {};
      const leaveTypeId = requireText_(p.leaveTypeId, 'Leave type ID');
      const rows = readTable_(ss, 'Leave_Types');
      const existing = findRowObjectById_(rows, 'leave_type_id', leaveTypeId);
      if (!existing) throw appError_('NOT_FOUND', 'Leave type not found.');
      const patch = {};
      if (p.nameEn !== undefined) patch.name_en = requireText_(p.nameEn, 'English label', 120);
      if (p.nameMy !== undefined) patch.name_my = requireText_(p.nameMy, 'Malay label', 120);
      if (p.colourToken !== undefined) patch.colour_token = clean_(p.colourToken) || 'slate';
      if (p.affectsPhysicalAvailability !== undefined) patch.affects_physical_availability = boolToString_(isTruthy_(p.affectsPhysicalAvailability));
      if (p.affectsWorkingAvailability !== undefined) patch.affects_working_availability = boolToString_(isTruthy_(p.affectsWorkingAvailability));
      if (p.visibleToGeneral !== undefined) patch.visible_to_general = boolToString_(isTruthy_(p.visibleToGeneral));
      if (p.isSensitive !== undefined) {
        patch.is_sensitive = boolToString_(isTruthy_(p.isSensitive));
        if (p.privacyLevel === undefined) patch.privacy_level = isTruthy_(p.isSensitive) ? 'SENSITIVE' : 'PUBLIC';
      }
      if (p.requiresManualVerification !== undefined) patch.requires_manual_verification = boolToString_(isTruthy_(p.requiresManualVerification));
      if (p.privacyLevel !== undefined) patch.privacy_level = clean_(p.privacyLevel) || 'PUBLIC';
      if (p.active !== undefined) patch.active = boolToString_(isTruthy_(p.active));
      if (p.displayOrder !== undefined) patch.display_order = Number(p.displayOrder) || 0;
      updateTableRow_(ss, 'Leave_Types', existing.__row, patch);
      writeAudit_(ss, act.email, 'UPDATE_LEAVE_TYPE', 'Leave_Types', leaveTypeId, patch, clean_(p.reason) || 'Leave type updated', requestId);
      bumpRevision_(ss, act.email);
      return Object.assign({ leave_type_id: leaveTypeId }, existing, patch);
    });
  });
}

/* -------------------------------------------------------------------------- *
 * Holidays
 * -------------------------------------------------------------------------- */

function saveHoliday(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_HOLIDAYS }, function (act, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const p = payload || {};
      const date = clean_(p.holidayDate);
      if (!isValidIsoDate_(date)) throw appError_('VALIDATION_ERROR', 'Holiday date must be YYYY-MM-DD.');
      const nameEn = requireText_(p.holidayNameEn || p.holidayNameMy, 'Holiday name', 200);
      const nameMy = requireText_(p.holidayNameMy || p.holidayNameEn, 'Holiday name (BM)', 200);
      const rows = readTable_(ss, 'Holidays');
      let holidayId = clean_(p.holidayId);
      const existing = holidayId ? findRowObjectById_(rows, 'holiday_id', holidayId) : rows.find(function (r) { return isoFromSheetValue_(r.holiday_date) === date; });
      const record = {
        holiday_date: date,
        holiday_name_en: nameEn,
        holiday_name_my: nameMy,
        holiday_scope: clean_(p.holidayScope) || 'NATIONAL',
        active: boolToString_(p.active === undefined ? true : isTruthy_(p.active))
      };
      if (existing) {
        holidayId = clean_(existing.holiday_id);
        updateTableRow_(ss, 'Holidays', existing.__row, record);
      } else {
        holidayId = holidayId || newId_('HOL');
        appendTableRow_(ss, 'Holidays', Object.assign({ holiday_id: holidayId }, record));
      }
      writeAudit_(ss, act.email, 'SAVE_HOLIDAY', 'Holidays', holidayId, { holidayDate: date, nameEn: nameEn }, clean_(p.reason) || 'Holiday saved', requestId);
      bumpRevision_(ss, act.email);
      return Object.assign({ holiday_id: holidayId }, record);
    });
  });
}

function deleteHoliday(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_HOLIDAYS }, function (act, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const holidayId = requireText_(payload && payload.holidayId, 'Holiday ID');
      const rows = readTable_(ss, 'Holidays');
      const existing = findRowObjectById_(rows, 'holiday_id', holidayId);
      if (!existing) throw appError_('NOT_FOUND', 'Holiday not found.');
      updateTableRow_(ss, 'Holidays', existing.__row, { active: 'false' });
      writeAudit_(ss, act.email, 'DISABLE_HOLIDAY', 'Holidays', holidayId, { active: { from: 'true', to: 'false' } }, clean_(payload && payload.reason) || 'Holiday disabled', requestId);
      bumpRevision_(ss, act.email);
      return { holidayId: holidayId, active: false };
    });
  });
}
