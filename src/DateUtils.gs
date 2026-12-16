/**
 * Date, time-zone and working-day utilities.
 * Internal date-only values are ISO YYYY-MM-DD strings in Asia/Kuala_Lumpur.
 */

const MS_PER_DAY_ = 86400000;

function pad2_(n) {
  return (n < 10 ? '0' : '') + n;
}

function klNowParts_(now) {
  const base = now ? new Date(now.getTime()) : new Date();
  // Malaysia (Asia/Kuala_Lumpur) is UTC+8 with no daylight saving.
  const shifted = new Date(base.getTime() + APP_META_.timezoneOffsetMinutes * 60000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    weekday: shifted.getUTCDay()
  };
}

function localTodayIso_(now) {
  const p = klNowParts_(now);
  return p.year + '-' + pad2_(p.month) + '-' + pad2_(p.day);
}

function localDateTimeIso_(now) {
  const base = now ? new Date(now.getTime()) : new Date();
  return base.toISOString();
}

function localTimeLabel_(now) {
  const p = klNowParts_(now);
  return pad2_(p.hour) + ':' + pad2_(p.minute) + ':' + pad2_(p.second);
}

function isoFromParts_(year, month, day) {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!isFinite(y) || !isFinite(m) || !isFinite(d)) return null;
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return y + '-' + pad2_(m) + '-' + pad2_(d);
}

function isValidIsoDate_(value) {
  const text = clean_(value);
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  return isoFromParts_(m[1], m[2], m[3]) === text;
}

function isoToUtcMs_(iso) {
  const m = clean_(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function utcMsToIso_(ms) {
  const d = new Date(ms);
  return d.getUTCFullYear() + '-' + pad2_(d.getUTCMonth() + 1) + '-' + pad2_(d.getUTCDate());
}

function addDaysIso_(iso, days) {
  if (!isValidIsoDate_(iso)) return '';
  return utcMsToIso_(isoToUtcMs_(iso) + Number(days || 0) * MS_PER_DAY_);
}

function dayOfWeekIso_(iso) {
  if (!isValidIsoDate_(iso)) return -1;
  return new Date(isoToUtcMs_(iso)).getUTCDay();
}

function daysBetweenIso_(fromIso, toIso) {
  if (!isValidIsoDate_(fromIso) || !isValidIsoDate_(toIso)) return NaN;
  return Math.round((isoToUtcMs_(toIso) - isoToUtcMs_(fromIso)) / MS_PER_DAY_);
}

function eachDateIso_(startIso, endIso) {
  if (!isValidIsoDate_(startIso) || !isValidIsoDate_(endIso)) return [];
  if (startIso > endIso) return [];
  const out = [];
  let cur = startIso;
  let guard = 0;
  while (cur <= endIso && guard < 3700) {
    out.push(cur);
    cur = addDaysIso_(cur, 1);
    guard++;
  }
  return out;
}

function inclusiveCalendarDays_(startIso, endIso) {
  if (!isValidIsoDate_(startIso) || !isValidIsoDate_(endIso) || endIso < startIso) return 0;
  return daysBetweenIso_(startIso, endIso) + 1;
}

function monthBoundsIso_(year, month) {
  const start = isoFromParts_(year, month, 1);
  if (!start) return null;
  const nextMonth = month === 12 ? { y: year + 1, m: 1 } : { y: year, m: month + 1 };
  const end = addDaysIso_(isoFromParts_(nextMonth.y, nextMonth.m, 1), -1);
  return { start: start, end: end };
}

function parseMonthKey_(monthKey) {
  const m = clean_(monthKey).match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return monthBoundsIso_(year, month);
}

function formatDisplayDate_(iso, lang) {
  if (!isValidIsoDate_(iso)) return '';
  const parts = iso.split('-');
  return parts[2] + '/' + parts[1] + '/' + parts[0];
}

function formatShortDate_(iso) {
  if (!isValidIsoDate_(iso)) return '';
  const p = iso.split('-');
  return Number(p[2]) + '/' + Number(p[1]);
}

/**
 * Combine date lists into readable ranges without changing underlying records.
 * Input dates are ISO strings; output e.g. ["12-14/12", "20/12"].
 */
function formatDateRangesCompact_(dates) {
  const sorted = unique_((dates || []).filter(isValidIsoDate_)).sort();
  if (!sorted.length) return [];
  const ranges = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (daysBetweenIso_(prev, sorted[i]) === 1) {
      prev = sorted[i];
    } else {
      ranges.push([start, prev]);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push([start, prev]);
  return ranges.map(function (pair) {
    const a = pair[0];
    const b = pair[1];
    const ap = a.split('-');
    const bp = b.split('-');
    const sameYear = ap[0] === bp[0];
    if (a === b) return sameYear ? Number(ap[2]) + '/' + Number(ap[1]) : Number(ap[2]) + '/' + Number(ap[1]) + '/' + ap[0].slice(2);
    const aLabel = Number(ap[2]) + (ap[1] !== bp[1] || ap[0] !== bp[0] ? '/' + Number(ap[1]) : '');
    const bLabel = sameYear ? Number(bp[2]) + '/' + Number(bp[1]) : Number(bp[2]) + '/' + Number(bp[1]) + '/' + bp[0].slice(2);
    return aLabel + '-' + bLabel;
  });
}

function formatDateRangesLong_(dates) {
  const sorted = unique_((dates || []).filter(isValidIsoDate_)).sort();
  if (!sorted.length) return [];
  const ranges = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (daysBetweenIso_(prev, sorted[i]) === 1) {
      prev = sorted[i];
    } else {
      ranges.push([start, prev]);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push([start, prev]);
  return ranges.map(function (pair) {
    return pair[0] === pair[1] ? formatDisplayDate_(pair[0]) : formatDisplayDate_(pair[0]) + ' – ' + formatDisplayDate_(pair[1]);
  });
}

/**
 * Strict parser for notification date formats: DD-MM-YYYY, DD-MM-YY, DD/MM/YYYY, DD/MM/YY.
 * Returns { ok, iso, ambiguousYear, reason }.
 */
function parseNotificationDate_(raw, options) {
  const opts = options || {};
  const text = normaliseUnicode_(raw).trim().replace(/\s+/g, ' ');
  const m = text.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{2}|\d{4})$/);
  if (!m) return { ok: false, iso: null, ambiguousYear: false, reason: 'INVALID_DATE' };
  const day = Number(m[1]);
  const month = Number(m[2]);
  const yearToken = m[3];
  let year;
  let ambiguousYear = false;
  if (yearToken.length === 4) {
    year = Number(yearToken);
  } else {
    const yy = Number(yearToken);
    const refIso = options && opts.referenceDate
      ? (isValidIsoDate_(opts.referenceDate) ? opts.referenceDate : localTodayIso_(new Date(opts.referenceDate)))
      : localTodayIso_();
    const refMs = isoToUtcMs_(refIso);
    const candidates = [1900 + yy, 2000 + yy, 2100 + yy];
    let best = null;
    let bestDiff = Infinity;
    const scored = candidates.map(function (y) {
      const candidateIso = isoFromParts_(y, month, day);
      if (!candidateIso) return null;
      const diff = Math.abs((isoToUtcMs_(candidateIso) - refMs) / MS_PER_DAY_);
      return { year: y, iso: candidateIso, diff: diff };
    }).filter(Boolean);
    if (!scored.length) return { ok: false, iso: null, ambiguousYear: false, reason: 'INVALID_DATE' };
    scored.forEach(function (item) {
      if (item.diff < bestDiff) {
        bestDiff = item.diff;
        best = item;
      }
    });
    year = best.year;
    // More than two years away from the notification context is ambiguous and requires review.
    if (best.diff > 730) ambiguousYear = true;
  }
  const iso = isoFromParts_(year, month, day);
  if (!iso) return { ok: false, iso: null, ambiguousYear: ambiguousYear, reason: 'INVALID_DATE' };
  return { ok: true, iso: iso, ambiguousYear: ambiguousYear, reason: null, year: year, month: month, day: day };
}

function parseIsoTimestampMs_(value) {
  if (!value) return NaN;
  if (value instanceof Date) return value.getTime();
  const d = new Date(value);
  return d.getTime();
}

function isWorkingDayIso_(iso, calendar) {
  const cal = calendar || {};
  const working = Array.isArray(cal.workingDays) ? cal.workingDays : DEFAULT_WORKING_DAYS_;
  const holidays = cal.holidays || {};
  const dow = dayOfWeekIso_(iso);
  if (dow < 0) return false;
  if (Object.prototype.hasOwnProperty.call(holidays, iso) && holidays[iso]) return false;
  return working.indexOf(dow) !== -1;
}

function isWeekendDayIso_(iso, calendar) {
  const cal = calendar || {};
  const weekend = Array.isArray(cal.weekendDays) ? cal.weekendDays : DEFAULT_WEEKEND_DAYS_;
  const dow = dayOfWeekIso_(iso);
  return weekend.indexOf(dow) !== -1;
}

function countWorkingDays_(dates, calendar) {
  return (dates || []).filter(function (d) { return isWorkingDayIso_(d, calendar); }).length;
}

function temporalStatusFor_(startIso, endIso, todayIso) {
  const today = todayIso || localTodayIso_();
  if (!isValidIsoDate_(startIso) || !isValidIsoDate_(endIso)) return 'UPCOMING';
  if (today < startIso) return 'UPCOMING';
  if (today > endIso) return 'PAST';
  return 'CURRENT';
}
