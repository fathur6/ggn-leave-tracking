/**
 * Authentication and role-based access control.
 * Access is restricted to explicitly authorised users in Users_Roles (active)
 * and the configured UniSZA Workspace domain. There is no anonymous fallback.
 */

function signedInEmail_() {
  let email = '';
  try {
    email = Session.getActiveUser().getEmail();
  } catch (error) {
    email = '';
  }
  return clean_(email).toLowerCase();
}

function effectiveEmail_() {
  let email = '';
  try {
    email = Session.getEffectiveUser().getEmail();
  } catch (error) {
    email = '';
  }
  return clean_(email).toLowerCase();
}

function isConfiguredAdminEmail_(email) {
  return getConfiguredAdminEmails_().indexOf(clean_(email).toLowerCase()) !== -1;
}

function actorPermissions_(role) {
  return (ROLE_PERMISSIONS_[role] || []).slice();
}

function makeActor_(email, role, extra) {
  return Object.assign({
    email: clean_(email).toLowerCase(),
    role: role,
    permissions: actorPermissions_(role),
    staffId: '',
    unitId: '',
    userId: '',
    bootstrap: false
  }, extra || {});
}

function makeBootstrapActor_(email) {
  return makeActor_(email, ROLES_.ADMIN, { bootstrap: true });
}

/**
 * Resolve an authenticated actor. Throws coded errors so the API wrapper can
 * return safe responses. Never falls back to anonymous access.
 */
function getActor_(options) {
  const opts = options || {};
  const email = signedInEmail_();
  if (!email) throw appError_('AUTH_NO_SESSION', 'Google identity could not be established.');
  if (!isInAllowedDomain_(email)) throw appError_('AUTH_WRONG_DOMAIN', 'Account is outside the allowed domain.');

  let ss;
  try {
    ss = openDb_();
  } catch (error) {
    if (opts.allowBootstrap && isConfiguredAdminEmail_(email)) return makeBootstrapActor_(email);
    throw error;
  }

  let users = null;
  try {
    users = readTable_(ss, 'Users_Roles');
  } catch (error) {
    if (opts.allowBootstrap && isConfiguredAdminEmail_(email)) return makeBootstrapActor_(email);
    throw error;
  }

  const row = users.find(function (u) { return clean_(u.email).toLowerCase() === email; });
  if (!row) {
    if (opts.allowBootstrap && isConfiguredAdminEmail_(email) && users.length === 0) {
      return makeBootstrapActor_(email);
    }
    throw appError_('AUTH_UNAUTHORIZED', 'Account is not registered for GGN Leave Tracking.');
  }
  if (!isTruthy_(row.active)) {
    throw appError_('AUTH_UNAUTHORIZED', 'Account is inactive in GGN Leave Tracking.');
  }
  const role = normaliseStoredRole_(row.role);
  if (!ROLE_PERMISSIONS_[role]) {
    throw appError_('AUTH_UNAUTHORIZED', 'Account role is not recognised.');
  }
  return makeActor_(email, role, {
    staffId: clean_(row.staff_id),
    unitId: clean_(row.unit_id),
    userId: clean_(row.user_id)
  });
}

function hasPermission_(actor, permission) {
  return !!actor && Array.isArray(actor.permissions) && actor.permissions.indexOf(permission) !== -1;
}

function assertPermission_(actor, permission) {
  if (!hasPermission_(actor, permission)) {
    const error = appError_('FORBIDDEN', 'You do not have permission to perform this action.');
    error.permission = permission;
    throw error;
  }
}

function assertAnyPermission_(actor, permissions) {
  for (let i = 0; i < (permissions || []).length; i++) {
    if (hasPermission_(actor, permissions[i])) return;
  }
  throw appError_('FORBIDDEN', 'You do not have permission to perform this action.');
}

/**
 * Consistent API envelope. Every client-callable function is wrapped by this.
 * Returns { success, data, errorCode, message, requestId }.
 */
function apiResponse_(options, handler) {
  const opts = options || {};
  const requestId = newRequestId_();
  try {
    let actor = null;
    if (opts.requireAuth !== false) {
      actor = getActor_(opts);
      if (opts.permission) assertPermission_(actor, opts.permission);
      if (opts.anyPermission) assertAnyPermission_(actor, opts.anyPermission);
    }
    const data = handler(actor, requestId);
    let safeData = data === undefined ? null : data;
    try { safeData = JSON.parse(JSON.stringify(safeData)); } catch (e) { /* keep primitive */ }
    return { success: true, data: safeData, errorCode: null, message: '', requestId: requestId };
  } catch (error) {
    const code = error && error.code ? String(error.code) : 'ERROR';
    if (code === 'ERROR' || code === 'VALIDATION_ERROR' || code === 'NOT_FOUND') {
      // Keep expected validation messages; suppress unexpected internal details.
    }
    try {
      if (typeof console !== 'undefined' && console.error) {
        console.error('GGN Leave API error [' + requestId + '] ' + code + ': ' + (error && error.message));
      }
    } catch (e) { /* ignore logging errors */ }
    return {
      success: false,
      data: null,
      errorCode: code,
      message: safeErrorMessage_(error),
      requestId: requestId
    };
  }
}

/**
 * Access check used by doGet before rendering the application shell.
 */
function resolvePageAccess_() {
  const email = signedInEmail_();
  if (!email) {
    return { ok: false, reason: 'no_session', email: '', message: 'Google identity could not be established. Open this application in a signed-in browser.' };
  }
  if (!isInAllowedDomain_(email)) {
    return { ok: false, reason: 'wrong_domain', email: email, message: 'Account ' + email + ' is outside the authorised domain.' };
  }
  let ss;
  try {
    ss = openDb_();
  } catch (error) {
    if (isConfiguredAdminEmail_(email)) {
      return { ok: true, email: email, initialized: false };
    }
    return { ok: false, reason: 'not_configured', email: email, message: 'Database is not configured. Contact the PPS administrator.' };
  }
  let users;
  try {
    users = readTable_(ss, 'Users_Roles');
  } catch (error) {
    if (isConfiguredAdminEmail_(email)) {
      return { ok: true, email: email, initialized: false };
    }
    return { ok: false, reason: 'not_initialized', email: email, message: 'Workspace is not initialised yet. Contact the PPS administrator.' };
  }
  if (!users.length && isConfiguredAdminEmail_(email)) {
    return { ok: true, email: email, initialized: false };
  }
  const row = users.find(function (u) { return clean_(u.email).toLowerCase() === email; });
  if (!row || !isTruthy_(row.active)) {
    return { ok: false, reason: 'unauthorized', email: email, message: 'Account ' + email + ' is not an active authorised user of GGN Leave Tracking. Contact a PPS administrator.' };
  }
  const role = normaliseStoredRole_(row.role);
  if (!ROLE_PERMISSIONS_[role]) {
    return { ok: false, reason: 'unauthorized', email: email, message: 'Account role is not recognised. Contact a PPS administrator.' };
  }
  return { ok: true, email: email, initialized: true, role: role };
}
