# Email Parser & Reconciliation — GGN Leave Tracking

`src/EmailParser.gs` is deterministic, self-contained and uses no external AI services. Email content is treated as untrusted data.

## 1. Input and output contract

Input: `{ messageId, threadId, mailboxId, subject, bodyText, bodyHtml, from, notificationTimestamp, options }`

Output (`parseEmailNotification_`):

| Field | Description |
|---|---|
| `sourceMessageId`, `sourceThreadId`, `sourceMailboxId` | Gmail provenance |
| `notificationTimestamp` | Gmail internal timestamp (ISO), not the leave date |
| `parserVersion` | `1.0.0` |
| `detectedTemplate` | Template code or `UNKNOWN` |
| `staffName` | Extracted official/notification name |
| `matchedStaffId` | Filled by StaffMatcher during sync (parser leaves null) |
| `leaveCategory` | `UNKNOWN`, `AL`, `EL`, `CTR`, or configured verified mapping |
| `leaveSubtype` | e.g. `CUTI MENGAMBIL PEPERIKSAAN` |
| `startDate`, `endDate` | ISO `YYYY-MM-DD` (Asia/Kuala_Lumpur) |
| `approvalStatus` | `UNKNOWN`/`PENDING`/`SUPPORTED`/`APPROVED`/`REJECTED`/`CANCELLED` |
| `notificationType` | `APPLICATION`, `SUPPORT_NOTIFICATION`, `INFORMATION_ONLY`, `APPROVAL_NOTIFICATION`, etc. |
| `externalReference` | Optional official reference |
| `validationResult` | `VALID` or `REVIEW_REQUIRED` |
| `reviewReasons` | Array of review reason codes |
| `deduplicationFingerprint` | Deterministic content fingerprint for forwarded/direct copy detection |
| `messageFingerprint` | Hash of mailbox + message id |
| `languages` | `MS`, `EN`, `BILINGUAL` |
| `ambiguousYear` | True when two-digit year is far from notification context |
| `sourceTextExcerpt` | Truncated plain-text excerpt (max 500 chars), never raw HTML |

## 2. Pre-processing

1. Unicode NFKC normalisation, NBSP/zero-width removal, CRLF normalisation.
2. HTML bodies converted to text: scripts/styles/head/comments removed; block elements become newlines; tags stripped; entities decoded.
3. Quoted replies/signature delimiters stripped: lines starting `>` skipped; reply header `On … wrote:` / `Pada … menulis:` stops parsing; `--` / long underscore signature delimiters stop parsing.
4. Manual-forward block (`---------- Forwarded message ---------`) skips header lines (`From:`, `Subject:`, …) and continues with body; inner `Subject:` is used for subject name extraction. Manual forwards are still flagged for review by sender context logic.
5. Subject prefixes `Re:`, `Fwd:`, `Fw:`, `Tr:`, `Balas:`, `Teruskan:` stripped iteratively.

## 3. Supported verified templates

`TEMPLATE_CODES_`:

| Pattern | Template code | Category | Approval status | Notification type |
|---|---|---|---|---|
| A — Standard application (`Terdapat permohonan cuti dari: NAME pada DATE`) | `LEAVE_APPLICATION_STANDARD` | configured generic mapping or `UNKNOWN` | `PENDING` | `APPLICATION` |
| B — Supported (`Permohonan ini telah disokong oleh pegawai terlibat`) | `LEAVE_SUPPORTED` | mapping / `UNKNOWN` | `SUPPORTED` (never approved) | `SUPPORT_NOTIFICATION` |
| C / Amendment V2 — Information-only (`Untuk makluman pihak tuan/puan sahaja` / `For your information only`) | `LEAVE_INFORMATION_ONLY` | mapping / `UNKNOWN` | `UNKNOWN` | `INFORMATION_ONLY` |
| D — Approved (`Permohonan Cuti anda pada tarikh DATE TELAH DILULUSKAN` / `Your Application Leave on DATE WAS APPROVED`) | `LEAVE_APPROVED` | mapping / `UNKNOWN` | `APPROVED` | `APPROVAL_NOTIFICATION` |
| E — Emergency (`Terdapat permohonan cuti kecemasan dari: NAME pada DATE`) | `EMERGENCY_LEAVE_APPLICATION` | `EL` | `PENDING` | `APPLICATION` |
| F — CTR application (`Terdapat permohonan CTR (SUBTYPE) dari NAME bermula pada tarikh D1 sehingga D2 …`) | `CTR_APPLICATION` | `CTR` | `PENDING` | `APPLICATION` |
| G — CTR approval (`NAME, permohonan CTR (SUBTYPE) anda bermula pada tarikh D1 sehingga D2 TELAH DILULUSKAN`) | `CTR_APPROVED` | `CTR` | `APPROVED` | `APPROVAL_NOTIFICATION` |
| H — Rejections/cancellations/amendments | `LEAVE_REJECTED` / `LEAVE_CANCELLED` extension only | subject hint | only if `enable_unverified_templates=true` | `REJECTION_NOTIFICATION` / `CANCELLATION_NOTIFICATION` |

Unverified templates remain in the review queue with `UNKNOWN_NOTIFICATION_TEMPLATE` until verified; the setting defaults to `false`.

The phrase “Tidak perlu sebarang tindakan” / “Untuk penyokong, hanya makluman sahaja” in Pattern E refers to the supporting officer and never establishes approval or info-only status. “Untuk penyokong, hanya makluman sahaja” is deliberately **not** matched by the verified information-only phrase matcher.

## 4. Bilingual handling

Malay and English extractors run independently. When both match and agree on template, canonical staff name, resolved dates, category, approval status and notification type, one canonical event is produced (`languages=BILINGUAL`). Any disagreement adds `BILINGUAL_MISMATCH` and routes to review. Malay extraction is preferred as canonical when bilingual and consistent.

## 5. Date handling

Supported notification formats: `DD-MM-YYYY`, `DD-MM-YY`, `DD/MM/YYYY`, `DD/MM/YY` (spaces around separators tolerated). `YYYY-MM-DD` is not accepted in notification text. Strict validation rejects impossible dates (e.g. 31 February, 29 February in non-leap year).

**Two-digit year policy:** candidate centuries 1900+YY, 2000+YY, 2100+YY are scored by absolute distance from the notification timestamp (Asia/Kuala_Lumpur date); the closest candidate is selected. If the chosen date is more than 730 days from the notification context, `ambiguousYear=true` and `YEAR_AMBIGUOUS` routes the notification to review rather than silently assigning a century. Tests cover 2026 context with `26` (accepted) and `99` (flagged).

Date ranges are inclusive; `endDate < startDate` adds `UNCLEAR_DATE_RANGE`. The email received date is never used as the leave date.

## 6. Approval evidence safety

- Approval phrases require explicit `TELAH DILULUSKAN` / `WAS APPROVED` in an appropriate sentence.
- `isNegatedOrConditional_` inspects the containing sentence for negation/conditional words (`belum`, `tidak`, `bukan`, `jika`, `sekiranya`, `andai`, `kalau`, `if`, `unless`, `not`, `never`, etc.).
- Quoted replies (`> …`, reply headers) are stripped before classification, so earlier quoted approvals do not establish current approval.
- `BELUM DILULUSKAN`, `WAS NOT APPROVED`, conditional “Jika … TELAH DILULUSKAN …” are not promoted to approved.
- Explicit approval evidence supersedes an information-only footer.
- Generic `PERMOHONAN CUTI` notifications are classified as the configured verified mapping only when `generic_leave_type_mapping` is set (e.g. `AL`); otherwise `UNKNOWN` with operational display label “Cuti / Leave”. They still appear as `ACTIVE` records.

## 7. Staff matching order (`StaffMatcher.gs`)

1. Verified staff number / external identity (if supplied)
2. Exact official name (`full_name`) after normalisation (case, punctuation, whitespace, diacritics, title prefixes `PM DR`, `DR`, `PROF`, `HJ`, `TUAN`, `PUAN`, etc. stripped carefully without removing meaningful name components)
3. Exact verified alias (`Staff_Aliases.verified=true`) or display name
4. Verified email identity (if supplied)
5. Approximate suggestions (Levenshtein/token overlap ≥ 0.72) — suggestion only, never auto-match

Ambiguous or unmatched names enter the review queue (`MULTIPLE_STAFF_MATCHES`, `STAFF_NOT_FOUND`). New staff are never auto-created from emails.

## 8. Reconciliation rules (`ReconciliationService.gs`)

### Message / event level
- Sync level: (`source_mailbox_id`, `message_id`) in `Processed_Emails` skips previously handled messages; failed messages retried up to 3 attempts.
- Reconciliation level: same source message already present in `Leave_Events` for the leave → `DUPLICATE_MESSAGE`, no new event.
- Forwarded vs direct copy (different message ids, same content fingerprint within 14 days) → attaches event with `DUPLICATE_COPY`, no duplicate visible record.
- Interrupted creation recovery: leave row has `latest_event_id` with missing event → event repaired (`RECORD_CREATED_RECOVERED`).

### Application level
Candidate matching: same staff, non-archived active tracking record, date range equal (or external reference exact), category compatible (`UNKNOWN` wildcard; CTR subtype must match if both present).

| Situation | Result |
|---|---|
| No candidate, no tombstone | Create `tracking_status=ACTIVE`, `approval_status` from evidence, `verification_status=AUTO_VALIDATED`, `source_type=GMAIL_AUTO`, append event `RECORD_CREATED` |
| Multiple indistinguishable exact candidates | Review `AMBIGUOUS_APPLICATION_MATCH` |
| Overlapping but different range candidate | Review `OVERLAPPING_LEAVE_APPLICATIONS` |
| Existing non-terminal: incoming status advances rank (UNKNOWN→PENDING→SUPPORTED→APPROVED) | Update existing record, preserve `leave_id`, original `created_at`/`first_notification_at`, append event `RECORD_UPDATED` |
| Existing terminal APPROVED/REJECTED/CANCELLED: lower/non-terminal notification | Preserve terminal status; append event `IGNORED_OLDER_STATUS` (`STATUS_PRESERVED`) |
| Existing terminal vs different terminal | Review `CONFLICTING_APPROVAL_STATUS`; record unchanged |
| Same status/type duplicate | Append event `DUPLICATE_STATUS`; no record change |
| Same status distinct APPLICATION outside copy window | Review `AMBIGUOUS_APPLICATION_MATCH` |
| Existing `manual_override=true` | Review `MANUAL_AUTOMATIC_CONFLICT`; record unchanged |
| Information-only after pending/supported | Status preserved (`IGNORED_OLDER_STATUS`) |
| Supported status | `SUPPORTED` — never promotes to APPROVED |

### Cancellation tombstones
Before creating/reactivating, active `Cancellation_Registry` rows for the staff are checked:
- Overlapping cancelled dates + notification is approval/support/info or timestamp ≤ cancellation time or message id in tombstone → blocked. Event appended to cancelled record with `BLOCKED_BY_TOMBSTONE`; no active record restored.
- New `APPLICATION` received after `cancelled_at`, with new message id, covering only cancelled dates → allowed as a separate new active record.
- New APPLICATION partially overlapping cancelled dates → review `CANCELLED_DATE_CONFLICT`.
- Partial cancellation keeps the record ACTIVE with `cancelled_dates`; later approvals update status but never clear cancelled dates.
- Routine sync never restores cancelled leave; only explicit audited `restoreCancelledLeave` (confirmation + reason) restores and marks tombstones `RESTORED`.

## 9. Extension guide

To add a verified UniSZA template:
1. Add representative synthetic/anonymised fixtures under `tests/fixtures/emails.js` and parser tests.
2. Add a deterministic extractor pattern in `EmailParser.gs` with explicit category/status/type.
3. Only enable rejection/cancellation/amendment automatic transitions after representative verified examples; keep `enable_unverified_templates=false` until then.
4. Run `npm test` and update this document/parser version.
