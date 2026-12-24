# User Guide — GGN Leave Tracking (Management & Staff)

## Signing in

Open the GGN Leave Tracking web app link provided by PPS. Sign in with your authorised UniSZA Google account. Accounts are authorised through active entries in `Users_Roles`; active PPS staff whose Staff Directory record contains an `@unisza.edu.my` email are provisioned automatically as Normal User accounts (deactivating the staff record disables access). External Google accounts and unregistered UniSZA accounts are denied.

The default interface language is **Bahasa Malaysia (MY)** unless changed in Settings; use the **EN | MY** toggle in the header to switch language. Your explicit choice is remembered in the browser and filters are preserved without reloading. Official staff names are not translated.

## Navigation (role-dependent)

Your sidebar only shows pages your role can access:

- **Overview / Ringkasan** — management dashboard with today's availability, movements, pending applications (authorised management), coverage warnings, charts, sync freshness.
- **Digital Whiteboard / Papan Putih Digital** — operational staff movement board (all active staff, even with no leave). Shows annual/other leave, medical/unavailable, CTR, course attendance, official duty, other movement and current status. Dashed outline = notified but not explicitly approved; leave category labels (including medical/emergency) are shown to all authorised users; Office Display Mode still masks them as **Unavailable / Tidak Tersedia**. Click a date to open the record details. **Admin** sees the **Add Leave / Tambah Cuti** button beside the whiteboard filters; it opens a popup to enter staff, leave category, subtype, dates, duration, approval/verification/source, reference and restricted note. Saving closes the popup and shows **Record Saved**. On desktop/tablet the board scrolls horizontally with staff names frozen; **Print / PDF** uses landscape format.
- **Office Display Mode / Mod Paparan Pejabat** — full-screen board for a PPS monitor: hides navigation/admin controls, larger text, current date/time, data freshness, auto-refresh at configured interval, privacy-filtered only. Press Esc or **Exit display mode** to leave.
- **Staff Timeline / Garis Masa Staf** — Gantt-style horizontal timeline: staff rows, dates horizontally; week/month/custom; previous/next/today; search/filter; weekends shaded, public holidays shaded, overlapping records stacked with indicators, red vertical line for today (Asia/Kuala_Lumpur; disappears when today is out of range).
- **Leave Calendar / Kalender Cuti** — month/week/day views with multi-day events, filters, holiday/weekend shading, day inspection panel, **Export ICS** of privacy-appropriate events (stable event IDs; no medical details for general roles). Admin also sees **Add Leave / Tambah Cuti** beside Export ICS and Print/PDF; it opens the leave entry popup, closes on save and shows **Record Saved**. Google Calendar sync remains disabled until explicitly authorised.
- **Leave Records / Rekod Cuti** — all authorised users can view leave records read-only with category labels visible; restricted notes and source references remain Admin-only; only **Admin** can add, edit, cancel or restore leave.
- **Cancelled Records / Rekod Dibatalkan** (Admin) — cancellation history, reasons, original notification references, restore action.
- **Staff Directory / Direktori Staf** — directory with units/designations; **Admin** can also manage staff and edit aliases.
- **Email Synchronisation / Penyegerakan Emel** (Admin) — Gmail sync health, preview, trigger controls, history, backfill.
- **Review Queue / Semakan Rekod** (Admin) — exceptions requiring action.
- **Reports / Laporan** (all authorised users; restricted notes/source references excluded for non-admin roles) — eight reports with CSV export and print-friendly landscape PDF.
- **Audit Trail / Jejak Audit** (Admin) — traceable changes.
- **Settings / Tetapan** (Admin) — configuration, units, categories, holidays, users, migration, integration preview.

Two access levels: **Admin** (full view plus add/edit/cancel/restore leave and system configuration) and **Normal User** (view-only dashboard, whiteboard, timeline, calendar, leave records, staff directory and reports).

Direct page links and refresh work: filters are kept in the URL hash (e.g. `#/whiteboard?month=2026-12&unitId=...`). Closing a record details drawer returns to the same filtered list.

## Understanding “No recorded absence”

The dashboard uses **No recorded absence / Tiada ketidakhadiran direkodkan** deliberately. A missing leave record does **not** prove physical attendance. Pending/information-only notifications appear as active operational records but are **not** counted as approved leave or verified physical absence; coverage cards distinguish recorded (confirmed) availability from projected availability (including notified unconfirmed records).

Recorded availability formula: `(Active staff − Unique staff with confirmed recorded absence) / Active staff × 100`.

## Reports

Reports are operational and role-filtered. **Recorded leave totals are not official leave entitlement or balance.** They include: monthly staff movement, upcoming leave and movement, staff availability, unit coverage, pending applications, unverified records, Gmail sync performance, annual recorded leave summary. Use **Export CSV** (safe cell handling) or **Print / PDF** (landscape). Category labels are shown to all authorised users; restricted notes/source references are excluded for non-admin roles.

## Recording details and privacy

- Normal users can view all leave records read-only with category labels visible; they cannot edit, cancel, restore or add leave. Restricted notes and source references remain Admin-only.
- All authorised users see category labels including medical/sensitive categories; Office Display Mode still masks them as **Unavailable / Tidak Tersedia**, and restricted notes/source references remain Admin-only.
- Do not rely on this dashboard as an approval system: UniSZA E-Cuti remains authoritative.
