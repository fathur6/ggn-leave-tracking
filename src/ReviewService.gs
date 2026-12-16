/**
 * ReviewService — exception queue for genuinely ambiguous/unparseable notifications.
 * Routine information-only notifications are NOT placed here once staff and dates resolve.
 */

function createReviewItemInternal_(ss, item) {
  const existingRows = readTable_(ss, 'Review_Queue');
  const messageId = clean_(item.sourceMessageId);
  const reason = clean_(item.reviewReason) || REVIEW_REASONS_.INVALID_EMAIL_CONTENT;
  const existing = existingRows.find(function (r) {
    return clean_(r.source_message_id) === messageId && clean_(r.review_reason) === reason && cleanUpper_(r.review_status) === 'OPEN';
  });
  const candidateLeaveId = Array.isArray(item.candidateLeaveIds) && item.candidateLeaveIds.length
    ? clean_(item.candidateLeaveIds[0]) : clean_(item.candidateLeaveId);
  const payloadJson = jsonStringifySafe_(item.extractedPayload || {});
  const now = nowIso_();
  if (existing) {
    updateTableRow_(ss, 'Review_Queue', existing.__row, {
      candidate_leave_id: candidateLeaveId,
      extracted_staff_name: clean_(item.extractedStaffName),
      source_text_excerpt: truncate_(clean_(item.sourceTextExcerpt), 500),
      extracted_payload: payloadJson,
      updated_at: now
    });
    return clean_(existing.review_id);
  }
  const reviewId = newId_('REV');
  appendTableRow_(ss, 'Review_Queue', {
    review_id: reviewId,
    source_message_id: messageId,
    candidate_leave_id: candidateLeaveId,
    extracted_staff_name: clean_(item.extractedStaffName),
    review_reason: reason,
    review_status: 'OPEN',
    proposed_resolution: clean_(item.proposedResolution),
    assigned_to: '',
    reviewed_by: '',
    reviewed_at: '',
    created_at: now,
    source_text_excerpt: truncate_(clean_(item.sourceTextExcerpt), 500),
    extracted_payload: payloadJson,
    resolution_payload: '',
    resolution_notes: '',
    updated_at: now
  });
  return reviewId;
}

function reviewRowToApi_(row) {
  return {
    reviewId: clean_(row.review_id),
    sourceMessageId: clean_(row.source_message_id),
    candidateLeaveId: clean_(row.candidate_leave_id),
    extractedStaffName: clean_(row.extracted_staff_name),
    reviewReason: clean_(row.review_reason),
    reviewStatus: clean_(row.review_status) || 'OPEN',
    proposedResolution: clean_(row.proposed_resolution),
    assignedTo: clean_(row.assigned_to),
    reviewedBy: clean_(row.reviewed_by),
    reviewedAt: timestampFromSheetValue_(row.reviewed_at),
    createdAt: timestampFromSheetValue_(row.created_at),
    sourceTextExcerpt: clean_(row.source_text_excerpt),
    extractedPayload: safeJsonParse_(row.extracted_payload, {}),
    resolutionPayload: safeJsonParse_(row.resolution_payload, null),
    resolutionNotes: clean_(row.resolution_notes),
    updatedAt: timestampFromSheetValue_(row.updated_at)
  };
}

function listReviewItems(filters) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_REVIEW }, function () {
    const ss = openDb_();
    const f = filters || {};
    let rows = readTable_(ss, 'Review_Queue');
    const statusFilter = cleanUpper_(f.status || 'OPEN');
    if (statusFilter !== 'ALL') rows = rows.filter(function (r) { return cleanUpper_(r.review_status || 'OPEN') === statusFilter; });
    if (f.reason) rows = rows.filter(function (r) { return clean_(r.review_reason) === clean_(f.reason); });
    if (f.search) {
      const q = clean_(f.search).toLowerCase();
      rows = rows.filter(function (r) {
        return [r.extracted_staff_name, r.review_reason, r.source_message_id, r.source_text_excerpt].join(' ').toLowerCase().indexOf(q) !== -1;
      });
    }
    rows.sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); });
    const paged = paginate_(rows, f.page, f.pageSize, 50);
    const allRows = readTable_(ss, 'Review_Queue');
    const openCount = allRows.filter(function (r) { return cleanUpper_(r.review_status || 'OPEN') === 'OPEN'; }).length;
    paged.items = paged.items.map(reviewRowToApi_);
    return { items: paged.items, page: paged.page, pageSize: paged.pageSize, total: paged.total, totalPages: paged.totalPages, openCount: openCount };
  });
}

function updateProcessedEmailStatus_(ss, sourceMessageId, status, resultCode, relatedEventId) {
  const rows = readTable_(ss, 'Processed_Emails');
  const existing = rows.find(function (r) { return clean_(r.message_id) === clean_(sourceMessageId); });
  if (!existing) return;
  updateTableRow_(ss, 'Processed_Emails', existing.__row, {
    processing_status: status,
    result_code: resultCode,
    related_event_id: relatedEventId === undefined ? existing.related_event_id : relatedEventId,
    processed_at: nowIso_()
  });
}

function resolveReviewItem(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_REVIEW }, function (act, requestId) {
    const p = payload || {};
    const reviewId = requireText_(p.reviewId, 'Review ID');
    const action = cleanUpper_(p.action);
    if (!action) throw appError_('VALIDATION_ERROR', 'Resolution action is required.');
    return withDbLock_(function () {
      const ss = openDb_();
      const rows = readTable_(ss, 'Review_Queue');
      const review = findRowObjectById_(rows, 'review_id', reviewId);
      if (!review) throw appError_('NOT_FOUND', 'Review item not found.');
      const currentStatus = cleanUpper_(review.review_status || 'OPEN');
      if (currentStatus !== 'OPEN') throw appError_('VALIDATION_ERROR', 'This review item has already been resolved.');
      const now = nowIso_();
      const extracted = safeJsonParse_(review.extracted_payload, {}) || {};

      if (action === 'ADD_NOTE') {
        const note = requireText_(p.notes || p.reason, 'Note');
        const combined = clean_(review.resolution_notes) ? clean_(review.resolution_notes) + '\n' + now + ' ' + act.email + ': ' + note : now + ' ' + act.email + ': ' + note;
        updateTableRow_(ss, 'Review_Queue', review.__row, { resolution_notes: combined, updated_at: now });
        writeAudit_(ss, act.email, 'REVIEW_NOTE', 'Review_Queue', reviewId, { note: note }, note, requestId);
        return { reviewId: reviewId, reviewStatus: 'OPEN' };
      }

      if (action === 'REJECT_IMPORT') {
        const reason = requireText_(p.reason || p.notes, 'Reason for rejecting import');
        const resolution = { action: 'REJECT_IMPORT', rejectedBy: act.email, rejectedAt: now };
        updateTableRow_(ss, 'Review_Queue', review.__row, {
          review_status: 'REJECTED', reviewed_by: act.email, reviewed_at: now,
          resolution_payload: jsonStringifySafe_(resolution), resolution_notes: reason, updated_at: now
        });
        updateProcessedEmailStatus_(ss, review.source_message_id, 'REJECTED', 'REJECTED_BY_REVIEW', '');
        writeAudit_(ss, act.email, 'REJECT_REVIEW_IMPORT', 'Review_Queue', reviewId, { reviewStatus: { from: 'OPEN', to: 'REJECTED' } }, reason, requestId);
        bumpRevision_(ss, act.email);
        return { reviewId: reviewId, reviewStatus: 'REJECTED' };
      }

      if (action === 'REPROCESS') {
        const reason = clean_(p.reason) || 'Reprocess after parser update';
        return reprocessReviewItemInternal_(ss, act, review, requestId, reason);
      }

      if (action === 'MERGE_DUPLICATE' || action === 'LINK_TO_LEAVE') {
        const reason = requireText_(p.reason || p.notes, 'Reason');
        const targetLeaveId = requireText_(p.targetLeaveId || p.candidateLeaveId, 'Target leave record');
        const leaveRows = readTable_(ss, 'Leave_Records');
        const leave = findRowObjectById_(leaveRows, 'leave_id', targetLeaveId);
        if (!leave) throw appError_('NOT_FOUND', 'Target leave record not found.');
        const eventId = appendLeaveEvent_(ss, {
          leaveId: targetLeaveId,
          sourceMailboxId: extracted.sourceMailboxId || 'me',
          sourceMessageId: review.source_message_id,
          sourceThreadId: extracted.sourceThreadId || '',
          notificationType: extracted.notificationType || 'UNCLASSIFIED_NOTIFICATION',
          extractedName: extracted.staffName || review.extracted_staff_name,
          extractedLeaveType: extracted.leaveCategory || 'UNKNOWN',
          extractedSubtype: extracted.leaveSubtype || '',
          extractedStartDate: extracted.startDate || '',
          extractedEndDate: extracted.endDate || '',
          extractedStatus: extracted.approvalStatus || 'UNKNOWN',
          notificationTimestamp: extracted.notificationTimestamp || review.created_at,
          parserVersion: extracted.parserVersion || APP_META_.parserVersion,
          processingResult: action === 'MERGE_DUPLICATE' ? 'MERGED_BY_REVIEW' : 'LINKED_BY_REVIEW',
          eventFingerprint: extracted.deduplicationFingerprint || ''
        });
        const resolution = { action: action, targetLeaveId: targetLeaveId, eventId: eventId };
        updateTableRow_(ss, 'Review_Queue', review.__row, {
          review_status: 'RESOLVED', reviewed_by: act.email, reviewed_at: now, candidate_leave_id: targetLeaveId,
          resolution_payload: jsonStringifySafe_(resolution), resolution_notes: reason, updated_at: now
        });
        updateProcessedEmailStatus_(ss, review.source_message_id, 'PROCESSED', action === 'MERGE_DUPLICATE' ? 'MERGED_BY_REVIEW' : 'LINKED_BY_REVIEW', eventId);
        writeAudit_(ss, act.email, 'REVIEW_' + action, 'Review_Queue', reviewId, { reviewStatus: { from: 'OPEN', to: 'RESOLVED' }, targetLeaveId: targetLeaveId }, reason, requestId);
        bumpRevision_(ss, act.email);
        return { reviewId: reviewId, reviewStatus: 'RESOLVED', leaveId: targetLeaveId, eventId: eventId };
      }

      // Resolution actions that confirm/correct extracted data and import (or update) the record.
      const identityActions = ['CONFIRM_STAFF', 'CREATE_ALIAS'];
      const affectsProtectedFields = identityActions.indexOf(action) !== -1 || ['CORRECT_DATES', 'CLASSIFY_CATEGORY', 'CONFIRM_STATUS'].indexOf(action) !== -1 || !!p.staffId || !!p.startDate || !!p.endDate || !!p.leaveTypeCode || !!p.approvalStatus;
      if (affectsProtectedFields && !clean_(p.reason)) {
        throw appError_('VALIDATION_ERROR', 'A reason is required for changes affecting leave status, dates, staff identity or category.');
      }
      const reason = clean_(p.reason) || 'Review resolution';

      // Validate / apply corrections on a copy of the extracted payload.
      const corrected = Object.assign({}, extracted);
      corrected.sourceMessageId = review.source_message_id;
      corrected.sourceMailboxId = extracted.sourceMailboxId || 'me';
      corrected.sourceThreadId = extracted.sourceThreadId || '';
      corrected.notificationTimestamp = extracted.notificationTimestamp || review.created_at || now;
      corrected.parserVersion = extracted.parserVersion || APP_META_.parserVersion;

      const staffId = clean_(p.staffId || corrected.matchedStaffId);
      if (staffId) {
        const staffRow = findRowObjectById_(readTable_(ss, 'Staff'), 'staff_id', staffId);
        if (!staffRow) throw appError_('NOT_FOUND', 'Selected staff member not found.');
        corrected.matchedStaffId = staffId;
        if (p.createAlias && clean_(extracted.staffName)) {
          createAliasesInternal_(ss, staffId, [extracted.staffName], act.email, true);
        }
      } else if (action === 'CONFIRM_STAFF' || action === 'CREATE_ALIAS') {
        throw appError_('VALIDATION_ERROR', 'Please select the staff member to confirm.');
      }
      if (!corrected.matchedStaffId) {
        throw appError_('VALIDATION_ERROR', 'Staff identity must be confirmed before importing this notification.');
      }

      if (p.startDate !== undefined) corrected.startDate = clean_(p.startDate);
      if (p.endDate !== undefined) corrected.endDate = clean_(p.endDate);
      if (!corrected.endDate && corrected.startDate) corrected.endDate = corrected.startDate;
      if (!isValidIsoDate_(corrected.startDate) || !isValidIsoDate_(corrected.endDate)) {
        throw appError_('VALIDATION_ERROR', 'Please provide valid start and end dates (YYYY-MM-DD).');
      }
      if (corrected.endDate < corrected.startDate) throw appError_('VALIDATION_ERROR', 'End date cannot be before start date.');

      if (p.leaveTypeCode !== undefined && clean_(p.leaveTypeCode)) {
        const leaveTypes = getLeaveTypes_(ss);
        const lt = leaveTypeByCode_(leaveTypes, clean_(p.leaveTypeCode));
        if (!lt) throw appError_('VALIDATION_ERROR', 'Selected leave category does not exist.');
        corrected.leaveCategory = lt.code;
      }
      if (p.leaveSubtype !== undefined) corrected.leaveSubtype = cleanSubtype_(p.leaveSubtype);
      if (!corrected.leaveCategory) corrected.leaveCategory = 'UNKNOWN';

      if (p.approvalStatus !== undefined && clean_(p.approvalStatus)) {
        corrected.approvalStatus = requireInArray_(cleanUpper_(p.approvalStatus), APPROVAL_STATUSES_, 'Approval status');
        if (p.notificationType !== undefined) corrected.notificationType = requireInArray_(cleanUpper_(p.notificationType), NOTIFICATION_TYPES_, 'Notification type');
        else if (corrected.approvalStatus === 'APPROVED') corrected.notificationType = 'APPROVAL_NOTIFICATION';
        else if (corrected.approvalStatus === 'REJECTED') corrected.notificationType = 'REJECTION_NOTIFICATION';
        else if (corrected.approvalStatus === 'CANCELLED') corrected.notificationType = 'CANCELLATION_NOTIFICATION';
        else if (corrected.approvalStatus === 'SUPPORTED') corrected.notificationType = 'SUPPORT_NOTIFICATION';
        else if (corrected.approvalStatus === 'PENDING') corrected.notificationType = 'APPLICATION';
      }
      if (!corrected.notificationType) corrected.notificationType = 'UNCLASSIFIED_NOTIFICATION';
      if (!corrected.approvalStatus) corrected.approvalStatus = 'UNKNOWN';

      corrected.validationResult = 'VALID';
      corrected.reviewReasons = [];
      corrected.staffName = corrected.staffName || review.extracted_staff_name || '';
      corrected.deduplicationFingerprint = hashString_([
        corrected.detectedTemplate || 'REVIEW_RESOLUTION',
        normaliseName_(corrected.staffName),
        corrected.startDate,
        corrected.endDate,
        corrected.leaveCategory,
        corrected.approvalStatus,
        corrected.notificationType
      ].join('|'));

      const outcome = reconcileParsedEmail_(ss, corrected, { actorEmail: act.email, requestId: requestId });
      if (outcome.outcome === 'REVIEW') {
        throw appError_('REVIEW_REMAINS', 'This notification still requires review: ' + (outcome.reason || 'conflict') + '. Use Merge/Link or adjust the resolution.');
      }
      if ((outcome.outcome === 'CREATED' || outcome.outcome === 'UPDATED') && outcome.leaveId) {
        const leaveRows = readTable_(ss, 'Leave_Records');
        const leaveRow = findRowObjectById_(leaveRows, 'leave_id', outcome.leaveId);
        if (leaveRow) {
          updateTableRow_(ss, 'Leave_Records', leaveRow.__row, {
            verification_status: 'MANUALLY_VERIFIED',
            manual_override: 'true',
            updated_by: act.email,
            updated_at: now,
            version: (Number(leaveRow.version) || 1) + 1
          });
        }
      }
      const resolution = {
        action: action,
        leaveId: outcome.leaveId || '',
        eventId: outcome.eventId || '',
        outcome: outcome.outcome,
        staffId: corrected.matchedStaffId,
        startDate: corrected.startDate,
        endDate: corrected.endDate,
        leaveCategory: corrected.leaveCategory,
        approvalStatus: corrected.approvalStatus
      };
      updateTableRow_(ss, 'Review_Queue', review.__row, {
        review_status: 'RESOLVED',
        reviewed_by: act.email,
        reviewed_at: now,
        resolution_payload: jsonStringifySafe_(resolution),
        resolution_notes: reason,
        updated_at: now
      });
      updateProcessedEmailStatus_(ss, review.source_message_id, 'PROCESSED', 'RESOLVED_' + outcome.resultCode, outcome.eventId || '');
      writeAudit_(ss, act.email, 'RESOLVE_REVIEW_ITEM', 'Review_Queue', reviewId, resolution, reason, requestId);
      bumpRevision_(ss, act.email);
      return { reviewId: reviewId, reviewStatus: 'RESOLVED', leaveId: outcome.leaveId || '', outcome: outcome.outcome, eventId: outcome.eventId || '' };
    });
  });
}
