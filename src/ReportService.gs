/**
 * ReportService — role-filtered operational reports and CSV/print-friendly data.
 * Reports describe recorded leave/movement and never official leave entitlement balances.
 */

const REPORT_TYPES_ = [
  'monthly_staff_movement_summary',
  'upcoming_leave_movement',
  'staff_availability',
  'unit_coverage',
  'pending_applications',
  'unverified_records',
  'gmail_sync_performance',
  'annual_recorded_leave_summary'
];

function reportRange_(filters, defaults) {
  const f = filters || {};
  const d = defaults || {};
  if (isValidIsoDate_(f.fromDate) && isValidIsoDate_(f.toDate)) return { from: f.fromDate, to: f.toDate };
  if (f.month) {
    const b = parseMonthKey_(f.month);
    if (b) return { from: b.start, to: b.end };
  }
  if (f.year) {
    const y = Number(f.year);
    if (isFinite(y) && y > 1900 && y < 2200) return { from: y + '-01-01', to: y + '-12-31' };
  }
  const today = localTodayIso_();
  if (d.fromToday) return { from: today, to: addDaysIso_(today, d.days || 30) };
  if (d.currentMonth) {
    const b = parseMonthKey_(today.slice(0, 7));
    return { from: b.start, to: b.end };
  }
  if (d.currentYear) return { from: today.slice(0, 4) + '-01-01', to: today.slice(0, 4) + '-12-31' };
  return { from: addDaysIso_(today, -30), to: today };
}

function generateReport(filters) {
  return apiResponse_({ permission: PERMISSIONS_.VIEW_MANAGEMENT_REPORTS }, function (actor) {
    const ss = openDb_();
    const f = filters || {};
    const reportType = clean_(f.reportType || 'monthly_staff_movement_summary');
    if (REPORT_TYPES_.indexOf(reportType) === -1) throw appError_('VALIDATION_ERROR', 'Unknown report type.');
    const ctx = loadDashboardContext_(ss, actor, { displayMode: false, includeInactiveStaff: true });
    const sensitiveAllowed = canSeeSensitive_(actor, false);
    const canSeeSource = hasPermission_(actor, PERMISSIONS_.VIEW_SOURCE_EMAIL_REF);
    const today = ctx.today;
    const unitName = function (staffRow) {
      if (!staffRow) return '';
      const u = ctx.unitById[clean_(staffRow.unit_id)];
      return u ? u.unit_name_en : '';
    };
    const applyCommonFilters = function (rows) {
      let out = rows;
      if (f.unitId) out = out.filter(function (r) { const s = ctx.staffById[clean_(r.staff_id)]; return s && clean_(s.unit_id) === clean_(f.unitId); });
      if (f.staffId) out = out.filter(function (r) { return clean_(r.staff_id) === clean_(f.staffId); });
      if (f.leaveTypeCode) {
        const tf = cleanUpper_(f.leaveTypeCode);
        if (!sensitiveAllowed) {
          const lt = leaveTypeByCode_(ctx.leaveTypes, tf);
          if (lt && lt.is_sensitive) return [];
        }
        out = out.filter(function (r) { return leaveTypeCodeFor_(r, ctx) === tf; });
      }
      if (f.approvalStatus) out = out.filter(function (r) { return cleanUpper_(r.approval_status) === cleanUpper_(f.approvalStatus); });
      if (f.sourceType) out = out.filter(function (r) { return cleanUpper_(r.source_type) === cleanUpper_(f.sourceType); });
      return out;
    };
    const viewCtx = ctx;
    const range = reportRange_(f, reportType === 'upcoming_leave_movement' ? { fromToday: true, days: 90 }
      : reportType === 'annual_recorded_leave_summary' ? { currentYear: true }
      : reportType === 'monthly_staff_movement_summary' ? { currentMonth: true }
      : reportType === 'staff_availability' ? { fromToday: true, days: 30 }
      : reportType === 'gmail_sync_performance' ? { days: 30, fromToday: false } : { currentMonth: true });

    let titleEn = '';
    let titleMy = '';
    let columns = [];
    let rows = [];
    let noteEn = 'Recorded operational data only. UniSZA E-Cuti remains the authoritative system.';
    let noteMy = 'Data operasi direkodkan sahaja. UniSZA E-Cuti kekal sebagai sistem rujukan rasmi.';

    if (reportType === 'monthly_staff_movement_summary') {
      titleEn = 'Monthly Staff Movement Summary';
      titleMy = 'Ringkasan Pergerakan Staf Bulanan';
      columns = [
        { key: 'staffName', labelEn: 'Staff', labelMy: 'Staf' },
        { key: 'unit', labelEn: 'Unit', labelMy: 'Unit' },
        { key: 'category', labelEn: 'Category', labelMy: 'Kategori' },
        { key: 'subtype', labelEn: 'Subtype', labelMy: 'Subjenis' },
        { key: 'startDate', labelEn: 'Start Date', labelMy: 'Tarikh Mula' },
        { key: 'endDate', labelEn: 'End Date', labelMy: 'Tarikh Tamat' },
        { key: 'dates', labelEn: 'Dates', labelMy: 'Tarikh' },
        { key: 'workingDays', labelEn: 'Working Days', labelMy: 'Hari Bekerja' },
        { key: 'approvalStatus', labelEn: 'Approval Status', labelMy: 'Status Kelulusan' },
        { key: 'recordStatus', labelEn: 'Record Status', labelMy: 'Status Rekod' },
        { key: 'sourceType', labelEn: 'Source', labelMy: 'Sumber' }
      ];
      rows = applyCommonFilters(ctx.activeOpsRecords).filter(function (r) {
        return (ctx.effectiveDatesCache[clean_(r.leave_id)] || []).some(function (d) { return d >= range.from && d <= range.to; });
      }).map(function (r) {
        const v = serialiseLeaveForView_(r, viewCtx);
        const clipped = v.dates.filter(function (d) { return d >= range.from && d <= range.to; });
        const staff = ctx.staffById[clean_(r.staff_id)];
        return {
          staffName: v.staffDisplayName, unit: unitName(staff), category: v.labelEn, subtype: v.leaveSubtype,
          startDate: v.startDate, endDate: v.endDate, dates: formatDateRangesLong_(clipped),
          workingDays: countWorkingDays_(clipped, ctx.calendar), approvalStatus: v.masked ? 'Unavailable' : v.approvalStatus,
          recordStatus: v.confirmed ? 'Recorded/Confirmed' : 'Notified (unconfirmed)',
          sourceType: canSeeSource ? (v.sourceType || '') : ''
        };
      }).sort(function (a, b) { return a.staffName.localeCompare(b.staffName) || String(a.startDate).localeCompare(String(b.startDate)); });
    } else if (reportType === 'upcoming_leave_movement') {
      titleEn = 'Upcoming Leave and Movement Report';
      titleMy = 'Laporan Cuti dan Pergerakan Akan Datang';
      columns = [
        { key: 'staffName', labelEn: 'Staff', labelMy: 'Staf' },
        { key: 'unit', labelEn: 'Unit', labelMy: 'Unit' },
        { key: 'category', labelEn: 'Category', labelMy: 'Kategori' },
        { key: 'startDate', labelEn: 'Start Date', labelMy: 'Tarikh Mula' },
        { key: 'endDate', labelEn: 'End Date', labelMy: 'Tarikh Tamat' },
        { key: 'dates', labelEn: 'Dates', labelMy: 'Tarikh' },
        { key: 'workingDays', labelEn: 'Working Days', labelMy: 'Hari Bekerja' },
        { key: 'approvalStatus', labelEn: 'Approval Status', labelMy: 'Status Kelulusan' },
        { key: 'recordStatus', labelEn: 'Record Status', labelMy: 'Status Rekod' }
      ];
      const effectiveRange = { from: isValidIsoDate_(f.fromDate) ? f.fromDate : today, to: isValidIsoDate_(f.toDate) ? f.toDate : addDaysIso_(today, 90) };
      rows = applyCommonFilters(ctx.activeOpsRecords).filter(function (r) {
        const dates = ctx.effectiveDatesCache[clean_(r.leave_id)] || [];
        return dates.some(function (d) { return d >= effectiveRange.from && d <= effectiveRange.to; });
      }).map(function (r) {
        const v = serialiseLeaveForView_(r, viewCtx);
        const clipped = v.dates.filter(function (d) { return d >= effectiveRange.from && d <= effectiveRange.to; });
        const staff = ctx.staffById[clean_(r.staff_id)];
        return {
          staffName: v.staffDisplayName, unit: unitName(staff), category: v.labelEn,
          startDate: clipped[0] || v.startDate, endDate: clipped[clipped.length - 1] || v.endDate,
          dates: formatDateRangesLong_(clipped), workingDays: countWorkingDays_(clipped, ctx.calendar),
          approvalStatus: v.masked ? 'Unavailable' : v.approvalStatus,
          recordStatus: v.confirmed ? 'Recorded/Confirmed' : 'Notified (unconfirmed)'
        };
      }).sort(function (a, b) { return String(a.startDate).localeCompare(String(b.startDate)) || a.staffName.localeCompare(b.staffName); });
    } else if (reportType === 'staff_availability') {
      titleEn = 'Staff Availability Report';
      titleMy = 'Laporan Ketersediaan Staf';
      columns = [
        { key: 'staffName', labelEn: 'Staff', labelMy: 'Staf' },
        { key: 'unit', labelEn: 'Unit', labelMy: 'Unit' },
        { key: 'workingDaysInRange', labelEn: 'Working Days in Range', labelMy: 'Hari Bekerja Dalam Julat' },
        { key: 'confirmedAbsentDays', labelEn: 'Confirmed Absent Days', labelMy: 'Hari Tidak Hadir Disahkan' },
        { key: 'unconfirmedNotifiedDays', labelEn: 'Notified Unconfirmed Days', labelMy: 'Hari Dimaklumkan Belum Disahkan' },
        { key: 'availabilityPct', labelEn: 'Recorded Availability %', labelMy: 'Peratus Ketersediaan Direkodkan' },
        { key: 'absentDates', labelEn: 'Recorded Absence Dates', labelMy: 'Tarikh Ketidakhadiran Direkodkan' }
      ];
      const allDates = eachDateIso_(range.from, range.to);
      const workingDates = allDates.filter(function (d) { return isWorkingDayIso_(d, ctx.calendar); });
      const scopedStaff = ctx.activeStaff.filter(function (s) {
        if (f.unitId && clean_(s.unit_id) !== clean_(f.unitId)) return false;
        if (f.staffId && clean_(s.staff_id) !== clean_(f.staffId)) return false;
        return true;
      });
      rows = scopedStaff.map(function (s) {
        const sid = clean_(s.staff_id);
        const recs = ctx.activeOpsRecords.filter(function (r) {
          return clean_(r.staff_id) === sid && recordAffectsAvailability_(r, ctx) && applyCommonFilters([r]).length === 1;
        });
        const confirmedDates = {}, unconfirmedDates = {};
        recs.forEach(function (r) {
          const dates = ctx.effectiveDatesCache[clean_(r.leave_id)] || [];
          dates.forEach(function (d) {
            if (d < range.from || d > range.to) return;
            if (isConfirmedRecord_(r)) confirmedDates[d] = true; else unconfirmedDates[d] = true;
          });
        });
        const confirmedList = Object.keys(confirmedDates).sort();
        const unconfirmedList = Object.keys(unconfirmedDates).filter(function (d) { return !confirmedDates[d]; }).sort();
        const confirmedWorking = confirmedList.filter(function (d) { return isWorkingDayIso_(d, ctx.calendar); }).length;
        const pct = workingDates.length ? Math.round(((workingDates.length - confirmedWorking) / workingDates.length) * 1000) / 10 : 100;
        return {
          staffName: clean_(s.display_name || s.full_name), unit: unitName(s),
          workingDaysInRange: workingDates.length, confirmedAbsentDays: confirmedList.length,
          unconfirmedNotifiedDays: unconfirmedList.length, availabilityPct: pct,
          absentDates: formatDateRangesLong_(confirmedList.concat(unconfirmedList))
        };
      });
    } else if (reportType === 'unit_coverage') {
      titleEn = 'Unit Coverage Report';
      titleMy = 'Laporan Liputan Unit';
      columns = [
        { key: 'unit', labelEn: 'Unit', labelMy: 'Unit' },
        { key: 'activeStaff', labelEn: 'Active Staff', labelMy: 'Staf Aktif' },
        { key: 'confirmedAbsent', labelEn: 'Confirmed Absent', labelMy: 'Tidak Hadir Disahkan' },
        { key: 'availableConfirmed', labelEn: 'Available (Confirmed)', labelMy: 'Tersedia (Disahkan)' },
        { key: 'availableProjected', labelEn: 'Available (Projected)', labelMy: 'Tersedia (Unjuran)' },
        { key: 'minimumStaffCoverage', labelEn: 'Minimum Coverage Threshold', labelMy: 'Ambang Liputan Minimum' },
        { key: 'recordedAvailabilityPct', labelEn: 'Recorded Availability %', labelMy: 'Peratus Ketersediaan Direkodkan' },
        { key: 'projectedAvailabilityPct', labelEn: 'Projected Availability %', labelMy: 'Peratus Ketersediaan Unjuran' },
        { key: 'shortage', labelEn: 'Below Threshold', labelMy: 'Di Bawah Ambang' }
      ];
      const date = isValidIsoDate_(f.date) ? f.date : today;
      const recsToday = recordsForDate_(ctx, date, { affectsAvailabilityOnly: true });
      ctx.units.filter(function (u) { return u.active; }).forEach(function (u) {
        const members = ctx.activeStaff.filter(function (s) { return clean_(s.unit_id) === u.unit_id; });
        const memberIds = {};
        members.forEach(function (s) { memberIds[clean_(s.staff_id)] = true; });
        const uRecs = recsToday.filter(function (r) { return memberIds[clean_(r.staff_id)]; });
        const cIds = {}, aIds = {};
        uRecs.forEach(function (r) { aIds[clean_(r.staff_id)] = true; if (isConfirmedRecord_(r)) cIds[clean_(r.staff_id)] = true; });
        const confirmedOut = Object.keys(cIds).length;
        const anyOut = Object.keys(aIds).length;
        const availC = Math.max(0, members.length - confirmedOut);
        const availP = Math.max(0, members.length - anyOut);
        const threshold = Number(u.minimum_staff_coverage) || 0;
        rows.push({
          unit: u.unit_name_en, activeStaff: members.length, confirmedAbsent: confirmedOut,
          availableConfirmed: availC, availableProjected: availP, minimumStaffCoverage: threshold,
          recordedAvailabilityPct: members.length ? Math.round((availC / members.length) * 1000) / 10 : 100,
          projectedAvailabilityPct: members.length ? Math.round((availP / members.length) * 1000) / 10 : 100,
          shortage: members.length > 0 && threshold > 0 && availC < threshold ? 'YES' : 'NO'
        });
      });
    } else if (reportType === 'pending_applications') {
      titleEn = 'Pending Applications Report';
      titleMy = 'Laporan Permohonan Belum Selesai';
      columns = [
        { key: 'staffName', labelEn: 'Staff', labelMy: 'Staf' },
        { key: 'unit', labelEn: 'Unit', labelMy: 'Unit' },
        { key: 'category', labelEn: 'Category', labelMy: 'Kategori' },
        { key: 'startDate', labelEn: 'Start Date', labelMy: 'Tarikh Mula' },
        { key: 'endDate', labelEn: 'End Date', labelMy: 'Tarikh Tamat' },
        { key: 'approvalStatus', labelEn: 'Approval Status', labelMy: 'Status Kelulusan' },
        { key: 'notificationType', labelEn: 'Notification Type', labelMy: 'Jenis Notifikasi' },
        { key: 'firstNotificationAt', labelEn: 'First Notification', labelMy: 'Notifikasi Pertama' }
      ];
      rows = applyCommonFilters(ctx.activeOpsRecords).filter(function (r) {
        const st = cleanUpper_(r.approval_status);
        if (st !== 'PENDING' && st !== 'SUPPORTED') return false;
        return isoFromSheetValue_(r.end_date) >= today;
      }).map(function (r) {
        const v = serialiseLeaveForView_(r, viewCtx);
        const staff = ctx.staffById[clean_(r.staff_id)];
        return {
          staffName: v.staffDisplayName, unit: unitName(staff), category: v.labelEn,
          startDate: v.startDate, endDate: v.endDate,
          approvalStatus: v.masked ? 'Unavailable' : v.approvalStatus,
          notificationType: canSeeSource ? clean_(r.notification_type) : '',
          firstNotificationAt: timestampFromSheetValue_(r.first_notification_at)
        };
      });
    } else if (reportType === 'unverified_records') {
      titleEn = 'Unverified Records Report';
      titleMy = 'Laporan Rekod Belum Disahkan';
      columns = [
        { key: 'staffName', labelEn: 'Staff', labelMy: 'Staf' },
        { key: 'unit', labelEn: 'Unit', labelMy: 'Unit' },
        { key: 'category', labelEn: 'Category', labelMy: 'Kategori' },
        { key: 'startDate', labelEn: 'Start Date', labelMy: 'Tarikh Mula' },
        { key: 'endDate', labelEn: 'End Date', labelMy: 'Tarikh Tamat' },
        { key: 'verificationStatus', labelEn: 'Verification Status', labelMy: 'Status Pengesahan' },
        { key: 'trackingStatus', labelEn: 'Tracking Status', labelMy: 'Status Pemantauan' },
        { key: 'sourceType', labelEn: 'Source', labelMy: 'Sumber' },
        { key: 'updatedAt', labelEn: 'Updated At', labelMy: 'Dikemas Kini' }
      ];
      rows = applyCommonFilters(readTable_(ss, 'Leave_Records')).filter(function (r) {
        if (isTruthy_(r.archived)) return false;
        const vs = cleanUpper_(r.verification_status);
        const ts = cleanUpper_(r.tracking_status);
        return ['UNVERIFIED', 'REVIEW_REQUIRED', 'CONFLICT'].indexOf(vs) !== -1 || ts === 'REVIEW_REQUIRED';
      }).map(function (r) {
        const v = serialiseLeaveForView_(r, viewCtx);
        const staff = ctx.staffById[clean_(r.staff_id)];
        return {
          staffName: v.staffDisplayName, unit: unitName(staff), category: v.labelEn,
          startDate: v.startDate, endDate: v.endDate,
          verificationStatus: v.masked ? 'Unavailable' : v.verificationStatus,
          trackingStatus: clean_(r.tracking_status), sourceType: canSeeSource ? clean_(r.source_type) : '',
          updatedAt: timestampFromSheetValue_(r.updated_at)
        };
      });
    } else if (reportType === 'gmail_sync_performance') {
      titleEn = 'Gmail Synchronisation Performance Report';
      titleMy = 'Laporan Prestasi Penyegerakan Gmail';
      columns = [
        { key: 'syncId', labelEn: 'Sync ID', labelMy: 'ID Segerak' },
        { key: 'executionType', labelEn: 'Type', labelMy: 'Jenis' },
        { key: 'startedAt', labelEn: 'Started At', labelMy: 'Mula' },
        { key: 'endedAt', labelEn: 'Ended At', labelMy: 'Tamat' },
        { key: 'durationSeconds', labelEn: 'Duration (s)', labelMy: 'Tempoh (s)' },
        { key: 'status', labelEn: 'Status', labelMy: 'Status' },
        { key: 'messagesScanned', labelEn: 'Messages Scanned', labelMy: 'Mesej Ditinjau' },
        { key: 'recordsCreated', labelEn: 'Records Created', labelMy: 'Rekod Dicipta' },
        { key: 'recordsUpdated', labelEn: 'Records Updated', labelMy: 'Rekod Dikemas Kini' },
        { key: 'duplicatesSkipped', labelEn: 'Duplicates Skipped', labelMy: 'Pendua Dilangkau' },
        { key: 'reviewItemsCreated', labelEn: 'Review Items', labelMy: 'Item Semakan' },
        { key: 'errorsCount', labelEn: 'Errors', labelMy: 'Ralat' },
        { key: 'errorSummary', labelEn: 'Error Summary', labelMy: 'Ringkasan Ralat' }
      ];
      rows = readTableObjects_(ss, 'Sync_Logs').filter(function (r) {
        const d = String(r.start_timestamp || '').slice(0, 10);
        if (range.from && d && d < range.from) return false;
        if (range.to && d && d > range.to) return false;
        if (f.status && cleanUpper_(r.status) !== cleanUpper_(f.status)) return false;
        return true;
      }).map(function (r) {
        const startMs = parseIsoTimestampMs_(r.start_timestamp);
        const endMs = parseIsoTimestampMs_(r.end_timestamp);
        return {
          syncId: clean_(r.sync_id), executionType: clean_(r.execution_type),
          startedAt: timestampFromSheetValue_(r.start_timestamp), endedAt: timestampFromSheetValue_(r.end_timestamp),
          durationSeconds: isFinite(startMs) && isFinite(endMs) ? Math.max(0, Math.round((endMs - startMs) / 1000)) : '',
          status: clean_(r.status), messagesScanned: Number(r.messages_scanned) || 0,
          recordsCreated: Number(r.records_created) || 0, recordsUpdated: Number(r.records_updated) || 0,
          duplicatesSkipped: Number(r.duplicates_skipped) || 0, reviewItemsCreated: Number(r.review_items_created) || 0,
          errorsCount: Number(r.errors_count) || 0, errorSummary: clean_(r.error_summary)
        };
      });
    } else if (reportType === 'annual_recorded_leave_summary') {
      titleEn = 'Annual Recorded Leave Summary';
      titleMy = 'Ringkasan Cuti Direkodkan Tahunan';
      noteEn = 'Recorded leave totals for operational monitoring only — NOT official leave entitlement or balance.';
      noteMy = 'Jumlah cuti direkodkan untuk pemantauan operasi sahaja — BUKAN kelayakan atau baki cuti rasmi.';
      columns = [
        { key: 'staffName', labelEn: 'Staff', labelMy: 'Staf' },
        { key: 'unit', labelEn: 'Unit', labelMy: 'Unit' },
        { key: 'category', labelEn: 'Category', labelMy: 'Kategori' },
        { key: 'calendarDays', labelEn: 'Calendar Days Recorded', labelMy: 'Hari Kalendar Direkodkan' },
        { key: 'workingDays', labelEn: 'Working Days Recorded', labelMy: 'Hari Bekerja Direkodkan' },
        { key: 'approvedDays', labelEn: 'Explicitly Approved Days', labelMy: 'Hari Diluluskan Secara Eksplisit' }
      ];
      const yearStart = range.from.slice(0, 4) + '-01-01';
      const yearEnd = range.from.slice(0, 4) + '-12-31';
      const agg = {};
      ctx.activeOpsRecords.forEach(function (r) {
        if (!recordAffectsAvailability_(r, ctx)) return;
        const sid = clean_(r.staff_id);
        const staff = ctx.staffById[sid];
        if (!staff || !isStaffActive_(staff, today)) return;
        if (f.unitId && clean_(staff.unit_id) !== clean_(f.unitId)) return;
        if (f.staffId && sid !== clean_(f.staffId)) return;
        const dates = (ctx.effectiveDatesCache[clean_(r.leave_id)] || []).filter(function (d) { return d >= yearStart && d <= yearEnd; });
        if (!dates.length) return;
        const v = serialiseLeaveForView_(r, viewCtx);
        const key = sid + '|' + v.labelEn;
        if (!agg[key]) agg[key] = { staffName: v.staffDisplayName, unit: unitName(staff), category: v.labelEn, calendarDays: 0, workingDays: 0, approvedDays: 0 };
        agg[key].calendarDays += dates.length;
        agg[key].workingDays += countWorkingDays_(dates, ctx.calendar);
        if (isConfirmedRecord_(r)) agg[key].approvedDays += dates.length;
      });
      rows = Object.keys(agg).map(function (k) { return agg[k]; }).sort(function (a, b) { return a.staffName.localeCompare(b.staffName) || a.category.localeCompare(b.category); });
    }

    return {
      reportType: reportType,
      titleEn: titleEn,
      titleMy: titleMy,
      columns: columns,
      rows: rows,
      rowCount: rows.length,
      generatedAt: nowIso_(),
      range: range,
      filters: f,
      fileBase: 'ggn-leave-' + reportType.replace(/_/g, '-') + '-' + localTodayIso_(),
      meta: { noteEn: noteEn, noteMy: noteMy, recordedDataOnly: true, officialEntitlementBalance: false }
    };
  });
}
