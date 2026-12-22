/**
 * SettingsService — bootstrap, non-secret settings, users and roles management.
 */

function getBootstrapData() {
  return apiResponse_({ allowBootstrap: true }, function (actor) {
    const base = {
      initialized: false,
      canInitialize: false,
      app: APP_META_,
      user: {
        email: actor.email,
        role: actor.role,
        roleLabelEn: ROLE_LABELS_[actor.role] ? ROLE_LABELS_[actor.role].en : actor.role,
        roleLabelMy: ROLE_LABELS_[actor.role] ? ROLE_LABELS_[actor.role].my : actor.role,
        permissions: actor.permissions,
        staffId: actor.staffId || '',
        unitId: actor.unitId || '',
        displayName: ''
      },
      permissions: actor.permissions,
      nav: NAV_ITEMS_.filter(function (item) { return hasPermission_(actor, item.permission); }),
      today: localTodayIso_(),
      serverTime: nowIso_(),
      revision: getRevisionSafe_()
    };
    let ss = null;
    try {
      ss = openDb_();
      const unitSheet = ss.getSheetByName('Units');
      const staffSheet = ss.getSheetByName('Staff');
      if (!unitSheet || !staffSheet) {
        base.canInitialize = actor.bootstrap || hasPermission_(actor, PERMISSIONS_.MANAGE_MIGRATION);
        return base;
      }
      base.initialized = true;
    } catch (error) {
      if (actor.bootstrap) {
        base.canInitialize = true;
        return base;
      }
      throw error;
    }
    const userRows = [];
    try {
      const staffRow = actor.staffId ? findRowObjectById_(readTable_(ss, 'Staff'), 'staff_id', actor.staffId) : null;
      if (staffRow) base.user.displayName = clean_(staffRow.display_name || staffRow.full_name);
    } catch (e) { /* display name optional */ }
    try {
      const configuredRoles = getLeaveTypes_(ss);
      void configuredRoles;
    } catch (e) { /* leave types may not be migrated yet */ }
    base.settings = {
      default_language: getSettingString_(ss, 'default_language', 'my'),
      dashboard_refresh_seconds: getSettingNumber_(ss, 'dashboard_refresh_seconds', 60),
      office_display_refresh_seconds: getSettingNumber_(ss, 'office_display_refresh_seconds', 60),
      stale_after_minutes: getSettingNumber_(ss, 'stale_after_minutes', 30),
      auto_sync_enabled: getSettingBool_(ss, 'auto_sync_enabled', true),
      whiteboard_columns: getSettingJson_(ss, 'whiteboard_columns', ['annual', 'medical', 'ctr', 'course', 'duty', 'other', 'status']),
      working_days: getSettingJson_(ss, 'working_days', DEFAULT_WORKING_DAYS_),
      weekend_days: getSettingJson_(ss, 'weekend_days', DEFAULT_WEEKEND_DAYS_)
    };
    base.revision = getRevision_(ss);
    base.lastSuccessfulSync = getSettingString_(ss, 'last_successful_sync_at', '');
    base.freshness = dataFreshnessLight_(ss);
    base.roleLabels = ROLE_LABELS_;
    return base;
  });
}

function getRevisionSafe_() {
  try {
    return getRevision_(openDb_());
  } catch (error) {
    return '0';
  }
}

function getSettings() {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_SETTINGS }, function () {
    const ss = openDb_();
    const settingsMap = readSettingsMap_(ss);
    const settings = {};
    Object.keys(settingsMap).forEach(function (key) {
      const row = settingsMap[key];
      settings[key] = { value: row.setting_value, dataType: row.data_type, description: row.description, updatedAt: timestampFromSheetValue_(row.updated_at) };
    });
    const units = getUnits_(ss);
    const leaveTypes = getLeaveTypes_(ss);
    const holidays = readTableObjects_(ss, 'Holidays').map(function (h, idx) {
      return {
        holidayId: clean_(h.holiday_id) || ('row-' + (idx + 2)),
        holidayDate: isoFromSheetValue_(h.holiday_date),
        holidayNameEn: clean_(h.holiday_name_en),
        holidayNameMy: clean_(h.holiday_name_my),
        holidayScope: clean_(h.holiday_scope) || 'NATIONAL',
        active: isTruthy_(h.active)
      };
    }).sort(function (a, b) { return String(a.holidayDate).localeCompare(String(b.holidayDate)); });
    const users = readTableObjects_(ss, 'Users_Roles').map(function (u) {
      return {
        userId: clean_(u.user_id), email: clean_(u.email).toLowerCase(), staffId: clean_(u.staff_id),
        role: normaliseStoredRole_(u.role), unitId: clean_(u.unit_id), active: isTruthy_(u.active),
        createdAt: timestampFromSheetValue_(u.created_at), updatedAt: timestampFromSheetValue_(u.updated_at)
      };
    }).sort(function (a, b) { return a.email.localeCompare(b.email); });
    const mailbox = getMailboxConfig_();
    return {
      settings: settings,
      units: units,
      leaveTypes: leaveTypes,
      holidays: holidays,
      users: users,
      roles: Object.keys(ROLES_),
      roleLabels: ROLE_LABELS_,
      scriptPropertyStatus: {
        spreadsheetIdConfigured: !!getScriptProperty_('SPREADSHEET_ID', ''),
        mailboxConfigured: !!mailbox.mailbox,
        senderAllowlistCount: mailbox.senderAllowlist.length,
        labelConfigured: !!mailbox.label,
        forwardedToConfigured: !!mailbox.forwardedTo,
        adminEmailCount: getConfiguredAdminEmails_().length
      }
    };
  });
}

const MUTABLE_SETTINGS_ = [
  'sync_interval_minutes', 'auto_sync_enabled', 'backfill_days', 'sync_overlap_minutes',
  'sync_max_messages_per_run', 'stale_after_minutes', 'dashboard_refresh_seconds',
  'office_display_refresh_seconds', 'working_days', 'weekend_days', 'generic_leave_type_mapping',
  'default_language', 'whiteboard_columns', 'enable_unverified_templates'
];

function validateSettingValue_(ss, key, rawValue) {
  const leaveTypes = getLeaveTypes_(ss);
  if (key === 'sync_interval_minutes') {
    const n = Number(rawValue);
    if ([5, 10, 15, 30].indexOf(n) === -1) throw appError_('VALIDATION_ERROR', 'Sync interval must be 5, 10, 15 or 30 minutes.');
    return String(n);
  }
  if (key === 'auto_sync_enabled' || key === 'enable_unverified_templates') {
    if (rawValue === true || rawValue === false) return rawValue ? 'true' : 'false';
    const t = clean_(rawValue).toLowerCase();
    if (t !== 'true' && t !== 'false') throw appError_('VALIDATION_ERROR', key + ' must be true or false.');
    return t;
  }
  if (key === 'backfill_days') {
    const n = Number(rawValue);
    if (!isFinite(n) || n < 1 || n > 730) throw appError_('VALIDATION_ERROR', 'Backfill days must be between 1 and 730.');
    return String(Math.round(n));
  }
  if (key === 'sync_overlap_minutes') {
    const n = Number(rawValue);
    if (!isFinite(n) || n < 60 || n > 10080) throw appError_('VALIDATION_ERROR', 'Overlap window must be between 60 and 10080 minutes.');
    return String(Math.round(n));
  }
  if (key === 'sync_max_messages_per_run') {
    const n = Number(rawValue);
    if (!isFinite(n) || n < 10 || n > 500) throw appError_('VALIDATION_ERROR', 'Max messages per run must be between 10 and 500.');
    return String(Math.round(n));
  }
  if (key === 'stale_after_minutes') {
    const n = Number(rawValue);
    if (!isFinite(n) || n < 5 || n > 1440) throw appError_('VALIDATION_ERROR', 'Stale threshold must be between 5 and 1440 minutes.');
    return String(Math.round(n));
  }
  if (key === 'dashboard_refresh_seconds' || key === 'office_display_refresh_seconds') {
    const n = Number(rawValue);
    if (!isFinite(n) || n < 15 || n > 3600) throw appError_('VALIDATION_ERROR', 'Refresh interval must be between 15 and 3600 seconds.');
    return String(Math.round(n));
  }
  if (key === 'working_days' || key === 'weekend_days') {
    let arr = rawValue;
    if (typeof rawValue === 'string') {
      arr = safeJsonParse_(rawValue, null);
      if (!Array.isArray(arr)) arr = rawValue.split(',').map(function (v) { return Number(v.trim()); });
    }
    if (!Array.isArray(arr)) throw appError_('VALIDATION_ERROR', key + ' must be an array of weekday numbers (0=Sunday..6=Saturday).');
    const cleanArr = unique_(arr.map(Number).filter(function (n) { return isFinite(n) && n >= 0 && n <= 6 && Math.floor(n) === n; })).sort();
    if (key === 'working_days' && !cleanArr.length) throw appError_('VALIDATION_ERROR', 'At least one working day is required.');
    return JSON.stringify(cleanArr);
  }
  if (key === 'generic_leave_type_mapping') {
    const code = cleanUpper_(rawValue);
    if (!code) return '';
    if (!leaveTypeByCode_(leaveTypes, code)) throw appError_('VALIDATION_ERROR', 'Generic leave mapping must reference an existing leave type code or be empty.');
    return code;
  }
  if (key === 'default_language') {
    const lang = clean_(rawValue).toLowerCase();
    if (['en', 'my'].indexOf(lang) === -1) throw appError_('VALIDATION_ERROR', 'Default language must be en or my.');
    return lang;
  }
  if (key === 'whiteboard_columns') {
    let arr = rawValue;
    if (typeof rawValue === 'string') arr = safeJsonParse_(rawValue, null);
    if (!Array.isArray(arr)) throw appError_('VALIDATION_ERROR', 'Whiteboard columns must be a JSON array.');
    const allowed = ['annual', 'medical', 'ctr', 'course', 'duty', 'other', 'status'];
    const cols = unique_(arr.map(clean_).filter(function (c) { return allowed.indexOf(c) !== -1; }));
    if (!cols.length) throw appError_('VALIDATION_ERROR', 'At least one whiteboard column must be enabled.');
    return JSON.stringify(cols);
  }
  throw appError_('VALIDATION_ERROR', 'Setting ' + key + ' is not editable here.');
}

function updateSettings(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_SETTINGS }, function (actor, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const p = payload || {};
      const changes = p.settings || {};
      const keys = Object.keys(changes);
      if (!keys.length) throw appError_('VALIDATION_ERROR', 'No settings were provided.');
      const validated = {};
      keys.forEach(function (key) {
        if (MUTABLE_SETTINGS_.indexOf(key) === -1) throw appError_('VALIDATION_ERROR', 'Setting ' + key + ' cannot be updated.');
        validated[key] = validateSettingValue_(ss, key, changes[key]);
      });
      const before = {};
      keys.forEach(function (key) { before[key] = getSettingString_(ss, key, ''); });
      let intervalChanged = false;
      keys.forEach(function (key) {
        const def = DEFAULT_SETTINGS_[key] || {};
        writeSettingValue_(ss, key, validated[key], actor.email, def.data_type || 'string', def.description || '');
        if (key === 'sync_interval_minutes' && String(before[key]) !== String(validated[key])) intervalChanged = true;
      });
      // If the interval changed while a trigger is installed, keep the trigger aligned.
      if (intervalChanged) {
        const triggers = listProjectSyncTriggers_();
        if (triggers.length && getSettingBool_(ss, 'auto_sync_enabled', true)) {
          triggers.forEach(function (t) { ScriptApp.deleteTrigger(t); });
          ScriptApp.newTrigger('runScheduledSync').timeBased().everyMinutes(Number(validated.sync_interval_minutes || before.sync_interval_minutes)).create();
        }
      }
      const changedFields = {};
      keys.forEach(function (key) {
        if (String(before[key]) !== String(validated[key])) changedFields[key] = { from: before[key], to: validated[key] };
      });
      writeAudit_(ss, actor.email, 'UPDATE_SETTINGS', 'Settings', 'application', changedFields, clean_(p.reason) || 'Application settings updated', requestId);
      bumpRevision_(ss, actor.email);
      return { updated: Object.keys(changedFields), settings: validated };
    });
  });
}

function saveUserRole(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_USERS }, function (act, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const p = payload || {};
      const email = requireEmail_(p.email, 'Email').toLowerCase();
      if (!isInAllowedDomain_(email)) throw appError_('VALIDATION_ERROR', 'Users must use an authorised UniSZA Workspace email address.');
      const role = requireInArray_(cleanUpper_(p.role), Object.keys(ROLES_), 'Role');
      const staffId = clean_(p.staffId);
      const unitId = clean_(p.unitId);
      if (staffId && !findRowObjectById_(readTable_(ss, 'Staff'), 'staff_id', staffId)) throw appError_('VALIDATION_ERROR', 'Linked staff record does not exist.');
      if (unitId && !unitById_(getUnits_(ss), unitId)) throw appError_('VALIDATION_ERROR', 'Linked unit does not exist.');
      const active = p.active === undefined ? true : isTruthy_(p.active);
      const rows = readTable_(ss, 'Users_Roles');
      const existing = clean_(p.userId)
        ? findRowObjectById_(rows, 'user_id', p.userId)
        : rows.find(function (r) { return clean_(r.email).toLowerCase() === email; });
      if (existing && normaliseStoredRole_(existing.role) === ROLES_.ADMIN && isTruthy_(existing.active) && (role !== ROLES_.ADMIN || !active)) {
        const otherAdmins = rows.filter(function (r) {
          return clean_(r.user_id) !== clean_(existing.user_id) && normaliseStoredRole_(r.role) === ROLES_.ADMIN && isTruthy_(r.active);
        });
        if (!otherAdmins.length) throw appError_('VALIDATION_ERROR', 'At least one active Admin must remain.');
      }
      if (existing && clean_(existing.email).toLowerCase() !== email) {
        const dup = rows.find(function (r) { return clean_(r.email).toLowerCase() === email && clean_(r.user_id) !== clean_(existing.user_id); });
        if (dup) throw appError_('VALIDATION_ERROR', 'This email is already assigned a role.');
      }
      const now = nowIso_();
      let userId;
      let record;
      if (existing) {
        userId = clean_(existing.user_id);
        record = {
          email: email, staff_id: staffId, role: role, unit_id: unitId,
          active: boolToString_(active), updated_at: now
        };
        updateTableRow_(ss, 'Users_Roles', existing.__row, record);
      } else {
        userId = newId_('USR');
        record = {
          user_id: userId, email: email, staff_id: staffId, role: role, unit_id: unitId,
          active: boolToString_(active), created_at: now, updated_at: now
        };
        appendTableRow_(ss, 'Users_Roles', record);
      }
      writeAudit_(ss, act.email, existing ? 'UPDATE_USER_ROLE' : 'CREATE_USER_ROLE', 'Users_Roles', userId, {
        email: email, role: role, active: active, staffId: staffId, unitId: unitId
      }, clean_(p.reason) || 'User role saved', requestId);
      bumpRevision_(ss, act.email);
      return { userId: userId, email: email, role: role, active: active, staffId: staffId, unitId: unitId };
    });
  });
}
