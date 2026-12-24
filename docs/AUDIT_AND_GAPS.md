# Read-Only Audit, Decisions, Blockers & Pre-Deployment Review

Date: 2026-12-16 (Asia/Kuala_Lumpur)

## 1. Read-only audit results

### Target repositories/projects
| Item | Finding |
|---|---|
| GitHub target `fathur6/ggn-leave-tracking` | Newly created public repository, **empty** (no branches/files). Local repo initialised on `main`, remote set to target. |
| Reference `fathur6/ggn-management-dashboard` | Public repo with single `Code.gs` (~2520 lines), `index.html` (~3550 lines), `appsscript.json`, `AccessDenied.html`, README, docs. React 18 CDN + ReactDOM + Babel standalone + Tailwind CDN + Manrope/JetBrains Mono. Visual tokens: ink `#15223a`, canvas `#f5f7fb`, cobalt `#2856d7`, mint `#16a679`, amber `#d98d13`, rose `#d93e5b`. Google identity + domain/People sheet RBAC; executeAs `USER_DEPLOYING`, access `ANYONE`; GitOps clasp flow; Script Properties `SPREADSHEET_ID`, `ADMIN_EMAILS`. **Not modified.** |
| Target Apps Script project | Pulled and inspected: contained only `Code.js` with empty `myFunction() {}` and minimal manifest (V8, Asia/Singapore, no scopes/webapp). Original stub preserved/restored. |
| Existing Apps Script deployment | One existing web-app `@HEAD` deployment (`AKfycb…/exec`) with `ANYONE_ANONYMOUS` access, no application code. **Security note:** before production deployment restrict/verify access settings as described in DEPLOYMENT.md; current implementation gates access in `doGet` with `resolvePageAccess_` and `appsscript.json` uses `access: ANYONE` (Google sign-in). |
| Spreadsheet database | **Live inspection blocked** — direct Sheets API disabled/unavailable under available credentials; project not yet authorised for `SpreadsheetApp` execution via API. No spreadsheet data was read or modified. Non-destructive migrations + read-only `auditSpreadsheetStructure()` provided for the first authorised run. |
| Local tools/accounts | git 2.54, gh authenticated as repository owner, clasp 3.3.0 logged in as GGN owner mailbox, Node v22.23.1. |
| Linear | Searched authenticated Linear workspace for matching project/issue: **no GGN Leave Tracking project/issue exists** (existing GGN projects include Management Dashboard P-DAF-5, ShortLink, Event Management, etc.). Per workflow, proposed Linear record (not created without write-back authorisation): Project “GGN Leave Tracking” with issue(s) for database/staff, parser/fixtures, reconciliation/cancellation tombstones, RBAC/privacy, whiteboard/timeline/calendar, Gmail sync, review queue, reports/integration, deployment/docs. |

## 2. Decisions made

1. **Public repo placeholders:** no production spreadsheet id, Apps Script id, mailbox addresses, staff names, leave dates or whiteboard photo committed. Script Properties hold production identifiers. Test fixtures synthetic only (names like `DR. EXAMPLE BIN AHMAD`, `STAFF EXAMPLE`; placeholder sender `ecuti-notify@example.unisza.edu.my`).
2. **Schema superset:** implemented all requested sheets/fields plus Amendment V2 fields and `Cancellation_Registry`; added helper fields (`leave_type_code`, `original_start_date/end_date`, `cancelled_dates`, review payload/excerpt fields, alias normalised name) while preserving requested field names. Kept `approval_status` canonical and migrated legacy `application_status` non-destructively.
3. **Partial cancellation model:** keep `Leave_Records` row with `cancelled_dates` JSON array; full cancellation sets `tracking_status=CANCELLED`; original range preserved. Tombstones created per cancellation action with cancelled dates/range/fingerprint/source refs.
4. **Duplicate copy window:** forwarded/direct copies with different message ids and same content fingerprint within 14 days → duplicate event only (`DUPLICATE_COPY`); identical pending applications far apart or ambiguous → review.
5. **Generic leave mapping:** default `UNKNOWN` (operational label “Cuti / Leave”); secretariat can set verified mapping to e.g. `AL` in Settings.
6. **Sensitivity:** seeded `ML`, `EL`, `OL` sensitive; masked as `Unavailable / Tidak Tersedia` for management/staff/display and always in `displayMode`; `UNKNOWN` generic leave is non-sensitive public label.
7. **Gmail:** Advanced Gmail Service read-only (`gmail.readonly`), no send/forward/delete/modify; mock query in tests; forwarding configured manually in Gmail settings.
8. **Integration:** authenticated `getIntegrationSummary()` contract only; no anonymous endpoint; reference repo untouched; patch proposed separately in docs/INTEGRATION.md.
9. **Deployment:** not pushed/deployed; no production Script Properties, Gmail authorisation, trigger, data import or spreadsheet modifications performed.

## 3. Blockers / pending approvals

| Blocker | Impact | Needed to unblock |
|---|---|---|
| Apps Script project not authorised for runtime scopes under owning account (`SpreadsheetApp`, Gmail API) | Live spreadsheet structure audit, initialisation, preview sync, trigger installation, deployment cannot run | Owner opens Apps Script editor / authorises requested scopes (incl. Gmail read-only if Workspace admin requires), explicit approval to push/deploy |
| Script Properties not configured | Mailbox, sender allowlist, DB id, admin emails unknown at runtime | Configure privately per DEPLOYMENT.md Phase D |
| Gmail forwarding not configured | No live notifications reach GGN owner mailbox | Secretariat/owner perform Gmail filter/forwarding setup + test notification |
| Existing `@HEAD` deployment access `ANYONE_ANONYMOUS` | Security review before production | Evaluate/restrict deployment access and verify with unauthorised account after authorised push |
| Production staff/whiteboard data not supplied in repo (correctly) | Directory/whiteboard import not executed | Secretariat onboarding/import wizard or staff directory entry after approval |
| Linear project absent | Work tracking not linked | Authorise creation of Linear project/issues with DAF key |

## 4. Acceptance criteria status

Demonstrated locally via automated tests (86 passed):
- Staff directory displays active PPS staff (once seeded); whiteboard reproduces board purpose; parser handles verified templates accurately; pending/supported distinguishable from approved; info-only does not establish approval; duplicate sync no duplicate records; aliases resolve same staff id; unknown templates review; date ranges across months/years; medical/sensitive protected; manual entries retained; admins correct records with audit trail; availability counts unique staff; timeline today marker dynamic; EN/MY interfaces complete; dashboard/calendar consistent data; sync errors/stale visible; database restricted config; unauthorized users denied admin data; public repo secret scan; GGN-coherent design; deployment/rollback documented.

Requires live authorised environment (not yet executed; not claimed as passed):
- Live Gmail parsing against real forwarded notifications, test notification traversing complete pipeline, production trigger execution with developer computer off, actual production spreadsheet initialisation/import, production URL verification, browser UI testing in UniSZA Work profile.

## 5. Required approvals before production

1. Approval to push code to Apps Script project and authorise scopes under owner account.
2. Approval to run read-only spreadsheet audit + non-destructive initialisation/migrations on production database (after backup snapshot).
3. Approval to configure production Script Properties / forwarding / mailbox filter and install trigger.
4. Approval of staff directory/units/holidays/roles seeding and whiteboard migration.
5. Approval to create versioned production deployment and restrict access; verify unauthorised account denied.
6. Approval to integrate card in GGN Management Dashboard / PPS Staff Portal (separate patch).

## 6. Known limitations

- Live production performance not measured; no unsupported load time claims.
- Google Calendar sync intentionally disabled; ICS export provided.
- Rejection/cancellation/amendment email templates disabled until representative UniSZA examples verified.
- Retention policy not implemented as destructive deletion (pending approved UniSZA policy); soft-disable only.
- Apps Script execution budget: very large backfills need multiple runs; worker processes oldest-incomplete window safely via overlapping window/processed dedupe; backfill max 2 years per execution.
- Office Display Mode fullscreen needs browser user gesture; Esc exits.
- No npm dependencies; frontend uses same CDN pattern as reference GGN dashboard.

## 7. Execution update — 2026-12-16 (authorised deployment attempt)

Executed after Aman's explicit approval:
- ✅ **clasp push** of the complete 27-file Apps Script application to the target project (`src/`), including manifest OAuth scopes and Advanced Gmail Service declaration.
- ✅ **Production Script Properties configured privately** in the Apps Script project (spreadsheet id, owner mailbox, official sender allowlist, allowed domain, admin mailbox, forwarding-to hint). `GMAIL_LABEL` is intentionally empty until the destination label/filter is created and verified in the owner mailbox. Values are not recorded in this public repository.
- ✅ **Version 4** created and a **versioned production web-app deployment** created (`executeAs: USER_DEPLOYING`, `access: ANYONE` Google sign-in), preserving the pre-existing `@HEAD` deployment. Deployment URL kept in private operational notes, not committed here.
- ✅ Temporary configuration/bootstrap deployments used during setup were deleted; remaining deployments: original `@HEAD` and versioned production deployment.
- ✅ Work-account Sheets OAuth verified only for the Work profile account; it does **not** have permission on the production spreadsheet (403), so it could not be used for the database audit.

Still blocked at runtime:
- ⛔ **Owner account (`pps_tdakademik`) scope authorisation** could not be completed because the owner Google account is signed out in the available browser profile and requires interactive sign-in/2FA (handoff timed out). Until the owner signs in and grants Sheets + Gmail read-only + userinfo.email + trigger scopes, all runtime calls (`SpreadsheetApp`, `Gmail`, `ScriptApp`) fail and the web app returns access denied / authorisation required.
- Consequently still pending: live `auditSpreadsheetStructure()`, `initializeDatabase()`/migrations, staff/unit/role/holiday seeding, whiteboard migration, Gmail forwarding configuration in secretariat + owner mailboxes, test notification pipeline, `previewSync`, trigger installation, and production access verification.

Exact unblock steps for Aman/owner:
1. Sign in to `script.google.com` as the owner mailbox account (`pps_tdakademik`) in a browser, open the Apps Script project, run `auditSpreadsheetStructure` once and click **Allow/Review permissions** for the requested scopes.
2. Open the production web app URL as the owner, complete initialisation (`initializeDatabase` setup screen) or run `initializeDatabase` from the editor after checking `auditSpreadsheetStructure` output.
3. Configure Gmail forwarding/filter in the secretariat mailbox and create destination label `GGN/Leave` + filter in owner mailbox; set `GMAIL_LABEL=GGN/Leave` if label filtering is used.
4. Run Email Synchronisation → Preview, then install trigger (5 minutes) and run first sync.
5. Seed staff/units/holidays/roles and run whiteboard migration wizard with confirmed reference years.

## 8. Continuation update — 2026-12-16 (Editor access granted)

After `fathurrahman@unisza.edu.my` was granted Editor access to the Apps Script project and access to the database spreadsheet:
- ✅ OAuth scopes authorised in the Apps Script editor for the editor account; execution environment verified working.
- ✅ Read-only spreadsheet audit executed via `auditSpreadsheetStructure()`: spreadsheet title confirmed, only pre-existing `Log` sheet present and empty; no destructive conflicts (all 15 tables created).
- ✅ `initializeDatabase()` executed: migrations version 1 and 2 succeeded; 15 tables + seed Units (4), Leave_Types (9), Settings (defaults), Users_Roles initial administrators (configured admin accounts) and Audit_Log/Schema_Migrations entries created; pre-existing `Log` sheet preserved.
- ✅ Initial PPS physical whiteboard migration executed via preview → commit with confirmed reference period December 2026 / January 2027: 18 staff rows imported, 26 contiguous leave range records created (source `PHYSICAL_WHITEBOARD_MIGRATION`, verification `UNVERIFIED`, approval `UNKNOWN`, tracking `ACTIVE`), 0 duplicates/errors. No unit/designation/email inferred; unit assignment remains for secretariat verification.
- ✅ Secretariat role added for the authorised PPS leave secretariat account; verified role-based access in the deployed UI as Super Admin.
- ✅ Frontend routing updated to use Apps Script `google.script.history` + query-param initial state (`?view=...`) so direct view links and refresh work.
- ✅ Versioned deployment executed under the editor account (version 8); live UI verified: Overview dashboard (18 active staff, unique-staff KPIs), Digital Whiteboard (all 18 staff, merged date ranges, pending highlighting, record details drawer), Staff Timeline (dynamic today marker, weekend shading, pending bars), Staff Directory (18 active staff).
- ⚠️ Gmail forwarding/filter setup, live `previewSync` test notification, trigger installation and production verification under the configured owner mailbox remain pending because the owner mailbox account (`pps_tdakademik`) still requires interactive sign-in and Gmail authorisation; the working deployment currently executes under the editor account, whose Gmail mailbox is not the configured owner mailbox (`MAILBOX_MISMATCH` guard prevents reading the wrong mailbox). Configure forwarding + owner authorisation before enabling scheduled ingestion.
- ⚠️ Verified public-holiday list not seeded yet; requires an authoritative PPS/UniSZA holiday list (no unverified dates hardcoded).

## 9. Trigger, sync and live ingestion fix — 2026-12-16 evening

Issue reported: `TRIGGER_NOT_INSTALLED` banner when synchronising.
Root causes identified and resolved:
- Configured `GMAIL_MAILBOX` was the owner mailbox account while the active deployment executed under the editor account; Gmail authorisation showed the editor account. `getSyncStatus` now raises an actionable `MAILBOX_MISMATCH` warning and `installSyncTrigger` refuses to create a trigger when configured mailbox and authorised Gmail account disagree.
- Gmail Advanced Service in Apps Script returns message body `data` as a byte array (not base64 text). `GmailService.decodeGmailBodyData_` now supports both byte-array and base64url string payloads. Real notification templates now parse correctly (e.g. `LEAVE_SUPPORTED`, `LEAVE_APPLICATION_STANDARD`).
- Configured mailbox/forwarding target aligned to the current authorised execution account (`fathurrahman@unisza.edu.my`) in private Script Properties; `GMAIL_LABEL` left empty.
- Verified official-name aliases added for staff observed in real E-Cuti subjects (official full names → existing whiteboard display staff). One typo alias disabled via soft-unverify.
- **Scheduled trigger installed (5-minute interval)** under the authorised execution account via the Email Synchronisation UI. Status page now shows trigger installed, fresh data, last successful sync, and SUCCESS history.
- Live sync executed: 49 messages processed (manual) + 19 messages (scheduled overlap) → automatic ACTIVE tracking records and events, review items for genuine overlapping whiteboard/email conflicts (2 open).
- Concurrency defect found and fixed: scheduled trigger handler originally did not acquire the synchronisation lock (manual/backfill did), allowing an overlapping scheduled tick during a long manual run that created 7 duplicate visible records. `runScheduledSync` now uses `withSyncLock_` (returns `SKIPPED` on contention). The 7 duplicates were archived (soft) with audit entries linking to surviving records and events marked `DUPLICATE_CONCURRENT_ARCHIVED`; active Gmail duplicate groups verified 0.
- Note: Gmail forwarding from the secretariat mailbox to the owner mailbox is still not configured (no interactive session for those mailboxes). Current ingestion reads the editor mailbox, which already receives E-Cuti notifications directly. Re-align `GMAIL_MAILBOX` / deployment identity if PPS moves ingestion to the owner mailbox.


## 10. Staff directory ↔ calendar linkage and NORMAL → NORMALA correction — 2026-12-17

Issue reported: calendar displayed staff `NORMAL` while Staff Directory showed `NORMALA`; request to strengthen the link between staff directory and calendar.
Root cause: legacy staff row `NORMAL` was deactivated and a new active staff row `NORMALA` created with a new Staff ID; the whiteboard-migrated leave records remained linked to the old inactive Staff ID, so the calendar resolved the old name.
Fixes implemented and deployed:
- Active operational views (dashboard, whiteboard, timeline, calendar) now include only leave records whose `staff_id` exists in the active Staff directory (`includeInactiveStaff` remains true only for historical reports). This prevents deactivated/orphan staff names appearing on operational calendars.
- New audited server function `mergeStaff(sourceStaffId, targetStaffId, reason)` (Secretariat/Super Admin) reassigns Leave_Records, Staff_Aliases and Users_Roles to the canonical active staff record, then retains the source record as inactive (never deletes). Exposed in Staff Directory UI as **Merge / reassign / Gabung / pindah** with confirmation, target selector, warning and audit reason.
- Existing data repaired: duplicate staff `NORMAL` merged into active `NORMALA`; 2 whiteboard leave records reassigned; old record remains inactive with zero leave records. Verified: active staff = 18, active operational records = 60, orphan records not in active staff = 0.
- Added automated test covering staff merge, record reassignment, inactive source retention, calendar canonical display name and audit log (total 88 tests passing). Translations now 639 keys per language.


## 11. Operational simplification — every incoming e-Cuti email treated as approved/recorded leave — 2026-12-17

Per secretariat direction: incoming E-Cuti emails are treated as leave that has already been approved and recorded externally; the module is for display and record-keeping only, with no secretariat approval step. Secretariat maintenance is limited to removing/cancelling leave (with audited restoration available for mistakes).
Changes implemented and deployed:
- New policy setting `email_auto_approve = true`. Reconciliation now writes incoming Gmail notifications as `approval_status = APPROVED` (and `tracking_status = ACTIVE`) immediately; original parser evidence (PENDING/SUPPORTED/UNKNOWN) remains preserved in `Leave_Events.extracted_status` and notification type for traceability. Explicit rejection/cancellation notifications remain exceptions.
- Migration version 3 applied: normalised existing active records with UNKNOWN/PENDING/SUPPORTED statuses to APPROVED (53 records updated; active records after migration: 60, all APPROVED). Manual new entries default to APPROVED; physical whiteboard migration records are stored as APPROVED (verification provenance retained).
- Notifications whose date range is fully contained in an existing unique active multi-day recorded leave (e.g. single-day email matching an existing whiteboard multi-day range) are linked automatically to that leave record instead of entering the review queue. Existing two overlapping open review items were linked and resolved (0 open review items; historical resolved rows preserved).
- Review Queue remains only for genuine exceptions (unknown staff, invalid dates, unknown templates) — not for routine approvals. Cancellation/removal remains the normal secretariat maintenance action.


## 12. Historical e-Cuti email archive import — 2026-12-17

Per request, an archived bundle of old e-Cuti notification emails (pre-automation data) was manually reviewed and imported into the production database:
- Archive inspected read-only outside the repository: 50 `.eml` notifications plus 3 PDF duplicates. Non-leave messages (balance-insufficient notice, dashboard cover email) and a forwarded duplicate were ignored.
- 46 unique historical leave events were extracted. 29 were already represented by existing active records (Gmail automatic records or whiteboard-migrated ranges) and were not duplicated.
- 17 missing records were imported manually as `source_type = MANUAL`, `verification_status = MANUALLY_VERIFIED`, `approval_status = APPROVED`, `tracking_status = ACTIVE`, `duration_type = FULL_DAY`. Leave events were stored for provenance; records remain linked to active staff only.
- Explicit CTR notifications were recorded under `CTR` with their parsed subtypes; generic notification-only entries remain `UNKNOWN` (displayed as generic Leave / Cuti) because the notifications did not state a leave category.
- 9 verified staff aliases were added for official full names observed in the archive so that future automatic Gmail ingestion resolves to the existing active staff directory without creating duplicates.
- Production audit trail updated: 17 `CREATE_LEAVE_RECORD`, 9 `SAVE_STAFF_ALIAS`, and 1 summary `ARCHIVE_IMPORT_LEAVE_RECORDS` audit entry; `data_revision` incremented.
- Post-import verification: active leave records 77 (7 archived duplicates), leave events 74, staff aliases 18, active staff 18, orphan active records 0, overlapping same-staff active record pairs 0. Deployed UI whiteboard verified to display imported records.
- Private pre-import data snapshot and import manifest kept outside the public repository for rollback/audit purposes.


## 13. Staff directory enrichment — designation and official email — 2026-12-17

Per request, staff designation and email fields were populated directly in the production Staff sheet from the official UniSZA Staff Directory for Pusat Pengajian Siswazah (PPS, `kodjab=28`, portal.unisza.edu.my). No production names or email addresses are recorded in this repository.
- 18 active staff records updated with official designation and `@unisza.edu.my` email address; existing email for one staff member matched the official directory and was retained.
- The inactive duplicate staff row was left untouched; no staff identities, units, display order, aliases or leave records were changed.
- 18 `UPDATE_STAFF` audit records written with old/new designation and email values and source reference; `data_revision` incremented.
- Verified directly from a fresh sheet read and in the deployed Staff Directory UI: all 18 active staff now show designation and email; duplicate/blank active email count 0. Private pre-update backup kept outside the repository.


## 14. Two-level access control — Admin and Normal User — 2026-12-17

Per request, access control was simplified to two levels:
- `ADMIN`: full access including add/edit/cancel/restore leave records, staff, sync, review queue, settings, users and audit trail.
- `USER` (normal user): read-only access to Overview, Digital Whiteboard, Staff Timeline, Leave Calendar, Leave Records (all non-sensitive records), Staff Directory and Reports; sensitive categories/notes/source references are masked; all leave mutations and administrative functions return `FORBIDDEN` server-side.
- Legacy roles mapped by migration version 4: `LEAVE_SECRETARIAT → ADMIN`; `SUPER_ADMIN`, `MANAGEMENT`, `STAFF`, `DISPLAY_MODE` → `USER`. `saveUserRole` now requires at least one active `ADMIN` instead of a Super Admin.
- Production migration version 4 applied to `Users_Roles`; exactly one active account is `ADMIN` and the remaining active accounts are `USER`. Migration row, audit entry and data revision recorded. No production account identifiers are stored in this repository.
- Code pushed to Apps Script and production deployment updated to version 19. Deployed UI verified as a Normal User: sidebar shows only view pages, record details drawer has no edit/cancel/restore controls, and footer shows Normal User role.
- Automated tests expanded to 90 tests, including two-level permission boundaries, legacy role mapping, read-only record access and admin-only leave mutations. `npm test` 90/90 passed; secret scan passed.


## 15. Staff directory auto-provisioning for Normal User access — 2026-12-17

Follow-up issue: an active staff member with a valid Staff Directory email could not enter the app because no `Users_Roles` row existed yet.
- Added `syncNormalUserAccessForStaff_` in `StaffService.gs`: active staff with a valid `@unisza.edu.my` email get a linked `USER` row; staff deactivation disables the linked Normal User account; existing Admin roles are never downgraded; blank-email/inactive staff receive no access.
- Added migration version 5 to provision linked `USER` rows for all active staff directory emails without changing existing Admin accounts.
- Applied production migration version 5: 16 new Normal User rows created and 2 existing rows linked; all 18 active staff now have active linked user access; exactly one active Admin account remains. Schema migration row, audit entry and data revision recorded.
- Code deployed to production version 20 via `clasp push` and deployment update.
- Tests expanded to 92 (staff auto-provisioning, deactivation lockout, migration 5 provisioning); `npm test` 92/92 passed and secret scan passed.


## 16. Role assignment adjustment — two Admins, all other users Normal User — 2026-12-17

Per principal direction, the second designated owner account was promoted from Normal User to Admin in production `Users_Roles`. The authorised Admin accounts are now the designated leave admin and the designated owner account; all remaining active accounts (19 active users total) are `USER` (Normal User). Production audit entry `UPDATE_USER_ROLE` and data revision increment recorded. No code or deployment change was required.


## 17. Whiteboard Add Leave button and MY default language — 2026-12-22

Per request:
- Added Admin-only **Add Leave / Tambah Cuti** button to the Digital Whiteboard filter bar. Clicking opens the existing leave entry modal (staff, leave category, subtype, dates, duration, approval/verification/source, official reference, restricted note). The button is hidden for Normal User accounts and server-side `createLeaveRecord` still enforces `MANAGE_LEAVE`.
- Saving from the modal closes the popup, refreshes the whiteboard and shows the status prompt **Record Saved**. The Leave Records page add button/title uses the same Add Leave / Tambah Cuti flow.
- Default interface language changed to **MY** in code defaults, bootstrap fallback, HTML language metadata and production Settings (`default_language=my`). Language preference now uses an explicit preference key (`ggn_lt_lang_pref`) instead of auto-persisting the old default, so existing browsers receive MY by default until they explicitly choose EN/MY.
- Code pushed to Apps Script and production deployment updated to version 22. Production Settings audit entry and data revision recorded.
- Verified live as Normal User: whiteboard renders in Bahasa Malaysia, Add Leave button absent. Verified actual frontend code in a local mock-server harness as Admin: Tambah Cuti opens the modal, saving closes it and displays **Record Saved** without creating a production leave record.
- Automated tests expanded to 94 (default MY/configurability; Admin-only Add Leave modal wiring and Record Saved; Babel React compilation passed); `npm test` 94/94 passed; secret scan passed.


## 18. Add Leave button on Leave Calendar — 2026-12-22

Per follow-up request, added the Admin-only **Tambah Cuti / Add Leave** button to the Leave Calendar header beside **Eksport ICS** and **Cetak / PDF**. It opens the same leave entry modal, refreshes calendar data after saving, closes the popup and shows **Record Saved**. Normal User accounts do not see the button; server-side permissions remain enforced by `MANAGE_LEAVE`.
- Code pushed to Apps Script; production deployment updated to version 23.
- Verified live as Normal User: calendar renders in MY with no Add Leave button. Verified Admin code path in local mock-server UI harness: Tambah Cuti appears in calendar header, modal opens, saving closes it and shows **Record Saved** (no production test record created).
- Automated tests 94/94 passed (source assertions for both whiteboard and calendar Add Leave buttons); Babel React transform and secret scan passed.


## 19. Rotating day leave chips for busy calendar days — 2026-12-22

Per request, calendar day cells with more than three leave/movement records no longer truncate to a static `+N` indicator:
- Main Leave Calendar month grid: added `RotatingDayEvents` component that renders three fixed 18px chips at a time and every 2.8 seconds smoothly translates the list to bring the next record into view, cycling through every staff member with leave that day. Respects `prefers-reduced-motion` by disabling automatic motion.
- Embedded Leave Calendar (`CalendarEmbed.html`): same three-visible-row rotation implemented in vanilla JS/CSS with a shared interval; cells with 3 or fewer records remain static.
- Code pushed to Apps Script; production deployment updated to version 24.
- Verified with local UI harness using a synthetic day containing 4 records: rotating track rendered, transform advanced to reveal the fourth record, all names included in track; Babel compile, CalendarEmbed syntax check, `npm test` 94/94 and secret scan passed.


## 20. Audit of Notifikasi e-Cuti emails in pps_tdakademik inbox — 2026-12-24

- Root cause of missed notifications: scheduled Gmail sync currently runs under `fathurrahman@unisza.edu.my` and reads that mailbox; e-Cuti emails delivered to `pps_tdakademik@unisza.edu.my` are not visible to it (Sync_Logs showed SUCCESS with 0 messages scanned).
- Using the pps_tdakademik browser session, all mailbox conversations from `sys_notify@unisza.edu.my` were reviewed: 4 conversations / 7 messages total (1–4 of 4 conversations across all mail).
- Missing leave records were entered manually as interim approved active records: one generic info-only notification for 21-12-2026 and two corrected CTR split ranges for 22-12-2026..31-12-2026 and 01-01-2027..04-01-2027; earlier full-range and invalid typo-year CTR messages were treated as superseded duplicates. Two previously entered interim records (27-12-2026 and 24-12-2026) were verified present.
- Production audit trail and data_revision updated. Gmail mailbox/trigger alignment or forwarding from pps_tdakademik remains pending explicit approval before changing mailbox automation configuration.


## 21. Leave edit date correction and form validation visibility — 2026-12-24

Issue reported: editing a leave record's start date (12-14/12 → 13-14/12) appeared not to save. Investigation:
- Backend `updateLeaveRecord` logic works and requires a non-empty `reason` for date/status/staff/category changes; no UPDATE audit row existed for the failed attempt, confirming the server rejected it before writing (most likely empty Reason field).
- UX defect: local validation/server errors were rendered at the top of the long edit form, out of view when the user was at the Save button at the bottom. Moved the error banner adjacent to the Save/Cancel buttons and added explicit client-side required checks for staff, leave category and edit Reason.
- Verified live through the deployed Admin UI with a reason: the target record saved successfully as 13-14/12 (version incremented, audit logged, whiteboard refreshed). Updated deployment to version 25; automated tests 94/94 and secret scan passed.


## 22. Automatic Gmail sync switched to PPS mailbox every 30 minutes — 2026-12-24

Per request, automatic Gmail synchronisation was switched from the previous editor mailbox to the designated PPS mailbox:
- Script Properties `GMAIL_MAILBOX` / `GMAIL_FORWARDED_TO` aligned to the PPS mailbox; Gmail read-only scope authorised under that account in Apps Script.
- Settings `sync_interval_minutes=30` and `auto_sync_enabled=true`; single installable time-driven trigger `runScheduledSync` recreated under the PPS account at 30-minute intervals. The old editor-owned 5-minute trigger was removed; trigger list verified as one PPS-owned trigger.
- Historical backfill 2026-11-01–2026-12-31 executed from the PPS mailbox: 7 messages scanned; 0 new records created, 0 updated, 5 duplicates linked to existing/manual records, 2 review items created for malformed/superseded CTR notifications (invalid end year / overlapping superseded full range). Last sync status SUCCESS.
- Processed_Emails now records source mailbox as the PPS account; future matching notifications will be picked up automatically every ~30 minutes. Deployment version 25 retained; temporary debug code removed from repo/project.


## 23. Calendar-only embed with legend for other GGN modules — 2026-12-24

- Added a colour legend inside the calendar card footer of `CalendarEmbed.html` (leave types from `listLeaveTypes`, colour dots matching calendar chips, plus dashed "Pending / Belum disahkan" entry); falls back to visible event labels when leave types cannot be loaded. Hidden completely if no entries.
- Added `postMessage` height notifications (`ggn-leave-calendar-height`) so a parent module hosting the iframe can auto-size it.
- `Code.gs` `doGet` calendar embed route now sets `XFrameOptionsMode.ALLOWALL` so other GGN modules can host the read-only calendar route in an iframe; main app route keeps `DEFAULT`. Route still enforces Google Workspace sign-in and GGN Leave Tracking `Users_Roles` permission (`VIEW_CALENDAR`, granted to both ADMIN and USER).
- Documented configuration, parent Apps Script snippet and a ready-to-paste OpenCode prompt in `docs/CALENDAR_EMBED_INTEGRATION.md` (no production deployment URL committed).
- Automated tests extended; deployed version 26.


## 24. Full staff names with horizontal marquee in calendar chips — 2026-12-24

- Removed the two-word truncation of staff display names in both the main app calendar (`App.html`) and the embedded calendar (`CalendarEmbed.html`). Chips now always use the full `staffDisplayName` plus leave label (e.g. `PM DR. WAN HISHAMUDIN · Cuti Rehat`).
- Added CSS marquee animation (duplicated item + `translateX(-50%)` loop, pause on hover) with overflow detection so only chips whose full text exceeds the chip width scroll; short text stays static. Respects `prefers-reduced-motion`.
- Verified live against deployed version 27 in the Admin browser profile: main app month calendar and embedded calendar both render full names; long chips (e.g. `SITI HAZANA AZURA · Cuti Rehat`, `MUHAMMAD HAMIZAN · Cuti Rehat`) detected as overflow and duplicated for seamless marquee; legend still visible in embed.
- Automated tests 94/94 passed (assertions added for full names/marquee), secret scan passed.


## 25. Uniform leave-category view for normal users — 2026-12-24

- Request: Admin saw `ATIQ QUSYERI · Cuti Sakit` on the calendar while Normal User saw `ATIQ QUSYERI · Tidak Tersedia`; make the view uniform like Admin for normal users.
- Granted `VIEW_SENSITIVE_CATEGORIES` to the `USER` role in `Config.gs`, so both ADMIN and USER see the same category label, colour and column for medical/emergency/other leave across dashboard, whiteboard, timeline, calendar, leave records, reports and ICS.
- Restricted administrative notes (`VIEW_RESTRICTED_NOTES`) and source email references (`VIEW_SOURCE_EMAIL_REF`) remain ADMIN-only; all write/admin actions remain forbidden for USER.
- Office Display Mode (`displayMode=true`) continues to mask sensitive categories as `Unavailable / Tidak Tersedia` even for admins.
- Calendar embed legend now includes all active leave types (previously excluded sensitive/hidden types) so the legend matches visible chips for all users.
- Updated automated tests for the new uniform-category model (still asserting restricted notes never leak and display mode stays masked); 94/94 passing, secret scan passing. Docs updated (`SECURITY.md`, `USER_GUIDE.md`, `SECRETARIAT_GUIDE.md`, `ARCHITECTURE.md`, `CALENDAR_EMBED_INTEGRATION.md`). Deployed version 28.


## 26. Calendar name marquee hardened so long names (e.g. PM DR. IS. MUTIA SOBIHAH) scroll fully — 2026-12-24

- Reported: calendar chip for `PM DR. IS. MUTIA SOBIHAH · Cuti Rehat` still appeared clipped on the right after the previous marquee update.
- Root cause/risk: CSS disabled the marquee under OS `prefers-reduced-motion: reduce`, and the 9-second loop was slow; measurement also did not re-run if the chip container resized without a window resize event.
- Fix: faster 6s linear loop (8s under reduced motion while still scrolling instead of disabling), `ResizeObserver` for main app `MarqueeText` so overflow re-measures when layout width changes, and embed marquee also stays active under reduced motion.
- Verified in live deployed version 29: `PM DR. IS. MUTIA SOBIHAH · Cuti Rehat` chip detected as overflow (`is-overflow`, duplicated track), animation `cal-marquee-scroll` running and transform moving. Tests 94/94 passing; secret scan passing.


## 27. Marquee overflow measurement race fixed after full reload — 2026-12-24

- After deploying version 29, a fresh reload check showed `PM DR. IS. MUTIA SOBIHAH · Cuti Rehat` measured before final chip layout/font styling (chip content width 138 vs text width 167) and stayed `overflow=false`, so the marquee did not start until a later resize.
- Hardened `MarqueeText` measurement: `requestAnimationFrame` scheduling, functional state comparison, `ResizeObserver` on both wrapper and text, retry timers (250ms and 1000ms) and `document.fonts.ready`.
- Verified live on deployed version 30 after a full reload: MUTIA chip `is-overflow=true`, duplicated track, animation `cal-marquee-scroll` 6s running, transform advancing (-58 → -105). 7 overflowing chips active on the December calendar; tests 94/94 passing.
