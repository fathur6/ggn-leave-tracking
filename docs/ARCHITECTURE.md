# Architecture — GGN Leave Tracking

## 1. Context and design goals

GGN Leave Tracking is a module of the PPS GGN ecosystem. It digitises the PPS physical staff-movement whiteboard and automates ingestion of UniSZA E-Cuti notification e-mails received under the confirmed forwarding architecture (secretariat mailbox → GGN owner mailbox).

**Authoritative system:** UniSZA E-Cuti remains the sole leave application/approval system. This module never applies, approves, rejects or modifies leave in E-Cuti.

Core operational workflow (Amendment V2):

```
Gmail E-Cuti notification → Automatic extraction → Active leave record → Dashboard display
                                        ↓
                              Manual cancellation when necessary (tombstone)
```

## 2. Reference GGN repository audit

Reference repository inspected (read-only): `ggn-management-dashboard` (default branch `main`, inspected 2026-12-16). The reference repository was **not modified**.

Findings reused where practical:

| Area | Reference convention | GGN Leave Tracking adaptation |
|---|---|---|
| Runtime | Google Apps Script V8, `executeAs: USER_DEPLOYING`, domain-gated web app | Same deployment model; explicit `Users_Roles` allowlist + domain gate, no anonymous fallback |
| Backend | Single `Code.gs` with private `_` helpers, public client-callable functions, `AuditLog` | Modular `*.gs` services; every callable wrapped in consistent `{success,data,errorCode,message,requestId}` envelope |
| Identity | `Session.getActiveUser().getEmail()` against `People` sheet; no password/OAuth secret in repo | `Session.getActiveUser().getEmail()` against `Users_Roles`; two roles (`ADMIN`, `USER`); display mode restricted |
| Frontend | Single HTML shell, React 18 UMD, ReactDOM, Babel standalone, Tailwind CDN, Lucide-style icons | Same compatible stack split into `Index/Styles/Translations/Components/App.html`; inline SVG icon set |
| Visual tokens | Manrope + JetBrains Mono, `ink #15223a`, `canvas #f5f7fb`, `cobalt #2856d7`, `mint #16a679`, `amber #d98d13`, `rose #d93e5b` | Same tokens plus movement colour tokens (`violet`, `orange`, `slate`) for leave categories |
| Layout | White sidebar `w-60`, brand block, nav items, user footer; sticky topbar, rounded-2xl cards, accessible focus rings | Same shell; role-filtered nav items; language toggle; freshness badges |
| Print | `@media print` hides `aside`/`.no-print` | Landscape A4 print rules for whiteboard/reports |
| GitOps | `.clasp.json` local (scriptId), `.claspignore`, `.gitignore`, README deployment commands | `.clasp.example.json` committed with placeholder; `.clasp.json` ignored; `.claspignore` + secret scan |
| Database | Google Sheets with Script Property `SPREADSHEET_ID`; legacy fallback id in code | Script Properties only (`SPREADSHEET_ID` required); no production id in source |

Reference repository had existing notes about `executeAs: USER_DEPLOYING` and `access: ANYONE` with in-code domain gate. This module keeps the same access model but **tightens** it: only explicitly authorised active `Users_Roles` records can enter; every callable server function re-validates identity and permission.

## 3. Logical layers

### Presentation layer
Single-page React app rendered via HTML Service. Routes (hash + `?view=` direct route): Overview, Digital Whiteboard (incl. Office Display overlay), Staff Timeline, Leave Calendar, Leave Records, Cancelled Records, Staff Directory, Email Synchronisation, Review Queue, Reports, Audit Trail, Settings.

Direct route navigation and refresh work via hash routing (`#/whiteboard?month=2026-12&unitId=...`) with server-provided `initialView`; details are opened as `?record=<leaveId>` preserving all filter parameters; closing restores the filtered list.

### Application service layer
- `AuthService.gs` — identity, domain, active role, permissions, API envelope
- `StaffService.gs` / `StaffMatcher.gs` — directory, aliases, units, categories, holidays, deterministic identity resolution
- `LeaveService.gs` — manual CRUD, optimistic concurrency, partial/full cancellation, tombstones, restoration
- `EmailParser.gs` — deterministic parsing/normalisation/validation
- `GmailService.gs` — read-only Advanced Gmail Service wrapper
- `ReconciliationService.gs` — message/application deduplication, transition rules, tombstone guards
- `SyncService.gs` — scheduled/manual sync, dry-run preview, historical backfill, trigger management, status/freshness
- `ReviewService.gs` — exception queue and resolution actions
- `DashboardService.gs` — dashboard KPIs/charts, privacy-filtered whiteboard/timeline/calendar/ICS
- `ReportService.gs` — eight operational reports
- `IntegrationService.gs` — authenticated management summary contract
- `AuditService.gs` — append-only audit trail
- `MigrationService.gs` — non-destructive migrations, structure audit, whiteboard migration wizard
- `SettingsService.gs` — bootstrap, settings, user-role management

### Data layer
Google Sheets database, 15 sheets, accessed via header-based column mapping (`DatabaseService.gs`). See [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).

### Automation layer
Installable time-driven trigger on handler `runScheduledSync` under the mailbox/owner account. Default interval 5 minutes (5/10/15/30 supported). Only one trigger is kept; installing replaces duplicates. Trigger runtime is approximately the interval and not an exact minute; the UI reports only the actual last successful synchronisation timestamp.

### Integration layer
Authenticated `getIntegrationSummary()` callable returning the minimal management summary. No `doPost`, no anonymous JSON endpoint. See [INTEGRATION.md](INTEGRATION.md).

## 4. Request flow and security envelope

Every client-callable function (except the documented bootstrap/initialisation helpers) executes:

```
Client google.script.run → public function(payload) → apiResponse_(options, handler)
  → getActor_(): Session.getActiveUser().getEmail() → domain check → Users_Roles active role
  → permission check (role → permissions map) → handler(actor, requestId)
  → { success, data, errorCode, message, requestId }
```

- Private functions end with `_` and are not exposed to `google.script.run`.
- Raw stack traces, OAuth tokens, spreadsheet rows and unexpected service errors are never returned to the browser.
- `doGet` re-checks `resolvePageAccess_()` and renders `AccessDenied.html` for unauthenticated, wrong-domain, inactive or unregistered accounts.
- `runScheduledSync` has an execution guard: if invoked from a viewer session that differs from the effective execution account, it requires `MANAGE_SYNC`.

## 5. Status model

Three independent dimensions (never conflated):

| Dimension | Values | Meaning |
|---|---|---|
| `tracking_status` | `ACTIVE`, `CANCELLED`, `ARCHIVED`, `REVIEW_REQUIRED` | Operational register tracking. `ACTIVE` ≠ approved. |
| `approval_status` | `UNKNOWN`, `PENDING`, `SUPPORTED`, `APPROVED`, `REJECTED`, `CANCELLED` | Official E-Cuti status evidenced from notifications or verified manual correction. |
| Derived temporal | `UPCOMING`, `CURRENT`, `PAST` | Computed at read time from start/end vs local date; never stored over approval status. |

Additional fields: `notification_type`, `verification_status`, `source_type`, `cancelled_dates` (JSON array), `original_start_date/end_date`, cancellation/restoration audit fields.

`verification_status = AUTO_VALIDATED` means the parser validated the extracted fields — not that leave was approved.

## 6. Privacy model

| Role | Access summary |
|---|---|
| `ADMIN` | Add/edit/cancel/restore leave records; manage staff, aliases, review queue, sync controls, holidays, settings, users, units, categories, migration; full records, sensitive categories/notes/source refs, reports, audit trail |
| `USER` | Normal read-only user: dashboard, privacy-filtered whiteboard/timeline/calendar, leave records (read-only, all non-sensitive fields), staff directory (view), reports and integration summary; sensitive categories and restricted notes masked; no leave/staff/settings/sync mutations |

Legacy role labels (`SUPER_ADMIN`, `LEAVE_SECRETARIAT`, `MANAGEMENT`, `STAFF`, `DISPLAY_MODE`) are mapped by migration version 4: `LEAVE_SECRETARIAT → ADMIN`; all other legacy roles → `USER`.

Office Display Mode (`displayMode=true` on whiteboard fetch) always masks sensitive categories, hides restricted notes/source metadata and hides admin controls even when opened by an admin user. Public anonymous access is not permitted.

## 7. Failure and recovery design

- `LockService.getScriptLock()` prevents overlapping synchronisation and write races; contended sync returns `SYNC_IN_PROGRESS`.
- `Processed_Emails` records message-level processing only after associated database writes succeed; failures are recorded as `FAILED` with bounded retry (max 3 attempts).
- Reconciliation is idempotent at message and application level; interrupted record creation with missing event is detected by `latest_event_id` and repaired (`RECOVERED_PARTIAL_WRITE`).
- Watermark (`sync_watermark_ms`) advances only after a complete error-free listing/processing pass; overlapping incremental window (`sync_overlap_minutes`, default 1440 + 60s boundary cushion) re-scans and deduplicates safely.
- Historical backfill never lowers/advances incremental risk; explicit date range and confirmation required.
- Manual override flag routes automated changes to review (`MANUAL_AUTOMATIC_CONFLICT`) rather than silently overwriting.
- Cancellations never delete rows or Gmail messages; tombstones block recreation.

## 8. Performance approach

- Batch reads (`getDataRange().getValues()` / range reads) and single-row writes; no cell-by-cell loops.
- Bounded Gmail queries with sender/subject/spam/trash filters, configurable label, `maxResults`, pagination and execution time budget (4 minutes default, configurable max messages per run).
- Non-sensitive reference data (settings, units, leave types, working calendar) cached with a revision-keyed cache key; revision bumps invalidate. No staff/leave records cached across roles.
- Client polls lightweight `getDataRevision()` at configurable interval and only reloads when revision/sync timestamp changes; each view loads data on demand.
- Actual production latency cannot be measured before authorised deployment; no load time is claimed here.
