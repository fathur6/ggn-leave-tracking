# Implementation Checklist — GGN Leave Tracking (Amendment V2)

Legend: ✅ implemented & locally tested · ⏸️ pending account/admin approval · ⚠️ documented limitation

## Vertical implementation sequence

- [x] Read-only audit: target repo, reference GGN repo, local project, clasp auth, target Apps Script project, deployments, scopes, blockers (docs/AUDIT_AND_GAPS.md)
- [x] Database schema & non-destructive migrations (15 sheets, v1+v2, legacy migration, audit structure helper)
- [x] Staff directory, aliases, units, leave types, holidays CRUD + seed defaults
- [x] Deterministic E-Cuti email parser + synthetic fixtures + 24 parser tests
- [x] Staff matching engine (staff number → official name → verified alias → email → suggestion)
- [x] Leave records manual CRUD, optimistic concurrency, audit reasons
- [x] Reconciliation engine (status dimensions, terminal guards, duplicate copies, events, partial-write recovery)
- [x] Cancellation tombstones, full/partial/multi-date cancellation, restoration with audit
- [x] Authentication & RBAC allowlist, domain restriction, server-side auth on all callables
- [x] Privacy filtering (sensitive masking, restricted notes, office display, role-filtered exports)
- [x] Digital whiteboard (all active staff, merged date ranges, pending styling, today highlight, sticky name column, print/PDF)
- [x] Office display mode (full-screen, large text, clock, freshness, auto-refresh, privacy-filtered, no admin controls)
- [x] Overview dashboard (KPIs unique staff, charts, coverage thresholds, freshness, daily lists)
- [x] Gmail sync service (read-only, lock, checkpoint, overlap, preview, backfill, triggers, status/freshness)
- [x] Secretariat review queue + resolution actions
- [x] Staff timeline (week/month/custom, dynamic today marker, weekends/holidays, overlap lanes)
- [x] Leave calendar (month/week/day, ICS export, disabled Google Calendar sync note)
- [x] Cancelled records tab + restore workflow
- [x] Reports (8 reports, CSV + print/PDF, privacy-filtered, entitlement disclaimer)
- [x] Audit trail view
- [x] Settings (general, sync, units, categories, users, holidays, migration wizard, integration preview)
- [x] Bilingual EN | MY central dictionary (631 keys each), language toggle preserves state
- [x] GGN integration summary contract + PPS portal card specification (reference repo untouched)
- [x] Automated test suite: 86 tests passing
- [x] Documentation: architecture, schema, parser, security, deployment/rollback, secretariat guide, user guide, test report, integration spec, audit/gaps
- [x] Secret scan script + placeholder-only config; `.claspignore` excludes tests/docs
- [x] Push to Apps Script project (`clasp push` completed) / production Script Properties configured privately / versioned production deployment created
- [ ] Owner account scope authorisation (interactive sign-in required) — **blocked at owner sign-in**
- [ ] Live spreadsheet structure audit — **blocked by owner scope authorisation**
- [ ] Gmail forwarding setup + test notification pipeline — **awaiting mailbox owner/secretariat action**
- [ ] Install trigger under owner account — **blocked by owner scope authorisation**
- [ ] Seed production staff/units/holidays/roles; whiteboard migration — **awaiting secretariat data/approval**
- [x] Production deployment version created (version 4, access ANYONE Google sign-in, executeAs USER_DEPLOYING); verification pending owner authorisation
- [ ] GGN Management Dashboard / PPS Staff Portal integration patch — **propose separately after approval**
- [ ] Linear project/issue creation — **no matching project found; awaiting authorisation for write-back**
