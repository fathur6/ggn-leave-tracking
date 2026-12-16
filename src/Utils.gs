/**
 * Shared utilities: validation, identifiers, hashing, safe strings and API envelopes.
 */

function appError_(code, message, details) {
  const error = new Error(message || code);
  error.code = code || 'ERROR';
  if (details) error.details = details;
  return error;
}

function clean_(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function cleanUpper_(value) {
  return clean_(value).toUpperCase();
}

function normaliseWhitespace_(value) {
  return clean_(value).replace(/\s+/g, ' ');
}

function stripDiacritics_(value) {
  return String(value === null || value === undefined ? '' : value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
}

function normaliseUnicode_(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\r\n?/g, '\n')
    .normalize('NFKC');
}

function newId_(prefix) {
  const uuid = Utilities.getUuid();
  return prefix ? prefix + '-' + uuid : uuid;
}

function nowIso_() {
  return new Date().toISOString();
}

function newRequestId_() {
  return 'req-' + Utilities.getUuid();
}

/**
 * Deterministic non-cryptographic 64-bit-ish hash (two FNV-1a 32-bit lanes).
 * Used for stable deterministic fingerprints; never for secrets or passwords.
 */
function hashString_(input) {
  const text = String(input === null || input === undefined ? '' : input);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (c + i);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return ('00000000' + h1.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8);
}

function safeJsonParse_(text, fallback) {
  if (text === null || text === undefined || text === '') return fallback;
  if (typeof text === 'object') return text;
  try {
    return JSON.parse(text);
  } catch (error) {
    return fallback;
  }
}

function jsonStringifySafe_(value) {
  try {
    return JSON.stringify(value === undefined ? null : value);
  } catch (error) {
    return 'null';
  }
}

function deepClone_(value) {
  if (value === null || value === undefined) return value;
  return JSON.parse(JSON.stringify(value));
}

function truncate_(text, maxLength) {
  const value = clean_(text);
  if (value.length <= maxLength) return value;
  return value.slice(0, Math.max(0, maxLength - 1)) + '…';
}

function escapeHtml_(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Prevent spreadsheet formula injection when writing untrusted text into cells.
 */
function sanitizeForSheet_(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value;
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = "'" + text;
  }
  return text;
}

function isPlainEmail_(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean_(value));
}

function requireEmail_(value, fieldName) {
  const email = clean_(value).toLowerCase();
  if (!isPlainEmail_(email)) throw appError_('VALIDATION_ERROR', (fieldName || 'Email') + ' must be a valid email address.');
  return email;
}

function isInAllowedDomain_(email) {
  const value = clean_(email).toLowerCase();
  const domain = getAllowedDomain_();
  return !!value && value.length > domain.length + 1 && value.slice(-(domain.length + 1)) === '@' + domain;
}

function requireInArray_(value, allowed, fieldName) {
  const v = clean_(value);
  if (allowed.indexOf(v) === -1) {
    throw appError_('VALIDATION_ERROR', (fieldName || 'Value') + ' is not valid.');
  }
  return v;
}

function requireText_(value, fieldName, maxLength) {
  const v = clean_(value);
  if (!v) throw appError_('VALIDATION_ERROR', (fieldName || 'Field') + ' is required.');
  if (maxLength && v.length > maxLength) throw appError_('VALIDATION_ERROR', (fieldName || 'Field') + ' is too long.');
  return v;
}

function optionalText_(value, maxLength) {
  const v = clean_(value);
  return maxLength && v.length > maxLength ? v.slice(0, maxLength) : v;
}

function splitList_(value) {
  if (Array.isArray(value)) return value.map(clean_).filter(Boolean);
  return clean_(value).split(/\s*[,;|]\s*/).map(clean_).filter(Boolean);
}

function unique_(array) {
  const seen = {};
  const out = [];
  (array || []).forEach(function (item) {
    const key = String(item);
    if (!Object.prototype.hasOwnProperty.call(seen, key)) {
      seen[key] = true;
      out.push(item);
    }
  });
  return out;
}

function sortBy_(array, keyFn) {
  return (array || []).slice().sort(function (a, b) {
    const ka = keyFn(a);
    const kb = keyFn(b);
    if (ka < kb) return -1;
    if (ka > kb) return 1;
    return 0;
  });
}

function paginate_(items, page, pageSize, maxPageSize) {
  const safeSize = Math.min(Math.max(parseInt(pageSize, 10) || 25, 1), maxPageSize || 100);
  const safePage = Math.max(parseInt(page, 10) || 1, 1);
  const total = items.length;
  const start = (safePage - 1) * safeSize;
  return {
    items: items.slice(start, start + safeSize),
    page: safePage,
    pageSize: safeSize,
    total: total,
    totalPages: Math.max(1, Math.ceil(total / safeSize))
  };
}

function cellText_(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function parseJsonSetting_(value, fallback) {
  if (Array.isArray(value) || (value && typeof value === 'object')) return value;
  const parsed = safeJsonParse_(value, fallback);
  return parsed === undefined || parsed === null ? fallback : parsed;
}

function parseBoolSetting_(value, fallback) {
  if (value === true || value === false) return value;
  const text = clean_(value).toLowerCase();
  if (text === 'true') return true;
  if (text === 'false') return false;
  return fallback;
}

function maskEmail_(email) {
  const value = clean_(email).toLowerCase();
  const at = value.indexOf('@');
  if (at <= 1) return value ? value.charAt(0) + '***' + value.slice(at) : '';
  return value.charAt(0) + '***' + value.slice(at);
}

function safeErrorMessage_(error) {
  if (!error) return 'Unexpected error.';
  const code = error.code || '';
  if (code === 'AUTH_NO_SESSION') return 'Google identity could not be established. Open the application in a signed-in browser.';
  if (code === 'AUTH_UNAUTHORIZED') return 'Your Google account is not authorised to access this application. Contact a PPS administrator.';
  if (code === 'AUTH_WRONG_DOMAIN') return 'Only authorised UniSZA accounts may access this application.';
  if (code === 'FORBIDDEN') return error.message || 'You do not have permission to perform this action.';
  if (code === 'VALIDATION_ERROR') return error.message || 'Invalid input.';
  if (code === 'NOT_FOUND') return error.message || 'Record not found.';
  if (code === 'CONFLICT_VERSION') return error.message || 'This record changed since it was loaded. Refresh and try again.';
  if (code === 'DB_NOT_CONFIGURED') return error.message;
  if (code === 'SYNC_IN_PROGRESS') return 'A synchronisation job is already running.';
  if (code && error.message && code.indexOf('USER_') === 0) return error.message;
  // Hide stack traces and internal service details from the browser.
  const message = clean_(error.message);
  if (!message) return 'Unexpected error.';
  if (/Exception|TypeError|ReferenceError|at\s+\w+\s+\(/.test(message)) return 'Unexpected server error. Please try again.';
  return message;
}

function isoFromSheetValue_(value) {
  if (value === null || value === undefined || value === '') return '';
  if (value instanceof Date) {
    return Utilities.formatDate(value, APP_META_.timezone, 'yyyy-MM-dd');
  }
  const text = clean_(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  return text;
}

function timestampFromSheetValue_(value) {
  if (value === null || value === undefined || value === '') return '';
  if (value instanceof Date) return value.toISOString();
  const text = clean_(value);
  if (!text) return '';
  const d = new Date(text);
  return isNaN(d.getTime()) ? text : d.toISOString();
}

function normaliseSheetDateValue_(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    return Utilities.formatDate(value, APP_META_.timezone, 'yyyy-MM-dd');
  }
  return clean_(value);
}
