/**
 * GGN Leave Tracking — configuration, constants and schema definitions.
 * Part of the UniSZA PPS GGN ecosystem.
 *
 * Production identifiers (spreadsheet id, mailbox addresses, sender allowlist)
 * are stored in Script Properties. This file contains only non-secret defaults
 * and public placeholders.
 */

const APP_META_ = {
  code: 'GGN-LEAVE-TRACKING',
  nameEn: 'Staff Leave & Movement',
  nameMy: 'Cuti & Pergerakan Staf',
  shortName: 'GGN Leave',
  organisationEn: 'Pusat Pengajian Siswazah (PPS), UniSZA',
  organisationMy: 'Pusat Pengajian Siswazah (PPS), UniSZA',
  timezone: 'Asia/Kuala_Lumpur',
  timezoneOffsetMinutes: 480,
  parserVersion: '1.0.0',
  schemaVersion: 2,
  integrationSchemaVersion: 1
};

const ROLES_ = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  LEAVE_SECRETARIAT: 'LEAVE_SECRETARIAT',
  MANAGEMENT: 'MANAGEMENT',
  STAFF: 'STAFF',
  DISPLAY_MODE: 'DISPLAY_MODE'
};

const ROLE_LABELS_ = {
  SUPER_ADMIN: { en: 'Super Admin', my: 'Pentadbir Super' },
  LEAVE_SECRETARIAT: { en: 'Leave Secretariat', my: 'Setiausaha Cuti' },
  MANAGEMENT: { en: 'Management', my: 'Pengurusan' },
  STAFF: { en: 'Staff', my: 'Staf' },
  DISPLAY_MODE: { en: 'Display Mode', my: 'Mod Paparan' }
};

const PERMISSIONS_ = {
  VIEW_WORKSPACE: 'VIEW_WORKSPACE',
  VIEW_DASHBOARD: 'VIEW_DASHBOARD',
  VIEW_WHITEBOARD: 'VIEW_WHITEBOARD',
  VIEW_TIMELINE: 'VIEW_TIMELINE',
  VIEW_CALENDAR: 'VIEW_CALENDAR',
  VIEW_STAFF_DIRECTORY: 'VIEW_STAFF_DIRECTORY',
  VIEW_OWN_RECORDS: 'VIEW_OWN_RECORDS',
  VIEW_MANAGEMENT_REPORTS: 'VIEW_MANAGEMENT_REPORTS',
  VIEW_PENDING_SUMMARY: 'VIEW_PENDING_SUMMARY',
  VIEW_SENSITIVE_CATEGORIES: 'VIEW_SENSITIVE_CATEGORIES',
  VIEW_RESTRICTED_NOTES: 'VIEW_RESTRICTED_NOTES',
  VIEW_SOURCE_EMAIL_REF: 'VIEW_SOURCE_EMAIL_REF',
  VIEW_SYNC_STATUS: 'VIEW_SYNC_STATUS',
  VIEW_AUDIT: 'VIEW_AUDIT',
  MANAGE_STAFF: 'MANAGE_STAFF',
  MANAGE_LEAVE: 'MANAGE_LEAVE',
  CANCEL_LEAVE: 'CANCEL_LEAVE',
  RESTORE_CANCELLED: 'RESTORE_CANCELLED',
  MANAGE_REVIEW: 'MANAGE_REVIEW',
  MANAGE_SYNC: 'MANAGE_SYNC',
  MANAGE_SETTINGS: 'MANAGE_SETTINGS',
  MANAGE_USERS: 'MANAGE_USERS',
  MANAGE_UNITS: 'MANAGE_UNITS',
  MANAGE_LEAVE_TYPES: 'MANAGE_LEAVE_TYPES',
  MANAGE_HOLIDAYS: 'MANAGE_HOLIDAYS',
  MANAGE_MIGRATION: 'MANAGE_MIGRATION',
  EXPORT_DATA: 'EXPORT_DATA'
};

const ALL_PERMISSIONS_ = Object.keys(PERMISSIONS_).map(function (key) { return PERMISSIONS_[key]; });

const ROLE_PERMISSIONS_ = {
  SUPER_ADMIN: ALL_PERMISSIONS_,
  LEAVE_SECRETARIAT: [
    PERMISSIONS_.VIEW_WORKSPACE,
    PERMISSIONS_.VIEW_DASHBOARD,
    PERMISSIONS_.VIEW_WHITEBOARD,
    PERMISSIONS_.VIEW_TIMELINE,
    PERMISSIONS_.VIEW_CALENDAR,
    PERMISSIONS_.VIEW_STAFF_DIRECTORY,
    PERMISSIONS_.VIEW_OWN_RECORDS,
    PERMISSIONS_.VIEW_MANAGEMENT_REPORTS,
    PERMISSIONS_.VIEW_PENDING_SUMMARY,
    PERMISSIONS_.VIEW_SENSITIVE_CATEGORIES,
    PERMISSIONS_.VIEW_RESTRICTED_NOTES,
    PERMISSIONS_.VIEW_SOURCE_EMAIL_REF,
    PERMISSIONS_.VIEW_SYNC_STATUS,
    PERMISSIONS_.VIEW_AUDIT,
    PERMISSIONS_.MANAGE_STAFF,
    PERMISSIONS_.MANAGE_LEAVE,
    PERMISSIONS_.CANCEL_LEAVE,
    PERMISSIONS_.RESTORE_CANCELLED,
    PERMISSIONS_.MANAGE_REVIEW,
    PERMISSIONS_.MANAGE_SYNC,
    PERMISSIONS_.MANAGE_HOLIDAYS,
    PERMISSIONS_.EXPORT_DATA
  ],
  MANAGEMENT: [
    PERMISSIONS_.VIEW_WORKSPACE,
    PERMISSIONS_.VIEW_DASHBOARD,
    PERMISSIONS_.VIEW_WHITEBOARD,
    PERMISSIONS_.VIEW_TIMELINE,
    PERMISSIONS_.VIEW_CALENDAR,
    PERMISSIONS_.VIEW_STAFF_DIRECTORY,
    PERMISSIONS_.VIEW_OWN_RECORDS,
    PERMISSIONS_.VIEW_MANAGEMENT_REPORTS,
    PERMISSIONS_.VIEW_PENDING_SUMMARY,
    PERMISSIONS_.EXPORT_DATA
  ],
  STAFF: [
    PERMISSIONS_.VIEW_WORKSPACE,
    PERMISSIONS_.VIEW_DASHBOARD,
    PERMISSIONS_.VIEW_WHITEBOARD,
    PERMISSIONS_.VIEW_TIMELINE,
    PERMISSIONS_.VIEW_CALENDAR,
    PERMISSIONS_.VIEW_OWN_RECORDS
  ],
  DISPLAY_MODE: [
    PERMISSIONS_.VIEW_WORKSPACE,
    PERMISSIONS_.VIEW_WHITEBOARD
  ]
};

const NAV_ITEMS_ = [
  { key: 'overview', labelEn: 'Overview', labelMy: 'Ringkasan', icon: 'grid', permission: PERMISSIONS_.VIEW_DASHBOARD },
  { key: 'whiteboard', labelEn: 'Digital Whiteboard', labelMy: 'Papan Putih Digital', icon: 'board', permission: PERMISSIONS_.VIEW_WHITEBOARD },
  { key: 'timeline', labelEn: 'Staff Timeline', labelMy: 'Garis Masa Staf', icon: 'timeline', permission: PERMISSIONS_.VIEW_TIMELINE },
  { key: 'calendar', labelEn: 'Leave Calendar', labelMy: 'Kalendar Cuti', icon: 'calendar', permission: PERMISSIONS_.VIEW_CALENDAR },
  { key: 'records', labelEn: 'Leave Records', labelMy: 'Rekod Cuti', icon: 'list', permission: PERMISSIONS_.VIEW_OWN_RECORDS },
  { key: 'cancelled', labelEn: 'Cancelled Records', labelMy: 'Rekod Dibatalkan', icon: 'restore', permission: PERMISSIONS_.VIEW_SOURCE_EMAIL_REF },
  { key: 'staff', labelEn: 'Staff Directory', labelMy: 'Direktori Staf', icon: 'users', permission: PERMISSIONS_.VIEW_STAFF_DIRECTORY },
  { key: 'sync', labelEn: 'Email Synchronisation', labelMy: 'Penyegerakan Emel', icon: 'sync', permission: PERMISSIONS_.VIEW_SYNC_STATUS },
  { key: 'review', labelEn: 'Review Queue', labelMy: 'Semakan Rekod', icon: 'review', permission: PERMISSIONS_.MANAGE_REVIEW },
  { key: 'reports', labelEn: 'Reports', labelMy: 'Laporan', icon: 'report', permission: PERMISSIONS_.VIEW_MANAGEMENT_REPORTS },
  { key: 'audit', labelEn: 'Audit Trail', labelMy: 'Jejak Audit', icon: 'audit', permission: PERMISSIONS_.VIEW_AUDIT },
  { key: 'settings', labelEn: 'Settings', labelMy: 'Tetapan', icon: 'settings', permission: PERMISSIONS_.MANAGE_SETTINGS }
];

const TRACKING_STATUSES_ = ['ACTIVE', 'CANCELLED', 'ARCHIVED', 'REVIEW_REQUIRED'];
const APPROVAL_STATUSES_ = ['UNKNOWN', 'PENDING', 'SUPPORTED', 'APPROVED', 'REJECTED', 'CANCELLED'];
const NOTIFICATION_TYPES_ = [
  'APPLICATION',
  'ACTION_REQUIRED',
  'SUPPORT_NOTIFICATION',
  'INFORMATION_ONLY',
  'APPROVAL_NOTIFICATION',
  'REJECTION_NOTIFICATION',
  'CANCELLATION_NOTIFICATION',
  'AMENDMENT_NOTIFICATION',
  'UNCLASSIFIED_NOTIFICATION'
];
const VERIFICATION_STATUSES_ = ['UNVERIFIED', 'AUTO_VALIDATED', 'MANUALLY_VERIFIED', 'REVIEW_REQUIRED', 'CONFLICT'];
const SOURCE_TYPES_ = ['GMAIL_AUTO', 'MANUAL', 'PHYSICAL_WHITEBOARD_MIGRATION', 'OFFICIAL_DOCUMENT', 'SPREADSHEET_IMPORT', 'FUTURE_INTEGRATION'];
const TEMPORAL_STATUSES_ = ['UPCOMING', 'CURRENT', 'PAST'];
const DURATION_TYPES_ = ['FULL_DAY', 'PARTIAL_DAY'];
const REVIEW_STATUSES_ = ['OPEN', 'RESOLVED', 'REJECTED'];

const REVIEW_REASONS_ = {
  STAFF_NOT_FOUND: 'STAFF_NOT_FOUND',
  MULTIPLE_STAFF_MATCHES: 'MULTIPLE_STAFF_MATCHES',
  UNKNOWN_LEAVE_CATEGORY: 'UNKNOWN_LEAVE_CATEGORY',
  INVALID_DATE: 'INVALID_DATE',
  UNCLEAR_DATE_RANGE: 'UNCLEAR_DATE_RANGE',
  YEAR_AMBIGUOUS: 'YEAR_AMBIGUOUS',
  UNKNOWN_NOTIFICATION_TEMPLATE: 'UNKNOWN_NOTIFICATION_TEMPLATE',
  CONFLICTING_APPROVAL_STATUS: 'CONFLICTING_APPROVAL_STATUS',
  SUSPECTED_DUPLICATE: 'SUSPECTED_DUPLICATE',
  OVERLAPPING_LEAVE_APPLICATIONS: 'OVERLAPPING_LEAVE_APPLICATIONS',
  UNEXPECTED_SENDER: 'UNEXPECTED_SENDER',
  INFORMATION_ONLY_INSUFFICIENT_EVIDENCE: 'INFORMATION_ONLY_INSUFFICIENT_EVIDENCE',
  MANUAL_AUTOMATIC_CONFLICT: 'MANUAL_AUTOMATIC_CONFLICT',
  BILINGUAL_MISMATCH: 'BILINGUAL_MISMATCH',
  AMBIGUOUS_APPLICATION_MATCH: 'AMBIGUOUS_APPLICATION_MATCH',
  CANCELLED_DATE_CONFLICT: 'CANCELLED_DATE_CONFLICT',
  MANUAL_FORWARDED_MESSAGE: 'MANUAL_FORWARDED_MESSAGE',
  INVALID_EMAIL_CONTENT: 'INVALID_EMAIL_CONTENT',
  REPROCESS_REQUIRED: 'REPROCESS_REQUIRED'
};

const STATUS_RANK_ = {
  UNKNOWN: 0,
  PENDING: 1,
  SUPPORTED: 2,
  APPROVED: 5,
  REJECTED: 5,
  CANCELLED: 5
};

const TERMINAL_APPROVAL_STATUSES_ = ['APPROVED', 'REJECTED', 'CANCELLED'];

const DEFAULT_WORKING_DAYS_ = [0, 1, 2, 3, 4]; // Sunday - Thursday (Malaysia / Terengganu default, configurable)
const DEFAULT_WEEKEND_DAYS_ = [5, 6]; // Friday - Saturday

const TABLE_SCHEMAS_ = {
  Staff: [
    'staff_id', 'staff_number', 'full_name', 'display_name', 'email', 'designation', 'unit_id',
    'display_order', 'employment_status', 'active', 'effective_start_date', 'effective_end_date',
    'created_at', 'updated_at'
  ],
  Staff_Aliases: ['alias_id', 'staff_id', 'alias_name', 'normalised_alias', 'verified', 'created_by', 'created_at'],
  Units: ['unit_id', 'unit_name_en', 'unit_name_my', 'parent_unit_id', 'minimum_staff_coverage', 'display_order', 'active'],
  Leave_Records: [
    'leave_id', 'staff_id', 'leave_type_id', 'leave_type_code', 'leave_subtype', 'start_date', 'end_date',
    'original_start_date', 'original_end_date', 'cancelled_dates', 'duration_type', 'start_time', 'end_time',
    'calendar_days', 'working_days', 'tracking_status', 'notification_type', 'approval_status',
    'verification_status', 'source_type', 'external_reference', 'latest_event_id', 'first_notification_at',
    'last_notification_at', 'restricted_note', 'manual_override', 'created_by', 'created_at', 'updated_by',
    'updated_at', 'version', 'archived', 'cancelled_at', 'cancelled_by', 'cancellation_reason',
    'restored_at', 'restored_by'
  ],
  Leave_Events: [
    'event_id', 'leave_id', 'source_mailbox_id', 'source_message_id', 'source_thread_id', 'notification_type',
    'extracted_name', 'extracted_leave_type', 'extracted_subtype', 'extracted_start_date', 'extracted_end_date',
    'extracted_status', 'notification_timestamp', 'parser_version', 'processing_result', 'event_fingerprint',
    'created_at'
  ],
  Leave_Types: [
    'leave_type_id', 'code', 'name_en', 'name_my', 'colour_token', 'affects_physical_availability',
    'affects_working_availability', 'visible_to_general', 'is_sensitive', 'requires_manual_verification',
    'privacy_level', 'active', 'display_order'
  ],
  Processed_Emails: [
    'source_mailbox_id', 'message_id', 'thread_id', 'message_timestamp', 'processing_status', 'parser_version',
    'result_code', 'related_event_id', 'attempt_count', 'processed_at', 'last_error_code'
  ],
  Review_Queue: [
    'review_id', 'source_message_id', 'candidate_leave_id', 'extracted_staff_name', 'review_reason',
    'review_status', 'proposed_resolution', 'assigned_to', 'reviewed_by', 'reviewed_at', 'created_at',
    'source_text_excerpt', 'extracted_payload', 'resolution_payload', 'resolution_notes', 'updated_at'
  ],
  Users_Roles: ['user_id', 'email', 'staff_id', 'role', 'unit_id', 'active', 'created_at', 'updated_at'],
  Holidays: ['holiday_id', 'holiday_date', 'holiday_name_en', 'holiday_name_my', 'holiday_scope', 'active'],
  Settings: ['setting_key', 'setting_value', 'data_type', 'description', 'updated_by', 'updated_at'],
  Sync_Logs: [
    'sync_id', 'execution_type', 'start_timestamp', 'end_timestamp', 'messages_scanned', 'events_created',
    'records_created', 'records_updated', 'duplicates_skipped', 'review_items_created', 'errors_count',
    'status', 'checkpoint', 'error_summary'
  ],
  Audit_Log: ['audit_id', 'actor', 'action', 'entity_type', 'entity_id', 'changed_fields', 'reason', 'request_id', 'timestamp'],
  Schema_Migrations: ['migration_id', 'migration_version', 'migration_description', 'executed_at', 'executed_by', 'status'],
  Cancellation_Registry: [
    'cancellation_id', 'leave_id', 'staff_id', 'cancelled_dates', 'cancelled_start_date', 'cancelled_end_date',
    'original_external_reference', 'source_message_ids', 'source_event_ids', 'application_fingerprint',
    'cancelled_at', 'cancelled_by', 'reason', 'status', 'restored_at', 'restored_by', 'restore_reason'
  ]
};

const LEAVE_TYPE_SEED_ = [
  {
    leave_type_id: '2f0c5e1a-6a1f-4e0f-9a1b-1b1000000001', code: 'AL', name_en: 'Annual Leave', name_my: 'Cuti Rehat',
    colour_token: 'amber', affects_physical_availability: true, affects_working_availability: true,
    visible_to_general: true, is_sensitive: false, requires_manual_verification: false, privacy_level: 'PUBLIC', active: true, display_order: 1
  },
  {
    leave_type_id: '2f0c5e1a-6a1f-4e0f-9a1b-1b1000000002', code: 'ML', name_en: 'Medical Leave', name_my: 'Cuti Sakit',
    colour_token: 'rose', affects_physical_availability: true, affects_working_availability: true,
    visible_to_general: false, is_sensitive: true, requires_manual_verification: true, privacy_level: 'SENSITIVE', active: true, display_order: 2
  },
  {
    leave_type_id: '2f0c5e1a-6a1f-4e0f-9a1b-1b1000000003', code: 'EL', name_en: 'Emergency Leave', name_my: 'Cuti Kecemasan',
    colour_token: 'orange', affects_physical_availability: true, affects_working_availability: true,
    visible_to_general: true, is_sensitive: true, requires_manual_verification: false, privacy_level: 'SENSITIVE', active: true, display_order: 3
  },
  {
    leave_type_id: '2f0c5e1a-6a1f-4e0f-9a1b-1b1000000004', code: 'CTR', name_en: 'Unrecorded Leave', name_my: 'Cuti Tanpa Rekod',
    colour_token: 'violet', affects_physical_availability: true, affects_working_availability: true,
    visible_to_general: true, is_sensitive: false, requires_manual_verification: false, privacy_level: 'PUBLIC', active: true, display_order: 4
  },
  {
    leave_type_id: '2f0c5e1a-6a1f-4e0f-9a1b-1b1000000005', code: 'TR', name_en: 'Course / Training', name_my: 'Kursus / Latihan',
    colour_token: 'cobalt', affects_physical_availability: true, affects_working_availability: true,
    visible_to_general: true, is_sensitive: false, requires_manual_verification: false, privacy_level: 'PUBLIC', active: true, display_order: 5
  },
  {
    leave_type_id: '2f0c5e1a-6a1f-4e0f-9a1b-1b1000000006', code: 'OD', name_en: 'Official Duty', name_my: 'Tugas Rasmi',
    colour_token: 'mint', affects_physical_availability: true, affects_working_availability: true,
    visible_to_general: true, is_sensitive: false, requires_manual_verification: false, privacy_level: 'PUBLIC', active: true, display_order: 6
  },
  {
    leave_type_id: '2f0c5e1a-6a1f-4e0f-9a1b-1b1000000007', code: 'WFH', name_en: 'Work From Home', name_my: 'Bekerja Dari Rumah',
    colour_token: 'slate', affects_physical_availability: false, affects_working_availability: false,
    visible_to_general: true, is_sensitive: false, requires_manual_verification: false, privacy_level: 'PUBLIC', active: true, display_order: 7
  },
  {
    leave_type_id: '2f0c5e1a-6a1f-4e0f-9a1b-1b1000000008', code: 'OL', name_en: 'Other Leave', name_my: 'Cuti Lain',
    colour_token: 'slate', affects_physical_availability: true, affects_working_availability: true,
    visible_to_general: true, is_sensitive: true, requires_manual_verification: true, privacy_level: 'SENSITIVE', active: true, display_order: 8
  },
  {
    leave_type_id: '2f0c5e1a-6a1f-4e0f-9a1b-1b1000000009', code: 'UNKNOWN', name_en: 'Unclassified', name_my: 'Belum Diklasifikasikan',
    colour_token: 'slate', affects_physical_availability: true, affects_working_availability: true,
    visible_to_general: true, is_sensitive: false, requires_manual_verification: false, privacy_level: 'PUBLIC', active: true, display_order: 9
  }
];

const UNIT_SEED_ = [
  { unit_id: '4b8d7a10-0000-4000-8000-000000000001', unit_name_en: "Dean's Office", unit_name_my: 'Pejabat Dekan', parent_unit_id: '', minimum_staff_coverage: 1, display_order: 1, active: true },
  { unit_id: '4b8d7a10-0000-4000-8000-000000000002', unit_name_en: 'Administration', unit_name_my: 'Pentadbiran', parent_unit_id: '', minimum_staff_coverage: 1, display_order: 2, active: true },
  { unit_id: '4b8d7a10-0000-4000-8000-000000000003', unit_name_en: 'Academic', unit_name_my: 'Akademik', parent_unit_id: '', minimum_staff_coverage: 1, display_order: 3, active: true },
  { unit_id: '4b8d7a10-0000-4000-8000-000000000004', unit_name_en: 'Student Affairs', unit_name_my: 'Hal Ehwal Siswazah', parent_unit_id: '', minimum_staff_coverage: 1, display_order: 4, active: true }
];

const DEFAULT_SETTINGS_ = {
  sync_interval_minutes: { value: '5', data_type: 'number', description: 'Automatic Gmail synchronisation interval in minutes (5, 10, 15 or 30).' },
  auto_sync_enabled: { value: 'true', data_type: 'boolean', description: 'Allow the scheduled worker to run synchronisation.' },
  backfill_days: { value: '90', data_type: 'number', description: 'Default historical backfill window in days.' },
  sync_overlap_minutes: { value: '1440', data_type: 'number', description: 'Overlapping incremental search window in minutes.' },
  sync_max_messages_per_run: { value: '100', data_type: 'number', description: 'Maximum messages processed per execution.' },
  stale_after_minutes: { value: '30', data_type: 'number', description: 'Data freshness threshold in minutes.' },
  dashboard_refresh_seconds: { value: '60', data_type: 'number', description: 'Dashboard automatic refresh interval in seconds.' },
  office_display_refresh_seconds: { value: '60', data_type: 'number', description: 'Office display mode refresh interval in seconds.' },
  working_days: { value: '[0,1,2,3,4]', data_type: 'json', description: 'Working days (0=Sunday .. 6=Saturday). Default Sunday-Thursday.' },
  weekend_days: { value: '[5,6]', data_type: 'json', description: 'Weekend days (0=Sunday .. 6=Saturday). Default Friday-Saturday.' },
  generic_leave_type_mapping: { value: '', data_type: 'string', description: 'Verified mapping for generic PERMOHONAN CUTI (e.g. AL). Empty until confirmed.' },
  email_auto_approve: { value: 'true', data_type: 'boolean', description: 'Operational policy: treat every incoming e-Cuti notification as approved/recorded leave automatically (no secretariat approval step).' },
  default_language: { value: 'en', data_type: 'string', description: 'Default interface language (en or my).' },
  whiteboard_columns: { value: '["annual","medical","ctr","course","duty","other","status"]', data_type: 'json', description: 'Whiteboard columns enabled for display.' },
  enable_unverified_templates: { value: 'false', data_type: 'boolean', description: 'Enable rejection/cancellation/amendment templates after verification.' },
  data_revision: { value: '1', data_type: 'number', description: 'Monotonic data revision used for lightweight refresh checks.' },
  last_successful_sync_at: { value: '', data_type: 'string', description: 'Timestamp of last fully successful Gmail synchronisation.' },
  last_sync_attempt_at: { value: '', data_type: 'string', description: 'Timestamp of last synchronisation attempt.' },
  last_sync_status: { value: '', data_type: 'string', description: 'Status of last synchronisation run.' },
  last_sync_error: { value: '', data_type: 'string', description: 'Last synchronisation error summary (non-sensitive).' },
  sync_watermark_ms: { value: '', data_type: 'string', description: 'Internal Gmail timestamp watermark (milliseconds).' },
  sync_requested_at: { value: '', data_type: 'string', description: 'Manual synchronisation request timestamp.' },
  sync_requested_by: { value: '', data_type: 'string', description: 'Manual synchronisation requester e-mail.' }
};

/**
 * Reads a Script Property. Production identifiers must be configured in Apps Script
 * Project Settings > Script properties. No production address is hardcoded here.
 */
function getScriptProperty_(key, fallback) {
  try {
    const value = PropertiesService.getScriptProperties().getProperty(key);
    if (value === null || value === undefined || String(value).trim() === '') return fallback === undefined ? '' : fallback;
    return String(value).trim();
  } catch (error) {
    return fallback === undefined ? '' : fallback;
  }
}

function setScriptProperty_(key, value) {
  PropertiesService.getScriptProperties().setProperty(key, value === null || value === undefined ? '' : String(value));
}

function getSpreadsheetId_() {
  const id = getScriptProperty_('SPREADSHEET_ID');
  if (!id) {
    const error = new Error('Database is not configured. Set the SPREADSHEET_ID Script Property.');
    error.code = 'DB_NOT_CONFIGURED';
    throw error;
  }
  return id;
}

function openDb_() {
  return SpreadsheetApp.openById(getSpreadsheetId_());
}

function getAllowedDomain_() {
  return getScriptProperty_('ALLOWED_DOMAIN', 'unisza.edu.my').toLowerCase().replace(/^@/, '');
}

function getConfiguredAdminEmails_() {
  return getScriptProperty_('ADMIN_EMAILS', '').split(/[,\s;]+/).map(function (v) { return v.trim().toLowerCase(); }).filter(Boolean);
}

function getMailboxConfig_() {
  const allowlist = getScriptProperty_('GMAIL_SENDER_ALLOWLIST', '')
    .split(/[,\s;]+/).map(function (v) { return v.trim().toLowerCase(); }).filter(Boolean);
  const mailbox = getScriptProperty_('GMAIL_MAILBOX', '').toLowerCase();
  const label = getScriptProperty_('GMAIL_LABEL', '');
  const customQuery = getScriptProperty_('GMAIL_QUERY', '');
  const subjects = getScriptProperty_('GMAIL_SUBJECT_FILTER', 'PERMOHONAN CUTI|PERMOHONAN CTR');
  const forwardedTo = getScriptProperty_('GMAIL_FORWARDED_TO', '').toLowerCase();
  return {
    mailbox: mailbox,
    senderAllowlist: allowlist,
    label: label,
    customQuery: customQuery,
    subjectFilters: subjects.split('|').map(function (s) { return s.trim(); }).filter(Boolean),
    forwardedTo: forwardedTo
  };
}

function buildBaseGmailQuery_(config) {
  if (config && config.customQuery) return config.customQuery;
  const cfg = config || getMailboxConfig_();
  const fromPart = cfg.senderAllowlist.length === 1
    ? 'from:' + cfg.senderAllowlist[0]
    : (cfg.senderAllowlist.length > 1
      ? '{' + cfg.senderAllowlist.map(function (e) { return 'from:' + e; }).join(' ') + '}'
      : '');
  const subjectPart = cfg.subjectFilters.length
    ? '{' + cfg.subjectFilters.map(function (s) { return 'subject:"' + s.replace(/"/g, '') + '"'; }).join(' ') + '}'
    : '';
  const parts = [fromPart, subjectPart, '-in:spam -in:trash'].filter(Boolean);
  if (cfg.label) parts.push('label:"' + cfg.label.replace(/"/g, '') + '"');
  return parts.join(' ');
}

function isDateFieldKey_(key) {
  return /(_date|_at|date)$/.test(key) || key === 'cancelled_dates' || key === 'weekly_off_days' || key === 'working_days';
}

function boolToString_(value, fallback) {
  if (value === true || value === 'true' || value === 'TRUE' || value === 1 || value === '1') return 'true';
  if (value === false || value === 'false' || value === 'FALSE' || value === 0 || value === '0') return 'false';
  return fallback === undefined ? '' : fallback;
}

function isTruthy_(value) {
  return value === true || value === 'true' || value === 'TRUE' || value === 'yes' || value === '1' || value === 1;
}
