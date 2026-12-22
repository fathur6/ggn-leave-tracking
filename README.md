# GGN Leave Tracking — Staff Leave, Movement & Availability Management System

**Organisation:** Pusat Pengajian Siswazah (PPS), Universiti Sultan Zainal Abidin (UniSZA)
**Project code:** `GGN-LEAVE-TRACKING`
**Platform:** Google Apps Script (V8) · HTML Service · Google Sheets · Advanced Gmail Service (read-only) · Gmail automatic forwarding
**Module family:** PPS GGN ecosystem (aligned with `ggn-management-dashboard`)

A digital replacement for the PPS physical staff-movement whiteboard. Gmail E-Cuti notifications are ingested automatically, parsed deterministically, reconciled into an active leave/movement register, and presented through a bilingual (English / Bahasa Malaysia) management dashboard, digital whiteboard, timeline, calendar, review queue, reports and audit trail.

> **UniSZA E-Cuti remains the authoritative leave application and approval system.** This application is a monitoring and administrative coordination register only. A dashboard cancellation or verification does not change E-Cuti.

---

## ✨ What is implemented

- **Database (Google Sheets, 15 sheets):** `Staff`, `Staff_Aliases`, `Units`, `Leave_Records`, `Leave_Events`, `Leave_Types`, `Processed_Emails`, `Review_Queue`, `Users_Roles`, `Holidays`, `Settings`, `Sync_Logs`, `Audit_Log`, `Schema_Migrations`, `Cancellation_Registry`. Non-destructive, repeatable migrations; header-based mapping; stable UUID-based IDs.
- **Automatic Gmail ingestion (Amendment V2):** scheduled read-only Gmail worker (default every 5 minutes, configurable 5/10/15/30), lock-protected, checkpointed, idempotent message-level and application-level deduplication, overlapping incremental window, bounded execution budget and continuation on next run.
- **Deterministic email parser:** Malay, English and bilingual notifications; Patterns A–G; verified information-only template; HTML and whitespace normalisation; strict dates (DD-MM-YYYY, DD-MM-YY, DD/MM/YYYY, DD/MM/YY); two-digit year policy with ambiguity flagging; quoted/negated/conditional approval protection; quoted history stripping; extension points for rejection/cancellation/amendment templates (disabled until verified).
- **Reconciliation engine:** separate `tracking_status`, `approval_status` and derived temporal status; no downgrade of terminal approvals; conflicting terminal statuses go to review; manual override protection; **cancellation tombstones** prevent cancelled leave from being recreated by reprocessing or historical backfill; partial cancellation preserves unaffected dates; new applications after cancellation are tracked separately or reviewed; audited restoration.
- **Staff matching:** staff number → exact official name (normalised, title-safe) → verified alias/display name → verified email → approximate suggestion for manual review only. Never auto-creates staff.
- **Roles & privacy:** two-level access model — `ADMIN` (add/edit/cancel/restore leave plus configuration, staff, sync, users and audit) and `USER` (normal read-only user: dashboard, whiteboard, timeline, calendar, leave records, staff directory, reports; sensitive categories masked as `Unavailable / Tidak Tersedia`); active Staff Directory emails are auto-provisioned as linked `USER` accounts (staff deactivation disables the linked user; Admin accounts unchanged); explicit `Users_Roles` allowlist + domain restriction, no anonymous fallback; server-side authorisation on every callable function; office display mode always masks sensitive data.
- **UI (GGN design language):** Overview dashboard with KPI cards/charts/coverage warnings, Digital Whiteboard (sticky staff column, merged date ranges, pending styling, today highlight, print/PDF, full-screen privacy-filtered Office Display Mode, Admin-only **Add Leave / Tambah Cuti** modal), Staff Timeline (Gantt-style, dynamic red today marker in Asia/Kuala_Lumpur), Leave Calendar (month/week/day + ICS export), Leave Records CRUD, Cancelled Records + restoration, Staff Directory + aliases, Email Synchronisation console (dry-run preview, trigger controls, historical backfill), Review Queue, Reports (8 report types, CSV + print PDF), Audit Trail, Settings (units, categories, holidays, users, migration wizard, integration card preview).
- **Bilingual EN | MY** central dictionary (636 keys per language), default language **MY** (configurable in Settings), explicit user language preference persists, no page reload or filter loss on switch.
- **Integration contract:** authenticated `getIntegrationSummary()` for the GGN Management Dashboard card; no anonymous JSON endpoint. See [docs/INTEGRATION.md](docs/INTEGRATION.md).

---

## 📁 Repository structure

```
ggn-leave-tracking/
├─ src/                       Apps Script project root (pushed by clasp)
│  ├─ Code.gs                 doGet access gate, HTML includes, AccessDenied
│  ├─ Config.gs               constants, permissions, nav, schema, defaults
│  ├─ Utils.gs / DateUtils.gs helpers, KL dates, working days, strict dates
│  ├─ AuthService.gs          Google identity, roles, API envelope
│  ├─ DatabaseService.gs      header-based Sheets access, settings, cache
│  ├─ MigrationService.gs     non-destructive migrations, whiteboard wizard
│  ├─ StaffService.gs         staff, aliases, units, leave types, holidays
│  ├─ StaffMatcher.gs         deterministic identity resolution
│  ├─ EmailParser.gs          deterministic E-Cuti parser
│  ├─ GmailService.gs         read-only Advanced Gmail Service wrapper
│  ├─ ReconciliationService.gs event history, status rules, tombstones
│  ├─ ReviewService.gs        exception queue resolution
│  ├─ SyncService.gs          ingestion, preview, backfill, triggers
│  ├─ LeaveService.gs         manual CRUD, cancellation, restoration
│  ├─ DashboardService.gs     dashboard, whiteboard, timeline, calendar, ICS
│  ├─ ReportService.gs        8 operational reports
│  ├─ IntegrationService.gs   authenticated management summary
│  ├─ SettingsService.gs      bootstrap, settings, user roles
│  ├─ AuditService.gs         append-only audit trail
│  ├─ Index.html, Styles.html, Translations.html, Components.html, App.html
│  ├─ AccessDenied.html
│  └─ appsscript.json         V8, Asia/Kuala_Lumpur, explicit OAuth scopes
├─ tests/                     Node test runner + in-memory GAS mocks
│  ├─ parser/ reconciliation/ dates/ permissions/ integration/
│  ├─ fixtures/emails.js      synthetic/anonymised fixtures only
│  └─ helpers/                mock-gas.js, scenario.js
├─ docs/                      Architecture, schema, parser, security, deployment, guides
├─ scripts/secret-scan.js     pre-publication secret scan
├─ .clasp.example.json        placeholder clasp project template
├─ .claspignore / .gitignore
├─ package.json               npm test (no runtime dependencies)
├─ CHANGELOG.md
└─ README.md
```

---

## 🔐 Runtime configuration (Script Properties — never committed)

Production identifiers and mailbox addresses are **not** stored in this repository. Configure in **Apps Script → Project Settings → Script properties**:

| Property | Purpose | Example placeholder |
|---|---|---|
| `SPREADSHEET_ID` | Application database spreadsheet ID | `<YOUR_SPREADSHEET_ID>` |
| `GMAIL_MAILBOX` | Authorised GGN owner mailbox that runs ingestion | `<ggn-owner@example.unisza.edu.my>` |
| `GMAIL_SENDER_ALLOWLIST` | Comma-separated official E-Cuti sender address(es) | `<ecuti-notify@example.unisza.edu.my>` |
| `GMAIL_LABEL` | Optional destination label filter (e.g. destination label used by forwarding) | `GGN/Leave` |
| `GMAIL_FORWARDED_TO` | Optional expected forwarding destination (verification hint) | `<ggn-owner@example.unisza.edu.my>` |
| `ADMIN_EMAILS` | Initial super administrator email(s) for first migration | `<admin@example.unisza.edu.my>` |
| `ALLOWED_DOMAIN` | Institutional Workspace domain | `unisza.edu.my` |
| `GMAIL_QUERY` | Optional full Gmail query override | `<query>` |
| `GMAIL_SUBJECT_FILTER` | Optional subject filter parts separated by `\|` | `PERMOHONAN CUTI\|PERMOHONAN CTR` |

Gmail automatic forwarding, mailbox authorisation, trigger installation, production deployment and production data import are **not** configured by this repository automatically. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## 🧪 Local tests

Requires Node.js ≥ 20. No npm dependencies.

```bash
npm test          # 89 automated tests (parser, dates, reconciliation, security, workflow)
npm run scan:secrets
```

Tests run the real Apps Script source inside an in-memory mock of SpreadsheetApp, PropertiesService, CacheService, LockService, Session, ScriptApp and the Advanced Gmail Service. All fixtures are synthetic; no production staff, emails or spreadsheet data are present.

See [docs/TEST_REPORT.md](docs/TEST_REPORT.md) for the latest executed results.

---

## 🚀 Development & GitOps workflow

This repository follows the reference GGN GitOps convention: GitHub is the single source of truth; direct cloud editor edits are discouraged.

```bash
# One-time local setup (never commit .clasp.json)
cp .clasp.example.json .clasp.json
# Edit .clasp.json -> set "scriptId" to the target Apps Script project id
clasp login                       # use the authorised mailbox/owner account
clasp pull                        # inspect and reconcile existing remote files before pushing
clasp push
clasp deploy                      # ONLY after authorised approval and security checks
```

**Do not push or deploy until the approval checkpoints in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) are satisfied.**

---

## ✅ Current status

- ✅ Local implementation complete (backend services, frontend, tests, documentation).
- ✅ 89/89 automated tests passing (executed locally on 2026-12-16).
- ⏸️ Live spreadsheet structure audit blocked until the Apps Script project is authorised under the owning account (see [docs/AUDIT_AND_GAPS.md](docs/AUDIT_AND_GAPS.md)). A read-only `auditSpreadsheetStructure()` callable is provided for first inspection.
- ⏸️ Not pushed to the Apps Script project; not deployed; no Script Properties configured; no Gmail forwarding or trigger installed; no production data imported. These require explicit approval and account authorisation.

See [docs/AUDIT_AND_GAPS.md](docs/AUDIT_AND_GAPS.md) for the read-only audit, blockers, decisions and pre-deployment checklist.
