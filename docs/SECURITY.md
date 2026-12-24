# Security & Privacy — GGN Leave Tracking

## 1. Access control

- **Authentication:** Google Workspace identity (`Session.getActiveUser().getEmail()`). No passwords, OAuth client secrets or tokens are stored in the app or repository.
- **Authorisation:** explicit active `Users_Roles` record required in addition to `@<ALLOWED_DOMAIN>` domain check (default `unisza.edu.my`). Absence of identity (`AUTH_NO_SESSION`), wrong domain (`AUTH_WRONG_DOMAIN`), unregistered/inactive/unknown-role (`AUTH_UNAUTHORIZED`) are all denied. There is **no anonymous fallback**, even though the web app manifest uses `executeAs: USER_DEPLOYING` and `access: ANYONE` (Google sign-in) for same-domain Workspace compatibility. The effective execution account is never substituted for the viewer identity.
- **Roles and permissions:** defined in `Config.gs` (`ROLE_PERMISSIONS_`). Every client-callable function uses `apiResponse_` with `permission` or `anyPermission`; `getActor_` re-validates on every call. Hidden buttons/nav are UX only, not security controls.
- **Staff access provisioning:** active Staff Directory rows with a valid `@<ALLOWED_DOMAIN>` email receive a linked `USER` (Normal User) account automatically (migration version 5 and `syncNormalUserAccessForStaff_` on staff create/update). Existing Admin accounts are never downgraded; deactivating a staff record disables its linked Normal User account. Blank-email or inactive staff receive no access.
- **Direct invocation:** all helper functions are private (`_` suffix). Callable functions validate auth even if invoked directly with `google.script.run`. `runScheduledSync` includes an execution guard so a non-owner viewer session cannot trigger it without `MANAGE_SYNC`.
- **Bootstrap:** first initialisation is allowed only for the email(s) in `ADMIN_EMAILS` Script Property (bootstrap actor has `ADMIN` permission only while `Users_Roles` is absent/empty). After initialisation, explicit active `Users_Roles` records govern all access. At least one active `ADMIN` must remain (`saveUserRole`).

### Role permission matrix (summary)

Two levels: `ADMIN` and `USER` (normal user). Legacy role values are converted by migration version 4 (`LEAVE_SECRETARIAT → ADMIN`; `SUPER_ADMIN`, `MANAGEMENT`, `STAFF`, `DISPLAY_MODE` → `USER`).

| Capability | ADMIN | USER (Normal User) |
|---|---|---|
| View dashboard | ✓ | ✓ |
| View whiteboard/timeline/calendar/dashboard | ✓ | ✓ |
| View leave category labels (including medical/emergency/other) | ✓ | ✓ |
| View restricted notes / source refs | ✓ | — |
| View staff directory | ✓ | ✓ (view only; email column hidden) |
| Manage staff/aliases | ✓ | — |
| Create/edit/cancel leave; restore | ✓ | — |
| Review queue | ✓ | — |
| Sync status / controls | ✓ | — |
| Reports / integration summary | ✓ | ✓ (restricted notes/source refs excluded) |
| Audit trail / cancelled records | ✓ | — |
| Settings / users / units / categories / holidays / migration | ✓ | — |
| Export ICS | ✓ | ✓ (category labels shown; no notes/source refs) |
| Leave records read access | All fields | All records read-only (category visible; restricted notes/source refs masked) |

## 2. Privacy by design

- No raw Gmail bodies are returned to regular users or stored in `Leave_Events`; only structured extracted fields and a short excerpt (max 500 chars) for review items are stored. Source message references are returned only to roles with `VIEW_SOURCE_EMAIL_REF` and never in office display mode.
- Leave category labels (including `is_sensitive=true` categories such as Medical Leave `ML` / `Cuti Sakit`, Emergency Leave `EL`, Other Leave `OL`) are shown consistently to all authorised viewers (`ADMIN` and `USER` both hold `VIEW_SENSITIVE_CATEGORIES`). Normal users see the same label, colour and column as Admin so the operational view is uniform.
- **Office Display Mode (`displayMode=true`)** always masks sensitive categories as `Unavailable / Tidak Tersedia` with neutral `Unavailable` code, even if opened by an admin. Masked responses omit category code/subtype/restricted notes/external references and sensitive legend entries. Office Display Mode is the remaining masked kiosk view.
- Office Display Mode: hides sidebar/admin controls, no personal notes/medical details/source emails; authenticated session remains required; no permanent public URL with staff movement exists.
- Normal user (`USER`) can view all leave records read-only; edit, cancel, restore and add actions return `FORBIDDEN` at the server even if invoked directly. Restricted notes and source email references remain admin-only (`VIEW_RESTRICTED_NOTES`, `VIEW_SOURCE_EMAIL_REF`).
- `restricted_note` stored/returned only to `VIEW_RESTRICTED_NOTES` (`ADMIN`) and never in display mode or audit changed-field values (audit redacts keys matching restricted/medical/certificate/token/secret).
- Integration summary (`getIntegrationSummary`) is authenticated (`ADMIN` and `USER` via `VIEW_MANAGEMENT_REPORTS`), contains no staff names or medical details, and there is no anonymous JSON endpoint (`doPost` not implemented).
- Gmail ingestion is read-only: `Gmail.Users.getProfile`, `Messages.list`, `Messages.get`. No send/forward/delete/archive/mark-read/label modification calls exist. OAuth scopes: `gmail.readonly`, `spreadsheets`, `userinfo.email`, `script.scriptapp`. No Drive-wide or Calendar scopes requested.
- No external LLM/AI service is used for email processing.

## 3. Application security controls

| Threat | Control |
|---|---|
| Server-side input validation | Typed validation helpers; bounded filters, pagination (pageSize capped 50/100), date range limits (whiteboard 400 days, timeline 180, calendar/report bounded by limits), enum checks |
| Output encoding | React escapes all rendered text; no `dangerouslySetInnerHTML`; HTML email converted to plain text server-side; source excerpts rendered as text |
| Spreadsheet formula injection | `sanitizeForSheet_` prefixes text starting `= + - @ tab CR` with `'` on every write; CSV export prefixes such cells with `'` |
| Cross-user cache leakage | Cache keyed by data revision stores only reference data (settings, units, leave types, calendar). Staff/leave records are never placed in cache. Tests verify secretariat full view then staff view returns no restricted notes, and office display mode remains masked |
| Safe errors | `apiResponse_` returns `{success:false,errorCode,message,requestId}`; stack traces/internal messages suppressed; requestId logged server-side for correlation |
| Optimistic concurrency | Leave updates/cancellations require `expectedVersion`; mismatch → `CONFLICT_VERSION`; staff edit supports `expectedUpdatedAt` |
| Unauthorised exports | Reports require `VIEW_MANAGEMENT_REPORTS`; CSV rows exclude restricted notes/source refs for non-admin roles; ICS summaries exclude restricted notes/source refs; office display mode remains masked; no server-side file writing |
| Gmail query injection | Queries constructed only server-side from Script Properties; client cannot pass arbitrary Gmail queries (`previewSync`/`backfill` accept dates/sample size only) |
| Locks / overlapping jobs | `LockService.getScriptLock()` wraps writes and sync; contended sync returns `SYNC_IN_PROGRESS` |
| Data retention | No automatic permanent deletion implemented; cancellations/aliases/holidays/accounts are soft-disabled; retention configuration pending approved UniSZA policy (documented limitation) |

## 4. OAuth scopes and justification (`src/appsscript.json`)

| Scope | Why required |
|---|---|
| `https://www.googleapis.com/auth/spreadsheets` | Read/write application database spreadsheet (open by id) |
| `https://www.googleapis.com/auth/userinfo.email` | Establish signed-in viewer identity (`Session.getActiveUser().getEmail()`) |
| `https://www.googleapis.com/auth/script.scriptapp` | Install/remove/update the single installable time-driven trigger under the owner account |
| `https://www.googleapis.com/auth/gmail.readonly` | Read-only Advanced Gmail Service ingestion (`Messages.list`, `Messages.get`, `getProfile`); never send/delete/modify |

Advanced Gmail Service (`serviceId: gmail`, `version: v1`) is declared in the manifest. No Calendar or Drive scopes are requested. If Google Workspace admin restrictions block `gmail.readonly`, the minimum required administrative approval is to allow the Gmail API read-only scope for the GGN owner account/Apps Script project OAuth client and enable the Gmail API for the script's project.

## 5. Repository and secret hygiene

- No production spreadsheet id, Apps Script project id, mailbox addresses, staff records, leave records or private email samples are committed. Public templates use placeholders (`YOUR_APPS_SCRIPT_PROJECT_ID`, `<YOUR_SPREADSHEET_ID>`, etc.).
- `.clasp.json`, `.clasprc.json`, `.env*`, private fixtures, database exports, whiteboard photos are ignored by `.gitignore` and checked by `scripts/secret-scan.js`.
- Tests use synthetic names/dates/addresses only. `.claspignore` excludes tests/docs from Apps Script upload.
- Production email addresses/mailbox config live only in Script Properties. GitHub is public; production app/database remain private/restricted.

## 6. Known security considerations / limitations

- `appsscript.json` uses `access: ANYONE` (Google sign-in) because Apps Script `DOMAIN` access depends on Workspace configuration; all application access is gated in code by explicit `Users_Roles` allowlist and domain check. Verify `Session.getActiveUser().getEmail()` behaviour under the actual deployment before production use. If the identity cannot be established, access is denied.
- The pre-existing target Apps Script deployment (`@HEAD`) was created with `ANYONE_ANONYMOUS` access while the project contained only an empty stub. Because access is controlled in `doGet`, anonymous viewers receive the access-denied page; nonetheless, before deployment the deployment access setting should be reviewed (restrict to authorised Google accounts/domain) and verified with an unauthorised account.
- Apps Script triggers run under the account that created them. The ingestion trigger must be installed and authorised by the GGN owner/mailbox account; ordinary viewers do not need Gmail permission. If presentation app and mailbox require different identities, a secure separation (owner-run worker + restricted viewer app) is required — documented in DEPLOYMENT.md.
- No automated dependency vulnerability scanning; frontend uses pinned CDN URLs (React 18 production, Babel standalone, Tailwind CDN) matching the reference GGN repository convention. CDN availability/integrity should be reviewed against institutional CSP policy before production.
- Office Display Mode fullscreen requires a user gesture in the browser (requestFullscreen called on button click); Esc exits.
