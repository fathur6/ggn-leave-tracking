'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGasEnv } = require('../helpers/mock-gas');

const env = createGasEnv();
const call = (name, ...args) => { const r = env.call(name, ...args); return (r && typeof r === 'object') ? JSON.parse(JSON.stringify(r)) : r; };

test('December-to-January transitions are inclusive and correct', () => {
  const dates = call('eachDateIso_', '2026-12-30', '2027-01-02');
  assert.deepEqual(dates, ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.equal(call('inclusiveCalendarDays_', '2026-12-30', '2027-01-02'), 4);
});

test('Leap year accepts 29 February and rejects invalid leap date', () => {
  assert.equal(call('isValidIsoDate_', '2028-02-29'), true);
  assert.equal(call('isValidIsoDate_', '2027-02-29'), false);
  assert.equal(call('isValidIsoDate_', '2026-02-31'), false);
  assert.equal(call('isValidIsoDate_', '2026-04-31'), false);
  const r = call('parseNotificationDate_', '29-02-2027', { referenceDate: '2026-12-01' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'INVALID_DATE');
});

test('Date formats DD-MM-YYYY, DD-MM-YY, DD/MM/YYYY, DD/MM/YY parse strictly', () => {
  assert.equal(call('parseNotificationDate_', '15-12-2026', { referenceDate: '2026-12-01' }).iso, '2026-12-15');
  assert.equal(call('parseNotificationDate_', '15/12/2026', { referenceDate: '2026-12-01' }).iso, '2026-12-15');
  assert.equal(call('parseNotificationDate_', '15-12-26', { referenceDate: '2026-12-01' }).iso, '2026-12-15');
  assert.equal(call('parseNotificationDate_', '15/12/26', { referenceDate: '2026-12-01' }).iso, '2026-12-15');
  assert.equal(call('parseNotificationDate_', '2026-12-15', { referenceDate: '2026-12-01' }).ok, false);
});

test('Single-day and continuous multi-day ranges', () => {
  assert.deepEqual(call('eachDateIso_', '2026-12-15', '2026-12-15'), ['2026-12-15']);
  assert.deepEqual(call('eachDateIso_', '2026-12-20', '2026-12-21'), ['2026-12-20', '2026-12-21']);
  assert.equal(call('inclusiveCalendarDays_', '2026-12-20', '2026-12-21'), 2);
});

test('Non-consecutive dates format into readable separate ranges', () => {
  const compact = call('formatDateRangesCompact_', ['2026-12-04', '2026-12-24', '2026-12-30']);
  assert.deepEqual(compact, ['4/12', '24/12', '30/12']);
  const ranges = call('formatDateRangesCompact_', ['2026-12-12', '2026-12-13', '2026-12-14', '2026-12-20']);
  assert.deepEqual(ranges, ['12-14/12', '20/12']);
  const cross = call('formatDateRangesCompact_', ['2026-12-30', '2026-12-31', '2027-01-01']);
  assert.deepEqual(cross, ['30/12-1/1/27']);
});

test('Default working week Sunday-Thursday with Friday/Saturday weekend', () => {
  const calendar = { workingDays: [0, 1, 2, 3, 4], weekendDays: [5, 6], holidays: {} };
  // 2026-12-18 is Friday, 2026-12-19 Saturday, 2026-12-20 Sunday
  assert.equal(call('isWeekendDayIso_', '2026-12-18', calendar), true);
  assert.equal(call('isWeekendDayIso_', '2026-12-19', calendar), true);
  assert.equal(call('isWeekendDayIso_', '2026-12-20', calendar), false);
  assert.equal(call('isWorkingDayIso_', '2026-12-17', calendar), true); // Thursday
  assert.equal(call('isWorkingDayIso_', '2026-12-18', calendar), false); // Friday
});

test('Configured public holidays are excluded from working days', () => {
  const calendar = { workingDays: [0, 1, 2, 3, 4], weekendDays: [5, 6], holidays: { '2026-12-21': 'Configured Test Holiday' } };
  const dates = call('eachDateIso_', '2026-12-20', '2026-12-22');
  assert.equal(call('countWorkingDays_', dates, calendar), 2); // 20 Mon? 2026-12-20 is Sunday working, 21 holiday excluded, 22 working
  assert.equal(call('isWorkingDayIso_', '2026-12-21', calendar), false);
});

test('Local midnight in Asia/Kuala_Lumpur uses UTC+8, not UTC date', () => {
  // 2026-12-16 16:30 UTC = 2026-12-17 00:30 MYT
  assert.equal(call('localTodayIso_', new Date('2026-12-16T16:30:00.000Z')), '2026-12-17');
  // 2026-12-16 15:30 UTC = 2026-12-16 23:30 MYT
  assert.equal(call('localTodayIso_', new Date('2026-12-16T15:30:00.000Z')), '2026-12-16');
});

test('Time-zone conversion of Gmail epoch timestamps to KL local date', () => {
  const ms = new Date('2026-12-15T17:00:00.000Z').getTime(); // 2026-12-16 01:00 MYT
  const iso = call('localTodayIso_', new Date(ms));
  assert.equal(iso, '2026-12-16');
});

test('Month bounds and parsing of month key', () => {
  assert.deepEqual(call('parseMonthKey_', '2026-12'), { start: '2026-12-01', end: '2026-12-31' });
  assert.deepEqual(call('parseMonthKey_', '2028-02'), { start: '2028-02-01', end: '2028-02-29' });
  assert.equal(call('parseMonthKey_', '2026-13'), null);
});

test('Temporal status derived dynamically without altering approval status', () => {
  assert.equal(call('temporalStatusFor_', '2026-12-20', '2026-12-22', '2026-12-16'), 'UPCOMING');
  assert.equal(call('temporalStatusFor_', '2026-12-15', '2026-12-17', '2026-12-16'), 'CURRENT');
  assert.equal(call('temporalStatusFor_', '2026-12-10', '2026-12-12', '2026-12-16'), 'PAST');
});

test('Two-digit year policy flags dates far from the notification context', () => {
  const ok = call('parseNotificationDate_', '05-12-26', { referenceDate: '2026-11-10' });
  assert.equal(ok.ok, true);
  assert.equal(ok.iso, '2026-12-05');
  assert.equal(ok.ambiguousYear, false);
  const amb = call('parseNotificationDate_', '05-12-99', { referenceDate: '2026-12-01' });
  assert.equal(amb.ok, true);
  assert.equal(amb.ambiguousYear, true);
});
