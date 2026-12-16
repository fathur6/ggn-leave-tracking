/**
 * AuditService — append-only audit trail for administrative and automated actions.
 */

function sanitizeAuditFields_(changedFields) {
  if (!changedFields) return '';
  let obj = changedFields;
  if (typeof changedFields === 'string') {
    obj = safeJsonParse_(changedFields, { note: changedFields });
  }
  try {
    const copy = JSON.parse(JSON.stringify(obj));
    if (copy && typeof copy === 'object') {
      Object.keys(copy).forEach(function (key) {
        if (/restricted_note|diagnosis|medical|certificate|password|token|secret/i.test(key)) {
          copy[key] = '[redacted]';
        }
      });
    }
    return truncate_(JSON.stringify(copy), 4000);
  } catch (error) {
    return truncate_(String(changedFields), 4000);
  }
}

function writeAudit_(ss, actorEmail, action, entityType, entityId, changedFields, reason, requestId) {
  const record = {
    audit_id: newId_('AUD'),
    actor: clean_(actorEmail).toLowerCase() || 'system',
    action: clean_(action),
    entity_type: clean_(entityType),
    entity_id: clean_(entityId),
    changed_fields: sanitizeAuditFields_(changedFields),
    reason: truncate_(clean_(reason), 1000),
    request_id: clean_(requestId),
    timestamp: nowIso_()
  };
  appendTableRow_(ss, 'Audit_Log', record);
  return record.audit_id;
}

function listAuditLog(filters) {
  return apiResponse_({ permission: PERMISSIONS_.VIEW_AUDIT }, function (act) {
    const ss = openDb_();
    const f = filters || {};
    let rows = readTableObjects_(ss, 'Audit_Log');
    if (f.entityType) rows = rows.filter(function (r) { return clean_(r.entity_type) === clean_(f.entityType); });
    if (f.action) rows = rows.filter(function (r) { return clean_(r.action) === clean_(f.action); });
    if (f.actor) rows = rows.filter(function (r) { return clean_(r.actor).toLowerCase() === clean_(f.actor).toLowerCase(); });
    if (f.fromDate) rows = rows.filter(function (r) { return String(r.timestamp || '') >= String(f.fromDate); });
    if (f.toDate) rows = rows.filter(function (r) { return String(r.timestamp || '').slice(0, 10) <= String(f.toDate); });
    if (f.search) {
      const q = clean_(f.search).toLowerCase();
      rows = rows.filter(function (r) {
        return [r.action, r.entity_type, r.entity_id, r.actor, r.reason, r.changed_fields].join(' ').toLowerCase().indexOf(q) !== -1;
      });
    }
    rows.sort(function (a, b) { return String(b.timestamp).localeCompare(String(a.timestamp)); });
    const paged = paginate_(rows, f.page, f.pageSize, 100);
    paged.items = paged.items.map(function (r) {
      return {
        auditId: r.audit_id,
        actor: r.actor,
        action: r.action,
        entityType: r.entity_type,
        entityId: r.entity_id,
        changedFields: safeJsonParse_(r.changed_fields, r.changed_fields),
        reason: r.reason,
        requestId: r.request_id,
        timestamp: r.timestamp
      };
    });
    return paged;
  });
}
