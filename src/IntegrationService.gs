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
