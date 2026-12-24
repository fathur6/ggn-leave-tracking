# Calendar-only embed integration — GGN Leave Tracking

This guide is for embedding the read-only **Leave Calendar** (with colour legend) into another GGN module. The embed uses the existing GGN Leave Tracking web app deployment and the same Google Workspace sign-in/authorisation model.

## 1. Embed URL

Use the deployed GGN Leave Tracking web-app URL with the `embed=calendar` query parameter:

```text
https://script.google.com/macros/s/<GGN_LEAVE_TRACKING_DEPLOYMENT_ID>/exec?embed=calendar&lang=my
```

- `lang=my` (default) or `lang=en` selects Bahasa Malaysia / English.
- Do **not** commit the production deployment URL/ID to a public repository. Store it as a private Script Property in the target Apps Script project (for example `LEAVE_CALENDAR_EMBED_URL`) or in an environment/config variable for a non-Apps-Script module.
- The calendar embed is read-only. It shows month navigation, the month grid, the colour legend inside the calendar card, and the rotating day-entry animation for busy days. There are no add/edit/cancel controls.

## 2. Access model (same users)

The embed calls `doGet` and `canAccessCalendarEmbed_` on every request:

1. The browser must have an active Google Workspace session in the allowed domain (`@unisza.edu.my`).
2. The signed-in email must have an active entry in GGN Leave Tracking `Users_Roles` with a role that has `VIEW_CALENDAR` — both `ADMIN` and `USER` (Normal User) roles have it.
3. Active PPS Staff Directory entries with a valid `@unisza.edu.my` email are auto-provisioned as linked `USER` accounts. Users who exist in the other GGN module but not in GGN Leave Tracking `Users_Roles` will receive Access Denied until they are added (or their active staff record is provisioned).
4. Category labels (including medical/sensitive categories) are shown consistently to both `ADMIN` and `USER`; the embedded calendar never exposes restricted notes, source email references, or management controls. Office Display Mode remains masked.
5. The `CALENDAR_EMBED` `doGet` route sets `XFrameOptionsMode.ALLOWALL` so other GGN modules can frame it. This is scoped only to the read-only calendar embed route; the main application route keeps `DEFAULT`. Authentication and authorisation remain mandatory.

If the parent GGN module has a different user allowlist, maintain the intersection/alignment deliberately: the parent module can only display the calendar to its authorised users, and the calendar still independently enforces GGN Leave Tracking `Users_Roles`.

## 3. Parent Apps Script module — complete integration snippet

### Server side (`Code.gs` in the parent GGN module)

```javascript
function getLeaveCalendarEmbedUrl() {
  var base = PropertiesService.getScriptProperties().getProperty('LEAVE_CALENDAR_EMBED_URL');
  if (!base) return '';
  base = String(base).trim();
  if (base.indexOf('embed=calendar') !== -1) return base;
  return base + (base.indexOf('?') === -1 ? '?' : '&') + 'embed=calendar&lang=my';
}
```

When rendering the parent page (for example `Index.html`):

```html
<? var leaveCalendarUrl = getLeaveCalendarEmbedUrl(); ?>
<? if (leaveCalendarUrl) { ?>
  <section class="ggn-leave-calendar-embed">
    <iframe
      id="ggn-leave-calendar-frame"
      src="<?= leaveCalendarUrl ?>"
      title="Kalendar Cuti PPS"
      loading="lazy"
      referrerpolicy="strict-origin-when-cross-origin"
      allow="fullscreen">
    </iframe>
  </section>
<? } ?>
```

### Styles + auto-height listener (parent `Index.html` / `Styles.html`)

```html
<style>
  .ggn-leave-calendar-embed {
    width: 100%;
    border-radius: 16px;
    overflow: hidden;
    background: #eff3f7;
  }
  .ggn-leave-calendar-embed iframe {
    display: block;
    width: 100%;
    min-height: 680px;
    border: 0;
    background: #eff3f7;
  }
</style>
<script>
  window.addEventListener('message', function (event) {
    var frame = document.getElementById('ggn-leave-calendar-frame');
    if (!frame || event.source !== frame.contentWindow) return;
    var data = event.data || {};
    if (data.type === 'ggn-leave-calendar-height' && data.height) {
      frame.style.height = Math.max(620, Math.min(1400, Number(data.height) || 0)) + 'px';
    }
  });
</script>
```

The embedded calendar posts `{ type: 'ggn-leave-calendar-height', height }` after render/month changes so the parent can keep the iframe height aligned without clipping the legend.

## 4. Non-Apps-Script parent module (plain HTML/React/Vue, etc.)

Use your build-time environment variable or server config for the deployment URL; never commit it:

```html
<iframe
  id="ggn-leave-calendar-frame"
  src="https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec?embed=calendar&lang=my"
  title="Kalendar Cuti PPS"
  loading="lazy"
  referrerpolicy="strict-origin-when-cross-origin"
  style="display:block;width:100%;min-height:680px;border:0;border-radius:16px;background:#eff3f7;">
</iframe>
```

Use the same `message` listener from section 3 for auto-height. If the parent site is not served over HTTPS or blocks Google session cookies in a cross-site iframe, also provide a clear fallback link:

```html
<a href="<EMBED_URL>" target="_blank" rel="noopener noreferrer">Buka Kalendar Cuti / Open Leave Calendar</a>
```

## 5. Ready-to-paste prompt for OpenCode in the other GGN module

Copy this prompt into the other module's OpenCode session, then set the private `LEAVE_CALENDAR_EMBED_URL` Script Property / environment variable to the actual deployment URL with `?embed=calendar&lang=my` (do not commit that URL):

```text
Integrate the GGN Leave Tracking calendar-only embed into this GGN module.

Requirements:
1. Display ONLY the embedded Leave Calendar from GGN Leave Tracking using a responsive iframe. Do not rebuild the calendar UI.
2. Read the embed URL from a private config value named LEAVE_CALENDAR_EMBED_URL (Apps Script Script Property or environment variable). Never hardcode the production deployment URL/ID in source code or docs. The expected URL format is:
   https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec?embed=calendar&lang=my
3. Add the iframe in a clean card/section using the existing GGN visual language (rounded-2xl white card, responsive width, no border, min-height ~680px).
4. Support auto-height: listen for window message events where event.source === iframe.contentWindow and event.data.type === 'ggn-leave-calendar-height'; set iframe height to clamp(620..1400, event.data.height). Also keep a min-height fallback.
5. Preserve the existing user authentication and access-control model. The iframe uses the same Google Workspace session and GGN Leave Tracking Users_Roles authorisation. Do not add an anonymous proxy, do not bypass authentication, and do not expose any private data.
6. Add a fallback 'Open Leave Calendar in new tab' link using the same configured URL in case iframe/cookie policies block embedding.
7. Add tests or static checks that the embed URL comes from config, that the iframe has a descriptive title/loading/fallback link, and that no production deployment ID/URL is committed.
8. Do not modify the GGN Leave Tracking repository.
```

## 6. Verification checklist in the target module

- [ ] Open the parent module as an active `ADMIN` user: calendar appears, month navigation works, legend is visible inside the calendar card, no add/edit controls exist.
- [ ] Open as an active normal `USER`: same calendar visible, same category labels as `ADMIN`, legend includes all active leave types.
- [ ] Open in an unauthorised account: the embed shows Access Denied and no calendar data.
- [ ] Change month and verify height message keeps legend fully visible.
- [ ] Verify the production URL/ID exists only in private configuration, not in git-tracked files.
