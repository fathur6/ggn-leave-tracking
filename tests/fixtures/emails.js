'use strict';
/**
 * Synthetic UniSZA E-Cuti notification fixtures for automated tests.
 * All names, addresses and dates are synthetic/anonymised. No production data.
 */
const TZ_REF = '2026-12-01T01:00:00.000Z';

const fixtures = {
  patternA_application: {
    messageId: 'msg-a-1', threadId: 'th-a', subject: 'PERMOHONAN CUTI DR. EXAMPLE BIN AHMAD',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: TZ_REF,
    bodyText: 'Terdapat permohonan cuti dari: DR. EXAMPLE BIN AHMAD pada 15-12-2026.\n\nSila log masuk ke Sistem E-Cuti di Portal Staf untuk maklumat lanjut.'
  },
  patternB_supported: {
    messageId: 'msg-b-1', threadId: 'th-b', subject: 'PERMOHONAN CUTI STAFF EXAMPLE',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: TZ_REF,
    bodyText: 'Terdapat permohonan cuti dari : STAFF EXAMPLE pada 17-12-2026 yang memerlukan tindakan.\n\nPermohonan ini telah disokong oleh pegawai terlibat.'
  },
  patternC_information_only: {
    messageId: 'msg-c-1', threadId: 'th-c', subject: 'PERMOHONAN CUTI STAFF EXAMPLE',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: TZ_REF,
    bodyText: 'Terdapat permohonan cuti dari: STAFF EXAMPLE pada 17-12-2026.\n\nUntuk makluman pihak tuan/puan sahaja.'
  },
  amendment_info_only_bilingual: {
    messageId: 'msg-amend-1', threadId: 'th-amend', subject: 'PERMOHONAN CUTI STAFF EXAMPLE',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: '2026-12-10T02:00:00.000Z',
    bodyText: 'Terdapat permohonan cuti dari: STAFF EXAMPLE pada 06-12-2026.\n\nUntuk makluman pihak tuan/puan sahaja.\n\nThere is an application leave from: STAFF EXAMPLE on 06-12-2026.\n\nFor your information only.'
  },
  patternD_approved: {
    messageId: 'msg-d-1', threadId: 'th-d', subject: 'PERMOHONAN CUTI DR. EXAMPLE BIN AHMAD',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: TZ_REF,
    bodyText: 'Permohonan Cuti anda pada tarikh 22-12-2026 TELAH DILULUSKAN.'
  },
  patternD_approved_english: {
    messageId: 'msg-d-en-1', threadId: 'th-d-en', subject: 'PERMOHONAN CUTI DR. EXAMPLE BIN AHMAD',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: TZ_REF,
    bodyText: 'Your Application Leave on 22-12-2026 WAS APPROVED.'
  },
  patternE_emergency: {
    messageId: 'msg-e-1', threadId: 'th-e', subject: 'PERMOHONAN CUTI KECEMASAN DR. EXAMPLE',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: TZ_REF,
    bodyText: 'Terdapat permohonan cuti kecemasan dari: DR. EXAMPLE pada 22-11-2026.\n\nUntuk penyokong, hanya makluman sahaja. Tidak perlu sebarang tindakan.\n\nUntuk kelulusan, sila log masuk ke Sistem E-Cuti.'
  },
  patternF_ctr_application: {
    messageId: 'msg-f-1', threadId: 'th-f', subject: 'PERMOHONAN CTR (CUTI MENGAMBIL PEPERIKSAAN) OLEH STAFF EXAMPLE',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: '2026-11-10T01:00:00.000Z',
    bodyText: 'Terdapat permohonan CTR (CUTI MENGAMBIL PEPERIKSAAN) dari STAFF EXAMPLE bermula pada tarikh 18-11-26 sehingga 18-11-26 yang memerlukan tindakan pengesahan.'
  },
  patternG_ctr_approved: {
    messageId: 'msg-g-1', threadId: 'th-g', subject: 'PERMOHONAN CTR (CUTI MENGAMBIL PEPERIKSAAN) OLEH STAFF EXAMPLE',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: '2026-11-12T01:00:00.000Z',
    bodyText: 'STAFF EXAMPLE, permohonan CTR (CUTI MENGAMBIL PEPERIKSAAN) anda bermula pada tarikh 18-11-2026 sehingga 18-11-2026 TELAH DILULUSKAN.'
  },
  html_bilingual_info_only: {
    messageId: 'msg-html-1', threadId: 'th-html', subject: 'PERMOHONAN CUTI STAFF EXAMPLE',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: '2026-12-10T02:00:00.000Z',
    bodyText: '',
    bodyHtml: '<html><head><style>.x{color:red}</style></head><body><p>Terdapat permohonan cuti dari: <b>STAFF EXAMPLE</b> pada 06-12-2026.</p><p>Untuk makluman pihak tuan/puan sahaja.</p><p>There is an application leave from: STAFF EXAMPLE on 06-12-2026.</p><p>For your information only.</p></body></html>'
  },
  whitespace_and_slash_dates: {
    messageId: 'msg-ws-1', threadId: 'th-ws', subject: 'PERMOHONAN CUTI DR. EXAMPLE BIN AHMAD',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: TZ_REF,
    bodyText: '   Terdapat   permohonan   cuti   dari :   DR. EXAMPLE BIN AHMAD   pada   15/12/2026.   \n\nSila log masuk ke Sistem E-Cuti.'
  },
  two_digit_year: {
    messageId: 'msg-2y-1', threadId: 'th-2y', subject: 'PERMOHONAN CUTI DR. EXAMPLE',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: '2026-11-10T01:00:00.000Z',
    bodyText: 'Terdapat permohonan cuti dari: DR. EXAMPLE pada 05-12-26.'
  },
  ambiguous_two_digit_year: {
    messageId: 'msg-amb-y-1', threadId: 'th-amb-y', subject: 'PERMOHONAN CUTI DR. EXAMPLE',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: '2026-12-01T01:00:00.000Z',
    bodyText: 'Terdapat permohonan cuti dari: DR. EXAMPLE pada 05-12-99.'
  },
  invalid_date: {
    messageId: 'msg-inv-1', threadId: 'th-inv', subject: 'PERMOHONAN CUTI DR. EXAMPLE',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: TZ_REF,
    bodyText: 'Terdapat permohonan cuti dari: DR. EXAMPLE pada 31-02-2026.'
  },
  unknown_template: {
    messageId: 'msg-unk-1', threadId: 'th-unk', subject: 'MAKLUMAN SISTEM',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: TZ_REF,
    bodyText: 'Ini adalah mesej ujian sistem tanpa format permohonan cuti yang dikenali.'
  },
  quoted_earlier_approval: {
    messageId: 'msg-quote-1', threadId: 'th-quote', subject: 'PERMOHONAN CUTI STAFF EXAMPLE',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: TZ_REF,
    bodyText: 'Terdapat permohonan cuti dari: STAFF EXAMPLE pada 17-12-2026.\n\nUntuk makluman pihak tuan/puan sahaja.\n\nOn Mon, 1 Dec 2026 at 10:00, E-Cuti <ecuti-notify@example.unisza.edu.my> wrote:\n> Permohonan Cuti anda pada tarikh 17-12-2026 TELAH DILULUSKAN.'
  },
  negated_approval_phrase: {
    messageId: 'msg-neg-1', threadId: 'th-neg', subject: 'PERMOHONAN CUTI STAFF EXAMPLE',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: TZ_REF,
    bodyText: 'Permohonan Cuti anda pada tarikh 22-12-2026 BELUM DILULUSKAN. Sila tunggu keputusan.'
  },
  conditional_approval_phrase: {
    messageId: 'msg-cond-1', threadId: 'th-cond', subject: 'PERMOHONAN CUTI STAFF EXAMPLE',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: TZ_REF,
    bodyText: 'Jika permohonan Cuti anda pada tarikh 22-12-2026 TELAH DILULUSKAN, sila maklum kepada pejabat.'
  },
  bilingual_mismatch: {
    messageId: 'msg-mis-1', threadId: 'th-mis', subject: 'PERMOHONAN CUTI STAFF EXAMPLE',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: TZ_REF,
    bodyText: 'Terdapat permohonan cuti dari: STAFF EXAMPLE pada 17-12-2026.\n\nUntuk makluman pihak tuan/puan sahaja.\n\nThere is an application leave from: STAFF EXAMPLE on 18-12-2026.\n\nFor your information only.'
  },
  info_only_with_approval: {
    messageId: 'msg-info-appr-1', threadId: 'th-info-appr', subject: 'PERMOHONAN CUTI STAFF EXAMPLE',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: TZ_REF,
    bodyText: 'Permohonan Cuti anda pada tarikh 22-12-2026 TELAH DILULUSKAN.\n\nUntuk makluman pihak tuan/puan sahaja.'
  },
  ctr_range_multi_day: {
    messageId: 'msg-ctr-range', threadId: 'th-ctr-range', subject: 'PERMOHONAN CTR (KURSUS KHAS) OLEH STAFF EXAMPLE',
    from: 'ecuti-notify@example.unisza.edu.my', notificationTimestamp: '2026-12-01T01:00:00.000Z',
    bodyText: 'Terdapat permohonan CTR (KURSUS KHAS) dari STAFF EXAMPLE bermula pada tarikh 20-12-2026 sehingga 22-12-2026 yang memerlukan tindakan pengesahan.'
  }
};

module.exports = { fixtures };
