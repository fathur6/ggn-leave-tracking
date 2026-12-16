# Deployment, Gmail Forwarding & Rollback — GGN Leave Tracking

> **Status:** Local implementation only. Nothing in this guide has been applied to the production Apps Script project, the production spreadsheet, Gmail, or GitHub deployment settings yet. Production changes require explicit approval at each checkpoint.

## 0. Confirmed account architecture (from Amendment V2)

| Role | Account (actual values stored privately) |
|---|---|
| Official E-Cuti notification sender | configured in `GMAIL_SENDER_ALLOWLIST` (sample sender address is a placeholder in this repo) |
| PPS leave secretariat mailbox | `<secretariat@example.unisza.edu.my>` (holds secretariat label, e.g. `PPS/e-Cuti Staf`) |
| GGN module & database owner / ingestion mailbox | `<ggn-owner@example.unisza.edu.my>` |
| Destination label | `GGN/Leave` (performed in Gmail settings, not by this script) |

Preferred integration: **selective Gmail automatic forwarding** from the secretariat mailbox to the GGN owner mailbox for authorised E-Cuti notifications only. Do not forward all secretariat email.

> The application does **not** configure forwarding, mailbox filters, labels or send/forward any email. It uses read-only Gmail API calls only. Forwarding is configured manually in Gmail settings by authorised mailbox owners.

## 1. Phase A — Read-only audit (completed / partial)

Completed:
- Inspected target GitHub repository (`ggn-leave-tracking`): newly created, empty (no branches/files).
- Inspected reference repository `ggn-management-dashboard` read-only; documented architecture/tokens/components; did not modify it.
- Verified local tools: `git`, `gh` (authenticated as repository owner), `clasp` 3.3.0 logged in as the GGN owner mailbox, Node v22.
- Pulled and inspected target Apps Script project: only `Code.js` (`function myFunction() {}`) and minimal `appsscript.json` (timezone Asia/Singapore). Preserved and restored original stub after temporary read-only audit deployment attempt.
- Inspected existing Apps Script deployments: one existing web-app `@HEAD` deployment (`AKfycb…` URL) created with `ANYONE_ANONYMOUS` access while project was empty. No production code was present.
- Identified required OAuth scopes (see SECURITY.md).

Blocked in read-only audit:
- **Live spreadsheet structure inspection** (`<SPREADSHEET_ID>`): direct Sheets API unavailable in the available OAuth/gcloud context and the Apps Script project has not yet been authorised by the owner to run `SpreadsheetApp` via execution API. The migration/initialisation code is non-destructive and `auditSpreadsheetStructure()` is provided to inspect existing sheet names/headers/data presence on first authorised run. **Do not run production initialisation before reviewing that audit output.**
- `google-workspace-mcp` token expired/unusable; not required for implementation.

## 2. Phase B — Local implementation (completed)

Source code in `src/`, tests in `tests/`, documentation in `docs/`. All 86 automated tests pass locally (`npm test`). Babel standalone compilation of `Components.html` and `App.html` was validated; EN/MY dictionaries each contain 631 matched keys.

## 3. Phase C — Controlled test environment (recommended before production)

1. Use a **separate test spreadsheet** (not the production database) via a test Script Property `SPREADSHEET_ID`.
2. Copy `.clasp.example.json` to `.clasp.json`, set the intended test/project scriptId; never commit `.clasp.json`.
3. `clasp push` to the test project/head under the owner account.
4. Open the Apps Script editor once as the owner account and run `initializeDatabase` or trigger authorisation prompt to grant `spreadsheets`, `userinfo.email`, `script.scriptapp`, `gmail.readonly` (minimum required). If delegated/admin consent is required for Gmail read-only, request minimum scope approval from Workspace admin.
5. Set test Script Properties: `SPREADSHEET_ID`, `ADMIN_EMAILS`, `GMAIL_SENDER_ALLOWLIST`, `GMAIL_MAILBOX`, optional `GMAIL_LABEL`, `ALLOWED_DOMAIN`.
6. Deploy a test web app version (execute as owner, access restricted appropriately), verify:
   - configured admin can initialise database (`getBootstrapData` setup screen);
   - unauthorised external/unregistered account is denied;
   - each role sees only permitted nav/data;
   - sensitive leave masking in staff/management/office display;
   - digital whiteboard/timeline/calendar/review/reports/settings render and operate;
   - language switch keeps filters.
7. Test parser/reconciliation with synthetic emails only in the test database.
8. Test Gmail read-only preview (`previewSync` dry run) with no writes before enabling any trigger.

## 4. Phase D — Production configuration (requires explicit approval)

Approval checklist:
- [ ] Aman/secretariat approval to use production database and mailbox identities.
- [ ] Spreadsheet owner confirms database is private/restricted and backup/snapshot taken.
- [ ] Apps Script project owner authorises scopes and enables Advanced Gmail Service (Gmail API) for the project/OAuth client.
- [ ] Script Properties configured (placeholders → production values only in Apps Script Project Settings):
  - `SPREADSHEET_ID`
  - `GMAIL_MAILBOX` (GGN owner mailbox that executes ingestion)
  - `GMAIL_SENDER_ALLOWLIST` (official E-Cuti sender address)
  - `GMAIL_LABEL` (destination label used for forwarded notifications if applicable)
  - `GMAIL_FORWARDED_TO` (GGN owner mailbox, verification hint)
  - `ADMIN_EMAILS` (initial super admin(s))
  - `ALLOWED_DOMAIN=unisza.edu.my`
  - optional `GMAIL_QUERY` / `GMAIL_SUBJECT_FILTER`
- [ ] Run `auditSpreadsheetStructure()` first and review existing sheets/headers/data; confirm no destructive conflict.
- [ ] Run `initializeDatabase()` / `runMigrations()`; verify `Schema_Migrations` version 1 and 2 SUCCESS; inspect seeded units/leave types/settings; preserve any existing data.
- [ ] Seed verified staff directory (through Staff Directory UI or whiteboard migration wizard preview → commit); configure actual PPS units and minimum coverage thresholds.
- [ ] Configure `Users_Roles` for initial secretariat/admin/management/staff/display users (only explicitly authorised accounts).
- [ ] Configure verified holidays (no unverified hardcoded list).
- [ ] Configure `GMAIL` forwarding in Gmail settings separately:
  1. In secretariat mailbox create filter, e.g. `from:<ECUTI_SENDER> {subject:"PERMOHONAN CUTI" subject:"PERMOHONAN CTR"}`.
  2. Select “Forward it to” the GGN owner mailbox; keep original in secretariat mailbox (“Skip the Inbox” optional only if secretariat still retains/archives appropriately — recommended default retain original inbox/label).
  3. In GGN owner mailbox create destination label `GGN/Leave` and optionally a filter to label forwarded messages from the secretariat/forwarding address or matching sender/subject; confirm exact filter against a real automatically forwarded E-Cuti message — do not assume all original headers are preserved during forwarding.
  4. Verify forwarding confirmation link if Google requires mailbox owner confirmation.
- [ ] Send one test E-Cuti-style notification through the complete forwarding pipeline; run `previewSync({sampleSize:5})` from Email Synchronisation UI; verify sender allowlist, mailbox identity match, parsed staff/date/status, duplicate detection, unsupported template reporting.
- [ ] Only after preview satisfied: install single scheduled trigger via Email Synchronisation UI (`installSyncTrigger`, interval 5/10/15/30 minutes; default 5). Confirm `ScriptApp.getProjectTriggers()` contains exactly one `runScheduledSync` trigger.
- [ ] Run first controlled sync; verify `Sync_Logs`, `Processed_Emails`, records/events/review queue; verify dashboard/whiteboard/calendar display.
- [ ] Historical backfill: use Email Synchronisation → Historical Backfill preview first (dry run), verify duplicates/tombstones, then confirm run. Conservative alternatives if direct ingestion under secretariat account is preferred: one-time Apps Script execution authorised under secretariat account reading its `PPS/e-Cuti Staf` label, or controlled private export/import — choose least access/duplication risk after permission audit; never put production email exports in the repository. Tombstones protect cancelled dates from backfill.

### Separation of identities note
Installable Gmail trigger runs as the account that created it (`<ggn-owner>`). The web app also executes as the deploying owner. Viewers do not need Gmail permissions. If the GGN presentation app must be deployed under a different account from the mailbox ingestion owner, separate the ingestion worker into the mailbox owner account and expose only the authenticated presentation app to users (or have the owner-run worker write to the shared database). Do not attempt to impersonate the secretariat or request domain-wide delegation without approval.

## 5. Phase E — Deployment and integration (requires approval)

1. After Phase C/D checks, ensure `appsscript.json` reflects intended web app access. Current manifest uses `access: ANYONE` (Google sign-in, gated in code). Evaluate existing `@HEAD` deployment access (`ANYONE_ANONYMOUS` from pre-existing stub); restrict to organisational/authorised users where possible.
2. Create a versioned web app deployment: `clasp push && clasp version "<description>" && clasp deploy --deploymentId <existingOrNew> --version <n> --description "..."` (check current clasp 3.3.0 help for exact flags). Preserve existing deployment URL where appropriate. Update the pre-existing `@HEAD` deployment or create a new versioned deployment per PPS policy; document deployment id/URL in private notes (not committed public repo).
3. Verify production URL under the UniSZA Work browser profile; verify unauthorised account is denied; verify each role; verify Office Display Mode privacy.
4. Integration: no modification of reference `ggn-management-dashboard` repo in this task; propose integration patch separately. Use authenticated `getIntegrationSummary()` contract or authenticated link-based card (see INTEGRATION.md). Do not create anonymous endpoint.
5. PPS Staff Portal card (EN `Staff Leave & Movement`, MY `Cuti & Pergerakan Staf`, calendar icon, description) with new-tab link; embedding only if compatible with Apps Script iframe security (do not disable iframe protections globally).

## 6. Rollback and recovery

### Application code rollback
- Apps Script keeps versioned deployments. Roll back by redeploying the previous working version via Apps Script editor/deployment UI or `clasp deploy --deploymentId <id> --version <previousVersion>`. Save current version before any update.
- Git history is the source of truth; revert offending commit and redeploy previous version.

### Database rollback
- Before migration/deployment take a manual copy/snapshot of the spreadsheet (File → Make a copy or export). Migrations are additive; to roll back schema/data changes restore the snapshot copy or, if only newly added sheets/rows are involved, disable/restore specific rows under supervision. Never delete production rows/data without authorised backup and approval.
- Cancellations are soft (tombstones) and can be restored via Cancelled Records with confirmation/reason (audited). Do not permanently delete source rows or Gmail messages.

### Trigger / Gmail failure recovery
- If Gmail authorisation revoked: `getSyncStatus` shows `GMAIL_AUTH_REQUIRED` warning; owner re-authorises in Apps Script editor; trigger remains. Pause/resume via Email Synchronisation UI (`setSyncPaused`) without affecting record access.
- If trigger removed: install again (single-trigger replacement logic). If sync job interrupted, `sync_watermark_ms` is advanced only after complete successful pass; next run re-scans overlapping window and skips processed messages via `Processed_Emails`. Failed messages retried up to 3 attempts.
- Stale data warning appears when last successful sync exceeds `stale_after_minutes` (default 30) or auto sync disabled/trigger missing.

## 7. Verification commands (private/admin)

- Dry-run preview: Email Synchronisation UI → Preview, or `previewSync({sampleSize:10})`.
- Status: Email Synchronisation UI (`getSyncStatus`) shows configured mailbox, sender allowlist, Gmail auth status, trigger installed/interval, last attempt/success, counters, unresolved exceptions, failed messages, freshness, warnings. It does not fabricate an exact trigger execution minute.
- Structure audit: Settings → Migration & Import → Audit spreadsheet structure (`auditSpreadsheetStructure`).
- Tests: `npm test` (86 tests) and `npm run scan:secrets`.
