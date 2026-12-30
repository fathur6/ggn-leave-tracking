/**
 * SyncService — scheduled/manual Gmail ingestion, dry-run preview, historical
 * backfill, checkpointing and trigger management.
 */

function gmailEpochSecForKlDate_(iso) {
  return Math.floor((isoToUtcMs_(iso) - APP_META_.timezoneOffsetMinutes * 60000) / 1000);
}

function buildSyncQuery_(config, opts, ss) {
  const base = buildBaseGmailQuery_(config);
  const parts = [base];
  if (opts.fromDate && opts.toDate) {
    const from = isValidIsoDate_(opts.fromDate) ? opts.fromDate : '';
    const to = isValidIsoDate_(opts.toDate) ? opts.toDate : '';
    if (!from || !to) throw appError_('VALIDATION_ERROR', 'Backfill requires valid fromDate and toDate (YYYY-MM-DD).');
    if (to < from) throw appError_('VALIDATION_ERROR', 'Backfill end date cannot be before start date.');
    parts.push('after:' + gmailEpochSecForKlDate_(from));
    parts.push('before:' + gmailEpochSecForKlDate_(addDaysIso_(to, 1)));
    return parts.join(' ');
  }
  const watermark = Number(getSettingString_(ss, 'sync_watermark_ms', '')) || 0;
  if (watermark > 0) {
    const overlapMs = getSettingNumber_(ss, 'sync_overlap_minutes', 1440) * 60000;
    const afterMs = Math.max(0, watermark - overlapMs - 60000);
    parts.push('after:' + Math.floor(afterMs / 1000));
  } else {
    const days = Number(opts.backfillDays) > 0 ? Number(opts.backfillDays) : getSettingNumber_(ss, 'backfill_days', 90);
    parts.push('after:' + Math.floor((Date.now() - days * 86400000) / 1000));
  }
  return parts.join(' ');
}

function findProcessedRow_(rows, mailboxId, messageId) {
  const mb = clean_(mailboxId) || 'me';
  const id = clean_(messageId);
  for (let i = 0; i < rows.length; i++) {
    if (clean_(rows[i].message_id) === id && (clean_(rows[i].source_mailbox_id) || 'me') === mb) return rows[i];
  }
  return null;
}

function upsertProcessedEmail_(ss, record) {
  const rows = readTable_(ss, 'Processed_Emails');
  const existing = findProcessedRow_(rows, record.source_mailbox_id, record.message_id);
  const existingAttempts = existing ? (Number(existing.attempt_count) || 0) : 0;
  const data = {
    source_mailbox_id: clean_(record.source_mailbox_id) || 'me',
    message_id: clean_(record.message_id),
    thread_id: clean_(record.thread_id),
    message_timestamp: clean_(record.message_timestamp),
    processing_status: clean_(record.processing_status),
    parser_version: clean_(record.parser_version) || APP_META_.parserVersion,
    result_code: clean_(record.result_code),
    related_event_id: clean_(record.related_event_id),
    attempt_count: existingAttempts + 1,
    processed_at: clean_(record.processed_at) || nowIso_(),
    last_error_code: clean_(record.last_error_code)
  };
  if (existing) updateTableRow_(ss, 'Processed_Emails', existing.__row, data);
  else appendTableRow_(ss, 'Processed_Emails', data);
  return data;
}

function reviewItemPayloadFromParsed_(parsed, extra) {
  return Object.assign({
    sourceMailboxId: parsed.sourceMailboxId,
    sourceMessageId: parsed.sourceMessageId,
    sourceThreadId: parsed.sourceThreadId,
    notificationTimestamp: parsed.notificationTimestamp,
    parserVersion: parsed.parserVersion,
    detectedTemplate: parsed.detectedTemplate,
    staffName: parsed.staffName,
    matchedStaffId: parsed.matchedStaffId || '',
    leaveCategory: parsed.leaveCategory,
    leaveSubtype: parsed.leaveSubtype,
    startDate: parsed.startDate,
    endDate: parsed.endDate,
    approvalStatus: parsed.approvalStatus,
    notificationType: parsed.notificationType,
    validationResult: parsed.validationResult,
    reviewReasons: parsed.reviewReasons || [],
    deduplicationFingerprint: parsed.deduplicationFingerprint,
    languages: parsed.languages || '',
    subject: parsed.subject || '',
    ambiguousYear: !!parsed.ambiguousYear
  }, extra || {});
}

function createParsedReview_(ss, parsed, reason, extra) {
  return createReviewItemInternal_(ss, {
    sourceMessageId: parsed.sourceMessageId,
    extractedStaffName: parsed.staffName || '',
    reviewReason: reason || findReviewReasonFromParsed_(parsed),
    candidateLeaveIds: (extra && extra.candidateLeaveIds) || [],
    sourceTextExcerpt: parsed.sourceTextExcerpt || '',
    extractedPayload: reviewItemPayloadFromParsed_(parsed, extra),
    proposedResolution: (extra && extra.proposedResolution) || ''
  });
}

/**
 * Process one decoded Gmail message. Writes Processed_Emails only after DB writes succeed.
 * Returns { outcome, resultCode, leaveId, eventId, reviewItemId, parsed }.
 */
function processNormalisedGmailMessage_(ss, normalized, context) {
  const ctx = context || {};
  const config = ctx.config || getMailboxConfig_();
  const mailboxId = clean_(ctx.mailboxId) || config.mailbox || 'me';
  const rawBody = normalized.bodyText || htmlToText_(normalized.bodyHtml || '');
  const sender = inspectSenderContext_(normalized.headers, rawBody, config);
  const parsed = parseEmailNotification_({
    messageId: normalized.messageId,
    threadId: normalized.threadId,
    mailboxId: mailboxId,
    subject: normalized.subject,
    bodyText: normalized.bodyText,
    bodyHtml: normalized.bodyHtml,
    from: normalized.from,
    notificationTimestamp: normalized.notificationTimestamp,
    options: {
      genericLeaveTypeMapping: getSettingString_(ss, 'generic_leave_type_mapping', ''),
      enableUnverifiedTemplates: getSettingBool_(ss, 'enable_unverified_templates', false)
    }
  });
  parsed.senderEmail = sender.fromEmail;

  function finishProcessed(status, resultCode, eventId, errorCode) {
    upsertProcessedEmail_(ss, {
      source_mailbox_id: mailboxId,
      message_id: normalized.messageId,
      thread_id: normalized.threadId,
      message_timestamp: normalized.notificationTimestamp,
      processing_status: status,
      parser_version: APP_META_.parserVersion,
      result_code: resultCode,
      related_event_id: eventId || '',
      processed_at: nowIso_(),
      last_error_code: errorCode || ''
    });
  }

  // Sender validation — unexpected or manually forwarded messages require review.
  if (!sender.allowed || sender.manualForward) {
    const reason = sender.reason || (sender.allowed ? REVIEW_REASONS_.MANUAL_FORWARDED_MESSAGE : REVIEW_REASONS_.UNEXPECTED_SENDER);
    const reviewId = createParsedReview_(ss, parsed, reason, {
      sender: { fromEmail: sender.fromEmail, allowed: sender.allowed, manualForward: sender.manualForward, dmarcPass: sender.dmarcPass, dmarcFail: sender.dmarcFail }
    });
    finishProcessed('REVIEW_REQUIRED', reason, '');
    return { outcome: 'REVIEW', resultCode: reason, reviewItemId: reviewId, parsed: parsed };
  }

  // Parser validation issues → review queue.
  if (parsed.validationResult !== 'VALID') {
    const reason = findReviewReasonFromParsed_(parsed);
    const reviewId = createParsedReview_(ss, parsed, reason, {});
    finishProcessed('REVIEW_REQUIRED', reason, '');
    return { outcome: 'REVIEW', resultCode: reason, reviewItemId: reviewId, parsed: parsed };
  }

  // Staff matching.
  const match = matchStaffInDb_(ss, parsed.staffName, {});
  if (match.matchedStaffId && !match.ambiguous) {
    parsed.matchedStaffId = match.matchedStaffId;
  } else {
    const reason = (match.ambiguous || match.candidates.length > 1) ? REVIEW_REASONS_.MULTIPLE_STAFF_MATCHES : REVIEW_REASONS_.STAFF_NOT_FOUND;
    const reviewId = createParsedReview_(ss, parsed, reason, {
      suggestedStaffId: match.suggestedStaffId || '',
      candidates: match.candidates || [],
      matchMethod: match.method || ''
    });
    finishProcessed('REVIEW_REQUIRED', reason, '');
    return { outcome: 'REVIEW', resultCode: reason, reviewItemId: reviewId, parsed: parsed };
  }

  const result = reconcileParsedEmail_(ss, parsed, { actorEmail: ctx.actorEmail || 'gmail-sync', requestId: ctx.requestId || '' });
  if (result.outcome === 'REVIEW') {
    const reason = result.reason || REVIEW_REASONS_.INVALID_EMAIL_CONTENT;
    const reviewId = createParsedReview_(ss, parsed, reason, {
      candidateLeaveIds: result.candidateLeaveIds || [],
      candidateLeaveId: result.candidateLeaveId || (result.candidateLeaveIds && result.candidateLeaveIds[0]) || ''
    });
    finishProcessed('REVIEW_REQUIRED', result.resultCode || reason, '');
    return { outcome: 'REVIEW', resultCode: result.resultCode || reason, reviewItemId: reviewId, parsed: parsed, reason: reason };
  }
  finishProcessed('PROCESSED', result.resultCode || result.outcome, result.eventId || '');
  return {
    outcome: result.outcome,
    resultCode: result.resultCode || result.outcome,
    leaveId: result.leaveId || '',
    eventId: result.eventId || '',
    parsed: parsed
  };
}

function getMailboxIdentityCheck_(config) {
  const gmail = gmailAuthorizationStatus_();
  if (!gmail.authorized) {
    return { ok: false, gmail: gmail, mailboxId: '', errorCode: gmail.errorCode || 'GMAIL_AUTH_REQUIRED', message: gmail.message };
  }
  const configured = clean_(config.mailbox).toLowerCase();
  const actual = clean_(gmail.email).toLowerCase();
  const effective = effectiveEmail_();
  if (configured && actual && configured !== actual) {
    return {
      ok: false, gmail: gmail, mailboxId: configured,
      errorCode: 'MAILBOX_MISMATCH',
      message: 'Configured GMAIL_MAILBOX (' + configured + ') does not match the authorised mailbox (' + actual + ').'
    };
  }
  if (!configured && !actual) {
    return { ok: false, gmail: gmail, mailboxId: '', errorCode: 'MAILBOX_NOT_CONFIGURED', message: 'GMAIL_MAILBOX is not configured and Gmail profile did not return an address.' };
  }
  return { ok: true, gmail: gmail, mailboxId: configured || actual, effectiveEmail: effective };
}

function writeSyncLog_(ss, log) {
  const record = {
    sync_id: log.sync_id || newId_('SYNC'),
    execution_type: log.execution_type,
    start_timestamp: log.start_timestamp,
    end_timestamp: log.end_timestamp || nowIso_(),
    messages_scanned: log.messages_scanned || 0,
    events_created: log.events_created || 0,
    records_created: log.records_created || 0,
    records_updated: log.records_updated || 0,
    duplicates_skipped: log.duplicates_skipped || 0,
    review_items_created: log.review_items_created || 0,
    errors_count: log.errors_count || 0,
    status: log.status,
    checkpoint: truncate_(typeof log.checkpoint === 'string' ? log.checkpoint : jsonStringifySafe_(log.checkpoint || {}), 2000),
    error_summary: truncate_(clean_(log.error_summary), 1000)
  };
  appendTableRow_(ss, 'Sync_Logs', record);
  return record;
}

function executeSyncRun_(actorEmail, options) {
  const opts = options || {};
  const ss = openDb_();
  const executionType = opts.executionType || 'MANUAL';
  const startDate = new Date();
  const startIso = startDate.toISOString();
  const startedMs = startDate.getTime();
  const timeBudgetMs = opts.timeBudgetMs || 4 * 60 * 1000;
  const config = getMailboxConfig_();
  const counters = {
    sync_id: newId_('SYNC'), execution_type: executionType, start_timestamp: startIso,
    messages_scanned: 0, events_created: 0, records_created: 0, records_updated: 0,
    duplicates_skipped: 0, review_items_created: 0, errors_count: 0, errors: []
  };
  let fatal = null;
  let watermarkAdvanced = '';
  let incomplete = false;
  try {
    const identity = getMailboxIdentityCheck_(config);
    if (!identity.ok) throw appError_(identity.errorCode, identity.message);
    const mailboxId = identity.mailboxId;
    const query = buildSyncQuery_(config, opts, ss);
    counters.query = query;

    const processedRows = readTable_(ss, 'Processed_Emails');
    const processedMap = {};
    processedRows.forEach(function (r) {
      processedMap[(clean_(r.source_mailbox_id) || 'me') + '|' + clean_(r.message_id)] = r;
    });
    const maxMessages = Number(opts.maxMessages) > 0 ? Number(opts.maxMessages) : getSettingNumber_(ss, 'sync_max_messages_per_run', 100);
    const maxScan = Number(opts.maxScan) > 0 ? Number(opts.maxScan) : maxMessages * 2;
    const listed = [];
    let pageToken = '';
    let listingComplete = false;
    let pages = 0;
    while (pages < 20 && listed.length < maxScan) {
      const batchSize = Math.min(50, maxScan - listed.length);
      const resp = listGmailMessageIds_(query, { maxResults: batchSize, pageToken: pageToken });
      (resp.messages || []).forEach(function (m) { listed.push(m); });
      pages++;
      if (!resp.nextPageToken) {
        listingComplete = true;
        break;
      }
      pageToken = resp.nextPageToken;
      if (Date.now() - startedMs > timeBudgetMs) break;
    }
    counters.messages_listed = listed.length;
    if (!listingComplete) incomplete = true;

    let maxHandledInternalMs = 0;
    for (let i = 0; i < listed.length; i++) {
      if (Date.now() - startedMs > timeBudgetMs) {
        incomplete = true;
        break;
      }
      if (counters.messages_scanned >= maxMessages) {
        incomplete = true;
        break;
      }
      const msgRef = listed[i];
      const key = mailboxId + '|' + msgRef.id;
      const prev = processedMap[key];
      if (prev) {
        const prevStatus = cleanUpper_(prev.processing_status);
        const prevAttempts = Number(prev.attempt_count) || 0;
        if (prevStatus === 'FAILED') {
          if (prevAttempts >= 3) {
            counters.duplicates_skipped++;
            continue;
          }
        } else {
          counters.duplicates_skipped++;
          continue;
        }
      }
      counters.messages_scanned++;
      try {
        const raw = getGmailMessage_(msgRef.id);
        const normalized = normaliseGmailMessage_(raw);
        if (normalized.threadId === '' && msgRef.threadId) normalized.threadId = msgRef.threadId;
        const result = processNormalisedGmailMessage_(ss, normalized, {
          actorEmail: actorEmail,
          mailboxId: mailboxId,
          config: config,
          requestId: opts.requestId || ''
        });
        if (result.outcome === 'CREATED') {
          counters.records_created++;
          counters.events_created++;
        } else if (result.outcome === 'UPDATED') {
          counters.records_updated++;
          counters.events_created++;
        } else if (result.outcome === 'REVIEW') {
          counters.review_items_created++;
        } else {
          counters.duplicates_skipped++;
          if (result.eventId) counters.events_created++;
        }
        if (normalized.internalDateMs > maxHandledInternalMs) maxHandledInternalMs = normalized.internalDateMs;
      } catch (error) {
        counters.errors_count++;
        const code = (error && error.code) ? String(error.code) : 'PROCESSING_ERROR';
        counters.errors.push(msgRef.id + ':' + code);
        try {
          upsertProcessedEmail_(ss, {
            source_mailbox_id: mailboxId,
            message_id: msgRef.id,
            thread_id: msgRef.threadId || '',
            message_timestamp: '',
            processing_status: 'FAILED',
            parser_version: APP_META_.parserVersion,
            result_code: 'FAILED',
            related_event_id: '',
            processed_at: nowIso_(),
            last_error_code: code
          });
        } catch (e2) { /* best effort error logging */ }
      }
    }

    const completeSuccess = counters.errors_count === 0 && !incomplete;
    if (!opts.fromDate && !opts.toDate && completeSuccess && maxHandledInternalMs > 0) {
      const prevWatermark = Number(getSettingString_(ss, 'sync_watermark_ms', '')) || 0;
      const nextWatermark = Math.max(prevWatermark, maxHandledInternalMs);
      if (nextWatermark !== prevWatermark) {
        writeSettingValue_(ss, 'sync_watermark_ms', String(nextWatermark), actorEmail, 'string', DEFAULT_SETTINGS_.sync_watermark_ms.description);
        watermarkAdvanced = String(nextWatermark);
      }
    }
    counters.status = completeSuccess ? 'SUCCESS' : (counters.errors_count > 0 ? 'PARTIAL' : 'PARTIAL');
    if (incomplete && counters.errors_count === 0) counters.errors.push('EXECUTION_BUDGET_REACHED_CONTINUE_NEXT_RUN');
  } catch (error) {
    fatal = error;
    counters.status = 'FAILED';
    counters.errors.push((error && error.code ? error.code : 'ERROR') + ': ' + (error && error.message ? error.message : 'unknown'));
  }

  counters.end_timestamp = nowIso_();
  counters.checkpoint = {
    watermarkMs: watermarkAdvanced || (Number(getSettingString_(ss, 'sync_watermark_ms', '')) || 0),
    query: counters.query || '',
    complete: !incomplete && !fatal
  };
  counters.error_summary = counters.errors.join('; ');
  const logRecord = writeSyncLog_(ss, counters);
  writeSettingValue_(ss, 'last_sync_attempt_at', startIso, actorEmail || 'system', 'string', DEFAULT_SETTINGS_.last_sync_attempt_at.description);
  writeSettingValue_(ss, 'last_sync_status', counters.status, actorEmail || 'system', 'string', DEFAULT_SETTINGS_.last_sync_status.description);
  writeSettingValue_(ss, 'last_sync_error', truncate_(counters.error_summary, 500), actorEmail || 'system', 'string', DEFAULT_SETTINGS_.last_sync_error.description);
  if (counters.status === 'SUCCESS') {
    writeSettingValue_(ss, 'last_successful_sync_at', counters.end_timestamp, actorEmail || 'system', 'string', DEFAULT_SETTINGS_.last_successful_sync_at.description);
  }
  writeSettingValue_(ss, 'sync_requested_at', '', actorEmail || 'system', 'string', DEFAULT_SETTINGS_.sync_requested_at.description);
  writeSettingValue_(ss, 'sync_requested_by', '', actorEmail || 'system', 'string', DEFAULT_SETTINGS_.sync_requested_by.description);
  if (counters.records_created || counters.records_updated || counters.review_items_created) {
    bumpRevision_(ss, actorEmail || 'system');
  }
  const summary = {
    syncId: logRecord.sync_id,
    executionType: executionType,
    status: counters.status,
    recordsCreated: counters.records_created,
    recordsUpdated: counters.records_updated,
    duplicatesSkipped: counters.duplicates_skipped,
    reviewItemsCreated: counters.review_items_created,
    eventsCreated: counters.events_created,
    messagesScanned: counters.messages_scanned,
    errorsCount: counters.errors_count,
    errorSummary: counters.error_summary,
    incomplete: incomplete,
    startedAt: startIso,
    endedAt: counters.end_timestamp,
    checkpoint: counters.checkpoint
  };
  if (fatal) {
    fatal.syncSummary = summary;
    throw fatal;
  }
  return summary;
}

/**
 * Installable time-driven trigger handler.
 * Access guard prevents unauthorised viewers from invoking it via google.script.run.
 */
function runScheduledSync() {
  const active = signedInEmail_();
  const effective = effectiveEmail_();
  if (active && active !== effective) {
    const actor = getActor_();
    assertPermission_(actor, PERMISSIONS_.MANAGE_SYNC);
  }
  const ss = openDb_();
  if (!getSettingBool_(ss, 'auto_sync_enabled', true)) {
    return { status: 'PAUSED', message: 'Automatic synchronisation is disabled.' };
  }
  try {
    return withSyncLock_(function () {
      const result = executeSyncRun_(effective || active || 'scheduled-trigger', { executionType: 'SCHEDULED' });
      try {
        publishTaskMailCalendar_(ss);
      } catch (error) {
        console.error('Task email calendar export failed: ' + error.message);
      }
      return result;
    }, 500);
  } catch (error) {
    if (error && error.code === 'SYNC_IN_PROGRESS') {
      return { status: 'SKIPPED', message: 'Another synchronisation job is already running; this scheduled tick was skipped.' };
    }
    return { status: 'FAILED', errorCode: error.code || 'ERROR', message: safeErrorMessage_(error) };
  }
}

function runSyncNow() {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_SYNC }, function (actor, requestId) {
    const ss = openDb_();
    const config = getMailboxConfig_();
    const gmail = gmailAuthorizationStatus_();
    const effective = effectiveEmail_();
    const intendedMailbox = clean_(config.mailbox).toLowerCase();
    if (!gmail.authorized) throw appError_('GMAIL_AUTH_REQUIRED', gmail.message);
    if (intendedMailbox && effective && intendedMailbox !== effective) {
      writeSettingValue_(ss, 'sync_requested_at', nowIso_(), actor.email, 'string', DEFAULT_SETTINGS_.sync_requested_at.description);
      writeSettingValue_(ss, 'sync_requested_by', actor.email, 'string', DEFAULT_SETTINGS_.sync_requested_by.description);
      writeAudit_(ss, actor.email, 'REQUEST_SYNC', 'Sync', 'gmail', { mailbox: intendedMailbox }, 'Synchronisation requested by viewer without mailbox execution identity', requestId);
      return { status: 'REQUESTED', message: 'Synchronisation has been requested. The mailbox owner account will process it on the next scheduled run.' };
    }
    return withSyncLock_(function () {
      return executeSyncRun_(actor.email, { executionType: 'MANUAL', requestId: requestId });
    }, 1000);
  });
}

function requestSync() {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_SYNC }, function (actor, requestId) {
    const ss = openDb_();
    writeSettingValue_(ss, 'sync_requested_at', nowIso_(), actor.email, 'string', DEFAULT_SETTINGS_.sync_requested_at.description);
    writeSettingValue_(ss, 'sync_requested_by', actor.email, 'string', DEFAULT_SETTINGS_.sync_requested_by.description);
    writeAudit_(ss, actor.email, 'REQUEST_SYNC', 'Sync', 'gmail', {}, 'Synchronisation requested', requestId);
    return { status: 'REQUESTED', requestedAt: nowIso_(), requestedBy: actor.email };
  });
}

function listProjectSyncTriggers_() {
  try {
    return ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'runScheduledSync'; });
  } catch (error) {
    return [];
  }
}

function computeFreshness_(ss, lastSuccessfulSync, gmailAuthorized, triggerInstalled, autoEnabled) {
  const threshold = getSettingNumber_(ss, 'stale_after_minutes', 30);
  if (!lastSuccessfulSync) {
    return { status: 'NEVER', stale: true, minutesSinceSuccess: null, thresholdMinutes: threshold, label: 'Never synchronised' };
  }
  const ms = parseIsoTimestampMs_(lastSuccessfulSync);
  if (!isFinite(ms)) {
    return { status: 'STALE', stale: true, minutesSinceSuccess: null, thresholdMinutes: threshold, label: 'Unknown freshness' };
  }
  const minutes = Math.max(0, Math.round((Date.now() - ms) / 60000));
  const stale = minutes > threshold || !gmailAuthorized || !triggerInstalled || !autoEnabled;
  return {
    status: stale ? 'STALE' : 'FRESH',
    stale: stale,
    minutesSinceSuccess: minutes,
    thresholdMinutes: threshold,
    label: stale ? 'Stale' : 'Fresh'
  };
}

function getSyncStatus() {
  return apiResponse_({ permission: PERMISSIONS_.VIEW_SYNC_STATUS }, function () {
    const ss = openDb_();
    const config = getMailboxConfig_();
    const gmail = gmailAuthorizationStatus_();
    const triggers = listProjectSyncTriggers_();
    const interval = getSettingNumber_(ss, 'sync_interval_minutes', 5);
    const autoEnabled = getSettingBool_(ss, 'auto_sync_enabled', true);
    const lastSuccess = getSettingString_(ss, 'last_successful_sync_at', '');
    const lastAttempt = getSettingString_(ss, 'last_sync_attempt_at', '');
    const lastStatus = getSettingString_(ss, 'last_sync_status', '');
    const lastError = getSettingString_(ss, 'last_sync_error', '');
    const logs = readTable_(ss, 'Sync_Logs');
    const lastLog = logs.length ? logs[logs.length - 1] : null;
    const reviewRows = readTable_(ss, 'Review_Queue');
    const openReviews = reviewRows.filter(function (r) { return cleanUpper_(r.review_status || 'OPEN') === 'OPEN'; }).length;
    const processedRows = readTable_(ss, 'Processed_Emails');
    const failedMessages = processedRows.filter(function (r) { return cleanUpper_(r.processing_status) === 'FAILED'; }).length;
    const freshness = computeFreshness_(ss, lastSuccess, gmail.authorized, triggers.length > 0, autoEnabled);
    const warnings = [];
    if (!gmail.authorized) warnings.push({ code: gmail.errorCode || 'GMAIL_AUTH_REQUIRED', message: gmail.message });
    if (!config.mailbox) warnings.push({ code: 'MAILBOX_NOT_CONFIGURED', message: 'Set GMAIL_MAILBOX in Script Properties.' });
    if (config.mailbox && gmail.authorized && gmail.email && config.mailbox.toLowerCase() !== gmail.email.toLowerCase()) {
      warnings.push({ code: 'MAILBOX_MISMATCH', message: 'Configured GMAIL_MAILBOX (' + config.mailbox + ') does not match the authorised Gmail account (' + gmail.email + '). Synchronisation will not run until they match or the correct mailbox owner authorises the deployment.' });
    }
    if (!config.senderAllowlist.length) warnings.push({ code: 'SENDER_ALLOWLIST_EMPTY', message: 'Set GMAIL_SENDER_ALLOWLIST in Script Properties.' });
    if (!triggers.length) warnings.push({ code: 'TRIGGER_NOT_INSTALLED', message: 'Scheduled synchronisation trigger is not installed.' });
    if (!autoEnabled) warnings.push({ code: 'SYNC_PAUSED', message: 'Automatic synchronisation is paused by an administrator.' });
    if (freshness.stale && lastSuccess) warnings.push({ code: 'DATA_STALE', message: 'Synchronised data is older than the freshness threshold.' });
    if (lastError) warnings.push({ code: 'LAST_SYNC_ERROR', message: lastError });
    return {
      configuredMailbox: config.mailbox || '',
      configuredMailboxHint: config.mailbox ? '' : 'Not configured',
      senderAllowlist: config.senderAllowlist,
      label: config.label,
      query: buildBaseGmailQuery_(config),
      forwarding: { forwardedToConfigured: !!config.forwardedTo, note: 'Gmail automatic forwarding is configured in Gmail settings, not by this script.' },
      gmail: {
        available: gmail.available,
        authorized: gmail.authorized,
        accountEmail: gmail.email || '',
        status: gmail.authorized ? 'AUTHORIZED' : (gmail.available ? 'AUTH_REQUIRED' : 'SERVICE_UNAVAILABLE')
      },
      trigger: {
        installed: triggers.length > 0,
        count: triggers.length,
        intervalMinutes: interval,
        autoSyncEnabled: autoEnabled,
        paused: !autoEnabled,
        note: 'Apps Script triggers execute approximately within the configured interval and are not exact.'
      },
      lastAttemptAt: lastAttempt,
      lastSuccessfulSync: lastSuccess,
      lastStatus: lastStatus,
      lastError: lastError,
      stats: lastLog ? {
        messagesScanned: Number(lastLog.messages_scanned) || 0,
        eventsCreated: Number(lastLog.events_created) || 0,
        recordsCreated: Number(lastLog.records_created) || 0,
        recordsUpdated: Number(lastLog.records_updated) || 0,
        duplicatesSkipped: Number(lastLog.duplicates_skipped) || 0,
        reviewItemsCreated: Number(lastLog.review_items_created) || 0,
        errorsCount: Number(lastLog.errors_count) || 0,
        status: clean_(lastLog.status),
        startedAt: timestampFromSheetValue_(lastLog.start_timestamp),
        endedAt: timestampFromSheetValue_(lastLog.end_timestamp)
      } : null,
      openReviewCount: openReviews,
      failedMessages: failedMessages,
      syncRequest: {
        requestedAt: getSettingString_(ss, 'sync_requested_at', ''),
        requestedBy: getSettingString_(ss, 'sync_requested_by', '')
      },
      freshness: freshness,
      warnings: warnings,
      nextExpectedWindow: (triggers.length > 0 && autoEnabled)
        ? 'Approximately every ' + interval + ' minutes (exact trigger minute is not guaranteed by Apps Script)'
        : 'Not scheduled'
    };
  });
}

function getSyncHistory(filters) {
  return apiResponse_({ permission: PERMISSIONS_.VIEW_SYNC_STATUS }, function () {
    const ss = openDb_();
    const f = filters || {};
    let rows = readTableObjects_(ss, 'Sync_Logs');
    if (f.status) rows = rows.filter(function (r) { return cleanUpper_(r.status) === cleanUpper_(f.status); });
    if (f.executionType) rows = rows.filter(function (r) { return cleanUpper_(r.execution_type) === cleanUpper_(f.executionType); });
    rows.sort(function (a, b) { return String(b.start_timestamp).localeCompare(String(a.start_timestamp)); });
    const paged = paginate_(rows, f.page, f.pageSize, 50);
    paged.items = paged.items.map(function (r) {
      return {
        syncId: clean_(r.sync_id),
        executionType: clean_(r.execution_type),
        startTimestamp: timestampFromSheetValue_(r.start_timestamp),
        endTimestamp: timestampFromSheetValue_(r.end_timestamp),
        messagesScanned: Number(r.messages_scanned) || 0,
        eventsCreated: Number(r.events_created) || 0,
        recordsCreated: Number(r.records_created) || 0,
        recordsUpdated: Number(r.records_updated) || 0,
        duplicatesSkipped: Number(r.duplicates_skipped) || 0,
        reviewItemsCreated: Number(r.review_items_created) || 0,
        errorsCount: Number(r.errors_count) || 0,
        status: clean_(r.status),
        checkpoint: safeJsonParse_(r.checkpoint, {}),
        errorSummary: clean_(r.error_summary)
      };
    });
    return paged;
  });
}

function installSyncTrigger(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_SYNC }, function (actor, requestId) {
    const p = payload || {};
    const interval = Number(p.intervalMinutes || 5);
    if ([5, 10, 15, 30].indexOf(interval) === -1) {
      throw appError_('VALIDATION_ERROR', 'Interval must be 5, 10, 15 or 30 minutes.');
    }
    return withDbLock_(function () {
      const ss = openDb_();
      const config = getMailboxConfig_();
      const gmail = gmailAuthorizationStatus_();
      if (!gmail.authorized) throw appError_('GMAIL_AUTH_REQUIRED', gmail.message || 'Gmail authorisation is required before installing the trigger.');
      if (config.mailbox && gmail.email && config.mailbox.toLowerCase() !== gmail.email.toLowerCase()) {
        throw appError_('MAILBOX_MISMATCH', 'Configured GMAIL_MAILBOX (' + config.mailbox + ') does not match the authorised Gmail account (' + gmail.email + '). Align GMAIL_MAILBOX with the execution mailbox before installing the trigger.');
      }
      listProjectSyncTriggers_().forEach(function (t) { ScriptApp.deleteTrigger(t); });
      const trigger = ScriptApp.newTrigger('runScheduledSync').timeBased().everyMinutes(interval).create();
      writeSettingValue_(ss, 'sync_interval_minutes', String(interval), actor.email, 'number', DEFAULT_SETTINGS_.sync_interval_minutes.description);
      writeSettingValue_(ss, 'auto_sync_enabled', 'true', actor.email, 'boolean', DEFAULT_SETTINGS_.auto_sync_enabled.description);
      writeAudit_(ss, actor.email, 'INSTALL_SYNC_TRIGGER', 'Sync', 'runScheduledSync', { intervalMinutes: interval }, clean_(p.reason) || 'Install scheduled synchronisation trigger', requestId);
      return { installed: true, intervalMinutes: interval, triggerId: trigger && trigger.getUniqueId ? trigger.getUniqueId() : '', activeTriggerCount: listProjectSyncTriggers_().length };
    });
  });
}

function removeSyncTrigger() {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_SYNC }, function (actor, requestId) {
    return withDbLock_(function () {
      const ss = openDb_();
      const triggers = listProjectSyncTriggers_();
      triggers.forEach(function (t) { ScriptApp.deleteTrigger(t); });
      writeSettingValue_(ss, 'auto_sync_enabled', 'false', actor.email, 'boolean', DEFAULT_SETTINGS_.auto_sync_enabled.description);
      writeAudit_(ss, actor.email, 'REMOVE_SYNC_TRIGGER', 'Sync', 'runScheduledSync', { removed: triggers.length }, 'Remove scheduled synchronisation trigger', requestId);
      return { installed: false, removed: triggers.length, autoSyncEnabled: false };
    });
  });
}

function setSyncPaused(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_SYNC }, function (actor, requestId) {
    const p = payload || {};
    const enabled = p.enabled === undefined ? true : isTruthy_(p.enabled);
    return withDbLock_(function () {
      const ss = openDb_();
      writeSettingValue_(ss, 'auto_sync_enabled', enabled ? 'true' : 'false', actor.email, 'boolean', DEFAULT_SETTINGS_.auto_sync_enabled.description);
      writeAudit_(ss, actor.email, enabled ? 'RESUME_SYNC' : 'PAUSE_SYNC', 'Sync', 'gmail', { autoSyncEnabled: enabled }, clean_(p.reason) || (enabled ? 'Resume automatic synchronisation' : 'Pause automatic synchronisation'), requestId);
      return { autoSyncEnabled: enabled };
    });
  });
}

function previewSyncInternal_(payload, mode) {
  const ss = openDb_();
  const p = payload || {};
  const config = getMailboxConfig_();
  const gmail = gmailAuthorizationStatus_();
  const identity = getMailboxIdentityCheck_(config);
  const response = {
    ready: false,
    mode: mode || 'PREVIEW',
    gmail: { authorized: gmail.authorized, accountEmail: gmail.email || '', errorCode: gmail.errorCode || null, message: gmail.message || '' },
    configuredMailbox: config.mailbox,
    mailboxIdentityOk: identity.ok,
    mailboxError: identity.ok ? '' : identity.message,
    mailboxId: identity.ok ? identity.mailboxId : (config.mailbox || ''),
    senderAllowlist: config.senderAllowlist,
    query: '',
    estimateCount: 0,
    sampledCount: 0,
    summary: { wouldCreate: 0, wouldUpdateOrDuplicate: 0, reviewRequired: 0, alreadyProcessed: 0 },
    items: [],
    warnings: [],
    databaseConnected: true
  };
  if (!gmail.authorized) {
    response.warnings.push('Gmail is not authorised or Advanced Gmail Service is unavailable.');
    return response;
  }
  const query = buildSyncQuery_(config, p, ss);
  response.query = query;
  const listResp = listGmailMessageIds_(query, { maxResults: Math.min(Number(p.sampleSize) || 10, 50) });
  response.estimateCount = listResp.resultSizeEstimate || listResp.messages.length;
  const processedRows = readTable_(ss, 'Processed_Emails');
  const leaveRows = readTable_(ss, 'Leave_Records');
  const leaveTypes = getLeaveTypes_(ss);
  const sample = listResp.messages.slice(0, Math.min(Number(p.sampleSize) || 10, 50));
  sample.forEach(function (m) {
    const item = { messageId: m.id, threadId: m.threadId || '' };
    try {
      const raw = getGmailMessage_(m.id);
      const normalized = normaliseGmailMessage_(raw);
      const mailboxId = identity.ok ? identity.mailboxId : (config.mailbox || 'me');
      const rawBody = normalized.bodyText || htmlToText_(normalized.bodyHtml || '');
      const sender = inspectSenderContext_(normalized.headers, rawBody, config);
      const parsed = parseEmailNotification_({
        messageId: normalized.messageId, threadId: normalized.threadId, mailboxId: mailboxId,
        subject: normalized.subject, bodyText: normalized.bodyText, bodyHtml: normalized.bodyHtml,
        from: normalized.from, notificationTimestamp: normalized.notificationTimestamp,
        options: {
          genericLeaveTypeMapping: getSettingString_(ss, 'generic_leave_type_mapping', ''),
          enableUnverifiedTemplates: getSettingBool_(ss, 'enable_unverified_templates', false)
        }
      });
      item.timestamp = normalized.notificationTimestamp;
      item.template = parsed.detectedTemplate;
      item.staffName = parsed.staffName;
      item.category = parsed.leaveCategory;
      item.startDate = parsed.startDate;
      item.endDate = parsed.endDate;
      item.approvalStatus = parsed.approvalStatus;
      item.notificationType = parsed.notificationType;
      item.validationResult = parsed.validationResult;
      item.reviewReasons = parsed.reviewReasons.slice();
      item.senderAllowed = sender.allowed;
      item.manualForward = sender.manualForward;
      item.alreadyProcessed = !!findProcessedRow_(processedRows, mailboxId, normalized.messageId);
      if (!sender.allowed || sender.manualForward) {
        item.reviewReasons.push(sender.reason);
        item.validationResult = 'REVIEW_REQUIRED';
      }
      if (!item.alreadyProcessed) {
        const match = matchStaffInDb_(ss, parsed.staffName, {});
        item.matchedStaffId = match.matchedStaffId || '';
        item.suggestedStaffId = match.suggestedStaffId || '';
        item.staffMatchCandidates = (match.candidates || []).slice(0, 5);
        if (!match.matchedStaffId) {
          item.reviewReasons.push(match.candidates.length > 1 ? REVIEW_REASONS_.MULTIPLE_STAFF_MATCHES : REVIEW_REASONS_.STAFF_NOT_FOUND);
        }
        if (parsed.startDate && parsed.endDate) {
          const dup = leaveRows.filter(function (lv) {
            if (isTruthy_(lv.archived)) return false;
            if (clean_(lv.staff_id) !== clean_(match.matchedStaffId)) return false;
            const code = getLeaveTypeCodeForRecord_(lv, leaveTypes);
            if (!categoriesCompatible_(code, lv.leave_subtype, parsed.leaveCategory, parsed.leaveSubtype)) return false;
            const s = isoFromSheetValue_(lv.start_date);
            const e = isoFromSheetValue_(lv.end_date);
            return s <= parsed.endDate && e >= parsed.startDate;
          });
          if (dup.length) {
            item.possibleDuplicateLeaveIds = dup.map(function (lv) { return clean_(lv.leave_id); });
            item.reviewReasons.push(REVIEW_REASONS_.SUSPECTED_DUPLICATE);
          }
        }
      }
      item.reviewReasons = unique_(item.reviewReasons);
      item.projectedOutcome = item.alreadyProcessed ? 'ALREADY_PROCESSED'
        : (item.reviewReasons.length ? 'REVIEW_REQUIRED' : (item.possibleDuplicateLeaveIds ? 'RECONCILE_EXISTING' : 'CREATE_ACTIVE_RECORD'));
      if (item.alreadyProcessed) response.summary.alreadyProcessed++;
      else if (item.projectedOutcome === 'REVIEW_REQUIRED') response.summary.reviewRequired++;
      else if (item.projectedOutcome === 'CREATE_ACTIVE_RECORD') response.summary.wouldCreate++;
      else response.summary.wouldUpdateOrDuplicate++;
    } catch (error) {
      item.error = safeErrorMessage_(error);
      response.summary.reviewRequired++;
    }
    response.items.push(item);
  });
  response.sampledCount = response.items.length;
  response.ready = identity.ok && gmail.authorized && config.senderAllowlist.length > 0;
  if (!config.senderAllowlist.length) response.warnings.push('Sender allowlist is empty.');
  if (config.forwardedTo) {
    response.warnings.push('Verify that automatic Gmail forwarding is configured for the secretariat filter; the application does not configure forwarding.');
  }
  response.dryRunNote = 'No records were written. Confirm before production import.';
  return response;
}

function previewSync(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_SYNC }, function () {
    return previewSyncInternal_(payload || {}, 'PREVIEW');
  });
}

function previewBackfill(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_SYNC }, function () {
    const p = payload || {};
    if (!isValidIsoDate_(p.fromDate) || !isValidIsoDate_(p.toDate)) {
      throw appError_('VALIDATION_ERROR', 'Please provide valid backfill fromDate and toDate.');
    }
    if (p.toDate < p.fromDate) throw appError_('VALIDATION_ERROR', 'End date cannot be before start date.');
    const preview = previewSyncInternal_({ fromDate: p.fromDate, toDate: p.toDate, sampleSize: p.sampleSize || 10 }, 'BACKFILL_PREVIEW');
    preview.rangeDays = daysBetweenIso_(p.fromDate, p.toDate) + 1;
    preview.note = 'Historical backfill preview. Existing cancelled dates are protected by tombstones and will not be restored.';
    return preview;
  });
}

function runBackfill(payload) {
  return apiResponse_({ permission: PERMISSIONS_.MANAGE_SYNC }, function (actor, requestId) {
    const p = payload || {};
    if (p.confirm !== true) throw appError_('VALIDATION_ERROR', 'Administrator confirmation is required before running historical backfill.');
    if (!isValidIsoDate_(p.fromDate) || !isValidIsoDate_(p.toDate)) throw appError_('VALIDATION_ERROR', 'Please provide valid backfill fromDate and toDate.');
    if (p.toDate < p.fromDate) throw appError_('VALIDATION_ERROR', 'End date cannot be before start date.');
    const rangeDays = daysBetweenIso_(p.fromDate, p.toDate) + 1;
    if (rangeDays > 731) throw appError_('VALIDATION_ERROR', 'Backfill range is limited to 2 years per execution.');
    const config = getMailboxConfig_();
    const effective = effectiveEmail_();
    if (config.mailbox && effective && config.mailbox.toLowerCase() !== effective.toLowerCase()) {
      throw appError_('IDENTITY_MISMATCH', 'Historical backfill must be executed under the mailbox owner/execution account.');
    }
    return withSyncLock_(function () {
      const summary = executeSyncRun_(actor.email, {
        executionType: 'BACKFILL', fromDate: p.fromDate, toDate: p.toDate,
        maxMessages: Number(p.maxMessages) || 500, requestId: requestId
      });
      const ss = openDb_();
      writeAudit_(ss, actor.email, 'RUN_BACKFILL', 'Sync', 'gmail', { fromDate: p.fromDate, toDate: p.toDate, summary: { recordsCreated: summary.recordsCreated, recordsUpdated: summary.recordsUpdated, reviewItemsCreated: summary.reviewItemsCreated, status: summary.status } }, clean_(p.reason) || 'Historical E-Cuti backfill', requestId);
      return summary;
    }, 1000);
  });
}

function reprocessReviewItemInternal_(ss, actor, review, requestId, reason) {
  const messageId = clean_(review.source_message_id);
  if (!messageId) throw appError_('VALIDATION_ERROR', 'Review item has no source message reference.');
  if (!gmailApiAvailable_()) throw appError_('GMAIL_SERVICE_UNAVAILABLE', 'Advanced Gmail Service is unavailable for reprocessing.');
  const config = getMailboxConfig_();
  const gmail = gmailAuthorizationStatus_();
  if (!gmail.authorized) throw appError_('GMAIL_AUTH_REQUIRED', gmail.message);
  const raw = getGmailMessage_(messageId);
  const normalized = normaliseGmailMessage_(raw);
  const mailboxId = config.mailbox || gmail.email || 'me';
  const sender = inspectSenderContext_(normalized.headers, normalized.bodyText || htmlToText_(normalized.bodyHtml || ''), config);
  const parsed = parseEmailNotification_({
    messageId: normalized.messageId, threadId: normalized.threadId, mailboxId: mailboxId,
    subject: normalized.subject, bodyText: normalized.bodyText, bodyHtml: normalized.bodyHtml,
    from: normalized.from, notificationTimestamp: normalized.notificationTimestamp,
    options: {
      genericLeaveTypeMapping: getSettingString_(ss, 'generic_leave_type_mapping', ''),
      enableUnverifiedTemplates: getSettingBool_(ss, 'enable_unverified_templates', false)
    }
  });
  parsed.senderEmail = sender.fromEmail;
  const now = nowIso_();
  const reasons = parsed.reviewReasons ? parsed.reviewReasons.slice() : [];
  if (!sender.allowed || sender.manualForward) reasons.push(sender.reason);
  if (reasons.length || parsed.validationResult !== 'VALID') {
    updateTableRow_(ss, 'Review_Queue', review.__row, {
      extracted_payload: jsonStringifySafe_(reviewItemPayloadFromParsed_(parsed, { reprocessedAt: now, reprocessedBy: actor.email })),
      source_text_excerpt: truncate_(parsed.sourceTextExcerpt || '', 500),
      updated_at: now
    });
    updateProcessedEmailStatus_(ss, messageId, 'REVIEW_REQUIRED', reasons[0] || 'REVIEW_REQUIRED', '');
    writeAudit_(ss, actor.email, 'REPROCESS_REVIEW_ITEM', 'Review_Queue', clean_(review.review_id), { outcome: 'REVIEW_REQUIRED', reviewReasons: unique_(reasons) }, reason, requestId);
    bumpRevision_(ss, actor.email);
    return { reviewId: clean_(review.review_id), reviewStatus: 'OPEN', outcome: 'REVIEW', reviewReasons: unique_(reasons) };
  }
  const match = matchStaffInDb_(ss, parsed.staffName, {});
  if (!match.matchedStaffId || match.ambiguous) {
    updateTableRow_(ss, 'Review_Queue', review.__row, {
      extracted_payload: jsonStringifySafe_(reviewItemPayloadFromParsed_(parsed, { suggestedStaffId: match.suggestedStaffId || '', candidates: match.candidates || [], reprocessedAt: now, reprocessedBy: actor.email })),
      updated_at: now
    });
    updateProcessedEmailStatus_(ss, messageId, 'REVIEW_REQUIRED', 'STAFF_NOT_FOUND', '');
    writeAudit_(ss, actor.email, 'REPROCESS_REVIEW_ITEM', 'Review_Queue', clean_(review.review_id), { outcome: 'STAFF_NOT_FOUND' }, reason, requestId);
    bumpRevision_(ss, actor.email);
    return { reviewId: clean_(review.review_id), reviewStatus: 'OPEN', outcome: 'REVIEW', reviewReasons: ['STAFF_NOT_FOUND'] };
  }
  parsed.matchedStaffId = match.matchedStaffId;
  const result = reconcileParsedEmail_(ss, parsed, { actorEmail: actor.email, requestId: requestId });
  if (result.outcome === 'REVIEW') {
    updateTableRow_(ss, 'Review_Queue', review.__row, {
      extracted_payload: jsonStringifySafe_(reviewItemPayloadFromParsed_(parsed, { candidateLeaveIds: result.candidateLeaveIds || [], candidateLeaveId: result.candidateLeaveId || (result.candidateLeaveIds && result.candidateLeaveIds[0]) || '' })),
      updated_at: now
    });
    updateProcessedEmailStatus_(ss, messageId, 'REVIEW_REQUIRED', result.resultCode || 'REVIEW_REQUIRED', '');
    writeAudit_(ss, actor.email, 'REPROCESS_REVIEW_ITEM', 'Review_Queue', clean_(review.review_id), { outcome: 'REVIEW', resultCode: result.resultCode || '' }, reason, requestId);
    bumpRevision_(ss, actor.email);
    return { reviewId: clean_(review.review_id), reviewStatus: 'OPEN', outcome: 'REVIEW', reviewReasons: [result.reason || 'REVIEW'] };
  }
  const resolution = { action: 'REPROCESS', leaveId: result.leaveId || '', eventId: result.eventId || '', outcome: result.outcome };
  updateTableRow_(ss, 'Review_Queue', review.__row, {
    review_status: 'RESOLVED', reviewed_by: actor.email, reviewed_at: now,
    resolution_payload: jsonStringifySafe_(resolution), resolution_notes: reason, updated_at: now
  });
  updateProcessedEmailStatus_(ss, messageId, 'PROCESSED', 'REPROCESSED_' + (result.resultCode || result.outcome), result.eventId || '');
  writeAudit_(ss, actor.email, 'REPROCESS_REVIEW_ITEM', 'Review_Queue', clean_(review.review_id), resolution, reason, requestId);
  bumpRevision_(ss, actor.email);
  return { reviewId: clean_(review.review_id), reviewStatus: 'RESOLVED', outcome: result.outcome, leaveId: result.leaveId || '', eventId: result.eventId || '' };
}
