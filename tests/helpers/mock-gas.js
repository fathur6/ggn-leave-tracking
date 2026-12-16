'use strict';
/**
 * Minimal in-memory Google Apps Script service mocks for automated tests.
 * Loads all src/*.gs files into a VM context with these mocks.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

class MockRange {
  constructor(sheet, row, col, numRows, numCols) {
    this.sheet = sheet; this.row = row; this.col = col; this.numRows = numRows; this.numCols = numCols;
  }
  getValues() {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      const rowIdx = this.row - 1 + r;
      const row = this.sheet._data[rowIdx] || [];
      const vals = [];
      for (let c = 0; c < this.numCols; c++) {
        const v = row[this.col - 1 + c];
        vals.push(v === undefined ? '' : v);
      }
      out.push(vals);
    }
    return out;
  }
  setValues(values) {
    if (!Array.isArray(values) || values.length !== this.numRows) throw new Error('MockRange setValues row mismatch');
    for (let r = 0; r < values.length; r++) {
      const rowIdx = this.row - 1 + r;
      if (!this.sheet._data[rowIdx]) this.sheet._data[rowIdx] = [];
      for (let c = 0; c < this.numCols; c++) {
        this.sheet._data[rowIdx][this.col - 1 + c] = values[r][c] === undefined ? '' : values[r][c];
      }
    }
    return this;
  }
  setNumberFormat() { return this; }
  getNumberFormats() { return Array.from({ length: this.numRows }, () => Array(this.numCols).fill('@')); }
}

class MockSheet {
  constructor(name) { this.name = name; this._data = []; }
  getName() { return this.name; }
  getLastRow() {
    let last = 0;
    for (let r = 0; r < this._data.length; r++) {
      const row = this._data[r] || [];
      if (row.some(v => v !== '' && v !== null && v !== undefined)) last = r + 1;
    }
    return last;
  }
  getLastColumn() {
    let max = 0;
    for (const row of this._data) {
      if (!row) continue;
      for (let c = row.length - 1; c >= 0; c--) {
        if (row[c] !== '' && row[c] !== null && row[c] !== undefined) { max = Math.max(max, c + 1); break; }
      }
    }
    return max;
  }
  getMaxRows() { return Math.max(this._data.length, 1000); }
  getRange(row, col, numRows, numCols) {
    return new MockRange(this, row, col, numRows === undefined ? 1 : numRows, numCols === undefined ? 1 : numCols);
  }
  appendRow(values) {
    this._data.push((values || []).slice());
    return this;
  }
  clearContents() { this._data = []; return this; }
  getDataRange() { return new MockRange(this, 1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
}

class MockSpreadsheet {
  constructor(name) { this.name = name; this._sheets = []; }
  getName() { return this.name; }
  getSheets() { return this._sheets.slice(); }
  getSheetByName(name) { return this._sheets.find(s => s.name === name) || null; }
  insertSheet(name) {
    if (this.getSheetByName(name)) throw new Error('Sheet already exists: ' + name);
    const s = new MockSheet(name); this._sheets.push(s); return s;
  }
}

function createGasEnv(options = {}) {
  const props = Object.assign({
    SPREADSHEET_ID: 'test-spreadsheet',
    ADMIN_EMAILS: 'admin@unisza.edu.my',
    ALLOWED_DOMAIN: 'unisza.edu.my',
    GMAIL_MAILBOX: 'owner@unisza.edu.my',
    GMAIL_SENDER_ALLOWLIST: 'ecuti-notify@example.unisza.edu.my',
    GMAIL_LABEL: 'GGN/Leave'
  }, options.props || {});
  const spreadsheets = {};
  const defaultSheet = new MockSpreadsheet('GGN Leave Tracking Test DB');
  spreadsheets['test-spreadsheet'] = defaultSheet;

  let uuidCounter = 0;
  function nextUuid() {
    uuidCounter++;
    const hex = uuidCounter.toString(16).padStart(12, '0');
    return '00000000-0000-4000-8000-' + hex;
  }
  const cacheStore = new Map();
  const triggers = [];
  let activeEmail = options.activeEmail !== undefined ? options.activeEmail : 'admin@unisza.edu.my';
  let effectiveEmail = options.effectiveEmail !== undefined ? options.effectiveEmail : 'owner@unisza.edu.my';
  let scriptLockAvailable = true;
  const logs = [];
  const gmailStore = { messages: [], queries: [], profileEmail: options.gmailProfileEmail || 'owner@unisza.edu.my', authorized: options.gmailAuthorized !== false };

  const Utilities = {
    getUuid: nextUuid,
    formatDate(date, tz, fmt) {
      const d = date instanceof Date ? date : new Date(date);
      const shifted = new Date(d.getTime() + 8 * 3600000);
      const p = {
        yyyy: shifted.getUTCFullYear(), MM: String(shifted.getUTCMonth() + 1).padStart(2, '0'),
        dd: String(shifted.getUTCDate()).padStart(2, '0'), HH: String(shifted.getUTCHours()).padStart(2, '0'),
        mm: String(shifted.getUTCMinutes()).padStart(2, '0'), ss: String(shifted.getUTCSeconds()).padStart(2, '0')
      };
      if (fmt === 'yyyy-MM-dd') return `${p.yyyy}-${p.MM}-${p.dd}`;
      return fmt.replace(/yyyy/g, p.yyyy).replace(/MM/g, p.MM).replace(/dd/g, p.dd).replace(/HH/g, p.HH).replace(/mm/g, p.mm).replace(/ss/g, p.ss);
    },
    base64DecodeWebSafe(str) { return Buffer.from(String(str).replace(/-/g, '+').replace(/_/g, '/'), 'base64'); },
    base64WebSafeDecode(str) { return Buffer.from(String(str).replace(/-/g, '+').replace(/_/g, '/'), 'base64'); },
    base64Decode(str) { return Buffer.from(String(str), 'base64'); },
    base64Encode(bytes) { return Buffer.from(bytes).toString('base64'); },
    base64WebSafeEncode(bytes) { return Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
    newBlob(data) {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(typeof data === 'string' ? data : Array.from(data));
      return {
        getDataAsString() { return buf.toString('utf8'); },
        getBytes() { return Array.from(buf); }
      };
    },
    sleep() {}
  };

  const PropertiesService = {
    getScriptProperties() {
      return {
        getProperty(k) { return Object.prototype.hasOwnProperty.call(props, k) ? props[k] : null; },
        setProperty(k, v) { props[k] = String(v); return this; },
        getProperties() { return Object.assign({}, props); },
        deleteProperty(k) { delete props[k]; return this; }
      };
    }
  };

  const CacheService = {
    getScriptCache() {
      return {
        get(k) { return cacheStore.has(k) ? cacheStore.get(k) : null; },
        put(k, v) { cacheStore.set(k, String(v)); },
        remove(k) { cacheStore.delete(k); },
        removeAll(keys) { (keys || []).forEach(k => cacheStore.delete(k)); }
      };
    }
  };

  const LockService = {
    getScriptLock() {
      return {
        tryLock() { return scriptLockAvailable; },
        waitLock() { if (!scriptLockAvailable) throw new Error('Lock timeout'); return true; },
        releaseLock() {}
      };
    }
  };

  const SpreadsheetApp = {
    openById(id) {
      if (!spreadsheets[id]) throw new Error('Spreadsheet not found: ' + id);
      return spreadsheets[id];
    }
  };

  const Session = {
    getActiveUser() { return { getEmail() { return activeEmail; } }; },
    getEffectiveUser() { return { getEmail() { return effectiveEmail; } }; }
  };

  const ScriptApp = {
    getProjectTriggers() { return triggers.slice(); },
    newTrigger(handler) {
      return {
        timeBased() {
          return {
            everyMinutes(minutes) {
              return {
                create() {
                  const trig = { handler, minutes, uniqueId: 'trg-' + (triggers.length + 1), getHandlerFunction() { return handler; }, getUniqueId() { return this.uniqueId; } };
                  triggers.push(trig);
                  return trig;
                }
              };
            }
          };
        }
      };
    },
    deleteTrigger(trig) { const i = triggers.indexOf(trig); if (i !== -1) triggers.splice(i, 1); },
    getService() { return { getUrl() { return 'https://script.google.com/macros/s/TEST_DEPLOYMENT/exec'; } }; }
  };

  const ContentService = {
    MimeType: { JSON: 'application/json', TEXT: 'text/plain' },
    createTextOutput(text) { return { content: text, mime: 'text/plain', setMimeType(m) { this.mime = m; return this; }, getContent() { return this.content; } }; }
  };

  const HtmlService = {
    XFrameOptionsMode: { DEFAULT: 'DEFAULT', ALLOWALL: 'ALLOWALL' },
    createHtmlOutputFromFile(name) { return { getContent() { return `<!-- mock ${name} -->`; } }; },
    createTemplateFromFile(name) {
      const data = { name, evaluate() { return { setTitle() { return this; }, addMetaTag() { return this; }, setXFrameOptionsMode() { return this; }, getContent() { return '<html>mock</html>'; } }; } };
      return data;
    }
  };

  const Gmail = {
    Users: {
      getProfile(userId) {
        if (!gmailStore.authorized) throw new Error('Gmail authorization required');
        return { emailAddress: gmailStore.profileEmail, messagesTotal: gmailStore.messages.length };
      },
      Messages: {
        list(userId, opts) {
          if (!gmailStore.authorized) throw new Error('Gmail authorization required');
          const q = (opts && opts.q) || '';
          gmailStore.queries.push(q);
          const afterM = q.match(/after:(\d+)/);
          const beforeM = q.match(/before:(\d+)/);
          const afterSec = afterM ? Number(afterM[1]) : null;
          const beforeSec = beforeM ? Number(beforeM[1]) : null;
          let filtered = gmailStore.messages.filter(m => {
            const sec = Math.floor(Number(m.internalDate) / 1000);
            if (afterSec !== null && sec <= afterSec) return false;
            if (beforeSec !== null && sec >= beforeSec) return false;
            return true;
          });
          const start = opts && opts.pageToken ? Number(opts.pageToken) : 0;
          const maxResults = (opts && opts.maxResults) || 50;
          const page = filtered.slice(start, start + maxResults);
          const next = start + maxResults < filtered.length ? String(start + maxResults) : undefined;
          return { messages: page.map(m => ({ id: m.id, threadId: m.threadId })), nextPageToken: next, resultSizeEstimate: filtered.length };
        },
        get(userId, id) {
          if (!gmailStore.authorized) throw new Error('Gmail authorization required');
          const msg = gmailStore.messages.find(m => m.id === id);
          if (!msg) throw new Error('Message not found: ' + id);
          return JSON.parse(JSON.stringify(msg));
        }
      }
    }
  };

  const context = {
    console: { log: (...a) => logs.push(a.map(String).join(' ')), error: (...a) => logs.push('ERROR ' + a.map(String).join(' ')) },
    Utilities, PropertiesService, CacheService, LockService, SpreadsheetApp, Session, ScriptApp,
    ContentService, HtmlService, Gmail,
    Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent
  };
  context.globalThis = context;
  vm.createContext(context);

  // Load all .gs files in deterministic order.
  const srcDir = path.resolve(__dirname, '../../src');
  const files = fs.readdirSync(srcDir).filter(f => f.endsWith('.gs')).sort((a, b) => {
    const order = ['Config.gs', 'Utils.gs', 'DateUtils.gs', 'DatabaseService.gs', 'AuditService.gs', 'AuthService.gs', 'StaffMatcher.gs', 'StaffService.gs', 'EmailParser.gs', 'GmailService.gs', 'ReconciliationService.gs', 'ReviewService.gs', 'SyncService.gs', 'MigrationService.gs', 'LeaveService.gs', 'DashboardService.gs', 'ReportService.gs', 'IntegrationService.gs', 'SettingsService.gs', 'Code.gs'];
    const ia = order.indexOf(a); const ib = order.indexOf(b);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib) || a.localeCompare(b);
  });
  for (const file of files) {
    const code = fs.readFileSync(path.join(srcDir, file), 'utf8');
    vm.runInContext(code, context, { filename: file });
  }

  const env = {
    context, props, spreadsheets, defaultSheet, triggers, logs, gmailStore, Utilities,
    setActiveEmail(email) { activeEmail = email; },
    setEffectiveEmail(email) { effectiveEmail = email; },
    setScriptLockAvailable(v) { scriptLockAvailable = !!v; },
    eval(code) { return vm.runInContext(code, context); },
    // Convenience: run without VM to call global functions
    call(name, ...args) { return context[name](...args); },
    initDatabase(actorEmail = 'admin@unisza.edu.my') {
      activeEmail = actorEmail; effectiveEmail = actorEmail;
      context.getSpreadsheetId_ = () => 'test-spreadsheet';
      return context.initializeDatabase();
    },
    addStaff(payload) {
      const res = context.createStaff(payload);
      if (!res.success) throw new Error('addStaff failed: ' + res.message);
      return res.data;
    },
    addUser(email, role, active = true, extra = {}) {
      const ss = context.openDb_();
      context.appendTableRow_(ss, 'Users_Roles', {
        user_id: 'USR-' + nextUuid(), email: email.toLowerCase(), staff_id: extra.staffId || '', role,
        unit_id: extra.unitId || '', active: active ? 'true' : 'false', created_at: new Date().toISOString(), updated_at: new Date().toISOString()
      });
    },
    as(email) { activeEmail = email; effectiveEmail = email; },
    makeGmailMessage({ id, threadId, from, subject, bodyText, bodyHtml, dateIso, internalDateMs, headersExtra, parts }) {
      const internal = internalDateMs !== undefined ? internalDateMs : new Date(dateIso || Date.now()).getTime();
      const headers = [
        { name: 'From', value: from || 'E-Cuti System <ecuti-notify@example.unisza.edu.my>' },
        { name: 'To', value: 'owner@unisza.edu.my' },
        { name: 'Subject', value: subject || '' },
        { name: 'Date', value: new Date(internal).toUTCString() }
      ];
      Object.keys(headersExtra || {}).forEach(k => headers.push({ name: k, value: headersExtra[k] }));
      const payload = parts ? { mimeType: 'multipart/alternative', headers, parts } : {
        mimeType: bodyHtml && !bodyText ? 'text/html' : 'text/plain', headers,
        body: { data: Utilities.base64WebSafeEncode(Buffer.from(bodyText || bodyHtml || '', 'utf8')) }
      };
      return { id, threadId: threadId || ('th-' + id), internalDate: String(internal), payload };
    }
  };
  return env;
}

module.exports = { createGasEnv };
