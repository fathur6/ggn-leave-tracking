/**
 * GmailService — read-only Advanced Gmail Service wrapper.
 * Only list/get/profile calls are used. This module never sends, forwards,
 * deletes, archives, marks read, or modifies labels.
 */

function gmailApiAvailable_() {
  try {
    return typeof Gmail !== 'undefined' && Gmail && Gmail.Users && Gmail.Users.Messages && typeof Gmail.Users.Messages.list === 'function';
  } catch (error) {
    return false;
  }
}

function gmailAuthorizationStatus_() {
  if (!gmailApiAvailable_()) {
    return {
      available: false,
      authorized: false,
      email: '',
      errorCode: 'GMAIL_SERVICE_UNAVAILABLE',
      message: 'Advanced Gmail Service is not enabled/authorised in this Apps Script project.'
    };
  }
  try {
    const profile = Gmail.Users.getProfile('me');
    return {
      available: true,
      authorized: true,
      email: clean_(profile && profile.emailAddress).toLowerCase(),
      messagesTotal: profile ? Number(profile.messagesTotal) || 0 : 0,
      errorCode: null,
      message: ''
    };
  } catch (error) {
    return {
      available: true,
      authorized: false,
      email: '',
      errorCode: 'GMAIL_AUTH_REQUIRED',
      message: 'Gmail authorisation is missing or revoked. The mailbox owner must authorise the script.'
    };
  }
}

function listGmailMessageIds_(query, options) {
  const opts = options || {};
  if (!gmailApiAvailable_()) throw appError_('GMAIL_SERVICE_UNAVAILABLE', 'Advanced Gmail Service is not available.');
  const request = { q: query, maxResults: opts.maxResults || 50 };
  if (opts.pageToken) request.pageToken = opts.pageToken;
  const response = Gmail.Users.Messages.list('me', request) || {};
  const messages = (response.messages || []).map(function (m) {
    return { id: clean_(m.id), threadId: clean_(m.threadId) };
  });
  return {
    messages: messages,
    nextPageToken: response.nextPageToken || '',
    resultSizeEstimate: Number(response.resultSizeEstimate) || messages.length
  };
}

function getGmailMessage_(messageId) {
  if (!gmailApiAvailable_()) throw appError_('GMAIL_SERVICE_UNAVAILABLE', 'Advanced Gmail Service is not available.');
  return Gmail.Users.Messages.get('me', clean_(messageId), { format: 'full' });
}

function decodeGmailBodyData_(data) {
  if (!data) return '';
  try {
    if (typeof data === 'string') {
      // Standard Gmail REST API returns base64url without padding. Normalise and decode.
      let normalised = data.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
      while (normalised.length % 4 !== 0) normalised += '=';
      return Utilities.newBlob(Utilities.base64Decode(normalised)).getDataAsString();
    }
    // Apps Script Advanced Gmail Service may return body.data already as a byte array.
    return Utilities.newBlob(data).getDataAsString();
  } catch (error) {
    return '';
  }
}

function collectGmailBodyParts_(payload, acc) {
  if (!payload) return;
  const mime = clean_(payload.mimeType).toLowerCase();
  if (payload.body && payload.body.data) {
    const text = decodeGmailBodyData_(payload.body.data);
    if (mime === 'text/plain' && !acc.plain) acc.plain = text;
    else if (mime === 'text/html') acc.htmlParts.push(text);
    else if (!acc.plain && !acc.htmlParts.length && !mime) acc.plain = text;
  }
  if (Array.isArray(payload.parts)) {
    payload.parts.forEach(function (part) { collectGmailBodyParts_(part, acc); });
  }
}

function normaliseGmailMessage_(gmailMessage) {
  const msg = gmailMessage || {};
  const payload = msg.payload || {};
  const headers = {};
  (payload.headers || []).forEach(function (h) {
    const key = clean_(h.name).toLowerCase();
    if (key) headers[key] = clean_(h.value);
  });
  const acc = { plain: '', htmlParts: [] };
  collectGmailBodyParts_(payload, acc);
  const internalMs = Number(msg.internalDate) || parseIsoTimestampMs_(headers.date) || Date.now();
  return {
    messageId: clean_(msg.id),
    threadId: clean_(msg.threadId),
    internalDateMs: internalMs,
    notificationTimestamp: new Date(internalMs).toISOString(),
    headers: headers,
    subject: headers.subject || '',
    from: headers.from || '',
    to: headers.to || '',
    bodyText: acc.plain || '',
    bodyHtml: acc.htmlParts.join('\n') || ''
  };
}

function inspectSenderContext_(headers, rawBody, config) {
  const cfg = config || getMailboxConfig_();
  const fromEmail = extractEmailAddress_(headers && headers.from);
  const allowed = !!fromEmail && cfg.senderAllowlist.indexOf(fromEmail) !== -1;
  const manualForward = detectManualForward_(rawBody, headers || {});
  const authResults = clean_((headers && (headers['authentication-results'] || headers['arc-authentication-results'])) || '');
  const dmarcPass = /\bdmarc\s*=\s*pass\b/i.test(authResults);
  const dmarcFail = /\bdmarc\s*=\s*fail\b/i.test(authResults);
  let reason = '';
  if (!allowed) reason = REVIEW_REASONS_.UNEXPECTED_SENDER;
  else if (manualForward) reason = REVIEW_REASONS_.MANUAL_FORWARDED_MESSAGE;
  return {
    fromEmail: fromEmail,
    allowed: allowed,
    manualForward: manualForward,
    suspicious: !allowed || manualForward || dmarcFail,
    dmarcPass: dmarcPass,
    dmarcFail: dmarcFail,
    reason: reason
  };
}
