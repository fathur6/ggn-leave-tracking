/**
 * DatabaseService — Google Sheets data access using header-based column mapping.
 * Rows are never addressed by physical row number as permanent identifiers;
 * stable UUID-based ids are stored in the id column of every table.
 */

function getSheetRequired_(ss, tableName) {
  const sheet = ss.getSheetByName(tableName);
  if (!sheet) {
    throw appError_('DB_NOT_READY', 'Database table ' + tableName + ' is not initialised. Run database initialisation first.');
  }
  return sheet;
}

function getSheetHeaders_(sheet) {
  const lastCol = sheet.getLastColumn();
  if (lastCol < 1) return [];
  return sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return clean_(h); });
}

function normaliseCellValue_(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    // Preserve the local calendar date/time in Asia/Kuala_Lumpur rather than shifting by UTC.
    const datePart = Utilities.formatDate(value, APP_META_.timezone, 'yyyy-MM-dd');
    const timePart = Utilities.formatDate(value, APP_META_.timezone, 'HH:mm:ss');
    return datePart + 'T' + timePart + '+08:00';
  }
  return value;
}

function readTable_(ss, tableName) {
  const sheet = getSheetRequired_(ss, tableName);
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];
  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = values[0].map(function (h) { return clean_(h); });
  const rows = [];
  for (let r = 1; r < values.length; r++) {
    const raw = values[r];
    let hasData = false;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      const header = headers[c];
      if (!header) continue;
      const val = raw[c];
      if (val !== '' && val !== null && val !== undefined) hasData = true;
      obj[header] = normaliseCellValue_(val);
    }
    if (!hasData) continue;
    obj.__row = r + 1;
    rows.push(obj);
  }
  return rows;
}

function readTableObjects_(ss, tableName) {
  return readTable_(ss, tableName).map(function (row) {
    const copy = Object.assign({}, row);
    delete copy.__row;
    return copy;
  });
}

function buildRowValues_(headers, record) {
  return headers.map(function (header) {
    if (!header) return '';
    const value = record[header];
    if (value === null || value === undefined) return '';
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (typeof value === 'number') return value;
    return sanitizeForSheet_(value);
  });
}

function appendTableRow_(ss, tableName, record) {
  const sheet = getSheetRequired_(ss, tableName);
  const headers = getSheetHeaders_(sheet);
  if (!headers.length) throw appError_('DB_NOT_READY', 'Table ' + tableName + ' has no header row.');
  const values = buildRowValues_(headers, record);
  sheet.appendRow(values);
  const rowNumber = sheet.getLastRow();
  return rowNumber;
}

function updateTableRow_(ss, tableName, rowNumber, patch) {
  const sheet = getSheetRequired_(ss, tableName);
  const headers = getSheetHeaders_(sheet);
  const lastCol = headers.length;
  if (!lastCol) throw appError_('DB_NOT_READY', 'Table ' + tableName + ' has no header row.');
  const current = sheet.getRange(rowNumber, 1, 1, lastCol).getValues()[0];
  const next = headers.map(function (header, index) {
    if (Object.prototype.hasOwnProperty.call(patch, header)) {
      const value = patch[header];
      if (value === null || value === undefined) return '';
      if (typeof value === 'boolean') return value ? 'true' : 'false';
      if (typeof value === 'number') return value;
      return sanitizeForSheet_(value);
    }
    return current[index] === null || current[index] === undefined ? '' : current[index];
  });
  sheet.getRange(rowNumber, 1, 1, lastCol).setValues([next]);
  return rowNumber;
}

function appendTableRows_(ss, tableName, records) {
  if (!records || !records.length) return 0;
  records.forEach(function (record) { appendTableRow_(ss, tableName, record); });
  return records.length;
}

function findRowObjectById_(rows, idField, id) {
  for (let i = 0; i < rows.length; i++) {
    if (clean_(rows[i][idField]) === clean_(id)) return rows[i];
  }
  return null;
}

function withDbLock_(operation, timeoutMs) {
  const lock = LockService.getScriptLock();
  const acquired = lock.tryLock(timeoutMs || 30000);
  if (!acquired) {
    throw appError_('LOCK_TIMEOUT', 'Another operation is in progress. Please try again shortly.');
  }
  try {
    return operation();
  } finally {
    try { lock.releaseLock(); } catch (e) { /* ignore */ }
  }
}

function withSyncLock_(operation, waitMs) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(waitMs || 1000)) {
    throw appError_('SYNC_IN_PROGRESS', 'A synchronisation job is already running.');
  }
  try {
    return operation();
  } finally {
    try { lock.releaseLock(); } catch (e) { /* ignore */ }
  }
}

/* -------------------------------------------------------------------------- *
 * Settings
 * -------------------------------------------------------------------------- */

function readSettingsMap_(ss) {
  const rows = readTable_(ss, 'Settings');
  const map = {};
  rows.forEach(function (row) {
    const key = clean_(row.setting_key);
    if (!key) return;
    map[key] = {
      setting_key: key,
      setting_value: row.setting_value,
      data_type: clean_(row.data_type) || 'string',
      description: clean_(row.description),
      __row: row.__row
    };
  });
  return map;
}

function getCachedSettingsMap_(ss) {
  const revision = getRevision_(ss);
  const cacheKey = 'ggn_lt_settings_' + revision;
  const cached = cacheGetJson_(cacheKey);
  if (cached) return cached;
  const map = readSettingsMap_(ss);
  cachePutJson_(cacheKey, map, 300);
  return map;
}

function getSettingRaw_(ss, key, fallback) {
  const map = getCachedSettingsMap_(ss);
  if (Object.prototype.hasOwnProperty.call(map, key)) return map[key].setting_value;
  return fallback !== undefined ? fallback : (DEFAULT_SETTINGS_[key] ? DEFAULT_SETTINGS_[key].value : '');
}

function getSettingString_(ss, key, fallback) {
  const value = getSettingRaw_(ss, key, fallback);
  return value === null || value === undefined ? (fallback === undefined ? '' : fallback) : String(value).trim();
}

function getSettingNumber_(ss, key, fallback) {
  const raw = getSettingRaw_(ss, key, fallback);
  const n = Number(raw);
  return isFinite(n) && raw !== '' && raw !== null && raw !== undefined ? n : Number(fallback || 0);
}

function getSettingBool_(ss, key, fallback) {
  const raw = getSettingRaw_(ss, key, fallback === undefined ? false : fallback);
  return parseBoolSetting_(raw, fallback === undefined ? false : fallback);
}

function getSettingJson_(ss, key, fallback) {
  const raw = getSettingRaw_(ss, key, null);
  const parsed = parseJsonSetting_(raw, fallback);
  return parsed === undefined || parsed === null ? fallback : parsed;
}

function writeSettingValue_(ss, key, value, actorEmail, dataType, description) {
  const rows = readTable_(ss, 'Settings');
  const existing = rows.find(function (r) { return clean_(r.setting_key) === key; });
  const def = DEFAULT_SETTINGS_[key] || {};
  const record = {
    setting_key: key,
    setting_value: value === null || value === undefined ? '' : String(value),
    data_type: dataType || def.data_type || 'string',
    description: description || def.description || '',
    updated_by: actorEmail || '',
    updated_at: nowIso_()
  };
  let rowNumber;
  if (existing) {
    rowNumber = updateTableRow_(ss, 'Settings', existing.__row, record);
  } else {
    rowNumber = appendTableRow_(ss, 'Settings', record);
  }
  cacheRemoveByPrefix_('ggn_lt_');
  return rowNumber;
}

function getRevision_(ss) {
  try {
    const sheet = ss.getSheetByName('Settings');
    if (!sheet) return '0';
    const rows = readTable_(ss, 'Settings');
    const rev = rows.find(function (r) { return clean_(r.setting_key) === 'data_revision'; });
    return rev ? (clean_(rev.setting_value) || '1') : '1';
  } catch (error) {
    return '0';
  }
}

function bumpRevision_(ss, actorEmail) {
  const current = Number(getRevision_(ss)) || 1;
  const next = current + 1;
  writeSettingValue_(ss, 'data_revision', String(next), actorEmail || 'system', 'number', DEFAULT_SETTINGS_.data_revision.description);
  cacheRemoveByPrefix_('ggn_lt_');
  return next;
}

/* -------------------------------------------------------------------------- *
 * Cache helpers (non-sensitive reference data only; keyed by data revision)
 * -------------------------------------------------------------------------- */

function cacheGetJson_(key) {
  try {
    const raw = CacheService.getScriptCache().get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

function cachePutJson_(key, value, seconds) {
  try {
    CacheService.getScriptCache().put(key, JSON.stringify(value), seconds || 300);
  } catch (error) { /* cache is best-effort */ }
}

function cacheRemoveByPrefix_(prefix) {
  // CacheService has no prefix delete; keys include revision so stale entries expire naturally.
  // Clear a small set of known non-revision keys if any.
  try {
    const cache = CacheService.getScriptCache();
    cache.remove('ggn_lt_settings');
    cache.remove('ggn_lt_units');
    cache.remove('ggn_lt_leave_types');
    cache.remove('ggn_lt_calendar');
  } catch (error) { /* ignore */ }
}

/* -------------------------------------------------------------------------- *
 * Reference data: units, leave types, working calendar
 * -------------------------------------------------------------------------- */

function getUnits_(ss) {
  const revision = getRevision_(ss);
  const cached = cacheGetJson_('ggn_lt_units_' + revision);
  if (cached) return cached;
  const rows = readTableObjects_(ss, 'Units').map(function (row) {
    return {
      unit_id: clean_(row.unit_id),
      unit_name_en: clean_(row.unit_name_en),
      unit_name_my: clean_(row.unit_name_my),
      parent_unit_id: clean_(row.parent_unit_id),
      minimum_staff_coverage: Number(row.minimum_staff_coverage) || 0,
      display_order: Number(row.display_order) || 0,
      active: row.active === '' ? true : isTruthy_(row.active)
    };
  });
  cachePutJson_('ggn_lt_units_' + revision, rows, 300);
  return rows;
}

function getLeaveTypes_(ss) {
  const revision = getRevision_(ss);
  const cached = cacheGetJson_('ggn_lt_leave_types_' + revision);
  if (cached) return cached;
  const rows = readTableObjects_(ss, 'Leave_Types').map(function (row) {
    return {
      leave_type_id: clean_(row.leave_type_id),
      code: clean_(row.code).toUpperCase(),
      name_en: clean_(row.name_en),
      name_my: clean_(row.name_my),
      colour_token: clean_(row.colour_token) || 'slate',
      affects_physical_availability: isTruthy_(row.affects_physical_availability),
      affects_working_availability: isTruthy_(row.affects_working_availability),
      visible_to_general: row.visible_to_general === '' ? true : isTruthy_(row.visible_to_general),
      is_sensitive: isTruthy_(row.is_sensitive),
      requires_manual_verification: isTruthy_(row.requires_manual_verification),
      privacy_level: clean_(row.privacy_level) || (isTruthy_(row.is_sensitive) ? 'SENSITIVE' : 'PUBLIC'),
      active: isTruthy_(row.active),
      display_order: Number(row.display_order) || 0
    };
  }).sort(function (a, b) { return a.display_order - b.display_order; });
  cachePutJson_('ggn_lt_leave_types_' + revision, rows, 300);
  return rows;
}

function getWorkingCalendar_(ss) {
  const revision = getRevision_(ss);
  const cacheKey = 'ggn_lt_calendar_' + revision;
  const cached = cacheGetJson_(cacheKey);
  if (cached) return cached;
  const workingDays = getSettingJson_(ss, 'working_days', DEFAULT_WORKING_DAYS_);
  const weekendDays = getSettingJson_(ss, 'weekend_days', DEFAULT_WEEKEND_DAYS_);
  const holidayRows = readTable_(ss, 'Holidays');
  const holidays = {};
  holidayRows.forEach(function (row) {
    if (row.active !== '' && !isTruthy_(row.active)) return;
    const date = isoFromSheetValue_(row.holiday_date);
    if (isValidIsoDate_(date)) holidays[date] = clean_(row.holiday_name_en) || clean_(row.holiday_name_my) || 'Holiday';
  });
  const calendar = {
    workingDays: Array.isArray(workingDays) ? workingDays.map(Number) : DEFAULT_WORKING_DAYS_,
    weekendDays: Array.isArray(weekendDays) ? weekendDays.map(Number) : DEFAULT_WEEKEND_DAYS_,
    holidays: holidays
  };
  cachePutJson_(cacheKey, calendar, 300);
  return calendar;
}

function leaveTypeByCode_(leaveTypes, code) {
  const target = cleanUpper_(code);
  for (let i = 0; i < leaveTypes.length; i++) {
    if (leaveTypes[i].code === target) return leaveTypes[i];
  }
  return null;
}

function leaveTypeById_(leaveTypes, id) {
  const target = clean_(id);
  for (let i = 0; i < leaveTypes.length; i++) {
    if (leaveTypes[i].leave_type_id === target) return leaveTypes[i];
  }
  return null;
}

function unitById_(units, id) {
  const target = clean_(id);
  for (let i = 0; i < units.length; i++) {
    if (units[i].unit_id === target) return units[i];
  }
  return null;
}
