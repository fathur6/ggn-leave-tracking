# Test Report — GGN Leave Tracking

**Executed locally:** 2026-12-16 (Asia/Kuala_Lumpur) · Node.js v22.23.1 · no external runtime dependencies.

## Summary

| Suite | File | Tests | Result |
|---|---|---|---|
| Date/time & working-day tests | `tests/dates/dates.test.js` | 12 | ✅ 12 passed |
| Parser tests | `tests/parser/parser.test.js` | 24 | ✅ 24 passed |
| Reconciliation, cancellation & sync tests | `tests/reconciliation/reconciliation.test.js` | 25 | ✅ 25 passed |
| Security/permissions/privacy tests | `tests/permissions/permissions.test.js` | 20 | ✅ 20 passed |
| Integration workflow & migration tests | `tests/integration/workflow.test.js` | 13 | ✅ 13 passed |
| **Total** | `npm test` (`node --test tests/*/*.test.js`) | **94** | **✅ 94 passed, 0 failed** |

Additional static checks executed:
- `node --check` equivalent syntax validation on every `src/*.gs` file — passed.
- Babel standalone (React preset) transform of `src/Components.html` and `src/App.html` script blocks — passed.
- `Translations.html` parsed and dictionary key parity verified: 636 EN keys, 636 MY keys, 0 missing in either direction.
- `npm run scan:secrets` — passed (see below).

> Live Apps Script execution, Gmail API calls, trigger execution and browser/UI interaction tests were **not** run against Google production services because the Apps Script project has not been authorised/deployed and Script Properties are not configured. These remain pending approval checkpoints in DEPLOYMENT.md. No claim of production deployment or live Gmail testing is made.

## Test coverage mapping to requirements

### Parser tests (24)
Pattern A standard application; Pattern B supported (not approved); Pattern C information-only; Amendment V2 bilingual verified information-only (single canonical event, exact leave date 06-12-2026 ≠ received date); Pattern D approved Malay & English; Pattern E emergency pending (ignores “tidak perlu sebarang tindakan” / “untuk penyokong … makluman sahaja”); Pattern F CTR application with two-digit year; Pattern G CTR approval; HTML body parsing; extra whitespace/slash dates; two-digit year resolution; ambiguous two-digit year flagged; invalid date rejected; unknown template review; quoted earlier approval not approval; negated approval phrase; conditional approval phrase; bilingual mismatch; explicit approval with info-only footer; generic mapping to AL; CTR multi-day range; extension templates disabled until enabled; deterministic fingerprints.

### Date tests (12)
Dec→Jan transitions; leap-year valid/invalid dates (29 Feb, 31 Feb, 31 Apr); formats DD-MM-YYYY / DD-MM-YY / DD/MM/YYYY / DD/MM/YY (rejects ISO in body); single-day/continuous multi-day; non-consecutive formatting; Fri/Sat weekend with Sun–Thu working week; configured holiday exclusion; local midnight UTC+8 vs UTC; Gmail epoch → KL local date; month bounds; derived temporal status; two-digit year policy.

### Reconciliation, cancellation & sync tests (24)
Information-only creates ACTIVE record automatically (no routine review; correct leave date ≠ received date); repeated message processing no duplicates; same Gmail thread distinct messages processed independently; application→approval updates same leave preserving history; approval before application not downgraded; pending after approval ignored; info-only after pending preserves status; info-only→approval updates; forwarded & direct copies deduplicated (one visible record, both events retained); identical-subject second application far apart → review; overlapping range → review; conflicting terminal statuses → review unchanged; manual override not overwritten (`MANUAL_AUTOMATIC_CONFLICT`); cancellation tombstone blocks original reprocessing/copy/late approval; new application after cancellation tracked separately; partial cancellation preserves unaffected dates and blocks restoration of cancelled date while later approval updates status; restore requires confirmation/reason, audited, tombstone RESTORED; full Gmail pipeline sync create/update/skip duplicates; unexpected sender & manual forward → review not auto-import; unknown staff & invalid date → review; single trigger install/replacement/interval validation/permission; sync status freshness & no fabricated exact trigger minute; partial-write recovery completes missing event without duplicate; script lock prevents concurrent sync.

### Security/permissions/privacy tests (20)
Two-level roles `ADMIN`/`USER`; normal user can view permitted views/reports read-only but receives `FORBIDDEN` for leave create/update/cancel/restore and all admin operations; admin can manage leaves/users/settings/migrations; legacy role labels map to two-level model (legacy `SUPER_ADMIN` becomes read-only `USER`, `LEAVE_SECRETARIAT` becomes `ADMIN`); active staff email auto-provisions a linked Normal User account and deactivation disables it without changing Admin roles; migration 5 provisions missing normal-user rows for active staff; unauthenticated access denied; unauthorised institutional user/external/disabled/missing identity denied; bootstrap nav filtered by role; medical/sensitive masking across whiteboard/calendar/timeline for normal users; office display masking even for admin; normal user can view other staff records read-only with edit/cancel disabled; spreadsheet formula injection neutralised; malicious HTML email sanitised; cross-user cache safety; report/ICS role privacy (normal user report/ICS masked, admin full category but no restricted note in report); integration summary auth/privacy; review resolution requires reason, records manual verification, creates verified alias.

### Integration workflow & migration tests (13)
Default interface language starts as MY and remains admin-configurable; whiteboard and leave-calendar Admin-only Add Leave/Tambah Cuti buttons open the leave form modal and report **Record Saved** on save; legacy application_status migration includes role model v4 and staff user provisioning v5;
Whiteboard shows all active staff including no-record staff; dashboard unique-staff KPI counting & coverage formula; unit coverage threshold distinguishes confirmed vs projected shortage; manual CRUD validation/partial day/concurrency/reason/audit; ICS stable UIDs/privacy; all 8 reports generate with recorded-data disclaimer; office display privacy; preview sync dry run writes nothing; legacy `application_status` migration non-destructive/idempotent (including migration v4 role model and v5 staff user provisioning); whiteboard migration wizard requires December/January reference years, parses handwritten dates/ranges, never invents approval status, rejects invalid dates, skips duplicates, compares existing notifications.

## Test environment approach

`tests/helpers/mock-gas.js` loads every `src/*.gs` file into a VM context with in-memory mocks of `SpreadsheetApp` (sheets/ranges/headers/append/update), `PropertiesService`, `CacheService`, `LockService` (configurable contention), `Session` (active/effective identities), `ScriptApp` (triggers), `Utilities`, `ContentService`, `HtmlService` and Advanced Gmail `Users`/`Messages` (list with date-bound filtering/pagination, get, profile, auth failure). `tests/fixtures/emails.js` contains only synthetic/anonymised notifications with placeholder sender addresses.

## Unverified / pending manual checks (require authorised account + browser)

- Live Apps Script web app rendering in Chrome (Work profile), responsive layouts, screen reader/focus checks, browser print dialog.
- Live `Session.getActiveUser().getEmail()` under actual `executeAs: USER_DEPLOYING` deployment.
- Live Gmail forwarding/authorisation/preview with a real test notification.
- Actual trigger execution under the owner account (Google-hosted triggers).
- Live spreadsheet non-destructive audit on production spreadsheet before initialisation.
