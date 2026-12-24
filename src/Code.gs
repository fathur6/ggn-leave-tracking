/**
 * GGN Leave Tracking — Apps Script web application entrypoint.
 * Part of the UniSZA PPS GGN ecosystem.
 *
 * Deployment: execute as USER_DEPLOYING, access restricted in code to explicitly
 * authorised active users in Users_Roles; there is no anonymous fallback.
 */

function doGet(event) {
  const access = resolvePageAccess_();
  if (!access.ok) return renderAccessDenied_(access);
  const isCalendarEmbed = clean_(event && event.parameter ? event.parameter.embed : '').toLowerCase() === 'calendar';
  if (isCalendarEmbed) {
    if (!canAccessCalendarEmbed_(access)) {
      return renderAccessDenied_({
        email: access.email || '',
        reason: 'unauthorized',
        message: 'You do not have permission to view the Leave Calendar. Contact a PPS administrator.'
      });
    }
    const template = HtmlService.createTemplateFromFile('CalendarEmbed');
    template.lang = clean_(event && event.parameter ? event.parameter.lang : '').toLowerCase() === 'en' ? 'en' : 'my';
    template.today = localTodayIso_();
    return template.evaluate()
      .setTitle('Kalendar Cuti · PPS UniSZA')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1')
      // Calendar-only embed is read-only and still requires an authenticated,
      // authorised Google Workspace session; ALLOWALL is scoped to this route
      // so other GGN modules can host it in an authenticated iframe.
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  const requested = clean_(event && event.parameter && event.parameter.view).toLowerCase();
  const allowedKeys = NAV_ITEMS_.map(function (i) { return i.key; });
  const initialView = allowedKeys.indexOf(requested) === -1 ? '' : requested;
  const initialParams = {};
  Object.keys(event && event.parameter ? event.parameter : {}).forEach(function (key) {
    if (key !== 'view' && event.parameter[key] !== '') initialParams[key] = event.parameter[key];
  });
  const template = HtmlService.createTemplateFromFile('Index');
  template.initialView = initialView;
  template.initialParams = JSON.stringify(initialParams);
  template.initialEmail = access.email || '';
  return template.evaluate()
    .setTitle('GGN Leave Tracking · PPS UniSZA')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

function canAccessCalendarEmbed_(access) {
  if (!access || !access.ok || !access.initialized) return false;
  const role = clean_(access.role);
  return (ROLE_PERMISSIONS_[role] || []).indexOf(PERMISSIONS_.VIEW_CALENDAR) !== -1;
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function renderAccessDenied_(access) {
  const deploymentUrl = getAppUrl_();
  const template = HtmlService.createTemplateFromFile('AccessDenied');
  template.title = access.reason === 'no_session' ? 'Google session not detected'
    : access.reason === 'wrong_domain' ? 'Account not permitted'
    : access.reason === 'not_configured' || access.reason === 'not_initialized' ? 'Workspace not ready'
    : 'Access denied';
  template.titleMy = access.reason === 'no_session' ? 'Sesi Google tidak dikesan'
    : access.reason === 'wrong_domain' ? 'Akaun tidak dibenarkan'
    : access.reason === 'not_configured' || access.reason === 'not_initialized' ? 'Ruang kerja belum sedia'
    : 'Akses ditolak';
  template.message = access.message || '';
  template.email = access.email || '';
  template.retryUrl = deploymentUrl;
  template.signInUrl = 'https://accounts.google.com/AccountChooser?continue=' + encodeURIComponent(deploymentUrl);
  return template.evaluate()
    .setTitle('GGN Leave Tracking — Access')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}
