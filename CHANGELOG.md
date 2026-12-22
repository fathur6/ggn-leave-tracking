# Changelog — GGN Leave Tracking

All notable changes are documented here. Format follows Keep a Changelog; versions align with the project specification.

## [2.0.2] — 2026-12-22

### Added / Changed
- Two-level access model (`ADMIN` / `USER`); active staff emails auto-provisioned as linked Normal User accounts; leave add/edit/cancel/restore and administration restricted to Admin.
- Whiteboard and Leave Calendar **Add Leave / Tambah Cuti** buttons for Admin open the leave entry popup; saving closes it and displays **Record Saved**.
- Calendar day cells with more than 3 records auto-rotate hidden leave chips so every staff member with leave that day is shown.
- Default interface language set to **MY** (configurable in Settings); explicit language preference persists separately.
- Staff Directory designation/email enrichment and manual historical e-Cuti archive import (operational data, not stored in repo).
- Automated suite expanded to 94 tests; production deployment updated through version 22.

## [2.0.0] — 2026-12-16 (Amendment V2 implementation)

### Added
- Complete Apps Script backend: auth/RBAC, database service with header-based mapping, non-destructive migrations, staff/alias/unit/leave-type/holiday CRUD, deterministic E-Cuti parser, staff matcher, Gmail read-only service, reconciliation engine, review queue, sync worker/triggers/preview/backfill, manual leave CRUD, cancellation/restoration, dashboard/whiteboard/timeline/calendar/ICS, reports, integration summary, audit trail, settings.
- Amendment V2 operational model: automatic creation of `ACTIVE` tracking records for valid notifications; independent `tracking_status` / `approval_status` / temporal status; information-only notifications do not imply approval and require no routine verification.
- Cancellation tombstones (`Cancellation_Registry`): full/partial/multi-date secretariat cancellation, audit history, audited restoration; tombstones block recreation on reprocessing, backfill and late approval notifications; distinguishable new applications after cancellation are tracked separately or reviewed.
- Digital whiteboard with sticky name column, compact merged date ranges, pending styling, today highlights, print/PDF, and authenticated privacy-filtered full-screen Office Display Mode.
- Staff timeline with dynamic Asia/Kuala_Lumpur today marker, weekends/holidays shading, overlap lanes and grouping.
- Calendar month/week/day views with privacy-filtered ICS export (stable UIDs) and disabled-by-default Google Calendar sync path.
- Review queue with confirm staff / create alias / correct dates / classify category / confirm status / merge / link / reject / reprocess / notes.
- Bilingual EN | MY dictionary with 639 keys per language and persistent user preference.
- GGN-aligned UI tokens, Manrope/JetBrains Mono typography, sidebar/topbar patterns reused from the reference `ggn-management-dashboard` conventions.
- Automated Node test suite: 89 tests across parser, dates, reconciliation, permissions/security and integration workflow, using in-memory GAS mocks and synthetic fixtures.
- Documentation pack: architecture, database schema, email parser, security, deployment/rollback, secretariat guide, user guide, test report, integration specification, audit findings and implementation checklist.

### Security
- Explicit `Users_Roles` allowlist plus institutional domain check; server-side authorisation on every client-callable function; no anonymous fallback; safe error envelopes without stack traces.
- OAuth scopes limited to Sheets, userinfo.email, script.scriptapp and gmail.readonly; no Gmail send/delete/modify scopes; no Calendar/Drive scopes.
- Sensitive categories masked as `Unavailable / Tidak Tersedia` for general roles and always in Office Display Mode; restricted notes/source metadata role-filtered.
- Formula injection neutralisation for Sheets writes and CSV exports; HTML email content stripped to text; React escaping of all untrusted content.
- Version-keyed caching of non-sensitive reference data only; no cross-user caching of staff/leave records.
- Secret scan script and placeholder-only configuration templates; no production IDs, staff names, emails or database exports in repository.

### Pending / not executed
- Live spreadsheet read-only audit, Script Properties configuration, Gmail forwarding, mailbox authorisation, trigger installation, production migration, production import and deployment remain pending approval/account authorisation. See `docs/AUDIT_AND_GAPS.md`.
