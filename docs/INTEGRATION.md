# Integration — GGN Management Dashboard & PPS Staff Portal

## 1. GGN Management Dashboard summary card contract

Implemented callable: `getIntegrationSummary()` in `src/IntegrationService.gs`.

- **Authentication:** requires active authorised user with `VIEW_MANAGEMENT_REPORTS` (roles `MANAGEMENT`, `LEAVE_SECRETARIAT`, `SUPER_ADMIN`). Unauthenticated/wrong-domain/unregistered/STAFF/DISPLAY_MODE receive the standard error envelope (`success:false`, `errorCode`), no data.
- **Response envelope:** `{ success, data, errorCode, message, requestId }`; `data` fields:

| Field | Type | Meaning |
|---|---|---|
| `schemaVersion` | number | `1` |
| `generatedAt` | ISO timestamp | summary generation time |
| `date` | `YYYY-MM-DD` | operational date (Asia/Kuala_Lumpur) |
| `totalActiveStaff` | number | active staff count |
| `noRecordedAbsence` | number | active staff with no recorded absence today (not verified physical attendance) |
| `confirmedAbsentStaff` | number | unique staff with confirmed recorded absence today |
| `pendingApplicationStaff` | number \| null | unique staff with pending/supported active applications |
| `courseAttendanceStaff` | number | unique staff attending course/training today |
| `officialDutyStaff` | number | unique staff on official duty today |
| `recordedAvailabilityPct` | number | `(active − unique confirmed absent) / active × 100` |
| `projectedAvailabilityPct` | number | projected including notified unconfirmed records |
| `lastSuccessfulSync` | ISO timestamp \| `''` | last fully successful Gmail sync |
| `dataFreshness` | object | `{status, stale, minutesSinceSuccess, thresholdMinutes, lastSuccessfulSync}` |
| `moduleUrl` | string | deployed web app URL |
| `requesterRole` | string | actor role |

No medical/sensitive details, staff names, notes or source emails are included. No anonymous JSON endpoint (`doPost` is not implemented). The frontend Settings → Integration tab previews this summary and card.

### Cross-project access note

Apps Script web apps cannot directly invoke another project's server functions across projects without an authenticated mechanism (e.g. shared library, same-script deployment, or authenticated Apps Script API call with OAuth). Therefore the recommended integration options are, in order:

1. **Authenticated link-based card / iframe-compatible card** in the management dashboard that opens the deployed GGN Leave Tracking app in a new tab; the dashboard may display cached/aggregate fields fetched server-side by an authorised dashboard session or via a small shared Apps Script library that calls this contract under the same authenticated deployment model.
2. **Restricted aggregate summary** sheet written by the owner-run worker or a scheduled aggregation job (only aggregate counts — no staff names/medical data) if cross-project server-to-server access is not safely supported.
3. Do **not** create an anonymous JSON endpoint to simplify integration.

No changes were made to the reference `ggn-management-dashboard` repository; an integration patch should be proposed separately after approval.

### Suggested dashboard card (reference snippet — not applied to reference repo)

Use the GGN reference design tokens (white rounded-2xl card, cobalt accent, Manrope) to display:
- Total active staff
- Confirmed recorded absence today
- No recorded absence today
- Attending courses / official duty
- Upcoming confirmed absences (from whiteboard/upcoming data; not in summary contract — optional dashboard call to calendar/timeline if embedded)
- Pending applications (authorised management only)
- Last successful sync + freshness badge
- Button: **Open GGN Leave Tracking** (new tab)

## 2. PPS Staff Portal module card

- **English title:** Staff Leave & Movement
- **Malay title:** Cuti & Pergerakan Staf
- **Icon:** Calendar / Calendar Days
- **Description:** “View staff movement, upcoming leave, course attendance and operational availability.” / “Lihat pergerakan staf, cuti akan datang, kehadiran kursus dan ketersediaan operasi.”
- **Actions:** Open module in a separate tab (`target="_blank" rel="noopener noreferrer"`).
- **Embedding:** support authenticated embedding only if compatible with Google Apps Script iframe security and the portal's security model. `appsscript.json` uses `HtmlService.XFrameOptionsMode.DEFAULT`; do not globally disable iframe protections (`ALLOWALL`) without security assessment. If embedding is not compatible, keep the new-tab link.

## 3. Organisational chart / task board integration

When an authorised user selects a staff member or unit in the management dashboard, the dashboard may display (via authenticated calls to this module's existing APIs):
- Current recorded availability (from dashboard/whiteboard data)
- Upcoming confirmed absence dates (from calendar/timeline data)
- Projected unit coverage (from dashboard coverage units)

This module **never automatically reassigns tasks or alters task deadlines** based on leave records. Staffing information assists human decision-making only.
