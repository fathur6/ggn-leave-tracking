/**
 * DashboardService — overview dashboard, digital whiteboard, timeline, calendar
 * and privacy-filtered operational views.
 */

function isStaffActive_(row, todayIso) {
  if (!row) return false;
  if (!isTruthy_(row.active)) return false;
  const status = cleanUpper_(row.employment_status || 'ACTIVE');
  if (status === 'INACTIVE' || status === 'RETIRED') return false;
  const start = isoFromSheetValue_(row.effective_start_date);
  const end = isoFromSheetValue_(row.effective_end_date);
  const today = todayIso || localTodayIso_();
  if (start && start > today) return false;
  if (end && end < today) return false;
  return true;
}

function isConfirmedRecord_(record) {
  if (!record) return false;
  if (cleanUpper_(record.approval_status) === 'APPROVED') return true;
  if (cleanUpper_(record.source_type) !== 'GMAIL_AUTO' && cleanUpper_(record.verification_status) === 'MANUALLY_VERIFIED') return true;
  return false;
}

function canSeeSensitive_(actor, displayMode) {
  if (displayMode) return false;
  return hasPermission_(actor, PERMISSIONS_.VIEW_SENSITIVE_CATEGORIES);
}

function leaveTypeForRecord_(record, leaveTypes) {
  return leaveTypeById_(leaveTypes, record.leave_type_id) ||
    leaveTypeByCode_(leaveTypes, record.leave_type_code) ||
    leaveTypeByCode_(leaveTypes, 'UNKNOWN');
}

function whiteboardColumnFor_(ltCode, masked) {
  const code = cleanUpper_(ltCode) || 'UNKNOWN';
  if (masked) return code === 'ML' ? 'medical' : 'other';
  if (code === 'ML') return 'medical';
  if (code === 'CTR') return 'ctr';
  if (code === 'TR') return 'course';
  if (code === 'OD') return 'duty';
  if (code === 'WFH') return 'other';
  if (code === 'AL' || code === 'EL' || code === 'OL' || code === 'UNKNOWN') return 'annual';
  return 'other';
}

function serialiseLeaveForView_(record, ctx) {
  const lt = leaveTypeForRecord_(record, ctx.leaveTypes);
  const code = lt ? lt.code : (cleanUpper_(record.leave_type_code) || 'UNKNOWN');
  const displayMode = !!ctx.displayMode;
  const actor = ctx.actor;
  const ownRecord = actor && actor.role === ROLES_.STAFF && clean_(actor.staffId) && clean_(actor.staffId) === clean_(record.staff_id);
  const sensitive = !!(lt && lt.is_sensitive);
  const masked = sensitive && (!canSeeSensitive_(actor, displayMode) && !ownRecord || displayMode);
  const staffRow = ctx.staffById[clean_(record.staff_id)] || null;
  const unitId = staffRow ? clean_(staffRow.unit_id) : '';
  const unit = ctx.unitById[unitId] || null;
  const approvalStatus = cleanUpper_(record.approval_status) || 'UNKNOWN';
  const trackingStatus = cleanUpper_(record.tracking_status) || 'ACTIVE';
  const verificationStatus = cleanUpper_(record.verification_status) || 'UNVERIFIED';
  const confirmed = isConfirmedRecord_(record);
  const dates = getRecordEffectiveDatesCached_(record, ctx);
  const labelEn = masked ? 'Unavailable' : (code === 'UNKNOWN' ? 'Leave' : (lt ? lt.name_en : code));
  const labelMy = masked ? 'Tidak Tersedia' : (code === 'UNKNOWN' ? 'Cuti' : (lt ? lt.name_my : code));
  const colourToken = masked ? 'slate' : (lt ? lt.colour_token : 'slate');
  const out = {
    leaveId: clean_(record.leave_id),
    staffId: clean_(record.staff_id),
    staffDisplayName: staffRow ? clean_(staffRow.display_name || staffRow.full_name) : '',
    staffFullName: staffRow ? clean_(staffRow.full_name) : '',
    staffDisplayOrder: staffRow ? Number(staffRow.display_order) || 0 : 0,
    unitId: unitId,
    unitNameEn: unit ? unit.unit_name_en : '',
    unitNameMy: unit ? unit.unit_name_my : '',
    leaveTypeCode: masked ? 'UNAVAILABLE' : code,
    leaveTypeNameEn: labelEn,
    leaveTypeNameMy: labelMy,
    labelEn: labelEn,
    labelMy: labelMy,
    leaveSubtype: masked ? '' : clean_(record.leave_subtype),
    colourToken: colourToken,
    masked: masked,
    isSensitive: sensitive,
    startDate: isoFromSheetValue_(record.start_date),
    endDate: isoFromSheetValue_(record.end_date),
    originalStartDate: isoFromSheetValue_(record.original_start_date) || isoFromSheetValue_(record.start_date),
    originalEndDate: isoFromSheetValue_(record.original_end_date) || isoFromSheetValue_(record.end_date),
    dates: dates,
    cancelledDates: parseCancelledDates_(record.cancelled_dates),
    durationType: clean_(record.duration_type) || 'FULL_DAY',
    startTime: clean_(record.start_time),
    endTime: clean_(record.end_time),
    calendarDays: Number(record.calendar_days) || dates.length,
    workingDays: Number(record.working_days) || 0,
    trackingStatus: trackingStatus,
    approvalStatus: masked ? null : approvalStatus,
    verificationStatus: masked ? null : verificationStatus,
    sourceType: hasPermission_(actor, PERMISSIONS_.VIEW_SOURCE_EMAIL_REF) && !displayMode ? clean_(record.source_type) : null,
    notificationType: hasPermission_(actor, PERMISSIONS_.VIEW_SOURCE_EMAIL_REF) && !displayMode ? clean_(record.notification_type) : null,
    confirmed: confirmed,
    pending: !confirmed,
    temporalStatus: temporalStatusFor_(isoFromSheetValue_(record.start_date), isoFromSheetValue_(record.end_date), ctx.today),
    displayColumn: whiteboardColumnFor_(code, masked),
    hasCancelledDates: parseCancelledDates_(record.cancelled_dates).length > 0,
    colourName: colourToken
  };
  if (masked) {
    out.unitId = unitId;
  }
  if (hasPermission_(actor, PERMISSIONS_.VIEW_RESTRICTED_NOTES) && !displayMode) {
    out.restrictedNote = clean_(record.restricted_note);
    out.externalReference = clean_(record.external_reference);
    out.manualOverride = clean_(record.manual_override);
    out.createdBy = clean_(record.created_by);
    out.createdAt = timestampFromSheetValue_(record.created_at);
    out.updatedBy = clean_(record.updated_by);
    out.updatedAt = timestampFromSheetValue_(record.updated_at);
    out.version = Number(record.version) || 1;
    out.cancelledAt = timestampFromSheetValue_(record.cancelled_at);
    out.cancelledBy = clean_(record.cancelled_by);
  }
  return out;
}

function getRecordEffectiveDatesCached_(record, ctx) {
  const id = clean_(record.leave_id);
  if (!ctx.effectiveDatesCache) ctx.effectiveDatesCache = {};
  if (!Object.prototype.hasOwnProperty.call(ctx.effectiveDatesCache, id)) {
    ctx.effectiveDatesCache[id] = getRecordActiveDates_(record);
  }
  return ctx.effectiveDatesCache[id].slice();
}

function loadDashboardContext_(ss, actor, options) {
  const opts = options || {};
  const today = localTodayIso_();
  const staffRows = readTable_(ss, 'Staff');
  const units = getUnits_(ss);
  const leaveTypes = getLeaveTypes_(ss);
  const calendar = getWorkingCalendar_(ss);
  const leaveRows = readTable_(ss, 'Leave_Records');
  const staffById = {};
  staffRows.forEach(function (s) { staffById[clean_(s.staff_id)] = s; });
  const unitById = {};
  units.forEach(function (u) { unitById[u.unit_id] = u; });
  const activeStaff = staffRows.filter(function (s) { return isStaffActive_(s, today); }).sort(function (a, b) {
    return (Number(a.display_order) || 0) - (Number(b.display_order) || 0) || clean_(a.display_name).localeCompare(clean_(b.display_name));
  });
  const activeStaffIdSet = {};
  activeStaff.forEach(function (s) { activeStaffIdSet[clean_(s.staff_id)] = true; });
  const actorStaffId = actor && actor.staffId ? clean_(actor.staffId) : '';
  const actorStaffRow = actorStaffId ? staffById[actorStaffId] : null;
  const allowedStaffIds = opts.restrictToOwnStaff && actorStaffRow
    ? (function () { const o = {}; o[actorStaffId] = true; return o; })()
    : null;
  const activeOpsRecords = leaveRows.filter(function (r) {
    if (isTruthy_(r.archived)) return false;
    if (cleanUpper_(r.tracking_status) !== 'ACTIVE') return false;
    const st = cleanUpper_(r.approval_status);
    if (st === 'REJECTED' || st === 'CANCELLED') return false;
    if (!opts.includeInactiveStaff && !activeStaffIdSet[clean_(r.staff_id)]) return false;
    if (allowedStaffIds && !allowedStaffIds[clean_(r.staff_id)]) return false;
    return true;
  });
  const ctx = {
    ss: ss, today: today, actor: actor, staffRows: staffRows, activeStaff: activeStaff,
    staffById: staffById, units: units, unitById: unitById, leaveTypes: leaveTypes,
    calendar: calendar, leaveRows: leaveRows, activeOpsRecords: activeOpsRecords,
    displayMode: !!opts.displayMode,
    effectiveDatesCache: {}
  };
  // Precompute effective dates for active records.
  activeOpsRecords.forEach(function (r) {
    ctx.effectiveDatesCache[clean_(r.leave_id)] = getRecordActiveDates_(r);
  });
  return ctx;
}

function recordAffectsAvailability_(record, ctx) {
  const lt = leaveTypeForRecord_(record, ctx.leaveTypes);
  if (!lt) return true;
  return lt.affects_working_availability !== false;
}

function recordsForDate_(ctx, isoDate, options) {
  const opts = options || {};
  return ctx.activeOpsRecords.filter(function (r) {
    const dates = ctx.effectiveDatesCache[clean_(r.leave_id)] || [];
    if (dates.indexOf(isoDate) === -1) return false;
    if (opts.affectsAvailabilityOnly && !recordAffectsAvailability_(r, ctx)) return false;
    if (opts.confirmedOnly && !isConfirmedRecord_(r)) return false;
    return true;
  });
}

function dataFreshnessLight_(ss) {
  const lastSuccess = getSettingString_(ss, 'last_successful_sync_at', '');
  const threshold = getSettingNumber_(ss, 'stale_after_minutes', 30);
  const autoEnabled = getSettingBool_(ss, 'auto_sync_enabled', true);
  if (!lastSuccess) {
    return { lastSuccessfulSync: '', status: 'NEVER', stale: true, minutesSinceSuccess: null, thresholdMinutes: threshold, autoSyncEnabled: autoEnabled, label: 'Never synchronised' };
  }
  const ms = parseIsoTimestampMs_(lastSuccess);
  if (!isFinite(ms)) return { lastSuccessfulSync: lastSuccess, status: 'STALE', stale: true, minutesSinceSuccess: null, thresholdMinutes: threshold, autoSyncEnabled: autoEnabled, label: 'Unknown freshness' };
  const minutes = Math.max(0, Math.round((Date.now() - ms) / 60000));
  const stale = minutes > threshold || !autoEnabled;
  return {
    lastSuccessfulSync: lastSuccess,
    status: stale ? 'STALE' : 'FRESH',
    stale: stale,
    minutesSinceSuccess: minutes,
    thresholdMinutes: threshold,
    autoSyncEnabled: autoEnabled,
    label: stale ? 'Stale' : 'Fresh'
  };
}

function getDataRevision() {
  return apiResponse_({ anyPermission: [PERMISSIONS_.VIEW_WORKSPACE, PERMISSIONS_.VIEW_DASHBOARD, PERMISSIONS_.VIEW_WHITEBOARD] }, function (actor) {
    const ss = openDb_();
    const out = {
      revision: getRevision_(ss),
      today: localTodayIso_(),
      serverTime: nowIso_(),
      lastSuccessfulSync: getSettingString_(ss, 'last_successful_sync_at', ''),
      lastSyncStatus: getSettingString_(ss, 'last_sync_status', ''),
      autoSyncEnabled: getSettingBool_(ss, 'auto_sync_enabled', true)
    };
    if (hasPermission_(actor, PERMISSIONS_.MANAGE_REVIEW)) {
      try {
        const reviews = readTable_(ss, 'Review_Queue');
        out.openReviewCount = reviews.filter(function (r) { return cleanUpper_(r.review_status || 'OPEN') === 'OPEN'; }).length;
      } catch (e) { out.openReviewCount = 0; }
    }
    return out;
  });
}

/* -------------------------------------------------------------------------- *
 * Overview dashboard
 * -------------------------------------------------------------------------- */

function getDashboardSummary(filters) {
  return apiResponse_({ permission: PERMISSIONS_.VIEW_DASHBOARD }, function (actor) {
    const ss = openDb_();
    const f = filters || {};
    const baseCtx = loadDashboardContext_(ss, actor, { displayMode: false });
    const requestedDate = isValidIsoDate_(f.date) ? f.date : baseCtx.today;
    const today = requestedDate;
    const ctx = baseCtx;
    const activeStaff = ctx.activeStaff;
    const unitFilter = clean_(f.unitId);
    const scopedStaff = unitFilter ? activeStaff.filter(function (s) { return clean_(s.unit_id) === unitFilter; }) : activeStaff;
    const scopedStaffIds = {};
  scopedStaff.forEach(function (s) { scopedStaffIds[clean_(s.staff_id)] = true; });
    const canSeePending = hasPermission_(actor, PERMISSIONS_.VIEW_PENDING_SUMMARY);
    const canSeeMisc = hasPermission_(actor, PERMISSIONS_.MANAGE_REVIEW) || hasPermission_(actor, PERMISSIONS_.VIEW_SOURCE_EMAIL_REF);

    function uniqueStaffFromRecords(records, predicate) {
      const set = {};
      records.forEach(function (r) {
        if (!scopedStaffIds[clean_(r.staff_id)]) return;
        if (predicate && !predicate(r)) return;
        set[clean_(r.staff_id)] = true;
      });
      return Object.keys(set).length;
    }
    const tomorrow = addDaysIso_(today, 1);
    const weekEnd = addDaysIso_(today, 7);
    const todayRecordsAll = recordsForDate_(ctx, today, {});
    const todayAbsenceRecords = todayRecordsAll.filter(function (r) { return recordAffectsAvailability_(r, ctx); });
    const todayConfirmedAbsence = todayAbsenceRecords.filter(isConfirmedRecord_);
    const todayUnconfirmedAbsence = todayAbsenceRecords.filter(function (r) { return !isConfirmedRecord_(r); });
    const todayConfirmedIds = {};
    todayConfirmedAbsence.forEach(function (r) { if (scopedStaffIds[clean_(r.staff_id)]) todayConfirmedIds[clean_(r.staff_id)] = true; });
    const todayAnyAbsenceIds = {};
    todayAbsenceRecords.forEach(function (r) { if (scopedStaffIds[clean_(r.staff_id)]) todayAnyAbsenceIds[clean_(r.staff_id)] = true; });
    const totalActiveStaff = scopedStaff.length;
    const confirmedAbsentStaff = Object.keys(todayConfirmedIds).length;
    const anyAbsentStaff = Object.keys(todayAnyAbsenceIds).length;
    const noRecordedAbsence = Math.max(0, totalActiveStaff - anyAbsentStaff);
    const confirmedAvailable = Math.max(0, totalActiveStaff - confirmedAbsentStaff);
    const projectedAvailable = Math.max(0, totalActiveStaff - anyAbsentStaff);
    const recordedAvailabilityPct = totalActiveStaff ? Math.round((confirmedAvailable / totalActiveStaff) * 1000) / 10 : 100;
    const projectedAvailabilityPct = totalActiveStaff ? Math.round((projectedAvailable / totalActiveStaff) * 1000) / 10 : 100;

    function countConfirmedByCodes(codes) {
      return uniqueStaffFromRecords(todayAbsenceRecords, function (r) {
        const lt = leaveTypeForRecord_(r, ctx.leaveTypes);
        const code = lt ? lt.code : cleanUpper_(r.leave_type_code);
        return isConfirmedRecord_(r) && codes.indexOf(code) !== -1;
      });
    }
    function countActiveByCodes(codes) {
      return uniqueStaffFromRecords(todayAbsenceRecords, function (r) {
        const lt = leaveTypeForRecord_(r, ctx.leaveTypes);
        const code = lt ? lt.code : cleanUpper_(r.leave_type_code);
        return codes.indexOf(code) !== -1;
      });
    }
    const onApprovedAnnualLeave = countConfirmedByCodes(['AL']);
    const onApprovedOtherLeave = uniqueStaffFromRecords(todayAbsenceRecords, function (r) {
      const lt = leaveTypeForRecord_(r, ctx.leaveTypes);
      const code = lt ? lt.code : cleanUpper_(r.leave_type_code);
      return isConfirmedRecord_(r) && ['AL', 'ML', 'TR', 'OD', 'WFH'].indexOf(code) === -1;
    });
    const onMedicalLeave = countActiveByCodes(['ML']);
    const attendingCourses = countActiveByCodes(['TR']);
    const onOfficialDuty = countActiveByCodes(['OD']);

    // Pending applications: active records pending/supported with end >= today.
    const pendingRecords = ctx.activeOpsRecords.filter(function (r) {
      if (!scopedStaffIds[clean_(r.staff_id)]) return false;
      const st = cleanUpper_(r.approval_status);
      if (st !== 'PENDING' && st !== 'SUPPORTED') return false;
      const end = isoFromSheetValue_(r.end_date);
      return end >= today;
    });
    const pendingStaffIds = {};
    pendingRecords.forEach(function (r) { pendingStaffIds[clean_(r.staff_id)] = true; });
    const pendingApplicationsStaff = Object.keys(pendingStaffIds).length;

    const upcomingSevenRecords = ctx.activeOpsRecords.filter(function (r) {
      if (!scopedStaffIds[clean_(r.staff_id)]) return false;
      if (!recordAffectsAvailability_(r, ctx)) return false;
      const dates = ctx.effectiveDatesCache[clean_(r.leave_id)] || [];
      return dates.some(function (d) { return d >= tomorrow && d <= weekEnd; });
    });
    const upcomingSevenStaffIds = {};
    upcomingSevenRecords.forEach(function (r) { upcomingSevenStaffIds[clean_(r.staff_id)] = true; });

    // Unique-staff status distribution for today (primary status per staff for chart).
    const activeStaffByUnit = {};
    scopedStaff.forEach(function (s) {
      const uid = clean_(s.unit_id) || '__none__';
      if (!activeStaffByUnit[uid]) activeStaffByUnit[uid] = [];
      activeStaffByUnit[uid].push(s);
    });
    const distribution = { noAbsence: 0, annual: 0, otherLeave: 0, medical: 0, course: 0, duty: 0, pending: 0 };
    scopedStaff.forEach(function (s) {
      const sid = clean_(s.staff_id);
      const recs = todayAbsenceRecords.filter(function (r) { return clean_(r.staff_id) === sid; });
      if (!recs.length) { distribution.noAbsence++; return; }
      const confirmed = recs.filter(isConfirmedRecord_);
      if (!confirmed.length) { distribution.pending++; return; }
      const codes = confirmed.map(function (r) { const lt = leaveTypeForRecord_(r, ctx.leaveTypes); return lt ? lt.code : cleanUpper_(r.leave_type_code); });
      if (codes.indexOf('ML') !== -1) distribution.medical++;
      else if (codes.indexOf('AL') !== -1) distribution.annual++;
      else if (codes.indexOf('TR') !== -1) distribution.course++;
      else if (codes.indexOf('OD') !== -1) distribution.duty++;
      else distribution.otherLeave++;
    });

    // Unit coverage.
    const unitCoverage = ctx.units.filter(function (u) { return u.active; }).map(function (u) {
      const members = activeStaffByUnit[u.unit_id] || [];
      const memberIds = {};
      members.forEach(function (s) { memberIds[clean_(s.staff_id)] = true; });
      const unitConfirmed = todayConfirmedAbsence.filter(function (r) { return memberIds[clean_(r.staff_id)]; });
      const unitAny = todayAbsenceRecords.filter(function (r) { return memberIds[clean_(r.staff_id)]; });
      const cIds = {}, aIds = {};
      unitConfirmed.forEach(function (r) { cIds[clean_(r.staff_id)] = true; });
      unitAny.forEach(function (r) { aIds[clean_(r.staff_id)] = true; });
      const confirmedOut = Object.keys(cIds).length;
      const anyOut = Object.keys(aIds).length;
      const availConfirmed = Math.max(0, members.length - confirmedOut);
      const availProjected = Math.max(0, members.length - anyOut);
      const threshold = Number(u.minimum_staff_coverage) || 0;
      const confirmedShortage = members.length > 0 && threshold > 0 && availConfirmed < threshold;
      const projectedShortage = members.length > 0 && threshold > 0 && availProjected < threshold;
      return {
        unitId: u.unit_id, unitNameEn: u.unit_name_en, unitNameMy: u.unit_name_my,
        activeStaff: members.length, confirmedAbsent: confirmedOut, anyRecordedAbsent: anyOut,
        availableConfirmed: availConfirmed, availableProjected: availProjected,
        minimumStaffCoverage: threshold,
        recordedAvailabilityPct: members.length ? Math.round((availConfirmed / members.length) * 1000) / 10 : 100,
        projectedAvailabilityPct: members.length ? Math.round((availProjected / members.length) * 1000) / 10 : 100,
        confirmedShortage: confirmedShortage, projectedShortage: projectedShortage,
        warning: confirmedShortage || projectedShortage
      };
    });
    const coverageWarnings = unitCoverage.filter(function (u) { return u.warning; });

    // Daily lists privacy-filtered.
    const viewCtx = Object.assign({}, ctx, { today: today });
    const todayMovements = todayRecordsAll.filter(function (r) { return scopedStaffIds[clean_(r.staff_id)]; }).map(function (r) {
      return Object.assign(serialiseLeaveForView_(r, viewCtx), { isToday: true, date: today });
    }).sort(function (a, b) { return (a.staffDisplayOrder || 0) - (b.staffDisplayOrder || 0) || a.staffDisplayName.localeCompare(b.staffDisplayName); });
    const tomorrowRecords = recordsForDate_(ctx, tomorrow, {}).filter(function (r) { return scopedStaffIds[clean_(r.staff_id)] && recordAffectsAvailability_(r, ctx); });
    const tomorrowAbsences = tomorrowRecords.map(function (r) {
      return Object.assign(serialiseLeaveForView_(r, viewCtx), { isTomorrow: true, date: tomorrow });
    }).sort(function (a, b) { return (a.staffDisplayOrder || 0) - (b.staffDisplayOrder || 0); });
    const pendingViewRecords = canSeePending ? pendingRecords.map(function (r) { return serialiseLeaveForView_(r, viewCtx); }) : [];

    // Upcoming seven-day day-by-day summary.
    const upcomingDays = [];
    for (let i = 1; i <= 7; i++) {
      const d = addDaysIso_(today, i);
      const recs = recordsForDate_(ctx, d, { affectsAvailabilityOnly: true }).filter(function (r) { return scopedStaffIds[clean_(r.staff_id)]; });
      const confIds = {}, allIds = {};
      recs.forEach(function (r) {
        allIds[clean_(r.staff_id)] = true;
        if (isConfirmedRecord_(r)) confIds[clean_(r.staff_id)] = true;
      });
      const confCount = Object.keys(confIds).length;
      const anyCount = Object.keys(allIds).length;
      upcomingDays.push({
        date: d,
        dayOfWeek: dayOfWeekIso_(d),
        workingDay: isWorkingDayIso_(d, ctx.calendar),
        weekend: isWeekendDayIso_(d, ctx.calendar),
        holiday: !!(ctx.calendar.holidays && ctx.calendar.holidays[d]),
        holidayName: ctx.calendar.holidays && ctx.calendar.holidays[d] ? ctx.calendar.holidays[d] : '',
        confirmedAbsent: confCount,
        pendingOrUnconfirmed: Math.max(0, anyCount - confCount),
        availableConfirmed: Math.max(0, totalActiveStaff - confCount),
        availableProjected: Math.max(0, totalActiveStaff - anyCount),
        recordedAvailabilityPct: totalActiveStaff ? Math.round(((totalActiveStaff - confCount) / totalActiveStaff) * 1000) / 10 : 100,
        projectedAvailabilityPct: totalActiveStaff ? Math.round(((totalActiveStaff - anyCount) / totalActiveStaff) * 1000) / 10 : 100
      });
    }

    // Charts data.
    const dailyTrends = [];
    for (let i = 13; i >= 0; i--) {
      const d = addDaysIso_(today, -i);
      const recs = recordsForDate_(ctx, d, { affectsAvailabilityOnly: true }).filter(function (r) { return scopedStaffIds[clean_(r.staff_id)]; });
      const cSet = {}, uSet = {};
      recs.forEach(function (r) {
        if (isConfirmedRecord_(r)) cSet[clean_(r.staff_id)] = true; else uSet[clean_(r.staff_id)] = true;
      });
      dailyTrends.push({ date: d, confirmedAbsent: Object.keys(cSet).length, notifiedUnconfirmed: Object.keys(uSet).length });
    }
    const year = Number(today.slice(0, 4));
    const monthCategoryCounts = {};
    const monthKeys = [];
    for (let m = 1; m <= 12; m++) monthKeys.push(year + '-' + pad2_(m));
    const yearStart = year + '-01-01';
    const yearEnd = year + '-12-31';
    ctx.activeOpsRecords.forEach(function (r) {
      if (!scopedStaffIds[clean_(r.staff_id)]) return;
      if (!recordAffectsAvailability_(r, ctx)) return;
      const dates = ctx.effectiveDatesCache[clean_(r.leave_id)] || [];
      if (!dates.length) return;
      if (dates[0] > yearEnd || dates[dates.length - 1] < yearStart) return;
      const lt = leaveTypeForRecord_(r, ctx.leaveTypes);
      const code = lt ? lt.code : cleanUpper_(r.leave_type_code) || 'UNKNOWN';
      const masked = lt && lt.is_sensitive && !canSeeSensitive_(actor, false);
      const codeKey = masked ? 'OTHER_SENSITIVE' : code;
      const monthsTouched = {};
      dates.forEach(function (d) { if (d >= yearStart && d <= yearEnd) monthsTouched[d.slice(0, 7)] = true; });
      Object.keys(monthsTouched).forEach(function (mk) {
        if (!monthCategoryCounts[mk]) monthCategoryCounts[mk] = {};
        monthCategoryCounts[mk][codeKey] = (monthCategoryCounts[mk][codeKey] || 0) + 1;
      });
    });
    const monthlyDistribution = [];
    monthKeys.forEach(function (mk) {
      const map = monthCategoryCounts[mk] || {};
      Object.keys(map).forEach(function (code) { monthlyDistribution.push({ month: mk, category: code, count: map[code] }); });
    });
    const monthStart = monthBoundsIso_(year, Number(today.slice(5, 7)));
    const unitMonthCounts = {};
    ctx.activeOpsRecords.forEach(function (r) {
      if (!recordAffectsAvailability_(r, ctx)) return;
      const dates = ctx.effectiveDatesCache[clean_(r.leave_id)] || [];
      if (!dates.some(function (d) { return d >= monthStart.start && d <= monthStart.end; })) return;
      const staff = ctx.staffById[clean_(r.staff_id)];
      const uid = staff ? clean_(staff.unit_id) || '__none__' : '__none__';
      if (!unitMonthCounts[uid]) unitMonthCounts[uid] = {};
      const lt = leaveTypeForRecord_(r, ctx.leaveTypes);
      const code = lt ? lt.code : 'UNKNOWN';
      const masked = lt && lt.is_sensitive && !canSeeSensitive_(actor, false);
      const key = masked ? 'OTHER_SENSITIVE' : code;
      unitMonthCounts[uid][key] = (unitMonthCounts[uid][key] || 0) + 1;
    });
    const unitDistribution = ctx.units.filter(function (u) { return u.active; }).map(function (u) {
      const map = unitMonthCounts[u.unit_id] || {};
      let total = 0;
      Object.keys(map).forEach(function (k) { total += map[k]; });
      return { unitId: u.unit_id, unitNameEn: u.unit_name_en, unitNameMy: u.unit_name_my, count: total, byCategory: map };
    });

    const freshness = dataFreshnessLight_(ss);
    let openReviewCount = null;
    if (canSeeMisc) {
      try {
        const reviews = readTable_(ss, 'Review_Queue');
        openReviewCount = reviews.filter(function (r) { return cleanUpper_(r.review_status || 'OPEN') === 'OPEN'; }).length;
      } catch (e) { openReviewCount = 0; }
    }

    const dayNames = [
      { en: 'Sunday', my: 'Ahad' }, { en: 'Monday', my: 'Isnin' }, { en: 'Tuesday', my: 'Selasa' },
      { en: 'Wednesday', my: 'Rabu' }, { en: 'Thursday', my: 'Khamis' }, { en: 'Friday', my: 'Jumaat' }, { en: 'Saturday', my: 'Sabtu' }
    ];
    const dow = dayOfWeekIso_(today);
    return {
      generatedAt: nowIso_(),
      date: today,
      today: baseCtx.today,
      dayOfWeek: dow,
      dayNameEn: dayNames[dow] ? dayNames[dow].en : '',
      dayNameMy: dayNames[dow] ? dayNames[dow].my : '',
      revision: getRevision_(ss),
      kpis: {
        totalActiveStaff: totalActiveStaff,
        noRecordedAbsence: noRecordedAbsence,
        confirmedAbsentStaff: confirmedAbsentStaff,
        onApprovedAnnualLeave: onApprovedAnnualLeave,
        onApprovedOtherLeave: onApprovedOtherLeave,
        onMedicalLeave: onMedicalLeave,
        attendingCourses: attendingCourses,
        onOfficialDuty: onOfficialDuty,
        pendingApplicationsStaff: canSeePending ? pendingApplicationsStaff : null,
        unconfirmedNotifiedStaff: uniqueStaffFromRecords(todayUnconfirmedAbsence),
        upcomingSevenDaysStaff: Object.keys(upcomingSevenStaffIds).length,
        recordedAvailabilityPct: recordedAvailabilityPct,
        projectedAvailabilityPct: projectedAvailabilityPct
      },
      daily: {
        currentDate: today,
        dayOfWeek: dow,
        dayNameEn: dayNames[dow] ? dayNames[dow].en : '',
        dayNameMy: dayNames[dow] ? dayNames[dow].my : '',
        confirmedRecordedAbsences: confirmedAbsentStaff,
        noRecordedAbsence: noRecordedAbsence,
        todayMovements: todayMovements,
        tomorrowDate: tomorrow,
        tomorrowAbsences: tomorrowAbsences,
        upcomingSevenDays: { fromDate: tomorrow, toDate: weekEnd, days: upcomingDays, uniqueStaffCount: Object.keys(upcomingSevenStaffIds).length },
        pendingRecords: pendingViewRecords,
        pendingCount: canSeePending ? pendingRecords.length : null,
        reviewCount: openReviewCount,
        lastSuccessfulSync: freshness.lastSuccessfulSync,
        freshness: freshness
      },
      coverage: {
        units: unitCoverage,
        warnings: coverageWarnings,
        formulaNote: 'Recorded availability = (Active staff − Unique staff with confirmed recorded absence) / Active staff × 100. No recorded absence does not verify physical attendance.'
      },
      charts: {
        availabilityDistribution: [
          { key: 'noAbsence', value: distribution.noAbsence, colourToken: 'mint' },
          { key: 'annual', value: distribution.annual, colourToken: 'amber' },
          { key: 'otherLeave', value: distribution.otherLeave, colourToken: 'orange' },
          { key: 'medical', value: distribution.medical, colourToken: 'slate' },
          { key: 'course', value: distribution.course, colourToken: 'cobalt' },
          { key: 'duty', value: distribution.duty, colourToken: 'mint' },
          { key: 'pending', value: distribution.pending, colourToken: 'slate' }
        ],
        dailyTrends: dailyTrends,
        monthlyDistribution: monthlyDistribution,
        unitDistribution: unitDistribution,
        upcomingCoverage: upcomingDays.map(function (d) {
          return {
            date: d.date, confirmedAbsent: d.confirmedAbsent, pendingOrUnconfirmed: d.pendingOrUnconfirmed,
            availableConfirmed: d.availableConfirmed, availableProjected: d.availableProjected,
            recordedAvailabilityPct: d.recordedAvailabilityPct, projectedAvailabilityPct: d.projectedAvailabilityPct,
            workingDay: d.workingDay, holiday: d.holiday
          };
        })
      }
    };
  });
}

/* -------------------------------------------------------------------------- *
 * Digital whiteboard
 * -------------------------------------------------------------------------- */

function resolveViewRange_(filters) {
  const f = filters || {};
  const today = localTodayIso_();
  if (isValidIsoDate_(f.fromDate) && isValidIsoDate_(f.toDate)) {
    if (f.toDate < f.fromDate) throw appError_('VALIDATION_ERROR', 'End date cannot be before start date.');
    if (daysBetweenIso_(f.fromDate, f.toDate) > 400) throw appError_('VALIDATION_ERROR', 'Date range is limited to 400 days.');
    return { from: f.fromDate, to: f.toDate };
  }
  if (f.month) {
    const bounds = parseMonthKey_(f.month);
    if (!bounds) throw appError_('VALIDATION_ERROR', 'Month must be YYYY-MM.');
    return { from: bounds.start, to: bounds.end };
  }
  const bounds = parseMonthKey_(today.slice(0, 7));
  const nextMonthDate = addDaysIso_(bounds.end, 1);
  const nextBounds = parseMonthKey_(nextMonthDate.slice(0, 7));
  return { from: bounds.start, to: nextBounds ? nextBounds.end : bounds.end };
}

function filterRecordByStatus_(record, statusFilter) {
  const f = cleanUpper_(statusFilter || 'ALL');
  if (f === 'ALL' || f === '') return true;
  const confirmed = isConfirmedRecord_(record);
  const approval = cleanUpper_(record.approval_status);
  const verification = cleanUpper_(record.verification_status);
  if (f === 'CONFIRMED' || f === 'APPROVED') return confirmed;
  if (f === 'PENDING') return !confirmed && (approval === 'PENDING' || approval === 'SUPPORTED');
  if (f === 'UNCONFIRMED') return !confirmed && approval !== 'PENDING' && approval !== 'SUPPORTED';
  if (f === 'UNVERIFIED') return verification === 'UNVERIFIED';
  return true;
}

function getWhiteboardData(filters) {
  return apiResponse_({ permission: PERMISSIONS_.VIEW_WHITEBOARD }, function (actor) {
    const ss = openDb_();
    const f = filters || {};
    const displayMode = !!f.displayMode || actor.role === ROLES_.DISPLAY_MODE;
    const range = resolveViewRange_(f);
    const ctx = loadDashboardContext_(ss, actor, { displayMode: displayMode });
    const viewCtx = Object.assign({}, ctx, { today: ctx.today });
    const unitFilter = clean_(f.unitId);
    const search = clean_(f.search).toLowerCase();
    const typeFilter = cleanUpper_(f.leaveTypeCode);
    const statusFilter = cleanUpper_(f.statusFilter || 'ALL');
    const sensitiveAllowed = canSeeSensitive_(actor, displayMode);
    const enabledColumns = getSettingJson_(ss, 'whiteboard_columns', ['annual', 'medical', 'ctr', 'course', 'duty', 'other', 'status']);
    const rows = [];
    let rowNo = 0;
    ctx.activeStaff.forEach(function (staff) {
      if (unitFilter && clean_(staff.unit_id) !== unitFilter) return;
      const displayName = clean_(staff.display_name || staff.full_name);
      if (search && [displayName, staff.full_name, staff.staff_number].join(' ').toLowerCase().indexOf(search) === -1) return;
      const staffId = clean_(staff.staff_id);
      const cells = { annual: [], medical: [], ctr: [], course: [], duty: [], other: [] };
      const staffRecords = ctx.activeOpsRecords.filter(function (r) {
        if (clean_(r.staff_id) !== staffId) return false;
        if (!filterRecordByStatus_(r, statusFilter)) return false;
        const lt = leaveTypeForRecord_(r, ctx.leaveTypes);
        const code = lt ? lt.code : cleanUpper_(r.leave_type_code);
        if (typeFilter) {
          const ltSensitive = lt && lt.is_sensitive;
          if (!sensitiveAllowed && ltSensitive) return false; // do not allow filtering by hidden sensitive category
          if (code !== typeFilter) return false;
        }
        const dates = ctx.effectiveDatesCache[clean_(r.leave_id)] || [];
        return dates.some(function (d) { return d >= range.from && d <= range.to; });
      });
      staffRecords.forEach(function (r) {
        const view = serialiseLeaveForView_(r, viewCtx);
        const clipped = view.dates.filter(function (d) { return d >= range.from && d <= range.to; });
        if (!clipped.length) return;
        const entry = {
          leaveId: view.leaveId,
          dates: clipped,
          displayRanges: formatDateRangesCompact_(clipped),
          labelEn: view.labelEn,
          labelMy: view.labelMy,
          colourToken: view.colourToken,
          masked: view.masked,
          pending: view.pending,
          confirmed: view.confirmed,
          approvalStatus: view.masked ? null : view.approvalStatus,
          leaveTypeCode: view.leaveTypeCode,
          containsToday: clipped.indexOf(ctx.today) !== -1
        };
        const col = view.displayColumn;
        if (cells[col]) cells[col].push(entry);
      });
      // Today status (always relative to actual today, not selected historical range).
      const todayRecords = ctx.activeOpsRecords.filter(function (r) {
        if (clean_(r.staff_id) !== staffId) return false;
        return (ctx.effectiveDatesCache[clean_(r.leave_id)] || []).indexOf(ctx.today) !== -1 && recordAffectsAvailability_(r, ctx);
      });
      let todayStatus = { key: 'noAbsence', labelEn: 'No recorded absence', labelMy: 'Tiada Ketidakhadiran Direkod', colourToken: 'mint', confirmed: true, pending: false };
      if (todayRecords.length) {
        const confirmedRecs = todayRecords.filter(isConfirmedRecord_);
        const chosen = confirmedRecs.length ? confirmedRecs[0] : todayRecords[0];
        const view = serialiseLeaveForView_(chosen, viewCtx);
        todayStatus = {
          key: confirmedRecs.length ? 'recordedAbsence' : 'pending',
          labelEn: view.labelEn,
          labelMy: view.labelMy,
          colourToken: view.colourToken,
          confirmed: confirmedRecs.length > 0,
          pending: confirmedRecs.length === 0,
          masked: view.masked
        };
      }
      rowNo++;
      rows.push({
        no: rowNo,
        staffId: staffId,
        displayName: displayName,
        fullName: clean_(staff.full_name),
        staffNumber: clean_(staff.staff_number),
        unitId: clean_(staff.unit_id),
        unitNameEn: staff.unit_id && ctx.unitById[clean_(staff.unit_id)] ? ctx.unitById[clean_(staff.unit_id)].unit_name_en : '',
        unitNameMy: staff.unit_id && ctx.unitById[clean_(staff.unit_id)] ? ctx.unitById[clean_(staff.unit_id)].unit_name_my : '',
        displayOrder: Number(staff.display_order) || 0,
        cells: cells,
        todayStatus: todayStatus,
        hasTodayRecord: todayRecords.length > 0
      });
    });
    const legendTypes = ctx.leaveTypes.filter(function (lt) { return lt.active; }).filter(function (lt) {
      return sensitiveAllowed || !lt.is_sensitive;
    }).map(function (lt) {
      return { code: lt.code, nameEn: lt.code === 'UNKNOWN' ? 'Leave' : lt.name_en, nameMy: lt.code === 'UNKNOWN' ? 'Cuti' : lt.name_my, colourToken: lt.colour_token, isSensitive: lt.is_sensitive };
    });
    const freshness = dataFreshnessLight_(ss);
    return {
      generatedAt: nowIso_(),
      today: ctx.today,
      displayMode: displayMode,
      range: range,
      monthLabel: range.from.slice(0, 7),
      columns: enabledColumns,
      rows: rows,
      legend: legendTypes,
      staffCount: rows.length,
      lastSuccessfulSync: freshness.lastSuccessfulSync,
      freshness: freshness,
      privacyNoteEn: displayMode ? 'Privacy-filtered office display. No medical details, notes or source e-mails are shown.' : '',
      privacyNoteMy: displayMode ? 'Paparan pejabat ditapis privasi. Tiada butiran perubatan, catatan atau emel sumber dipaparkan.' : ''
    };
  });
}

/* -------------------------------------------------------------------------- *
 * Staff timeline
 * -------------------------------------------------------------------------- */

function splitContiguousDates_(dates) {
  const sorted = unique_((dates || []).filter(isValidIsoDate_)).sort();
  if (!sorted.length) return [];
  const groups = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (daysBetweenIso_(prev, sorted[i]) === 1) prev = sorted[i];
    else { groups.push({ startDate: start, endDate: prev }); start = sorted[i]; prev = sorted[i]; }
  }
  groups.push({ startDate: start, endDate: prev });
  return groups;
}

function getTimelineData(filters) {
  return apiResponse_({ permission: PERMISSIONS_.VIEW_TIMELINE }, function (actor) {
    const ss = openDb_();
    const f = filters || {};
    const displayMode = !!f.displayMode || actor.role === ROLES_.DISPLAY_MODE;
    const ctx = loadDashboardContext_(ss, actor, { displayMode: displayMode });
    const viewCtx = Object.assign({}, ctx, { today: ctx.today });
    let range;
    const view = clean_(f.view || 'month').toLowerCase();
    if (view === 'custom' && isValidIsoDate_(f.startDate) && isValidIsoDate_(f.endDate)) {
      range = { from: f.startDate, to: f.endDate };
      if (range.to < range.from) throw appError_('VALIDATION_ERROR', 'End date cannot be before start date.');
      if (daysBetweenIso_(range.from, range.to) > 180) throw appError_('VALIDATION_ERROR', 'Timeline range is limited to 180 days.');
    } else if (view === 'week') {
      const anchor = isValidIsoDate_(f.anchorDate) ? f.anchorDate : ctx.today;
      range = { from: addDaysIso_(anchor, -dayOfWeekIso_(anchor)), to: addDaysIso_(anchor, -dayOfWeekIso_(anchor) + 6) };
    } else {
      const anchor = isValidIsoDate_(f.anchorDate) ? f.anchorDate : ctx.today;
      const bounds = parseMonthKey_(anchor.slice(0, 7));
      range = { from: bounds.start, to: bounds.end };
    }
    const days = eachDateIso_(range.from, range.to).map(function (d) {
      return {
        date: d,
        dayOfWeek: dayOfWeekIso_(d),
        weekend: isWeekendDayIso_(d, ctx.calendar),
        workingDay: isWorkingDayIso_(d, ctx.calendar),
        holiday: !!(ctx.calendar.holidays && ctx.calendar.holidays[d]),
        holidayNameEn: ctx.calendar.holidays && ctx.calendar.holidays[d] ? ctx.calendar.holidays[d] : '',
        holidayNameMy: ctx.calendar.holidays && ctx.calendar.holidays[d] ? ctx.calendar.holidays[d] : ''
      };
    });
    const unitFilter = clean_(f.unitId);
    const search = clean_(f.search).toLowerCase();
    const typeFilter = cleanUpper_(f.leaveTypeCode);
    const statusFilter = cleanUpper_(f.statusFilter || 'ALL');
    const sensitiveAllowed = canSeeSensitive_(actor, displayMode);
    const rows = [];
    ctx.activeStaff.forEach(function (staff) {
      if (unitFilter && clean_(staff.unit_id) !== unitFilter) return;
      const displayName = clean_(staff.display_name || staff.full_name);
      if (search && [displayName, staff.full_name, staff.staff_number].join(' ').toLowerCase().indexOf(search) === -1) return;
      const staffId = clean_(staff.staff_id);
      const segments = [];
      ctx.activeOpsRecords.forEach(function (r) {
        if (clean_(r.staff_id) !== staffId) return;
        if (!filterRecordByStatus_(r, statusFilter)) return;
        const lt = leaveTypeForRecord_(r, ctx.leaveTypes);
        const code = lt ? lt.code : cleanUpper_(r.leave_type_code);
        if (typeFilter) {
          if (!sensitiveAllowed && lt && lt.is_sensitive) return;
          if (code !== typeFilter) return;
        }
        const dates = (ctx.effectiveDatesCache[clean_(r.leave_id)] || []).filter(function (d) { return d >= range.from && d <= range.to; });
        if (!dates.length) return;
        const view = serialiseLeaveForView_(r, viewCtx);
        splitContiguousDates_(dates).forEach(function (seg) {
          segments.push({
            leaveId: view.leaveId,
            startDate: seg.startDate,
            endDate: seg.endDate,
            startIndex: Math.max(0, daysBetweenIso_(range.from, seg.startDate)),
            spanDays: daysBetweenIso_(seg.startDate, seg.endDate) + 1,
            leaveTypeCode: view.leaveTypeCode,
            labelEn: view.labelEn,
            labelMy: view.labelMy,
            colourToken: view.colourToken,
            masked: view.masked,
            pending: view.pending,
            confirmed: view.confirmed,
            approvalStatus: view.approvalStatus,
            leaveSubtype: view.leaveSubtype
          });
        });
      });
      if (unitFilter || search || typeFilter || (statusFilter && statusFilter !== 'ALL')) {
        // keep staff row even when empty when filtering? keep rows to preserve staff context.
      }
      rows.push({
        staffId: staffId,
        displayName: displayName,
        unitId: clean_(staff.unit_id),
        unitNameEn: staff.unit_id && ctx.unitById[clean_(staff.unit_id)] ? ctx.unitById[clean_(staff.unit_id)].unit_name_en : '',
        unitNameMy: staff.unit_id && ctx.unitById[clean_(staff.unit_id)] ? ctx.unitById[clean_(staff.unit_id)].unit_name_my : '',
        displayOrder: Number(staff.display_order) || 0,
        segments: segments
      });
    });
    const freshness = dataFreshnessLight_(ss);
    return {
      generatedAt: nowIso_(), view: view, range: range, today: ctx.today,
      days: days, rows: rows, lastSuccessfulSync: freshness.lastSuccessfulSync,
      freshness: freshness, displayMode: displayMode
    };
  });
}

/* -------------------------------------------------------------------------- *
 * Leave calendar
 * -------------------------------------------------------------------------- */

function buildCalendarEventList_(ctx, actor, filters) {
  const viewCtx = Object.assign({}, ctx, { today: ctx.today });
  const sensitiveAllowed = canSeeSensitive_(actor, ctx.displayMode);
  const staffIdFilter = clean_(filters.staffId);
  const unitFilter = clean_(filters.unitId);
  const typeFilter = cleanUpper_(filters.leaveTypeCode);
  const statusFilter = cleanUpper_(filters.statusFilter || 'ALL');
  const events = [];
  ctx.activeOpsRecords.forEach(function (r) {
    if (!filterRecordByStatus_(r, statusFilter)) return;
    const lt = leaveTypeForRecord_(r, ctx.leaveTypes);
    const code = lt ? lt.code : cleanUpper_(r.leave_type_code);
    if (typeFilter) {
      if (!sensitiveAllowed && lt && lt.is_sensitive) return;
      if (code !== typeFilter) return;
    }
    if (staffIdFilter && clean_(r.staff_id) !== staffIdFilter) return;
    const staff = ctx.staffById[clean_(r.staff_id)];
    if (unitFilter && (!staff || clean_(staff.unit_id) !== unitFilter)) return;
    const view = serialiseLeaveForView_(r, viewCtx);
    const dates = view.dates.filter(function (d) { return d >= ctx.rangeFrom && d <= ctx.rangeTo; });
    if (!dates.length) return;
    events.push({
      leaveId: view.leaveId,
      staffId: view.staffId,
      staffDisplayName: view.staffDisplayName,
      unitId: view.unitId,
      unitNameEn: view.unitNameEn,
      unitNameMy: view.unitNameMy,
      startDate: dates[0],
      endDate: dates[dates.length - 1],
      actualStartDate: view.startDate,
      actualEndDate: view.endDate,
      dates: dates,
      displayRanges: formatDateRangesLong_(dates),
      leaveTypeCode: view.leaveTypeCode,
      labelEn: view.labelEn,
      labelMy: view.labelMy,
      colourToken: view.colourToken,
      masked: view.masked,
      pending: view.pending,
      confirmed: view.confirmed,
      approvalStatus: view.approvalStatus,
      temporalStatus: view.temporalStatus,
      leaveSubtype: view.leaveSubtype
    });
  });
  return events;
}

function getCalendarEvents(filters) {
  return apiResponse_({ permission: PERMISSIONS_.VIEW_CALENDAR }, function (actor) {
    const ss = openDb_();
    const f = filters || {};
    const displayMode = !!f.displayMode || actor.role === ROLES_.DISPLAY_MODE;
    const ctx = loadDashboardContext_(ss, actor, { displayMode: displayMode });
    let range;
    const view = clean_(f.view || 'month').toLowerCase();
    const anchor = isValidIsoDate_(f.anchorDate) ? f.anchorDate : (isValidIsoDate_(f.date) ? f.date : ctx.today);
    if (view === 'day') {
      range = { from: anchor, to: anchor };
    } else if (view === 'week') {
      const startDow = addDaysIso_(anchor, -dayOfWeekIso_(anchor));
      range = { from: startDow, to: addDaysIso_(startDow, 6) };
    } else if (view === 'custom' && isValidIsoDate_(f.fromDate) && isValidIsoDate_(f.toDate)) {
      if (f.toDate < f.fromDate) throw appError_('VALIDATION_ERROR', 'End date cannot be before start date.');
      if (daysBetweenIso_(f.fromDate, f.toDate) > 366) throw appError_('VALIDATION_ERROR', 'Calendar range is limited to 366 days.');
      range = { from: f.fromDate, to: f.toDate };
    } else {
      const bounds = parseMonthKey_(f.month || anchor.slice(0, 7));
      if (!bounds) throw appError_('VALIDATION_ERROR', 'Month must be YYYY-MM.');
      range = { from: bounds.start, to: bounds.end };
    }
    ctx.rangeFrom = range.from;
    ctx.rangeTo = range.to;
    const events = buildCalendarEventList_(ctx, actor, f);
    const days = eachDateIso_(range.from, range.to).map(function (d) {
      const dayEvents = events.filter(function (e) { return e.dates.indexOf(d) !== -1; });
      return {
        date: d,
        dayOfWeek: dayOfWeekIso_(d),
        weekend: isWeekendDayIso_(d, ctx.calendar),
        workingDay: isWorkingDayIso_(d, ctx.calendar),
        holiday: !!(ctx.calendar.holidays && ctx.calendar.holidays[d]),
        holidayNameEn: ctx.calendar.holidays && ctx.calendar.holidays[d] ? ctx.calendar.holidays[d] : '',
        holidayNameMy: ctx.calendar.holidays && ctx.calendar.holidays[d] ? ctx.calendar.holidays[d] : '',
        eventCount: dayEvents.length,
        busy: dayEvents.length > 0
      };
    });
    const freshness = dataFreshnessLight_(ss);
    return {
      generatedAt: nowIso_(), view: view, range: range, today: ctx.today,
      monthLabel: range.from.slice(0, 7), days: days, events: events,
      lastSuccessfulSync: freshness.lastSuccessfulSync, freshness: freshness,
      calendarSyncEnabled: false,
      calendarSyncNote: 'Google Calendar synchronisation is not enabled. ICS export uses privacy-filtered data.'
    };
  });
}

function escapeIcsText_(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

function exportCalendarICS(filters) {
  return apiResponse_({ permission: PERMISSIONS_.VIEW_CALENDAR }, function (actor) {
    const ss = openDb_();
    const f = filters || {};
    const displayMode = !!f.displayMode || actor.role === ROLES_.DISPLAY_MODE;
    const ctx = loadDashboardContext_(ss, actor, { displayMode: displayMode });
    let range;
    const view = clean_(f.view || 'month').toLowerCase();
    const anchor = isValidIsoDate_(f.anchorDate) ? f.anchorDate : (isValidIsoDate_(f.date) ? f.date : ctx.today);
    if (view === 'day') range = { from: anchor, to: anchor };
    else if (view === 'week') { const startDow = addDaysIso_(anchor, -dayOfWeekIso_(anchor)); range = { from: startDow, to: addDaysIso_(startDow, 6) }; }
    else if (view === 'custom' && isValidIsoDate_(f.fromDate) && isValidIsoDate_(f.toDate)) {
      if (f.toDate < f.fromDate) throw appError_('VALIDATION_ERROR', 'End date cannot be before start date.');
      if (daysBetweenIso_(f.fromDate, f.toDate) > 366) throw appError_('VALIDATION_ERROR', 'Calendar range is limited to 366 days.');
      range = { from: f.fromDate, to: f.toDate };
    } else {
      const bounds = parseMonthKey_(f.month || anchor.slice(0, 7));
      range = { from: bounds.start, to: bounds.end };
    }
    ctx.rangeFrom = range.from;
    ctx.rangeTo = range.to;
    const events = buildCalendarEventList_(ctx, actor, f);
    const stamp = Utilities.formatDate ? Utilities.formatDate(new Date(), APP_META_.timezone, 'yyyyMMdd\'T\'HHmmss\'Z\'') : new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//UniSZA PPS//GGN Leave Tracking//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:PPS UniSZA Staff Movement (restricted)',
      'X-WR-TIMEZONE:' + APP_META_.timezone
    ];
    let seq = 0;
    events.forEach(function (ev) {
      const groups = splitContiguousDates_(ev.dates);
      const leaveRow = findRowObjectById_(ctx.leaveRows, 'leave_id', ev.leaveId);
      const version = leaveRow ? (Number(leaveRow.version) || 1) : 1;
      const updated = leaveRow ? timestampFromSheetValue_(leaveRow.updated_at) : nowIso_;
      const lastModified = updated ? new Date(updated).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '') : nowStamp;
      groups.forEach(function (g, idx) {
        seq++;
        const endExclusive = addDaysIso_(g.endDate, 1);
        const summary = ev.staffDisplayName + ' — ' + ev.labelEn;
        lines.push('BEGIN:VEVENT');
        lines.push('UID:' + ev.leaveId + '-' + idx + '@ggn-leave-tracking.unisza');
        lines.push('SEQUENCE:' + Math.max(0, version - 1));
        lines.push('DTSTAMP:' + nowStamp);
        lines.push('LAST-MODIFIED:' + lastModified);
        lines.push('DTSTART;VALUE=DATE:' + g.startDate.replace(/-/g, ''));
        lines.push('DTEND;VALUE=DATE:' + endExclusive.replace(/-/g, ''));
        lines.push('SUMMARY:' + escapeIcsText_(summary));
        lines.push('DESCRIPTION:' + escapeIcsText_(ev.masked ? 'Unavailable — privacy-filtered record' : (ev.labelEn + ' • ' + (ev.confirmed ? 'Recorded absence' : 'Notified (unconfirmed)'))));
        lines.push('TRANSP:OPAQUE');
        lines.push('END:VEVENT');
      });
    });
    lines.push('END:VCALENDAR');
    const content = lines.join('\r\n') + '\r\n';
    return {
      filename: 'ggn-leave-calendar-' + range.from + '_' + range.to + '.ics',
      content: content,
      eventCount: seq,
      generatedAt: nowIso_()
    };
  });
}
