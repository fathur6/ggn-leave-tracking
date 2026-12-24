# Secretariat Operating Guide — GGN Leave Tracking

For the PPS Leave Admin (`ADMIN` role). Normal users (`USER`) have read-only access. The system is designed for **minimal routine intervention**: valid E-Cuti notifications automatically appear as active records. You only act when something needs human judgement.

## 1. Daily routine (usually 2–5 minutes)

1. Open **GGN Leave Tracking** using your authorised UniSZA Google account.
2. On **Overview**, check:
   - Today's staff movements and confirmed recorded absences
   - Tomorrow's planned absences
   - Unit coverage warnings (below configured minimum)
   - Pending approval records (not approved; E-Cuti is authoritative)
   - Unresolved exceptions badge / Review Queue
   - Last successful sync + freshness (stale warning if sync has a gap)
3. Open **Review Queue** if the badge shows exceptions.
4. Open **Digital Whiteboard** for the operational board; use **Office Display Mode** on the PPS monitor if needed (privacy-filtered, no medical details, auto-refreshes, Esc exits). Admin can use **Add Leave / Tambah Cuti** directly from the whiteboard filter bar; saving closes the popup with **Record Saved**.

No routine confirmation is needed for standard unambiguous notifications, including bilingual information-only notifications. They appear as active records with a pending/unconfirmed indicator.

## 2. Understanding status labels

| Field | What it means |
|---|---|
| Tracking `ACTIVE` | Record is in the operational register. **Not** the same as official approval. |
| Approval `PENDING` / `SUPPORTED` | Application/support evidence received; not approved. |
| Approval `UNKNOWN` | Information-only notification; no approval evidence. Appears on whiteboard with dashed/pending styling. |
| Approval `APPROVED` | Explicit `TELAH DILULUSKAN` / `WAS APPROVED` evidence in a notification or verified manual correction. |
| Verification `AUTO_VALIDATED` | Parser validated fields; does not mean approved. |
| Verification `MANUALLY_VERIFIED` | Secretariat confirmed/corrected record. |
| Verification `UNVERIFIED` | e.g. handwritten whiteboard migration awaiting verification. |
| Source `Gmail notification` | Automatically ingested. |
| Source `Manual entry` / `Physical whiteboard migration` / etc. | Entered by authorised user or imported. |

All authorised users see the same category labels (Medical Leave, Emergency Leave, Other Leave) as Admin. Office Display Mode still masks sensitive categories as **Unavailable / Tidak Tersedia**. Restricted notes and source references remain Admin-only in record details.

## 3. Cancel leave (primary workflow)

UniSZA E-Cuti does not send a cancellation notification, so cancellation is manual here.

1. On the **Digital Whiteboard**, click the date/range button for the staff member.
2. In the **Leave record details** drawer click **Cancel Leave / Batal Cuti**.
3. Choose scope:
   - **Entire leave record**, or
   - **Selected dates only** → tick the dates to cancel (partial/multiple dates supported).
4. Optionally enter an administrative reason. (A reason is optional for cancellation but recorded in audit/tombstones.)
5. Confirm. The affected dates immediately disappear from the whiteboard, timeline and calendar; availability indicators recalculate. The original notification reference is preserved and a tombstone is created.

> This only updates GGN Leave Tracking. It does not change UniSZA E-Cuti and does not delete the original Gmail message. Retrieving or replaying the original email, an older approval notification, or historical backfill will **not** recreate the cancelled leave.

If a staff member submits a **new genuine application after cancellation**, the system allows a distinguishable new application (received after cancellation) as a separate active record, or routes ambiguous overlaps to the review queue.

## 4. Restore an incorrectly cancelled record

1. Go to **Cancelled Records** (or open the record details → Restore).
2. Find the record (filter by status Active/Restored, search staff, date range).
3. Click **Restore**, enter a **reason**, tick the explicit confirmation, submit.
4. The record becomes active again; tombstones are marked `RESTORED` (kept for history); audit records who/when/why. Routine sync never restores automatically.

## 5. Add a manual movement (course, official duty, medical leave, other)

Use this when a movement does not come through the E-Cuti email feed (e.g. course attendance, official duty, medical leave, whiteboard migration).

1. **Leave Records → Add manual movement**.
2. Select staff, category (`TR` course, `OD` official duty, `ML` medical, `AL`, `CTR`, etc.), subtype/programme, start/end date, full/partial day and times if partial.
3. Set approval status based on the evidence you hold (e.g. approved course record); verification defaults to `MANUALLY_VERIFIED`; source `Manual entry`.
4. Add restricted administrative note if needed (visible to secretariat/admin only; never in office display or shared views).
5. Save. Manual entries are never removed by Gmail sync. Editing requires a reason for date/category/status/identity changes; edits are audited and set manual override protection so automated ingestion will not silently overwrite them.

## 6. Review Queue (genuine exceptions only)

Items appear here only when automatic handling is unsafe:
- Staff not found / multiple matches (e.g. name not in directory or ambiguous)
- Invalid date, unclear range, ambiguous two-digit year
- Unknown template / unverified rejection/cancellation/amendment wording
- Unexpected sender or manually forwarded message
- Bilingual Malay/English disagreement
- Conflicting terminal approval status, ambiguous/overlapping application match
- Manual vs automated conflict (record has manual override)
- Cancelled-date conflict

Open an item and choose an action:
- **Confirm staff identity** (optionally create a verified alias from the extracted name)
- **Confirm staff and create verified alias**
- **Correct parsed dates**
- **Classify category**
- **Confirm authoritative status from official evidence**
- **Merge verified duplicate** / **Link notification to existing record** (enter target leave record ID)
- **Reject invalid import**
- **Reprocess after parser update** (fetches original message read-only from Gmail)
- **Add administrative note**

A **reason is required** for changes affecting status, dates, staff identity or category. Resolution records `MANUALLY_VERIFIED`/manual override and audit. Administrative confirmation records secretariat verification only — it does **not** approve leave in E-Cuti.

## 7. Email Synchronisation page

Shows configured mailbox, sender allowlist, Gmail auth status, trigger installed/interval, last attempt/success, counters, unresolved exceptions, failed messages, freshness warnings, and sync history. It never shows a fabricated exact trigger minute.

Buttons (for Admin):
- **Preview synchronisation (dry run)** — read-only preview: message count estimate, parsed staff matching, statuses, duplicates, unsupported templates, review reasons. Writes nothing.
- **Synchronise now** — runs immediately if your execution identity matches the configured mailbox owner; otherwise records a request for the owner-run worker and shows “Requested”.
- **Request synchronisation** — queues a request for the next owner run.
- **Install trigger / Update trigger interval** — validates 5/10/15/30 minutes and replaces duplicates, leaving one `runScheduledSync` trigger.
- **Remove trigger** — removes scheduled triggers and marks auto sync disabled.
- **Pause/Resume automatic sync** — stops scheduled runs without affecting access to existing records.
- **Historical Backfill** — choose From/To dates, **Preview backfill (dry run)** first, then tick confirmation and **Run historical backfill**. Tombstones protect cancelled dates. Backfill does not rely solely on forwarding (existing historical notifications in secretariat label need controlled migration; see DEPLOYMENT.md).

## 8. Staff Directory & aliases

- Add/edit staff, unit, designation, display order, employment status, active flag, effective dates.
- Deactivate (never delete) staff with history; a reason is required.
- **Aliases**: E-Cuti official names can differ from whiteboard names. Add verified aliases under Staff → Aliases. Only verified aliases auto-match. Disabling an alias retains the row for audit.
- Never infer units from names/designations automatically.

## 9. Settings (Admin)

Tabs: General (working days default Sun–Thu, weekend Fri–Sat, default language, refresh/stale thresholds, whiteboard columns, verified generic mapping, unverified templates toggle), Synchronisation defaults, Units (minimum staff coverage threshold; 0 disables warning), Leave Categories, Users & Roles (roles: Admin / Normal User; at least one active Admin must remain), Holidays (verified dates only; no hardcoded holiday list), Migration & Import (structure audit, run migrations, whiteboard wizard), Integration preview.

### Whiteboard migration wizard
- Administrator-only.
- **Must confirm reference December year and following January year** (e.g. 2026 & 2027) before using handwritten dates like `4/1`.
- Supports `4/1`, `24/12`, `12-14/12`, `13-14/2`, `30/12-2/1`, comma-separated multiple ranges; invalid dates reported for correction.
- Preview first: shows proposed staff/records, new staff, possible duplicates with existing notifications, errors.
- Commit requires confirmation checkbox. Migrated records are `UNVERIFIED`, approval `UNKNOWN` (never invented), source `PHYSICAL_WHITEBOARD_MIGRATION`; duplicates skipped. Never upload whiteboard photographs or real records into GitHub.

## 10. Escalation / safety

- Do not disable the verification/allowlist settings to bypass restrictions.
- Do not mark a leave as approved in this system if you only have an application/information notification; use official E-Cuti evidence.
- If Gmail auth is revoked or trigger fails, the sync page shows actionable warnings; pause/resume does not affect record access. Ask the GGN owner/admin to re-authorise.
- For security incidents or access changes, contact the system Admin.
