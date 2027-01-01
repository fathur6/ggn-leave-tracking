/**
 * IntegrationService — authenticated, minimal summary contract for the GGN
 * Management Dashboard and PPS Staff Portal integration.
 * No anonymous endpoint is exposed. Medical/sensitive details are never included.
 */

function getAppUrl_() {
  try {
    return ScriptApp.getService().getUrl() || '';
  } catch (error) {
    return '';
  }
}

function getIntegrationSummary() {
  return apiResponse_({ permission: PERMISSIONS_.VIEW_MANAGEMENT_REPORTS }, function (actor) {
    const summaryResponse = getDashboardSummary({});
    if (!summaryResponse || !summaryResponse.success) {
      throw appError_((summaryResponse && summaryResponse.errorCode) || 'ERROR', (summaryResponse && summaryResponse.message) || 'Unable to build integration summary.');
    }
    const d = summaryResponse.data;
    const k = d.kpis;
    return {
      schemaVersion: APP_META_.integrationSchemaVersion,
      generatedAt: d.generatedAt,
      date: d.date,
      totalActiveStaff: k.totalActiveStaff,
      noRecordedAbsence: k.noRecordedAbsence,
      confirmedAbsentStaff: k.confirmedAbsentStaff,
      pendingApplicationStaff: k.pendingApplicationsStaff === null ? null : k.pendingApplicationsStaff,
      courseAttendanceStaff: k.attendingCourses,
      officialDutyStaff: k.onOfficialDuty,
      recordedAvailabilityPct: k.recordedAvailabilityPct,
      projectedAvailabilityPct: k.projectedAvailabilityPct,
      lastSuccessfulSync: d.daily.lastSuccessfulSync || '',
      dataFreshness: {
        status: d.daily.freshness.status,
        stale: d.daily.freshness.stale,
        minutesSinceSuccess: d.daily.freshness.minutesSinceSuccess,
        thresholdMinutes: d.daily.freshness.thresholdMinutes,
        lastSuccessfulSync: d.daily.lastSuccessfulSync || ''
      },
      moduleUrl: getAppUrl_(),
      requesterRole: actor.role
    };
  });
}

/** Export only the screened rolling 14-day email view to a separate private workbook. */
function publishTaskMailCalendar_(ss) {
  const targetId = clean_(PropertiesService.getScriptProperties().getProperty('TASK_MAIL_CALENDAR_SPREADSHEET_ID'));
  if (!targetId) return;
  if (targetId === ss.getId()) throw new Error('The task email workbook must be separate from the leave database.');
  const target = SpreadsheetApp.openById(targetId).getSheetByName('TaskMailCalendar');
  if (!target) throw new Error('Missing TaskMailCalendar sheet.');

  const ctx = loadDashboardContext_(ss, null, { displayMode: true });
  const windowStart = ctx.today;
  const windowEnd = addDaysIso_(windowStart, 13);
  ctx.rangeFrom = windowStart;
  ctx.rangeTo = windowEnd;
  const memberEmails = ctx.activeStaff.map(function (staff) { return clean_(staff.email).toLowerCase(); });
  const seen = new Set();
  const viewerEmails = readTable_(ss, 'Users_Roles').filter(function (row) {
    const email = clean_(row.email).toLowerCase();
    if (!email || seen.has(email)) return false;
    seen.add(email); // Match the first-row rule in getActor_.
    const permissions = ROLE_PERMISSIONS_[normaliseStoredRole_(row.role)] || [];
    return isInAllowedDomain_(email) && isTruthy_(row.active) && permissions.indexOf(PERMISSIONS_.VIEW_CALENDAR) !== -1;
  }).map(function (row) { return clean_(row.email).toLowerCase(); });
  const events = buildCalendarEventList_(ctx, null, { statusFilter: 'ALL' })
    .filter(function (event) { return event.confirmed; })
    .map(function (event) {
      return { name: event.staffDisplayName, label: event.labelMy, colour: event.colourToken, dates: event.dates };
    });
  const snapshot = JSON.stringify({
    version: 2, generatedAt: nowIso_(),
    windowStart: windowStart, windowEnd: windowEnd,
    memberEmails: memberEmails, viewerEmails: viewerEmails, events: events
  });
  if (snapshot.length > 49000) throw new Error('Task email calendar snapshot exceeds the workbook cell limit.');
  target.getRange('A1').setValue(snapshot);
}
