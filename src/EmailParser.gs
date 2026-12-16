/**
 * EmailParser — deterministic parser for UniSZA E-Cuti notification e-mails.
 * No external AI services are used. Email bodies are treated as untrusted data.
 */

const DATE_SRC_ = '(\\d{1,2}\\s*[-\\/]\\s*\\d{1,2}\\s*[-\\/]\\s*(?:\\d{4}|\\d{2}))';

const TEMPLATE_CODES_ = {
  APPLICATION_STANDARD: 'LEAVE_APPLICATION_STANDARD',
  SUPPORTED: 'LEAVE_SUPPORTED',
  INFORMATION_ONLY: 'LEAVE_INFORMATION_ONLY',
  APPROVED: 'LEAVE_APPROVED',
  EMERGENCY_APPLICATION: 'EMERGENCY_LEAVE_APPLICATION',
  CTR_APPLICATION: 'CTR_APPLICATION',
  CTR_APPROVED: 'CTR_APPROVED',
  LEAVE_REJECTED: 'LEAVE_REJECTED',
  LEAVE_CANCELLED: 'LEAVE_CANCELLED',
  LEAVE_AMENDED: 'LEAVE_AMENDED',
  UNKNOWN: 'UNKNOWN'
};

function decodeHtmlEntities_(text) {
  let s = String(text || '');
  s = s.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/&apos;/gi, "'");
  s = s.replace(/&#x([0-9a-f]+);/gi, function (_m, hex) {
    try { return String.fromCharCode(parseInt(hex, 16)); } catch (e) { return ' '; }
  });
  s = s.replace(/&#(\d+);/g, function (_m, dec) {
    try { return String.fromCharCode(parseInt(dec, 10)); } catch (e) { return ' '; }
  });
  return s;
}

function htmlToText_(html) {
  let s = normaliseUnicode_(html || '');
  s = s.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<head[\s\S]*?<\/head>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/\s*(p|div|tr|li|h[1-6]|table|blockquote)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  s = decodeHtmlEntities_(s);
  return normaliseUnicode_(s);
}

function stripSubjectPrefixes_(subject) {
  let s = normaliseUnicode_(subject || '').replace(/\s+/g, ' ').trim();
  let guard = 0;
  while (guard < 6) {
    const next = s.replace(/^(re|fw|fwd|tr|balas|teruskan)\s*:\s*/i, '');
    if (next === s) break;
    s = next;
    guard++;
  }
  return s.trim();
}

/**
 * Remove quoted replies, reply headers and signature delimiters.
 * Manual forward header blocks are skipped while keeping the forwarded body.
 */
function stripEmailNoise_(rawText) {
  const text = normaliseUnicode_(rawText || '');
  const lines = text.split('\n');
  const out = [];
  let forwardedSubject = '';
  let inForwardHeader = false;
  let inForwardHeaderCount = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (/^>/.test(trimmed)) continue;
    if (/^-{2,}\s*(Original Message|Forwarded message|Mesej Asal|Mesej Diteruskan)\s*-{2,}$/i.test(trimmed) ||
        /^Begin forwarded message:\s*$/i.test(trimmed)) {
      inForwardHeader = true;
      inForwardHeaderCount = 0;
      continue;
    }
    if (/^(On|Pada)\s+.+\s+(wrote|menulis)\s*:\s*$/i.test(trimmed)) break;
    if (/^-{2,}\s*$/i.test(trimmed) || /^_{5,}$/.test(trimmed)) {
      // Signature delimiter: stop reading further non-notification content.
      break;
    }
    if (inForwardHeader) {
      if (/^(From|To|Cc|Bcc|Date|Sent|Subject|Reply-To|Daripada|Kepada|Tarikh|Dihantar|Perkara)\s*:/i.test(trimmed)) {
        if (/^Subject\s*:/i.test(trimmed)) forwardedSubject = clean_(trimmed.replace(/^Subject\s*:/i, ''));
        inForwardHeaderCount++;
        continue;
      }
      if (trimmed === '' && inForwardHeaderCount === 0) continue;
      inForwardHeader = false;
    }
    out.push(line);
  }
  return {
    text: out.join('\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(),
    forwardedSubject: forwardedSubject
  };
}

function extractEmailAddress_(fromHeader) {
  const text = clean_(fromHeader);
  const matches = text.match(/[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}/gi);
  if (matches && matches.length) return matches[matches.length - 1].toLowerCase();
  return '';
}

function detectManualForward_(rawBody, headers) {
  const body = normaliseUnicode_(rawBody || '');
  if (/^-{2,}\s*(Forwarded message|Mesej Diteruskan)\s*-{2,}$/im.test(body)) return true;
  if (/^Begin forwarded message:\s*$/im.test(body)) return true;
  if (/^(Fwd?|Tr)\s*:/i.test(clean_(headers && headers.subject))) return true;
  return false;
}

function cleanExtractedName_(raw) {
  let s = normaliseUnicode_(raw || '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^[\s:\-]+/, '').replace(/[\s,.;:]+$/, '');
  // Remove trailing connector words that belong to the sentence, not the name.
  s = s.replace(/\s+(yang|untuk|di|bagi)\s*$/i, '').trim();
  return s;
}

function extractSubjectInfo_(subject) {
  const cleaned = stripSubjectPrefixes_(subject);
  const info = { subject: cleaned, name: '', subtype: '', categoryHint: '', isCtr: false, isCuti: false };
  let m = cleaned.match(/^PERMOHONAN\s+CTR\s*(?:\(([^)]+)\))?\s*(?:OLEH\s+)?(.+)?$/i);
  if (m) {
    info.isCtr = true;
    info.subtype = cleanSubtype_(m[1] || '');
    info.name = cleanExtractedName_(m[2] || '');
    info.categoryHint = 'CTR';
    return info;
  }
  m = cleaned.match(/^PERMOHONAN\s+CUTI\s+KECEMASAN\s*(?:OLEH\s+)?(.+)?$/i);
  if (m) {
    info.isCuti = true;
    info.name = cleanExtractedName_(m[1] || '');
    info.categoryHint = 'EL';
    return info;
  }
  m = cleaned.match(/^PERMOHONAN\s+CUTI\s+(?:OLEH\s+)?(.+)?$/i);
  if (m) {
    info.isCuti = true;
    info.name = cleanExtractedName_(m[1] || '');
    if (/^KECEMASAN\b/i.test(info.name)) info.categoryHint = 'EL';
    return info;
  }
  return info;
}

function cleanSubtype_(raw) {
  return normaliseUnicode_(raw || '').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
}

function sentenceAround_(text, index) {
  const before = text.slice(0, index);
  const startCandidate = Math.max(before.lastIndexOf('.'), before.lastIndexOf('\n'), before.lastIndexOf('!'), before.lastIndexOf('?'));
  const after = text.slice(index);
  const endRel = after.search(/[.!?\n]/);
  const start = startCandidate + 1;
  const end = endRel === -1 ? text.length : index + endRel + 1;
  return text.slice(start, end);
}

function isNegatedOrConditional_(text, index) {
  const sentence = sentenceAround_(text, index).toLowerCase();
  // Words such as "tidak perlu sebarang tindakan" belong to instructions and are not approval evidence.
  if (/\b(belum|bukan|tidak\s+(?:akan\s+)?(?:diluluskan|approved)|jika|sekiranya|andai|kalau|if|unless|not\s+(?:yet\s+)?approved|never|was\s+not|is\s+not|not\s+eligible)\b/i.test(sentence)) {
    if (!/\btelah\s+diluluskan\b|\bwas\s+approved\b/i.test(sentence)) return true;
    return /\b(belum|jika|sekiranya|andai|kalau|if|unless|not|never)\b/i.test(sentence);
  }
  return false;
}

function findApprovalPhrase_(text, phraseRegex) {
  const flags = phraseRegex.flags.indexOf('g') === -1 ? phraseRegex.flags + 'g' : phraseRegex.flags;
  const re = new RegExp(phraseRegex.source, flags);
  let m;
  while ((m = re.exec(text)) !== null) {
    if (!isNegatedOrConditional_(text, m.index)) return { index: m.index, match: m };
  }
  return null;
}

function hasMalaySupport_(text) {
  const re = /(?:Permohonan\s+ini\s+)?telah\s+disokong\s+oleh\s+(?:pegawai|pegawai\s+terlibat|pihak\s+berkenaan)/i;
  const m = text.match(re);
  if (!m) return false;
  const idx = text.indexOf(m[0]);
  return !/\b(belum|tidak|bukan)\b/i.test(sentenceAround_(text, idx).replace(/telah\s+disokong/i, ''));
}

function hasEnglishSupport_(text) {
  const re = /(?:has|is)\s+been?\s+supported\s+by\s+(?:the\s+)?(?:officer|pegawai)(?:\s+concerned|\s+involved)?/i;
  const m = text.match(re);
  if (!m) return false;
  const idx = text.indexOf(m[0]);
  return !/\b(not|never|has\s+not)\b/i.test(sentenceAround_(text, idx));
}

function hasMalayInfoOnly_(text) {
  return /Untuk\s+makluman\s+pihak\s+tuan\s*\/?\s*puan\s+sahaja/i.test(text) ||
    /Untuk\s+makluman\s+pihak\s+tuan\/puan\s+sahaja/i.test(text);
}

function hasEnglishInfoOnly_(text) {
  return /For\s+your\s+information\s+only/i.test(text);
}

function extractMalayCandidate_(text, subjectInfo) {
  const subjName = subjectInfo.name;
  const subjSubtype = subjectInfo.subtype;

  // Pattern G: CTR approval
  let re = new RegExp('([^\\n,]{2,120}?)\\s*,\\s*permohonan\\s+CTR\\s*\\(([^)]+)\\)\\s+anda\\s+bermula\\s+pada\\s+tarikh\\s+' + DATE_SRC_ + '\\s+sehingga\\s+' + DATE_SRC_ + '\\s+telah\\s+diluluskan', 'i');
  let m = re.exec(text);
  if (m && !isNegatedOrConditional_(text, m.index)) {
    return {
      language: 'MS', templateCode: TEMPLATE_CODES_.CTR_APPROVED,
      name: cleanExtractedName_(m[1]) || subjName,
      subtype: cleanSubtype_(m[2]) || subjSubtype,
      startRaw: m[3], endRaw: m[4], category: 'CTR',
      notificationType: 'APPROVAL_NOTIFICATION', approvalStatus: 'APPROVED'
    };
  }

  // Pattern D: standard approval — name from subject when absent from body
  re = new RegExp('permohonan\\s+cuti\\s+anda\\s+pada\\s+(?:tarikh\\s+)?' + DATE_SRC_ + '\\s+telah\\s+diluluskan', 'i');
  m = re.exec(text);
  if (m && !isNegatedOrConditional_(text, m.index)) {
    return {
      language: 'MS', templateCode: TEMPLATE_CODES_.APPROVED,
      name: subjName, subtype: '',
      startRaw: m[1], endRaw: m[1], category: null,
      notificationType: 'APPROVAL_NOTIFICATION', approvalStatus: 'APPROVED'
    };
  }

  // Pattern E: emergency leave application
  re = new RegExp('Terdapat\\s+permohonan\\s+cuti\\s+kecemasan\\s*(?:dari|daripada)?\\s*[:\\-]?\\s*(.+?)\\s+pada\\s+(?:tarikh\\s+)?' + DATE_SRC_, 'i');
  m = re.exec(text);
  if (m) {
    return {
      language: 'MS', templateCode: TEMPLATE_CODES_.EMERGENCY_APPLICATION,
      name: cleanExtractedName_(m[1]), subtype: '',
      startRaw: m[2], endRaw: m[2], category: 'EL',
      notificationType: 'APPLICATION', approvalStatus: 'PENDING'
    };
  }

  // Pattern F: CTR application with date range
  re = new RegExp('Terdapat\\s+permohonan\\s+CTR\\s*\\(([^)]+)\\)\\s*(?:dari|daripada|oleh)?\\s*[:\\-]?\\s*(.+?)\\s+(?:yang\\s+)?bermula\\s+pada\\s+(?:tarikh\\s+)?' + DATE_SRC_ + '\\s+sehingga\\s+' + DATE_SRC_, 'i');
  m = re.exec(text);
  if (m) {
    return {
      language: 'MS', templateCode: TEMPLATE_CODES_.CTR_APPLICATION,
      name: cleanExtractedName_(m[2]), subtype: cleanSubtype_(m[1]),
      startRaw: m[3], endRaw: m[4], category: 'CTR',
      notificationType: 'APPLICATION', approvalStatus: 'PENDING'
    };
  }
  re = new RegExp('Terdapat\\s+permohonan\\s+CTR\\s*\\(([^)]+)\\)\\s*(?:dari|daripada|oleh)?\\s*[:\\-]?\\s*(.+?)\\s+pada\\s+(?:tarikh\\s+)?' + DATE_SRC_, 'i');
  m = re.exec(text);
  if (m) {
    return {
      language: 'MS', templateCode: TEMPLATE_CODES_.CTR_APPLICATION,
      name: cleanExtractedName_(m[2]), subtype: cleanSubtype_(m[1]),
      startRaw: m[3], endRaw: m[3], category: 'CTR',
      notificationType: 'APPLICATION', approvalStatus: 'PENDING'
    };
  }

  // Patterns A / B / C: standard application (or information-only / supported notification)
  re = new RegExp('Terdapat\\s+permohonan\\s+cuti\\s+(?!kecemasan\\b|CTR\\b|tanpa\\b)(?:dari|daripada)?\\s*[:\\-]?\\s*(.+?)\\s+(?:bermula\\s+)?pada\\s+(?:tarikh\\s+)?' + DATE_SRC_ + '(?:\\s+sehingga\\s+' + DATE_SRC_ + ')?', 'i');
  m = re.exec(text);
  if (m) {
    return buildApplicationClassification_('MS', cleanExtractedName_(m[1]), m[2], m[3] || m[2], null, text, {});
  }

  return null;
}

function extractEnglishCandidate_(text, subjectInfo) {
  const subjName = subjectInfo.name;
  const subjSubtype = subjectInfo.subtype;

  // CTR approval (English)
  let re = new RegExp('([^\\n,]{2,120}?)\\s*,\\s*your\\s+CTR\\s*\\(([^)]+)\\)\\s+application\\s+starting\\s+on\\s+' + DATE_SRC_ + '\\s+until\\s+' + DATE_SRC_ + '\\s+was\\s+approved', 'i');
  let m = re.exec(text);
  if (m && !isNegatedOrConditional_(text, m.index)) {
    return {
      language: 'EN', templateCode: TEMPLATE_CODES_.CTR_APPROVED,
      name: cleanExtractedName_(m[1]) || subjName,
      subtype: cleanSubtype_(m[2]) || subjSubtype,
      startRaw: m[3], endRaw: m[4], category: 'CTR',
      notificationType: 'APPROVAL_NOTIFICATION', approvalStatus: 'APPROVED'
    };
  }

  // Standard approval (English): "Your Application Leave on D WAS APPROVED."
  re = new RegExp('your\\s+(?:application\\s+leave|leave\\s+application|leave)\\s+on\\s+(?:tarikh\\s+)?' + DATE_SRC_ + '\\s+was\\s+approved', 'i');
  m = re.exec(text);
  if (m && !isNegatedOrConditional_(text, m.index)) {
    return {
      language: 'EN', templateCode: TEMPLATE_CODES_.APPROVED,
      name: subjName, subtype: '',
      startRaw: m[1], endRaw: m[1], category: null,
      notificationType: 'APPROVAL_NOTIFICATION', approvalStatus: 'APPROVED'
    };
  }

  // Emergency leave application (English)
  re = new RegExp('There\\s+is\\s+an?\\s+emergency\\s+leave\\s+application\\s+from\\s*[:\\-]?\\s*(.+?)\\s+on\\s+(?:tarikh\\s+)?' + DATE_SRC_, 'i');
  m = re.exec(text);
  if (m) {
    return {
      language: 'EN', templateCode: TEMPLATE_CODES_.EMERGENCY_APPLICATION,
      name: cleanExtractedName_(m[1]), subtype: '',
      startRaw: m[2], endRaw: m[2], category: 'EL',
      notificationType: 'APPLICATION', approvalStatus: 'PENDING'
    };
  }

  // CTR application (English)
  re = new RegExp('There\\s+is\\s+an?\\s+CTR\\s*\\(([^)]+)\\)\\s+application\\s+from\\s*[:\\-]?\\s*(.+?)\\s+(?:starting|from)\\s+(?:on\\s+)?' + DATE_SRC_ + '\\s+(?:until|to)\\s+' + DATE_SRC_, 'i');
  m = re.exec(text);
  if (m) {
    return {
      language: 'EN', templateCode: TEMPLATE_CODES_.CTR_APPLICATION,
      name: cleanExtractedName_(m[2]), subtype: cleanSubtype_(m[1]),
      startRaw: m[3], endRaw: m[4], category: 'CTR',
      notificationType: 'APPLICATION', approvalStatus: 'PENDING'
    };
  }

  // Generic application (English): "There is an application leave from: NAME on DATE."
  re = new RegExp('There\\s+is\\s+an?\\s+(?:application\\s+leave|leave\\s+application|application\\s+for\\s+leave|leave)\\s+from\\s*[:\\-]?\\s*(.+?)\\s+on\\s+(?:tarikh\\s+)?' + DATE_SRC_ + '(?:\\s+(?:until|to)\\s+' + DATE_SRC_ + ')?', 'i');
  m = re.exec(text);
  if (m) {
    return buildApplicationClassification_('EN', cleanExtractedName_(m[1]), m[2], m[3] || m[2], null, text, {});
  }
  return null;
}

function buildApplicationClassification_(language, name, startRaw, endRaw, category, text, extra) {
  let notificationType = 'APPLICATION';
  let approvalStatus = 'PENDING';
  const templateCode = category === 'CTR' ? TEMPLATE_CODES_.CTR_APPLICATION
    : category === 'EL' ? TEMPLATE_CODES_.EMERGENCY_APPLICATION
    : TEMPLATE_CODES_.APPLICATION_STANDARD;

  const supported = language === 'MS' ? hasMalaySupport_(text) : hasEnglishSupport_(text);
  const infoOnly = language === 'MS' ? hasMalayInfoOnly_(text) : hasEnglishInfoOnly_(text);

  if (supported) {
    notificationType = 'SUPPORT_NOTIFICATION';
    approvalStatus = 'SUPPORTED';
    return { language: language, templateCode: TEMPLATE_CODES_.SUPPORTED, name: name, subtype: extra.subtype || '', startRaw: startRaw, endRaw: endRaw, category: category, notificationType: notificationType, approvalStatus: approvalStatus };
  }
  if (infoOnly) {
    return { language: language, templateCode: TEMPLATE_CODES_.INFORMATION_ONLY, name: name, subtype: extra.subtype || '', startRaw: startRaw, endRaw: endRaw, category: category, notificationType: 'INFORMATION_ONLY', approvalStatus: 'UNKNOWN' };
  }
  return { language: language, templateCode: templateCode, name: name, subtype: extra.subtype || '', startRaw: startRaw, endRaw: endRaw, category: category, notificationType: notificationType, approvalStatus: approvalStatus };
}

function detectUnverifiedExtension_(text, subjectInfo, options) {
  if (!options || !options.enableUnverifiedTemplates) return null;
  const hasRejected = /\b(?:telah\s+)?ditolak\b|\bwas\s+rejected\b|\bhas\s+been\s+rejected\b/i.test(text);
  const hasCancelled = /\b(?:telah\s+)?dibatalkan\b|\bwas\s+cancelled\b|\bhas\s+been\s+cancelled\b/i.test(text);
  if (!hasRejected && !hasCancelled) return null;
  const dateMatches = text.match(new RegExp(DATE_SRC_, 'gi')) || [];
  const startRaw = dateMatches[0] || '';
  const endRaw = dateMatches[1] || startRaw;
  return {
    language: 'MS',
    templateCode: hasRejected ? TEMPLATE_CODES_.LEAVE_REJECTED : TEMPLATE_CODES_.LEAVE_CANCELLED,
    name: subjectInfo.name,
    subtype: '',
    startRaw: startRaw,
    endRaw: endRaw,
    category: subjectInfo.categoryHint || null,
    notificationType: hasRejected ? 'REJECTION_NOTIFICATION' : 'CANCELLATION_NOTIFICATION',
    approvalStatus: hasRejected ? 'REJECTED' : 'CANCELLED'
  };
}

function canonicalFingerprintParts_(candidate) {
  return [
    candidate.templateCode || '',
    normaliseName_(candidate.name || ''),
    candidate.startDate || '',
    candidate.endDate || '',
    candidate.category || '',
    candidate.approvalStatus || '',
    candidate.notificationType || ''
  ].join('|');
}

function parseEmailNotification_(input) {
  const inp = input || {};
  const options = inp.options || {};
  const rawSubject = normaliseUnicode_(inp.subject || '');
  const rawBody = normaliseUnicode_(inp.bodyText || '') || htmlToText_(inp.bodyHtml || '');
  const stripped = stripEmailNoise_(rawBody);
  const body = stripped.text;
  const subjectForInfo = stripped.forwardedSubject || rawSubject;
  const subjectInfo = extractSubjectInfo_(subjectForInfo);
  const subjectInfoOuter = extractSubjectInfo_(rawSubject);
  if (!subjectInfo.name && subjectInfoOuter.name) {
    subjectInfo.name = subjectInfoOuter.name;
    subjectInfo.subtype = subjectInfo.subtype || subjectInfoOuter.subtype;
    subjectInfo.categoryHint = subjectInfo.categoryHint || subjectInfoOuter.categoryHint;
  }
  const fullText = (body + '\n' + subjectForInfo + '\n' + rawSubject).trim();
  // Re-run patterns on body + subject separately to avoid matching names in wrong places.
  const searchText = body || '';

  const reviewReasons = [];
  const msCandidate = extractMalayCandidate_(searchText, subjectInfo);
  const enCandidate = extractEnglishCandidate_(searchText, subjectInfo);
  let extensionCandidate = null;

  // Extension templates are opt-in and verified later; never auto-activate unverified formats.
  if (!msCandidate && !enCandidate) {
    extensionCandidate = detectUnverifiedExtension_(searchText, subjectInfo, options);
    if (!extensionCandidate) {
      const hasRejectedWords = /\b(?:telah\s+)?ditolak\b|\bwas\s+rejected\b|\b(?:telah\s+)?dibatalkan\b|\bwas\s+cancelled\b|\bpin-?daan\b|\bamendment\b/i.test(searchText);
      if (hasRejectedWords) reviewReasons.push(REVIEW_REASONS_.UNKNOWN_NOTIFICATION_TEMPLATE);
    }
  }

  let chosen = null;
  let languages = '';
  if (msCandidate && enCandidate) {
    const fields = ['templateCode', 'approvalStatus', 'notificationType', 'category'];
    let mismatch = false;
    fields.forEach(function (f) {
      if ((msCandidate[f] || '') !== (enCandidate[f] || '')) mismatch = true;
    });
    if (normaliseName_(msCandidate.name) !== normaliseName_(enCandidate.name)) mismatch = true;
    if (msCandidate.startRaw !== enCandidate.startRaw || msCandidate.endRaw !== enCandidate.endRaw) {
      // Resolve both to ISO to avoid false mismatches over formatting differences.
      const ref = inp.notificationTimestamp || inp.receivedAt || nowIso_();
      const msStart = parseNotificationDate_(msCandidate.startRaw, { referenceDate: ref });
      const enStart = parseNotificationDate_(enCandidate.startRaw, { referenceDate: ref });
      const msEnd = parseNotificationDate_(msCandidate.endRaw, { referenceDate: ref });
      const enEnd = parseNotificationDate_(enCandidate.endRaw, { referenceDate: ref });
      if (!msStart.ok || !enStart.ok || msStart.iso !== enStart.iso || msEnd.iso !== enEnd.iso) mismatch = true;
    }
    if (mismatch) {
      reviewReasons.push(REVIEW_REASONS_.BILINGUAL_MISMATCH);
    }
    chosen = msCandidate;
    languages = 'BILINGUAL';
  } else if (msCandidate) {
    chosen = msCandidate;
    languages = 'MS';
  } else if (enCandidate) {
    chosen = enCandidate;
    languages = 'EN';
  } else if (extensionCandidate) {
    chosen = extensionCandidate;
    languages = 'MS';
  } else {
    // Unknown template: capture the best available subject name if recognisable.
    const fallbackName = subjectInfo.name || '';
    return finaliseParseResult_(inp, {
      detectedTemplate: TEMPLATE_CODES_.UNKNOWN,
      staffName: fallbackName,
      leaveCategory: 'UNKNOWN',
      leaveSubtype: '',
      startDate: '',
      endDate: '',
      approvalStatus: 'UNKNOWN',
      notificationType: 'UNCLASSIFIED_NOTIFICATION',
      reviewReasons: unique_(reviewReasons.concat([REVIEW_REASONS_.UNKNOWN_NOTIFICATION_TEMPLATE])),
      languages: languages || '',
      sourceTextExcerpt: truncate_(body || rawBody, 500)
    });
  }

  // Apply generic leave mapping only for generic PERMOHONAN CUTI templates.
  let category = chosen.category;
  const genericMapping = cleanUpper_(options.genericLeaveTypeMapping || '');
  if (!category) {
    if (['AL', 'ML', 'EL', 'CTR', 'TR', 'OD', 'WFH', 'OL', 'UNKNOWN'].indexOf(genericMapping) !== -1 && genericMapping !== '') {
      category = genericMapping;
    } else {
      category = 'UNKNOWN';
    }
  }

  const refTimestamp = inp.notificationTimestamp || inp.receivedAt || nowIso_();
  const startParsed = parseNotificationDate_(chosen.startRaw, { referenceDate: refTimestamp });
  const endRaw = chosen.endRaw || chosen.startRaw;
  const endParsed = parseNotificationDate_(endRaw, { referenceDate: refTimestamp });
  let startDate = startParsed.ok ? startParsed.iso : '';
  let endDate = endParsed.ok ? endParsed.iso : '';
  if (!startParsed.ok || !endParsed.ok) {
    reviewReasons.push(REVIEW_REASONS_.INVALID_DATE);
  }
  if (startParsed.ambiguousYear || endParsed.ambiguousYear) {
    reviewReasons.push(REVIEW_REASONS_.YEAR_AMBIGUOUS);
  }
  if (startDate && endDate && endDate < startDate) {
    reviewReasons.push(REVIEW_REASONS_.UNCLEAR_DATE_RANGE);
  }
  if (startDate && !endDate) endDate = startDate;

  let staffName = clean_(chosen.name);
  if (!staffName) {
    reviewReasons.push(REVIEW_REASONS_.STAFF_NOT_FOUND);
  }
  if (chosen.category === 'CTR' && !chosen.subtype) {
    // CTR subtype may be absent in an approval if subject also omitted it; not fatal by itself.
  }

  return finaliseParseResult_(inp, {
    detectedTemplate: chosen.templateCode,
    staffName: staffName,
    leaveCategory: category,
    leaveSubtype: chosen.subtype || '',
    startDate: startDate,
    endDate: endDate,
    approvalStatus: chosen.approvalStatus,
    notificationType: chosen.notificationType,
    reviewReasons: unique_(reviewReasons),
    languages: languages,
    sourceTextExcerpt: truncate_(body || rawBody, 500),
    ambiguousYear: !!(startParsed.ambiguousYear || endParsed.ambiguousYear)
  });
}

function finaliseParseResult_(inp, partial) {
  const sourceMessageId = clean_(inp.messageId);
  const sourceThreadId = clean_(inp.threadId);
  const sourceMailboxId = clean_(inp.mailboxId) || 'me';
  const notificationTimestamp = inp.notificationTimestamp || inp.receivedAt || nowIso_();
  const reviewReasons = unique_(partial.reviewReasons || []);
  const validationResult = reviewReasons.length ? 'REVIEW_REQUIRED' : 'VALID';
  const fingerprintBase = canonicalFingerprintParts_({
    templateCode: partial.detectedTemplate,
    name: partial.staffName,
    startDate: partial.startDate,
    endDate: partial.endDate,
    category: partial.leaveCategory,
    approvalStatus: partial.approvalStatus,
    notificationType: partial.notificationType
  });
  const deduplicationFingerprint = hashString_(fingerprintBase);
  const messageFingerprint = hashString_(sourceMailboxId + '|' + sourceMessageId);
  return {
    sourceMessageId: sourceMessageId,
    sourceThreadId: sourceThreadId,
    sourceMailboxId: sourceMailboxId,
    notificationTimestamp: notificationTimestamp,
    parserVersion: APP_META_.parserVersion,
    detectedTemplate: partial.detectedTemplate,
    staffName: partial.staffName || '',
    matchedStaffId: null,
    leaveCategory: partial.leaveCategory || 'UNKNOWN',
    leaveSubtype: partial.leaveSubtype || '',
    startDate: partial.startDate || '',
    endDate: partial.endDate || '',
    approvalStatus: partial.approvalStatus || 'UNKNOWN',
    notificationType: partial.notificationType || 'UNCLASSIFIED_NOTIFICATION',
    externalReference: clean_(inp.externalReference || ''),
    validationResult: validationResult,
    reviewReasons: reviewReasons,
    deduplicationFingerprint: deduplicationFingerprint,
    messageFingerprint: messageFingerprint,
    languages: partial.languages || '',
    ambiguousYear: !!partial.ambiguousYear,
    sourceTextExcerpt: partial.sourceTextExcerpt || '',
    subject: stripSubjectPrefixes_(inp.subject || ''),
    senderEmail: extractEmailAddress_(inp.from || '')
  };
}
