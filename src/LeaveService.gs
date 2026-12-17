/**
 * LeaveService — manual leave/movement CRUD, optimistic concurrency,
 * secretariat cancellation (full/partial) and audited restoration.
 */

function buildViewContext_(ss, actor) {
  const today = localTodayIso_();
  const staffRows = readTable_(ss, 'Staff');
  const units = getUnits_(ss);
  const leaveTypes = getLeaveTypes_(ss);
  const calendar = getWorkingCalendar_(ss);
  const staffById = {};
  staffRows.forEach(function (s) { staffById[clean_(s.staff_id)] = s; });
  const unitById = {};
  units.forEach(function (u) { unitById[u.unit_id] = u; });
  return {
    ss: ss, today: today, actor: actor, staffRows: staffRows, units: units,
    staffById: staffById, unitById: unitById, leaveTypes: leaveTypes, calendar: calendar,
    displayMode: false, effectiveDatesCache: {}
  };
}

function canAccessLeaveRecords_(actor) {
  return hasPermission_(actor, PERMISSIONS_.MANAGE_LEAVE) ||
    hasPermission_(actor, PERMISSIONS_.VIEW_MANAGEMENT_REPORTS) ||
    hasPermission_(actor, PERMISSIONS_.VIEW_OWN_RECORDS);
}

function resolveLeaveTypeForPayload_(leaveTypes, payload) {
  let lt = null;
  if (payload.leaveTypeCode) lt = leaveTypeByCode_(leaveTypes, payload.leaveTypeCode);
  else if (payload.leaveTypeId) lt = leaveTypeById_(leaveTypes, payload.leaveTypeId);
  if (!lt) throw appError_('VALIDATION_ERROR', 'A valid leave or movement category is required.');
  if (!lt.active) throw appError_('VALIDATION_ERROR', 'Selected leave category is inactive.');
  return lt;
}

function validateTime_(value, fieldName) {
  const v = clean_(value);
  if (!v) return '';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw appError_('VALIDATION_ERROR', fieldName + ' must be HH:MM.');
  return v;
}

function computeLeaveDurations_(startDate, endDate, cancelledDates, calendar) {
  const all = eachDateIso_(startDate, endDate);
  const cancelledSet = {};
  (cancelledDates || []).forEach(function (d) { cancelledSet[d] = true; });
  const active = all.filter(function (d) { return !cancelledSet[d]; });
  return { calendarDays: active.length, workingDays: countWorkingDays_(active, calendar), activeDates: active };
}

function listLeaveRecords(filters) {
  return apiResponse_({ anyPermission: [PERMISSIONS_.MANAGE_LEAVE, PERMISSIONS_.VIEW_MANAGEMENT_REPORTS, PERMISSIONS_.VIEW_OWN_RECORDS] }, function (act) {
    const ss = openDb_();
    const ctx = buildViewContext_(ss, act);
    const f = filters || {};
    let rows = readTable_(ss, 'Leave_Records');
    if (act.role === ROLES_.STAFF) {
      if (!act.staffId) return { items: [], page: 1, pageSize: Number(f.pageSize) || 25, total: 0, totalPages: 1 };
      rows = rows.filter(function (r) { return clean_(r.staff_id) === clean_(act.staffId); });
    }
    const includeCancelled = !!f.includeCancelled || cleanUpper_(f.trackingStatus) === 'CANCELLED';
    if (!f.includeArchived) rows = rows.filter(function (r) { return !isTruthy_(r.archived); });
    if (!includeCancelled && !f.trackingStatus) rows = rows.filter(function (r) { return cleanUpper_(r.tracking_status) !== 'CANCELLED'; });
    if (f.trackingStatus) rows = rows.filter(function (r) { return cleanUpper_(r.tracking_status) === cleanUpper_(f.trackingStatus); });
    if (f.approvalStatus) rows = rows.filter(function (r) { return cleanUpper_(r.approval_status) === cleanUpper_(f.approvalStatus); });
    if (f.verificationStatus) rows = rows.filter(function (r) { return cleanUpper_(r.verification_status) === cleanUpper_(f.verificationStatus); });
    if (f.sourceType) rows = rows.filter(function (r) { return cleanUpper_(r.source_type) === cleanUpper_(f.sourceType); });
    if (f.leaveTypeCode) rows = rows.filter(function (r) { return leaveTypeCodeFor_(r, ctx) === cleanUpper_(f.leaveTypeCode); });
    if (f.staffId) rows = rows.filter(function (r) { return clean_(r.staff_id) === clean_(f.staffId); });
    if (f.unitId) rows = rows.filter(function (r) { const s = ctx.staffById[clean_(r.staff_id)]; return s && clean_(s.unit_id) === clean_(f.unitId); });
    let rangeFrom = '', rangeTo = '';
    if (isValidIsoDate_(f.fromDate) && isValidIsoDate_(f.toDate)) { rangeFrom = f.fromDate; rangeTo = f.toDate; }
    else if (f.month) { const b = parseMonthKey_(f.month); if (b) { rangeFrom = b.start; rangeTo = b.end; } }
    else if (f.year) { rangeFrom = f.year + '-01-01'; rangeTo = f.year + '-12-31'; }
    if (rangeFrom && rangeTo) {
      rows = rows.filter(function (r) {
        const s = isoFromSheetValue_(r.start_date), e = isoFromSheetValue_(r.end_date);
        return s && e && s <= rangeTo && e >= rangeFrom;
      });
    }
    if (f.search) {
      const q = clean_(f.search).toLowerCase();
      rows = rows.filter(function (r) {
        const s = ctx.staffById[clean_(r.staff_id)];
        const hay = [s ? s.display_name : '', s ? s.full_name : '', r.leave_subtype, r.external_reference, r.restricted_note].join(' ').toLowerCase();
        return hay.indexOf(q) !== -1;
      });
    }
    rows.sort(function (a, b) {
      const aS = isoFromSheetValue_(a.start_date), bS = isoFromSheetValue_(b.start_date);
      return String(bS).localeCompare(String(aS)) || String(b.updated_at).localeCompare(String(a.updated_at));
    });
    const paged = paginate_(rows, f.page, f.pageSize, 100);
    paged.items = paged.items.map(function (r) {
      ctx.effectiveDatesCache[clean_(r.leave_id)] = getRecordActiveDates_(r);
      return serialiseLeaveForView_(r, ctx);
    });
    return paged;
  });
}

function leaveTypeCodeFor_(record, ctx) {
  const lt = leaveTypeForRecord_(record, ctx.leaveTypes);
  return lt ? lt.code : (cleanUpper_(record.leave_type_code) || 'UNKNOWN');
}

function getLeaveRecordDetails(leaveId) {
  return apiResponse_({ permission: PERMISSIONS_.VIEW_WORKSPACE }, function (act) {
    if (!canAccessLeaveRecords_(act)) throw appError_('FORBIDDEN', 'You do not have permission to view leave record details.');
    const ss = openDb_();
    const rows = readTable_(ss, 'Leave_Records');
    const row = findRowObjectById_(rows, 'leave_id', leaveId);
    if (!row) throw appError_('NOT_FOUND', 'Leave record not found.');
    if (act.role === ROLES_.STAFF && clean_(row.staff_id) !== clean_(act.staffId)) {
      throw appError_('FORBIDDEN', 'Staff users may only open their own leave record details.');
    }
    const ctx = buildViewContext_(ss, act);
    ctx.effectiveDatesCache[clean_(row.leave_id)] = getRecordActiveDates_(row);
    const record = serialiseLeaveForView_(row, ctx);
    let events = [];
    let cancellations = [];
    const canSeeSource = hasPermission_(act, PERMISSIONS_.VIEW_SOURCE_EMAIL_REF);
    if (canSeeSource && !record.masked) {
      const eventRows = readTable_(ss, 'Leave_Events').filter(function (e) { return clean_(e.leave_id) === clean_(leaveId); });
      events = eventRows.map(function (e) {
        return {
          eventId: clean_(e.event_id),
          sourceMailboxId: clean_(e.source_mailbox_id),
          sourceMessageId: clean_(e.source_message_id),
          sourceThreadId: clean_(e.source_thread_id),
          notificationType: clean_(e.notification_type),
          extractedName: clean_(e.extracted_name),
          extractedLeaveType: clean_(e.extracted_leave_type),
          extractedSubtype: clean_(e.extracted_subtype),
          extractedStartDate: isoFromSheetValue_(e.extracted_start_date),
          extractedEndDate: isoFromSheetValue_(e.extracted_end_date),
          extractedStatus: clean_(e.extracted_status),
          notificationTimestamp: timestampFromSheetValue_(e.notification_timestamp),
          parserVersion: clean_(e.parser_version),
          processingResult: clean_(e.processing_result),
          createdAt: timestampFromSheetValue_(e.created_at)
        };
      });
      const tombRows = readTable_(ss, 'Cancellation_Registry').filter(function (t) { return clean_(t.leave_id) === clean_(leaveId); });
      cancellations = tombRows.map(function (t) {
        return {
          cancellationId: clean_(t.cancellation_id),
          cancelledDates: parseCancelledDates_(t.cancelled_dates),
          cancelledAt: timestampFromSheetValue_(t.cancelled_at),
          cancelledBy: clean_(t.cancelled_by),
          reason: clean_(t.reason),
          status: clean_(t.status) || 'ACTIVE',
          restoredAt: timestampFromSheetValue_(t.restored_at),
          restoredBy: clean_(t.restored_by),
          restoreReason: clean_(t.restore_reason),
          sourceMessageIds: safeJsonParse_(t.source_message_ids, []) || []
        };
      });
    }
    const activeDates = getRecordActiveDates_(row);
    const tracking = cleanUpper_(row.tracking_status) || 'ACTIVE';
    const hasCancelled = tracking === 'CANCELLED' || parseCancelledDates_(row.cancelled_dates).length > 0;
    return {
      record: Object.assign({}, record, { effectiveDates: activeDates, effectiveRanges: formatDateRangesLong_(activeDates) }),
      events: events,
      cancellations: cancellations,
      allowedActions: {
        canEdit: hasPermission_(act, PERMISSIONS_.MANAGE_LEAVE) && !isTruthy_(row.archived),
        canCancel: hasPermission_(act, PERMISSIONS_.CANCEL_LEAVE) && tracking === 'ACTIVE' && activeDates.length > 0,
        canRestore: hasPermission_(act, PERMISSIONS_.RESTORE_CANCELLED) && hasCancelled
      }
    };
  });
}

function createLeaveRecord(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_LEAVE }, function (act, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const p = payload || {};
      const staffId = requireText_(p.staffId, 'Staff member');
      const staffRows = readTable_(ss, 'Staff');
      const staffRow = findRowObjectById_(staffRows, 'staff_id', staffId);
      if (!staffRow) throw appError_('VALIDATION_ERROR', 'Selected staff member does not exist.');
      const leaveTypes = getLeaveTypes_(ss);
      const lt = resolveLeaveTypeForPayload_(leaveTypes, p);
      const startDate = clean_(p.startDate);
      const endDate = clean_(p.endDate) || startDate;
      if (!isValidIsoDate_(startDate) || !isValidIsoDate_(endDate)) throw appError_('VALIDATION_ERROR', 'Start and end dates must be valid YYYY-MM-DD dates.');
      if (endDate < startDate) throw appError_('VALIDATION_ERROR', 'End date cannot be before start date.');
      if (daysBetweenIso_(startDate, endDate) > 366) throw appError_('VALIDATION_ERROR', 'Leave date range is limited to 366 days per record.');
      const durationType = requireInArray_(cleanUpper_(p.durationType || 'FULL_DAY'), DURATION_TYPES_, 'Duration type');
      let startTime = '', endTime = '';
      if (durationType === 'PARTIAL_DAY') {
        startTime = validateTime_(p.startTime, 'Start time');
        endTime = validateTime_(p.endTime, 'End time');
        if (!startTime || !endTime) throw appError_('VALIDATION_ERROR', 'Partial-day movement requires start and end time.');
        if (endTime <= startTime) throw appError_('VALIDATION_ERROR', 'End time must be after start time.');
      }
      const approvalStatus = requireInArray_(cleanUpper_(p.approvalStatus || 'APPROVED'), APPROVAL_STATUSES_, 'Approval status');
      const sourceType = requireInArray_(cleanUpper_(p.sourceType || 'MANUAL'), SOURCE_TYPES_, 'Source type');
      let verificationStatus = cleanUpper_(p.verificationStatus || (sourceType === 'GMAIL_AUTO' ? 'UNVERIFIED' : 'MANUALLY_VERIFIED'));
      if (VERIFICATION_STATUSES_.indexOf(verificationStatus) === -1) throw appError_('VALIDATION_ERROR', 'Verification status is not valid.');
      if (!hasPermission_(act, PERMISSIONS_.VIEW_RESTRICTED_NOTES) && clean_(p.restrictedNote)) {
        throw appError_('FORBIDDEN', 'You cannot store restricted administrative notes.');
      }
      let trackingStatus = cleanUpper_(p.trackingStatus || 'ACTIVE');
      if (TRACKING_STATUSES_.indexOf(trackingStatus) === -1) throw appError_('VALIDATION_ERROR', 'Tracking status is not valid.');
      const calendar = getWorkingCalendar_(ss);
      const initialCancelled = [];
      const durations = computeLeaveDurations_(startDate, endDate, initialCancelled, calendar);
      const now = nowIso_();
      const leaveId = newId_('LV');
      const cancelledByStatus = approvalStatus === 'CANCELLED' && trackingStatus === 'ACTIVE';
      if (cancelledByStatus) trackingStatus = 'CANCELLED';
      const record = {
        leave_id: leaveId, staff_id: staffId, leave_type_id: lt.leave_type_id, leave_type_code: lt.code,
        leave_subtype: cleanSubtype_(p.leaveSubtype), start_date: startDate, end_date: endDate,
        original_start_date: startDate, original_end_date: endDate,
        cancelled_dates: encodeCancelledDates_(initialCancelled),
        duration_type: durationType, start_time: startTime, end_time: endTime,
        calendar_days: durations.calendarDays, working_days: durations.workingDays,
        tracking_status: trackingStatus, notification_type: clean_(p.notificationType) && NOTIFICATION_TYPES_.indexOf(cleanUpper_(p.notificationType)) !== -1 ? cleanUpper_(p.notificationType) : 'UNCLASSIFIED_NOTIFICATION',
        approval_status: approvalStatus, verification_status: verificationStatus, source_type: sourceType,
        external_reference: optionalText_(p.externalReference, 200),
        latest_event_id: '', first_notification_at: '', last_notification_at: '',
        restricted_note: optionalText_(p.restrictedNote, 1000),
        manual_override: '', created_by: act.email, created_at: now, updated_by: act.email, updated_at: now,
        version: 1, archived: 'false',
        cancelled_at: cancelledByStatus ? now : '', cancelled_by: cancelledByStatus ? act.email : '',
        cancellation_reason: cancelledByStatus ? (clean_(p.reason) || 'Manual record') : '',
        restored_at: '', restored_by: ''
      };
      appendTableRow_(ss, 'Leave_Records', record);
      writeAudit_(ss, act.email, 'CREATE_LEAVE_RECORD', 'Leave_Records', leaveId, {
        staffId: staffId, leaveTypeCode: lt.code, subtype: record.leave_subtype,
        startDate: startDate, endDate: endDate, approvalStatus: approvalStatus, trackingStatus: trackingStatus,
        sourceType: sourceType, workingDays: durations.workingDays
      }, clean_(p.reason) || 'Manual leave/movement entry', requestId);
      bumpRevision_(ss, act.email);
      const ctx = buildViewContext_(ss, act);
      ctx.effectiveDatesCache[leaveId] = getRecordActiveDates_(record);
      return serialiseLeaveForView_(record, ctx);
    });
  });
}

function updateLeaveRecord(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_LEAVE }, function (act, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const p = payload || {};
      const leaveId = requireText_(p.leaveId, 'Leave record ID');
      const expectedVersion = Number(p.expectedVersion !== undefined ? p.expectedVersion : p.version);
      if (!isFinite(expectedVersion)) throw appError_('VALIDATION_ERROR', 'Expected record version is required.');
      const rows = readTable_(ss, 'Leave_Records');
      const existing = findRowObjectById_(rows, 'leave_id', leaveId);
      if (!existing) throw appError_('NOT_FOUND', 'Leave record not found.');
      if (isTruthy_(existing.archived)) throw appError_('VALIDATION_ERROR', 'Archived records cannot be edited.');
      if ((Number(existing.version) || 1) !== expectedVersion) {
        throw appError_('CONFLICT_VERSION', 'This leave record was changed by another user. Refresh and try again.');
      }
      const leaveTypes = getLeaveTypes_(ss);
      let staffId = clean_(existing.staff_id);
      if (p.staffId !== undefined) {
        staffId = requireText_(p.staffId, 'Staff member');
        if (!findRowObjectById_(readTable_(ss, 'Staff'), 'staff_id', staffId)) throw appError_('VALIDATION_ERROR', 'Selected staff member does not exist.');
      }
      let lt = leaveTypeForRecord_(existing, leaveTypes);
      if (p.leaveTypeCode !== undefined || p.leaveTypeId !== undefined) lt = resolveLeaveTypeForPayload_(leaveTypes, p);
      if (!lt) lt = leaveTypeByCode_(leaveTypes, 'UNKNOWN');
      let startDate = p.startDate !== undefined ? clean_(p.startDate) : isoFromSheetValue_(existing.start_date);
      let endDate = p.endDate !== undefined ? clean_(p.endDate) : isoFromSheetValue_(existing.end_date);
      if (!isValidIsoDate_(startDate) || !isValidIsoDate_(endDate)) throw appError_('VALIDATION_ERROR', 'Start and end dates must be valid YYYY-MM-DD dates.');
      if (endDate < startDate) throw appError_('VALIDATION_ERROR', 'End date cannot be before start date.');
      if (daysBetweenIso_(startDate, endDate) > 366) throw appError_('VALIDATION_ERROR', 'Leave date range is limited to 366 days per record.');
      const durationType = p.durationType !== undefined ? requireInArray_(cleanUpper_(p.durationType), DURATION_TYPES_, 'Duration type') : (cleanUpper_(existing.duration_type) || 'FULL_DAY');
      let startTime = p.startTime !== undefined ? validateTime_(p.startTime, 'Start time') : clean_(existing.start_time);
      let endTime = p.endTime !== undefined ? validateTime_(p.endTime, 'End time') : clean_(existing.end_time);
      if (durationType === 'PARTIAL_DAY') {
        if (!startTime || !endTime) throw appError_('VALIDATION_ERROR', 'Partial-day movement requires start and end time.');
        if (endTime <= startTime) throw appError_('VALIDATION_ERROR', 'End time must be after start time.');
      } else { startTime = ''; endTime = ''; }
      const approvalStatus = p.approvalStatus !== undefined ? requireInArray_(cleanUpper_(p.approvalStatus), APPROVAL_STATUSES_, 'Approval status') : freshApprovalStatus_(existing);
      const trackingStatus = p.trackingStatus !== undefined ? requireInArray_(cleanUpper_(p.trackingStatus), TRACKING_STATUSES_, 'Tracking status') : (cleanUpper_(existing.tracking_status) || 'ACTIVE');
      const verificationStatus = p.verificationStatus !== undefined ? requireInArray_(cleanUpper_(p.verificationStatus), VERIFICATION_STATUSES_, 'Verification status') : (cleanUpper_(existing.verification_status) || 'UNVERIFIED');
      const sourceType = p.sourceType !== undefined ? requireInArray_(cleanUpper_(p.sourceType), SOURCE_TYPES_, 'Source type') : (cleanUpper_(existing.source_type) || 'MANUAL');
      const leaveSubtype = p.leaveSubtype !== undefined ? cleanSubtype_(p.leaveSubtype) : clean_(existing.leave_subtype);
      const previousCancelled = parseCancelledDates_(existing.cancelled_dates).filter(function (d) { return d >= startDate && d <= endDate; });
      const calendar = getWorkingCalendar_(ss);
      const durations = computeLeaveDurations_(startDate, endDate, previousCancelled, calendar);
      const nextTracking = durations.activeDates.length === 0 && trackingStatus === 'ACTIVE' ? 'CANCELLED' : trackingStatus;

      const protectedFields = [
        ['staff_id', staffId], ['leave_type_code', lt.code], ['leave_subtype', leaveSubtype],
        ['start_date', startDate], ['end_date', endDate], ['approval_status', approvalStatus], ['tracking_status', nextTracking]
      ];
      const changed = {};
      protectedFields.forEach(function (pair) {
        const field = pair[0];
        const newVal = pair[1];
        const oldVal = field === 'leave_type_code' ? leaveTypeCodeFor_(existing, { leaveTypes: leaveTypes }) : (field === 'approval_status' ? freshApprovalStatus_(existing) : clean_(existing[field]));
        if (String(oldVal) !== String(newVal)) changed[field] = { from: oldVal, to: newVal };
      });
      if (p.restrictedNote !== undefined && clean_(p.restrictedNote) !== clean_(existing.restricted_note)) {
        if (!hasPermission_(act, PERMISSIONS_.VIEW_RESTRICTED_NOTES)) throw appError_('FORBIDDEN', 'You cannot edit restricted administrative notes.');
        changed.restricted_note = { from: '[existing]', to: '[updated]' };
      }
      if (p.externalReference !== undefined && clean_(p.externalReference) !== clean_(existing.external_reference)) {
        changed.external_reference = { from: clean_(existing.external_reference), to: optionalText_(p.externalReference, 200) };
      }
      const protectedKeys = Object.keys(changed).filter(function (k) { return k !== 'external_reference'; });
      if (protectedKeys.length && !clean_(p.reason)) {
        throw appError_('VALIDATION_ERROR', 'A reason is required for changes affecting leave status, dates, staff identity or category.');
      }
      const now = nowIso_();
      const patch = {
        staff_id: staffId,
        leave_type_id: lt.leave_type_id,
        leave_type_code: lt.code,
        leave_subtype: leaveSubtype,
        start_date: startDate,
        end_date: endDate,
        original_start_date: isoFromSheetValue_(existing.original_start_date) || isoFromSheetValue_(existing.start_date),
        original_end_date: isoFromSheetValue_(existing.original_end_date) || isoFromSheetValue_(existing.end_date),
        cancelled_dates: encodeCancelledDates_(previousCancelled),
        duration_type: durationType,
        start_time: startTime,
        end_time: endTime,
        calendar_days: durations.calendarDays,
        working_days: durations.workingDays,
        approval_status: approvalStatus,
        tracking_status: nextTracking,
        verification_status: verificationStatus,
        source_type: sourceType,
        external_reference: p.externalReference !== undefined ? optionalText_(p.externalReference, 200) : clean_(existing.external_reference),
        restricted_note: p.restrictedNote !== undefined ? optionalText_(p.restrictedNote, 1000) : clean_(existing.restricted_note),
        manual_override: protectedKeys.length || clean_(existing.manual_override) === 'true' ? 'true' : clean_(existing.manual_override),
        updated_by: act.email,
        updated_at: now,
        version: expectedVersion + 1
      };
      if (nextTracking === 'CANCELLED' && cleanUpper_(existing.tracking_status) !== 'CANCELLED') {
        patch.cancelled_at = now;
        patch.cancelled_by = act.email;
        patch.cancellation_reason = clean_(p.reason) || 'Marked cancelled during record update';
      }
      updateTableRow_(ss, 'Leave_Records', existing.__row, patch);
      writeAudit_(ss, act.email, 'UPDATE_LEAVE_RECORD', 'Leave_Records', leaveId, changed, clean_(p.reason) || 'Leave record updated', requestId);
      bumpRevision_(ss, act.email);
      const ctx = buildViewContext_(ss, act);
      const updated = Object.assign({}, existing, patch);
      ctx.effectiveDatesCache[leaveId] = getRecordActiveDates_(updated);
      return serialiseLeaveForView_(updated, ctx);
    });
  });
}

function freshApprovalStatus_(record) {
  return cleanUpper_(record.approval_status) || cleanUpper_(record.application_status) || 'UNKNOWN';
}

function cancelLeaveRecord(payload) {
  return apiResponse_({ permission: PERMISSIONS_.CANCEL_LEAVE }, function (act, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const p = payload || {};
      const leaveId = requireText_(p.leaveId, 'Leave record ID');
      const expectedVersion = Number(p.expectedVersion !== undefined ? p.expectedVersion : p.version);
      if (!isFinite(expectedVersion)) throw appError_('VALIDATION_ERROR', 'Expected record version is required.');
      const rows = readTable_(ss, 'Leave_Records');
      const existing = findRowObjectById_(rows, 'leave_id', leaveId);
      if (!existing) throw appError_('NOT_FOUND', 'Leave record not found.');
      if (isTruthy_(existing.archived)) throw appError_('VALIDATION_ERROR', 'Archived records cannot be cancelled.');
      if ((Number(existing.version) || 1) !== expectedVersion) {
        throw appError_('CONFLICT_VERSION', 'This leave record was changed by another user. Refresh and try again.');
      }
      const activeDates = getRecordActiveDates_(existing);
      if (!activeDates.length) throw appError_('VALIDATION_ERROR', 'This record has no active dates to cancel.');
      const scope = cleanUpper_(p.scope || (Array.isArray(p.dates) && p.dates.length ? 'DATES' : 'ENTIRE'));
      let toCancel = [];
      if (scope === 'ENTIRE') {
        toCancel = activeDates.slice();
      } else {
        const requested = unique_((Array.isArray(p.dates) ? p.dates : []).map(clean_).filter(Boolean)).sort();
        if (!requested.length) throw appError_('VALIDATION_ERROR', 'Please select at least one date to cancel.');
        requested.forEach(function (d) {
          if (!isValidIsoDate_(d)) throw appError_('VALIDATION_ERROR', 'Cancellation dates must be valid YYYY-MM-DD dates.');
          if (activeDates.indexOf(d) === -1) throw appError_('VALIDATION_ERROR', 'Date ' + d + ' is not an active date of this record.');
        });
        toCancel = requested;
      }
      const existingCancelled = parseCancelledDates_(existing.cancelled_dates);
      const newCancelled = unique_(existingCancelled.concat(toCancel)).sort();
      const start = isoFromSheetValue_(existing.start_date);
      const end = isoFromSheetValue_(existing.end_date);
      const remaining = eachDateIso_(start, end).filter(function (d) { return newCancelled.indexOf(d) === -1; });
      const now = nowIso_();
      const nextTracking = remaining.length === 0 ? 'CANCELLED' : (cleanUpper_(existing.tracking_status) === 'CANCELLED' ? 'ACTIVE' : (cleanUpper_(existing.tracking_status) || 'ACTIVE'));
      const reason = clean_(p.reason);
      const patch = {
        cancelled_dates: encodeCancelledDates_(newCancelled),
        tracking_status: nextTracking,
        cancelled_at: now,
        cancelled_by: act.email,
        cancellation_reason: reason,
        calendar_days: remaining.length,
        working_days: countWorkingDays_(remaining, getWorkingCalendar_(ss)),
        updated_by: act.email,
        updated_at: now,
        version: expectedVersion + 1
      };
      updateTableRow_(ss, 'Leave_Records', existing.__row, patch);

      const leaveTypes = getLeaveTypes_(ss);
      const eventRows = readTable_(ss, 'Leave_Events').filter(function (e) { return clean_(e.leave_id) === leaveId; });
      const cancellationId = newId_('CAN');
      appendTableRow_(ss, 'Cancellation_Registry', {
        cancellation_id: cancellationId,
        leave_id: leaveId,
        staff_id: clean_(existing.staff_id),
        cancelled_dates: encodeCancelledDates_(toCancel),
        cancelled_start_date: toCancel.slice().sort()[0],
        cancelled_end_date: toCancel.slice().sort()[toCancel.length - 1],
        original_external_reference: clean_(existing.external_reference),
        source_message_ids: JSON.stringify(unique_(eventRows.map(function (e) { return clean_(e.source_message_id); }).filter(Boolean))),
        source_event_ids: JSON.stringify(unique_(eventRows.map(function (e) { return clean_(e.event_id); }).filter(Boolean))),
        application_fingerprint: leaveApplicationFingerprint_(
          existing.staff_id,
          isoFromSheetValue_(existing.original_start_date) || start,
          isoFromSheetValue_(existing.original_end_date) || end,
          leaveTypeCodeFor_(existing, { leaveTypes: leaveTypes }),
          existing.external_reference
        ),
        cancelled_at: now,
        cancelled_by: act.email,
        reason: reason,
        status: 'ACTIVE',
        restored_at: '',
        restored_by: '',
        restore_reason: ''
      });
      writeAudit_(ss, act.email, 'CANCEL_LEAVE', 'Leave_Records', leaveId, {
        cancelledDates: toCancel,
        scope: scope,
        trackingStatus: { from: clean_(existing.tracking_status), to: nextTracking },
        remainingDates: remaining.length,
        cancellationId: cancellationId
      }, reason || 'Manual secretariat cancellation', requestId);
      bumpRevision_(ss, act.email);
      return {
        leaveId: leaveId,
        cancellationId: cancellationId,
        trackingStatus: nextTracking,
        cancelledDates: newCancelled,
        remainingDates: remaining,
        version: expectedVersion + 1,
        auditNote: 'Dashboard cancellation only; UniSZA E-Cuti remains the authoritative system.'
      };
    });
  });
}

function restoreCancelledLeave(payload) {
  return apiResponse_({ permission: PERMISSIONS_.RESTORE_CANCELLED }, function (act, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const p = payload || {};
      const leaveId = requireText_(p.leaveId, 'Leave record ID');
      const reason = requireText_(p.reason, 'Reason for restoration');
      if (p.confirm !== true) throw appError_('VALIDATION_ERROR', 'Explicit confirmation is required to restore a cancelled record.');
      const rows = readTable_(ss, 'Leave_Records');
      const existing = findRowObjectById_(rows, 'leave_id', leaveId);
      if (!existing) throw appError_('NOT_FOUND', 'Leave record not found.');
      if (p.expectedVersion !== undefined && (Number(existing.version) || 1) !== Number(p.expectedVersion)) {
        throw appError_('CONFLICT_VERSION', 'This leave record was changed by another user. Refresh and try again.');
      }
      const tracking = cleanUpper_(existing.tracking_status);
      const cancelledDates = parseCancelledDates_(existing.cancelled_dates);
      if (tracking !== 'CANCELLED' && !cancelledDates.length) throw appError_('VALIDATION_ERROR', 'This record is not cancelled.');
      const now = nowIso_();
      const start = isoFromSheetValue_(existing.start_date);
      const end = isoFromSheetValue_(existing.end_date);
      const activeDates = eachDateIso_(start, end);
      const patch = {
        cancelled_dates: '',
        tracking_status: 'ACTIVE',
        restored_at: now,
        restored_by: act.email,
        calendar_days: activeDates.length,
        working_days: countWorkingDays_(activeDates, getWorkingCalendar_(ss)),
        manual_override: 'true',
        updated_by: act.email,
        updated_at: now,
        version: (Number(existing.version) || 1) + 1
      };
      updateTableRow_(ss, 'Leave_Records', existing.__row, patch);
      const tombstones = readTable_(ss, 'Cancellation_Registry').filter(function (t) {
        return clean_(t.leave_id) === leaveId && cleanUpper_(t.status || 'ACTIVE') !== 'RESTORED';
      });
      tombstones.forEach(function (t) {
        updateTableRow_(ss, 'Cancellation_Registry', t.__row, {
          status: 'RESTORED', restored_at: now, restored_by: act.email, restore_reason: reason
        });
      });
      writeAudit_(ss, act.email, 'RESTORE_CANCELLED_LEAVE', 'Leave_Records', leaveId, {
        trackingStatus: { from: tracking, to: 'ACTIVE' },
        restoredDates: activeDates.length,
        restoredTombstones: tombstones.map(function (t) { return clean_(t.cancellation_id); })
      }, reason, requestId);
      bumpRevision_(ss, act.email);
      return { leaveId: leaveId, trackingStatus: 'ACTIVE', restoredDates: activeDates, version: patch.version };
    });
  });
}

function listCancelledRecords(filters) {
  return apiResponse_({ anyPermission: [PERMISSIONS_.VIEW_SOURCE_EMAIL_REF, PERMISSIONS_.RESTORE_CANCELLED] }, function (act) {
    const ss = openDb_();
    const f = filters || {};
    const ctx = buildViewContext_(ss, act);
    const leaveRows = readTable_(ss, 'Leave_Records');
    const leaveById = {};
    leaveRows.forEach(function (r) { leaveById[clean_(r.leave_id)] = r; });
    let tombstones = readTable_(ss, 'Cancellation_Registry');
    const statusFilter = cleanUpper_(f.status || 'ACTIVE');
    if (statusFilter && statusFilter !== 'ALL') tombstones = tombstones.filter(function (t) { return cleanUpper_(t.status || 'ACTIVE') === statusFilter; });
    if (f.fromDate) tombstones = tombstones.filter(function (t) { return String(t.cancelled_at || '').slice(0, 10) >= String(f.fromDate); });
    if (f.toDate) tombstones = tombstones.filter(function (t) { return String(t.cancelled_at || '').slice(0, 10) <= String(f.toDate); });
    let items = tombstones.map(function (t) {
      const leave = leaveById[clean_(t.leave_id)] || null;
      const staff = leave ? ctx.staffById[clean_(leave.staff_id)] : ctx.staffById[clean_(t.staff_id)];
      const unit = staff && ctx.unitById[clean_(staff.unit_id)] ? ctx.unitById[clean_(staff.unit_id)] : null;
      return {
        cancellationId: clean_(t.cancellation_id),
        leaveId: clean_(t.leave_id),
        staffId: clean_(t.staff_id),
        staffDisplayName: staff ? clean_(staff.display_name || staff.full_name) : '',
        staffFullName: staff ? clean_(staff.full_name) : '',
        unitId: staff ? clean_(staff.unit_id) : '',
        unitNameEn: unit ? unit.unit_name_en : '',
        unitNameMy: unit ? unit.unit_name_my : '',
        cancelledDates: parseCancelledDates_(t.cancelled_dates),
        cancelledStartDate: isoFromSheetValue_(t.cancelled_start_date),
        cancelledEndDate: isoFromSheetValue_(t.cancelled_end_date),
        cancelledAt: timestampFromSheetValue_(t.cancelled_at),
        cancelledBy: clean_(t.cancelled_by),
        reason: clean_(t.reason),
        status: clean_(t.status) || 'ACTIVE',
        restoredAt: timestampFromSheetValue_(t.restored_at),
        restoredBy: clean_(t.restored_by),
        restoreReason: clean_(t.restore_reason),
        originalExternalReference: clean_(t.original_external_reference),
        sourceMessageIds: safeJsonParse_(t.source_message_ids, []) || [],
        sourceEventIds: safeJsonParse_(t.source_event_ids, []) || [],
        applicationFingerprint: clean_(t.application_fingerprint),
        leaveStartDate: leave ? isoFromSheetValue_(leave.start_date) : '',
        leaveEndDate: leave ? isoFromSheetValue_(leave.end_date) : '',
        leaveTypeCode: leave ? leaveTypeCodeFor_(leave, ctx) : '',
        leaveTrackingStatus: leave ? cleanUpper_(leave.tracking_status) : '',
        leaveApprovalStatus: leave ? freshApprovalStatus_(leave) : '',
        currentEffectiveDates: leave ? getRecordActiveDates_(leave) : [],
        leaveVersion: leave ? Number(leave.version) || 1 : 1
      };
    });
    if (f.search) {
      const q = clean_(f.search).toLowerCase();
      items = items.filter(function (i) {
        return [i.staffDisplayName, i.staffFullName, i.reason, i.cancelledBy, i.cancellationId, i.originalExternalReference].join(' ').toLowerCase().indexOf(q) !== -1;
      });
    }
    items.sort(function (a, b) { return String(b.cancelledAt).localeCompare(String(a.cancelledAt)); });
    const paged = paginate_(items, f.page, f.pageSize, 50);
    const all = readTable_(ss, 'Cancellation_Registry');
    return Object.assign(paged, {
      summary: {
        activeCancellations: all.filter(function (t) { return cleanUpper_(t.status || 'ACTIVE') === 'ACTIVE'; }).length,
        restoredCancellations: all.filter(function (t) { return cleanUpper_(t.status) === 'RESTORED'; }).length
      }
    });
  });
}
