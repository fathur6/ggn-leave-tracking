# Database Schema — GGN Leave Tracking

Database: primary Google Sheets spreadsheet (`SPREADSHEET_ID` Script Property; placeholder `<YOUR_SPREADSHEET_ID>` in public templates).
Access: header-based column mapping. Stable UUID-based IDs are the permanent identifiers; physical row numbers are never used as identifiers. Migrations are additive/idempotent and preserve existing sheets, extra columns and data.

## Sheets overview

| # | Sheet | Purpose |
|---|---|---|
| 1 | `Staff` | Staff directory |
| 2 | `Staff_Aliases` | Verified/unverified name aliases |
| 3 | `Units` | Organisational units & minimum coverage thresholds |
| 4 | `Leave_Records` | Canonical leave/movement records with independent status dimensions |
| 5 | `Leave_Events` | Notification event history (structured fields only, no raw email bodies) |
| 6 | `Leave_Types` | Configurable leave/movement category registry |
| 7 | `Processed_Emails` | Message-level idempotency & processing status |
| 8 | `Review_Queue` | Exceptions requiring secretariat resolution |
| 9 | `Users_Roles` | Explicit application allowlist & RBAC |
| 10 | `Holidays` | Configured public holidays (no hardcoded unverified list) |
| 11 | `Settings` | Non-secret application settings & sync metadata |
| 12 | `Sync_Logs` | Synchronisation run history |
| 13 | `Audit_Log` | Append-only audit trail |
| 14 | `Schema_Migrations` | Applied migration registry |
| 15 | `Cancellation_Registry` | Cancellation tombstones & restoration history |

## Column definitions

### Staff
`staff_id`, `staff_number`, `full_name`, `display_name`, `email`, `designation`, `unit_id`, `display_order`, `employment_status`, `active`, `effective_start_date`, `effective_end_date`, `created_at`, `updated_at`

Aliases are stored in `Staff_Aliases` (not duplicated in Staff). Staff with historical records are deactivated, never deleted.

### Staff_Aliases
`alias_id`, `staff_id`, `alias_name`, `normalised_alias`, `verified`, `created_by`, `created_at`

`normalised_alias` uses uppercase, diacritic-free, punctuation-collapsed form (`normaliseName_`). Only `verified=true` aliases are used for automatic matching. Disabling an alias sets `verified=false` (row retained for audit).

### Units
`unit_id`, `unit_name_en`, `unit_name_my`, `parent_unit_id`, `minimum_staff_coverage`, `display_order`, `active`

Seed units: Dean's Office / Pejabat Dekan; Administration / Pentadbiran; Academic / Akademik; Student Affairs / Hal Ehwal Siswazah.

### Leave_Records
`leave_id`, `staff_id`, `leave_type_id`, `leave_type_code`, `leave_subtype`, `start_date`, `end_date`, `original_start_date`, `original_end_date`, `cancelled_dates`, `duration_type`, `start_time`, `end_time`, `calendar_days`, `working_days`, `tracking_status`, `notification_type`, `approval_status`, `verification_status`, `source_type`, `external_reference`, `latest_event_id`, `first_notification_at`, `last_notification_at`, `restricted_note`, `manual_override`, `created_by`, `created_at`, `updated_by`, `updated_at`, `version`, `archived`, `cancelled_at`, `cancelled_by`, `cancellation_reason`, `restored_at`, `restored_by`

Notes:
- `cancelled_dates` is a JSON array of ISO dates (empty string when none). Partial cancellation keeps `tracking_status=ACTIVE` with cancelled dates excluded; full cancellation sets `tracking_status=CANCELLED`. Original range preserved in `original_start_date`/`original_end_date`.
- `manual_override` `'true'` protects administrator-verified corrections from automated overwrite; conflicting automated events route to review.
- Legacy `application_status` columns are migrated to `approval_status` without deleting the legacy column.

### Leave_Events
`event_id`, `leave_id`, `source_mailbox_id`, `source_message_id`, `source_thread_id`, `notification_type`, `extracted_name`, `extracted_leave_type`, `extracted_subtype`, `extracted_start_date`, `extracted_end_date`, `extracted_status`, `notification_timestamp`, `parser_version`, `processing_result`, `event_fingerprint`, `created_at`

Stores structured notification events only — never full raw email bodies. `processing_result` examples: `RECORD_CREATED`, `RECORD_UPDATED`, `RECORD_CREATED_RECOVERED`, `DUPLICATE_COPY`, `DUPLICATE_STATUS`, `IGNORED_OLDER_STATUS`, `BLOCKED_BY_TOMBSTONE`, `MERGED_BY_REVIEW`, `LINKED_BY_REVIEW`.

### Leave_Types
`leave_type_id`, `code`, `name_en`, `name_my`, `colour_token`, `affects_physical_availability`, `affects_working_availability`, `visible_to_general`, `is_sensitive`, `requires_manual_verification`, `privacy_level`, `active`, `display_order`

Seed categories: `AL` (Annual Leave / Cuti Rehat, amber), `ML` (Medical Leave / Cuti Sakit, rose, sensitive), `EL` (Emergency Leave / Cuti Kecemasan, orange, sensitive), `CTR` (Unrecorded Leave / Cuti Tanpa Rekod, violet), `TR` (Course / Training / Kursus / Latihan, cobalt), `OD` (Official Duty / Tugas Rasmi, mint), `WFH` (Work From Home, slate; does not affect working availability), `OL` (Other Leave, slate, sensitive), `UNKNOWN` (Unclassified; operational display label “Cuti / Leave”, slate).

### Processed_Emails
`source_mailbox_id`, `message_id`, `thread_id`, `message_timestamp`, `processing_status`, `parser_version`, `result_code`, `related_event_id`, `attempt_count`, `processed_at`, `last_error_code`

Uniqueness key: (`source_mailbox_id`, `message_id`). Statuses: `PROCESSED`, `REVIEW_REQUIRED`, `REJECTED`, `FAILED`. Failed messages are retried up to 3 attempts.

### Review_Queue
`review_id`, `source_message_id`, `candidate_leave_id`, `extracted_staff_name`, `review_reason`, `review_status`, `proposed_resolution`, `assigned_to`, `reviewed_by`, `reviewed_at`, `created_at`, `source_text_excerpt`, `extracted_payload`, `resolution_payload`, `resolution_notes`, `updated_at`

### Users_Roles
`user_id`, `email`, `staff_id`, `role`, `unit_id`, `active`, `created_at`, `updated_at`

Roles: `ADMIN`, `USER` (two-level model). Legacy role values are converted by migration version 4; `LEAVE_SECRETARIAT → ADMIN`, all other legacy values → `USER`.

### Holidays
`holiday_id`, `holiday_date`, `holiday_name_en`, `holiday_name_my`, `holiday_scope`, `active`

`holiday_scope`: `NATIONAL`, `STATE`, `INSTITUTION`. Not seeded with unverified dates; administrators add verified holidays.

### Settings
`setting_key`, `setting_value`, `data_type`, `description`, `updated_by`, `updated_at`

Defaults include: `sync_interval_minutes=5`, `auto_sync_enabled=true`, `backfill_days=90`, `sync_overlap_minutes=1440`, `sync_max_messages_per_run=100`, `stale_after_minutes=30`, `dashboard_refresh_seconds=60`, `office_display_refresh_seconds=60`, `working_days=[0,1,2,3,4]` (Sun–Thu), `weekend_days=[5,6]` (Fri–Sat), `generic_leave_type_mapping=""`, `default_language=my`, `whiteboard_columns=[annual,medical,ctr,course,duty,other,status]`, `enable_unverified_templates=false`, `data_revision=1`. Sync metadata keys (`last_successful_sync_at`, `last_sync_attempt_at`, `last_sync_status`, `last_sync_error`, `sync_watermark_ms`, `sync_requested_at`, `sync_requested_by`). No secrets are stored in Settings.

### Sync_Logs
`sync_id`, `execution_type`, `start_timestamp`, `end_timestamp`, `messages_scanned`, `events_created`, `records_created`, `records_updated`, `duplicates_skipped`, `review_items_created`, `errors_count`, `status`, `checkpoint`, `error_summary`

### Audit_Log
`audit_id`, `actor`, `action`, `entity_type`, `entity_id`, `changed_fields`, `reason`, `request_id`, `timestamp`

Sensitive values in `changed_fields` keys matching restricted/medical/certificate/token/secret are redacted as `[redacted]`.

### Schema_Migrations
`migration_id`, `migration_version`, `migration_description`, `executed_at`, `executed_by`, `status`

Migrations:
1. Create base schema, seed reference data and initial administrator from `ADMIN_EMAILS`.
2. Amendment V2 data migration: migrate legacy `application_status` → `approval_status`, derive tracking/notification defaults, original range, cancelled_dates/verification/source/archived/version defaults.
3. Operational policy: auto-approve incoming e-Cuti notifications/recorded leave; normalise pending/unknown statuses.
4. Two-level access model: map legacy roles to `ADMIN` and `USER`; require at least one active `ADMIN` when users exist.
5. Provision `USER` rows for active staff directory email addresses; link existing user rows without changing Admin roles.

### Cancellation_Registry (tombstones)
`cancellation_id`, `leave_id`, `staff_id`, `cancelled_dates`, `cancelled_start_date`, `cancelled_end_date`, `original_external_reference`, `source_message_ids`, `source_event_ids`, `application_fingerprint`, `cancelled_at`, `cancelled_by`, `reason`, `status`, `restored_at`, `restored_by`, `restore_reason`

`status`: `ACTIVE` or `RESTORED`. Rows are never deleted; restoration marks tombstones `RESTORED` and records who/when/why.

## Initialisation and non-destructive migration

- `initializeDatabase()` (callable by configured `ADMIN_EMAILS`) or `runMigrations()` (callable by `ADMIN`).
- `auditSpreadsheetStructure()` performs a read-only inspection (sheet names, headers, row counts, missing schema columns, extra columns, script property key names) without exposing row data.
- Existing sheets are preserved; missing columns are appended at the end of the header row. Existing extra columns remain untouched. Migration rows are recorded in `Schema_Migrations`; repeated execution is idempotent.
- Rollback/recovery: take a spreadsheet backup before production migration; because migrations are additive, rollback to the prior backup restores the previous state. Application code rollback via Apps Script version rollback (see DEPLOYMENT.md).
