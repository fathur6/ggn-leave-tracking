/**
 * ReconciliationService — message-level event history, application-level
 * reconciliation, status transition guards and cancellation tombstones.
 */

const COPY_DUPLICATE_WINDOW_MS_ = 14 * 24 * 60 * 60 * 1000;

function parseCancelledDates_(raw) {
  if (Array.isArray(raw)) return unique_(raw.filter(isValidIsoDate_)).sort();
  const text = clean_(raw);
  if (!text) return [];
  const parsed = safeJsonParse_(text, null);
  if (Array.isArray(parsed)) return unique_(parsed.filter(isValidIsoDate_)).sort();
  return unique_(text.split(/[,;\s]+/).filter(isValidIsoDate_)).sort();
}

function encodeCancelledDates_(dates) {
  const list = unique_((dates || []).filter(isValidIsoDate_)).sort();
  return list.length ? JSON.stringify(list) : '';
}

function getRecordActiveDates_(record) {
  if (!record) return [];
  if (isTruthy_(record.archived)) return [];
  if (cleanUpper_(record.tracking_status) === 'CANCELLED') return [];
  const start = isoFromSheetValue_(record.start_date);
  const end = isoFromSheetValue_(record.end_date);
  if (!isValidIsoDate_(start) || !isValidIsoDate_(end) || end < start) return [];
  const cancelled = parseCancelledDates_(record.cancelled_dates);
  const cancelledSet = {};
  cancelled.forEach(function (d) { cancelledSet[d] = true; });
  return eachDateIso_(start, end).filter(function (d) { return !cancelledSet[d]; });
}

function getLeaveTypeCodeForRecord_(record, leaveTypes) {
  const code = cleanUpper_(record.leave_type_code);
  if (code) return code;
  const lt = leaveTypeById_(leaveTypes, record.leave_type_id);
  return lt ? lt.code : '';
}

function leaveApplicationFingerprint_(staffId, startDate, endDate, code, externalReference) {
  return hashString_([clean_(staffId), clean_(startDate), clean_(endDate), cleanUpper_(code), clean_(externalReference)].join('|'));
}

function categoriesCompatible_(existingCode, existingSubtype, incomingCode, incomingSubtype) {
  const a = cleanUpper_(existingCode) || 'UNKNOWN';
  const b = cleanUpper_(incomingCode) || 'UNKNOWN';
  if (a !== 'UNKNOWN' && b !== 'UNKNOWN' && a !== b) return false;
  if (a === 'CTR' && b === 'CTR') {
    const sa = cleanSubtype_(existingSubtype);
    const sb = cleanSubtype_(incomingSubtype);
    if (sa && sb && sa !== sb) return false;
  }
  return true;
}

function appendLeaveEvent_(ss, event) {
  const record = {
    event_id: event.eventId || newId_('EVT'),
    leave_id: clean_(event.leaveId),
    source_mailbox_id: clean_(event.sourceMailboxId) || 'me',
    source_message_id: clean_(event.sourceMessageId),
    source_thread_id: clean_(event.sourceThreadId),
    notification_type: clean_(event.notificationType),
    extracted_name: clean_(event.extractedName),
    extracted_leave_type: clean_(event.extractedLeaveType),
    extracted_subtype: clean_(event.extractedSubtype),
    extracted_start_date: clean_(event.extractedStartDate),
    extracted_end_date: clean_(event.extractedEndDate),
    extracted_status: clean_(event.extractedStatus),
    notification_timestamp: clean_(event.notificationTimestamp),
    parser_version: clean_(event.parserVersion) || APP_META_.parserVersion,
    processing_result: clean_(event.processingResult),
    event_fingerprint: clean_(event.eventFingerprint),
    created_at: nowIso_()
  };
  appendTableRow_(ss, 'Leave_Events', record);
  return record.event_id;
}

function buildEventFromParsed_(parsed, leaveId, processingResult, eventId) {
  return {
    eventId: eventId || '',
    leaveId: leaveId,
    sourceMailboxId: parsed.sourceMailboxId || 'me',
    sourceMessageId: parsed.sourceMessageId,
    sourceThreadId: parsed.sourceThreadId,
    notificationType: parsed.notificationType,
    extractedName: parsed.staffName,
    extractedLeaveType: parsed.leaveCategory,
    extractedSubtype: parsed.leaveSubtype,
    extractedStartDate: parsed.startDate,
    extractedEndDate: parsed.endDate,
    extractedStatus: parsed.approvalStatus,
    notificationTimestamp: parsed.notificationTimestamp,
    parserVersion: parsed.parserVersion,
    processingResult: processingResult,
    eventFingerprint: parsed.deduplicationFingerprint
  };
}

function findReviewReasonFromParsed_(parsed) {
  if (parsed.reviewReasons && parsed.reviewReasons.length) return parsed.reviewReasons[0];
  return REVIEW_REASONS_.INVALID_EMAIL_CONTENT;
}

function parseTimestampMs_(value) {
  if (!value) return NaN;
  const d = new Date(value);
  return d.getTime();
}


/**
 * Operational policy: every incoming e-Cuti notification is treated as approved/recorded leave
 * unless it is an explicit rejection/cancellation notification or the policy setting is disabled.
 * The original parser evidence remains preserved in Leave_Events.extracted_status.
 */
function effectiveIncomingApprovalStatus_(ss, parsed) {
  const autoApproved = getSettingBool_(ss, 'email_auto_approve', true);
  if (!autoApproved) return cleanUpper_(parsed.approvalStatus) || 'UNKNOWN';
  const nt = cleanUpper_(parsed.notificationType);
  if (nt === 'REJECTION_NOTIFICATION' || nt === 'CANCELLATION_NOTIFICATION') {
    return cleanUpper_(parsed.approvalStatus) || 'UNKNOWN';
  }
  return 'APPROVED';
}

/**
 * Reconcile one parsed, validated, staff-matched notification against the leave database.
 * Returns { outcome, leaveId, eventId, resultCode, reviewItemId, reason }.
 * outcome: CREATED | UPDATED | DUPLICATE | IGNORED | REVIEW
 */
function reconcileParsedEmail_(ss, parsed, context) {
  const ctx = context || {};
  const staffId = clean_(parsed.matchedStaffId);
  if (!staffId) {
    return { outcome: 'REVIEW', resultCode: 'STAFF_NOT_MATCHED', reason: REVIEW_REASONS_.STAFF_NOT_FOUND };
  }
  if (parsed.validationResult !== 'VALID') {
    return { outcome: 'REVIEW', resultCode: parsed.reviewReasons[0] || 'PARSER_REVIEW', reason: findReviewReasonFromParsed_(parsed) };
  }
  const leaveTypes = getLeaveTypes_(ss);
  const calendar = getWorkingCalendar_(ss);
  const incomingCode = cleanUpper_(parsed.leaveCategory) || 'UNKNOWN';
  const lt = leaveTypeByCode_(leaveTypes, incomingCode) || leaveTypeByCode_(leaveTypes, 'UNKNOWN');
  const startDate = clean_(parsed.startDate);
  const endDate = clean_(parsed.endDate) || startDate;
  const eventDates = eachDateIso_(startDate, endDate);
  if (!eventDates.length) {
    return { outcome: 'REVIEW', resultCode: 'INVALID_DATE', reason: REVIEW_REASONS_.INVALID_DATE };
  }
  const allRecords = readTable_(ss, 'Leave_Records');
  const allEvents = readTable_(ss, 'Leave_Events');
  const now = nowIso_();
  const actor = clean_(ctx.actorEmail) || 'gmail-sync';
  const notificationMs = parseTimestampMs_(parsed.notificationTimestamp) || Date.now();

  const sameStaff = allRecords.filter(function (r) {
    return clean_(r.staff_id) === staffId && !isTruthy_(r.archived);
  });
  const activeCandidates = sameStaff.filter(function (r) {
    return cleanUpper_(r.tracking_status) !== 'CANCELLED';
  });

  function recordCompatible_(r) {
    const code = getLeaveTypeCodeForRecord_(r, leaveTypes);
    return categoriesCompatible_(code, r.leave_subtype, incomingCode, parsed.leaveSubtype);
  }
  function recordRange_(r) {
    return { start: isoFromSheetValue_(r.start_date), end: isoFromSheetValue_(r.end_date) };
  }
  function recordOverlapDates_(r) {
    const active = getRecordActiveDates_(r);
    const activeSet = {};
    active.forEach(function (d) { activeSet[d] = true; });
    return eventDates.filter(function (d) { return activeSet[d]; });
  }

  let exactCandidates = activeCandidates.filter(function (r) {
    const range = recordRange_(r);
    return range.start === startDate && range.end === endDate && recordCompatible_(r);
  });
  if (parsed.externalReference) {
    const byRef = activeCandidates.filter(function (r) {
      return clean_(r.external_reference) === clean_(parsed.externalReference) && clean_(r.staff_id) === staffId;
    });
    if (byRef.length) exactCandidates = byRef.filter(recordCompatible_);
  }
  const overlappingCandidates = activeCandidates.filter(function (r) {
    return recordCompatible_(r) && recordOverlapDates_(r).length > 0;
  });

  // Multiple indistinguishable exact candidates → review queue.
  if (exactCandidates.length > 1) {
    return {
      outcome: 'REVIEW',
      resultCode: 'AMBIGUOUS_APPLICATION_MATCH',
      reason: REVIEW_REASONS_.AMBIGUOUS_APPLICATION_MATCH,
      candidateLeaveIds: exactCandidates.map(function (r) { return clean_(r.leave_id); })
    };
  }

  if (exactCandidates.length === 1) {
    return reconcileWithExistingRecord_(ss, exactCandidates[0], parsed, ctx, leaveTypes, calendar, allEvents, now, actor);
  }

  // No exact candidate: a unique existing active record that fully covers the notified
  // date range (e.g. a single-day notification matching a multi-day whiteboard record)
  // is linked to that record automatically. Truly overlapping different ranges go to review.
  if (overlappingCandidates.length === 1) {
    const cand = overlappingCandidates[0];
    const candDates = getRecordActiveDates_(cand);
    const covers = eventDates.every(function (d) { return candDates.indexOf(d) !== -1; });
    if (covers) {
      return reconcileWithExistingRecord_(ss, cand, parsed, ctx, leaveTypes, calendar, allEvents, now, actor);
    }
  }
  if (overlappingCandidates.length > 0) {
    return {
      outcome: 'REVIEW',
      resultCode: 'OVERLAPPING_LEAVE_APPLICATIONS',
      reason: REVIEW_REASONS_.OVERLAPPING_LEAVE_APPLICATIONS,
      candidateLeaveIds: overlappingCandidates.map(function (r) { return clean_(r.leave_id); })
    };
  }

  // Check cancellation tombstones and legacy cancelled records without tombstones.
  const tombstones = readTable_(ss, 'Cancellation_Registry').filter(function (t) {
    return clean_(t.staff_id) === staffId && cleanUpper_(t.status) !== 'RESTORED';
  });
  for (let i = 0; i < tombstones.length; i++) {
    const tomb = tombstones[i];
    const tombDates = parseCancelledDates_(tomb.cancelled_dates);
    const overlap = eventDates.filter(function (d) { return tombDates.indexOf(d) !== -1; });
    if (!overlap.length) continue;
    const tombMsgIds = safeJsonParse_(tomb.source_message_ids, []) || [];
    const msgInTomb = tombMsgIds.indexOf(clean_(parsed.sourceMessageId)) !== -1;
    const cancelledMs = parseTimestampMs_(tomb.cancelled_at) || 0;
    const isNewApplication = cleanUpper_(parsed.notificationType) === 'APPLICATION';
    const afterCancel = notificationMs > cancelledMs;
    const partialOverlap = overlap.length < eventDates.length;
    if (isNewApplication && afterCancel && !msgInTomb) {
      if (partialOverlap) {
        return {
          outcome: 'REVIEW',
          resultCode: 'CANCELLED_DATE_CONFLICT',
          reason: REVIEW_REASONS_.CANCELLED_DATE_CONFLICT,
          candidateLeaveIds: [clean_(tomb.leave_id)]
        };
      }
      // Entirely new application received after cancellation for cancelled dates: allow new record.
      continue;
    }
    // Blocked: attach event to cancelled record for traceability, never reactivate.
    const eventId = appendLeaveEvent_(ss, buildEventFromParsed_(parsed, clean_(tomb.leave_id), 'BLOCKED_BY_TOMBSTONE'));
    return { outcome: 'IGNORED', leaveId: clean_(tomb.leave_id), eventId: eventId, resultCode: 'TOMBSTONE_BLOCKED' };
  }

  const legacyCancelled = sameStaff.filter(function (r) {
    if (cleanUpper_(r.tracking_status) !== 'CANCELLED') return false;
    const range = recordRange_(r);
    return recordCompatible_(r) && range.start <= endDate && range.end >= startDate;
  });
  if (legacyCancelled.length) {
    const rec = legacyCancelled[0];
    const cancelledMs = parseTimestampMs_(rec.cancelled_at) || 0;
    const isNewApplication = cleanUpper_(parsed.notificationType) === 'APPLICATION';
    const partial = !(isoFromSheetValue_(rec.start_date) === startDate && isoFromSheetValue_(rec.end_date) === endDate);
    if (isNewApplication && notificationMs > cancelledMs && !partial) {
      // New distinguishable application after cancellation → create fresh record below.
    } else if (isNewApplication && notificationMs > cancelledMs && partial) {
      return { outcome: 'REVIEW', resultCode: 'CANCELLED_DATE_CONFLICT', reason: REVIEW_REASONS_.CANCELLED_DATE_CONFLICT, candidateLeaveIds: [clean_(rec.leave_id)] };
    } else {
      const eventId = appendLeaveEvent_(ss, buildEventFromParsed_(parsed, clean_(rec.leave_id), 'BLOCKED_BY_TOMBSTONE'));
      return { outcome: 'IGNORED', leaveId: clean_(rec.leave_id), eventId: eventId, resultCode: 'TOMBSTONE_BLOCKED' };
    }
  }

  // Create a new ACTIVE tracking record (automatic ingestion, no routine verification).
  const leaveId = newId_('LV');
  const eventId = newId_('EVT');
  const effectiveApprovalStatus = effectiveIncomingApprovalStatus_(ss, parsed);
  const cancelled = [];
  const workingDays = countWorkingDays_(eventDates, calendar);
  const record = {
    leave_id: leaveId,
    staff_id: staffId,
    leave_type_id: lt ? lt.leave_type_id : '',
    leave_type_code: lt ? lt.code : incomingCode,
    leave_subtype: cleanSubtype_(parsed.leaveSubtype),
    start_date: startDate,
    end_date: endDate,
    original_start_date: startDate,
    original_end_date: endDate,
    cancelled_dates: encodeCancelledDates_(cancelled),
    duration_type: 'FULL_DAY',
    start_time: '',
    end_time: '',
    calendar_days: eventDates.length,
    working_days: workingDays,
    tracking_status: 'ACTIVE',
    notification_type: parsed.notificationType,
    approval_status: effectiveApprovalStatus,
    verification_status: 'AUTO_VALIDATED',
    source_type: 'GMAIL_AUTO',
    external_reference: clean_(parsed.externalReference),
    latest_event_id: eventId,
    first_notification_at: parsed.notificationTimestamp,
    last_notification_at: parsed.notificationTimestamp,
    restricted_note: '',
    manual_override: '',
    created_by: actor,
    created_at: now,
    updated_by: actor,
    updated_at: now,
    version: 1,
    archived: 'false',
    cancelled_at: '',
    cancelled_by: '',
    cancellation_reason: '',
    restored_at: '',
    restored_by: ''
  };
  appendTableRow_(ss, 'Leave_Records', record);
  appendLeaveEvent_(ss, buildEventFromParsed_(parsed, leaveId, 'RECORD_CREATED', eventId));
  writeAudit_(ss, actor, 'AUTO_CREATE_LEAVE', 'Leave_Records', leaveId, {
    staffId: staffId,
    leaveType: record.leave_type_code,
    startDate: startDate,
    endDate: endDate,
    approvalStatus: effectiveApprovalStatus,
    notificationType: parsed.notificationType
  }, 'Automatic Gmail notification ingestion', ctx.requestId || '');
  return { outcome: 'CREATED', leaveId: leaveId, eventId: eventId, resultCode: 'RECORD_CREATED' };
}

function reconcileWithExistingRecord_(ss, record, parsed, ctx, leaveTypes, calendar, allEvents, now, actor) {
  const leaveId = clean_(record.leave_id);
  const parsedMessageId = clean_(parsed.sourceMessageId);
  const parsedMailbox = clean_(parsed.sourceMailboxId) || 'me';
  const recordEvents = allEvents.filter(function (e) { return clean_(e.leave_id) === leaveId; });

  // Same source message already recorded for this leave → duplicate processing, no new event.
  const sameMessageEvent = recordEvents.find(function (e) {
    return clean_(e.source_message_id) === parsedMessageId && (clean_(e.source_mailbox_id) || 'me') === parsedMailbox;
  });
  if (sameMessageEvent) {
    return { outcome: 'DUPLICATE', leaveId: leaveId, eventId: clean_(sameMessageEvent.event_id), resultCode: 'DUPLICATE_MESSAGE' };
  }

  // Partial-write recovery: the leave row was written with a latest_event_id but the
  // event append did not complete. Complete the event instead of duplicating the record.
  const claimedEventId = clean_(record.latest_event_id);
  if (!recordEvents.length && claimedEventId && !allEvents.some(function (e) { return clean_(e.event_id) === claimedEventId; })) {
    const recoveredEvent = buildEventFromParsed_(parsed, leaveId, 'RECORD_CREATED_RECOVERED', claimedEventId);
    appendLeaveEvent_(ss, recoveredEvent);
    return { outcome: 'UPDATED', leaveId: leaveId, eventId: claimedEventId, resultCode: 'RECOVERED_PARTIAL_WRITE' };
  }

  // Manual override protection: administrator corrections are never silently overwritten.
  const manualOverride = clean_(record.manual_override);
  if (manualOverride && manualOverride !== 'false') {
    return {
      outcome: 'REVIEW',
      resultCode: 'MANUAL_AUTOMATIC_CONFLICT',
      reason: REVIEW_REASONS_.MANUAL_AUTOMATIC_CONFLICT,
      candidateLeaveIds: [leaveId]
    };
  }

  const incomingStatus = effectiveIncomingApprovalStatus_(ss, parsed);
  const existingStatus = cleanUpper_(record.approval_status) || 'UNKNOWN';
  const incomingType = cleanUpper_(parsed.notificationType);
  const notificationMs = parseTimestampMs_(parsed.notificationTimestamp) || Date.now();

  // Duplicate copied notification (e.g. forwarded and direct copies with different message ids).
  const copyFingerprint = clean_(parsed.deduplicationFingerprint);
  const duplicateCopy = recordEvents.find(function (e) {
    if (clean_(e.event_fingerprint) !== copyFingerprint) return false;
    const eventMs = parseTimestampMs_(e.notification_timestamp);
    return isFinite(eventMs) && Math.abs(notificationMs - eventMs) <= COPY_DUPLICATE_WINDOW_MS_;
  });
  if (duplicateCopy) {
    const eventId = appendLeaveEvent_(ss, buildEventFromParsed_(parsed, leaveId, 'DUPLICATE_COPY'));
    return { outcome: 'DUPLICATE', leaveId: leaveId, eventId: eventId, resultCode: 'DUPLICATE_COPY' };
  }

  // Terminal status conflict handling.
  const existingTerminal = TERMINAL_APPROVAL_STATUSES_.indexOf(existingStatus) !== -1;
  const incomingTerminal = TERMINAL_APPROVAL_STATUSES_.indexOf(incomingStatus) !== -1;
  if (existingTerminal && incomingTerminal && existingStatus !== incomingStatus) {
    return {
      outcome: 'REVIEW',
      resultCode: 'CONFLICTING_APPROVAL_STATUS',
      reason: REVIEW_REASONS_.CONFLICTING_APPROVAL_STATUS,
      candidateLeaveIds: [leaveId]
    };
  }
  if (existingTerminal) {
    if (existingStatus === incomingStatus) {
      const eventId = appendLeaveEvent_(ss, buildEventFromParsed_(parsed, leaveId, 'DUPLICATE_STATUS'));
      return { outcome: 'DUPLICATE', leaveId: leaveId, eventId: eventId, resultCode: 'DUPLICATE_STATUS' };
    }
    // A lower/non-terminal notification must never downgrade an established terminal status.
    const eventId = appendLeaveEvent_(ss, buildEventFromParsed_(parsed, leaveId, 'IGNORED_OLDER_STATUS'));
    return { outcome: 'IGNORED', leaveId: leaveId, eventId: eventId, resultCode: 'STATUS_PRESERVED' };
  }

  const existingRank = STATUS_RANK_[existingStatus] === undefined ? 0 : STATUS_RANK_[existingStatus];
  const incomingRank = STATUS_RANK_[incomingStatus] === undefined ? 0 : STATUS_RANK_[incomingStatus];

  if (incomingRank < existingRank || (incomingRank === existingRank && incomingStatus === existingStatus && incomingType !== 'APPLICATION')) {
    // Older or information-only notification without stronger evidence: preserve established status.
    const eventId = appendLeaveEvent_(ss, buildEventFromParsed_(parsed, leaveId, 'IGNORED_OLDER_STATUS'));
    return { outcome: 'IGNORED', leaveId: leaveId, eventId: eventId, resultCode: 'STATUS_PRESERVED' };
  }
  if (incomingRank === existingRank && incomingStatus === existingStatus) {
    // Two distinct applications with identical staff/dates/category and no distinguishing reference.
    if (incomingType === 'APPLICATION') {
      return {
        outcome: 'REVIEW',
        resultCode: 'AMBIGUOUS_APPLICATION_MATCH',
        reason: REVIEW_REASONS_.AMBIGUOUS_APPLICATION_MATCH,
        candidateLeaveIds: [leaveId]
      };
    }
    const eventId = appendLeaveEvent_(ss, buildEventFromParsed_(parsed, leaveId, 'DUPLICATE_STATUS'));
    return { outcome: 'DUPLICATE', leaveId: leaveId, eventId: eventId, resultCode: 'DUPLICATE_STATUS' };
  }

  // Advance status.
  const eventId = newId_('EVT');
  const existingCode = getLeaveTypeCodeForRecord_(record, leaveTypes);
  const incomingCode = cleanUpper_(parsed.leaveCategory) || 'UNKNOWN';
  let nextCode = existingCode || incomingCode;
  let nextTypeId = clean_(record.leave_type_id);
  let nextSubtype = clean_(record.leave_subtype);
  if ((!nextCode || nextCode === 'UNKNOWN') && incomingCode && incomingCode !== 'UNKNOWN') {
    const lt = leaveTypeByCode_(leaveTypes, incomingCode);
    if (lt) {
      nextCode = lt.code;
      nextTypeId = lt.leave_type_id;
      if (!nextSubtype) nextSubtype = cleanSubtype_(parsed.leaveSubtype);
    }
  } else if (!nextSubtype && parsed.leaveSubtype) {
    nextSubtype = cleanSubtype_(parsed.leaveSubtype);
  }
  const patch = {
    approval_status: incomingStatus,
    notification_type: incomingType,
    latest_event_id: eventId,
    last_notification_at: parsed.notificationTimestamp,
    updated_by: actor,
    updated_at: now,
    version: (Number(record.version) || 1) + 1
  };
  if (!clean_(record.first_notification_at)) patch.first_notification_at = parsed.notificationTimestamp;
  const firstMs = parseTimestampMs_(record.first_notification_at);
  if (!isFinite(firstMs) || notificationMs < firstMs) patch.first_notification_at = parsed.notificationTimestamp;
  if (nextCode !== existingCode) patch.leave_type_code = nextCode;
  if (nextTypeId !== clean_(record.leave_type_id)) patch.leave_type_id = nextTypeId;
  if (nextSubtype !== clean_(record.leave_subtype)) patch.leave_subtype = nextSubtype;
  if (incomingStatus === 'CANCELLED' && incomingType === 'CANCELLATION_NOTIFICATION') {
    // Official cancellation notification (extension point; only reached when template enabled).
    patch.tracking_status = 'CANCELLED';
    patch.cancelled_at = now;
    patch.cancelled_by = actor;
    patch.cancellation_reason = 'Official E-Cuti cancellation notification';
  }
  // Never clear cancelled_dates — partial cancellations remain protected from re-import.
  updateTableRow_(ss, 'Leave_Records', record.__row, patch);
  appendLeaveEvent_(ss, buildEventFromParsed_(parsed, leaveId, 'RECORD_UPDATED', eventId));
  writeAudit_(ss, actor, 'AUTO_UPDATE_LEAVE_STATUS', 'Leave_Records', leaveId, {
    approval_status: { from: existingStatus, to: incomingStatus },
    notification_type: { from: clean_(record.notification_type), to: incomingType },
    latest_event_id: { from: clean_(record.latest_event_id), to: eventId }
  }, 'Automatic Gmail notification reconciliation', ctx.requestId || '');
  return { outcome: 'UPDATED', leaveId: leaveId, eventId: eventId, resultCode: 'RECORD_UPDATED' };
}
