/**
 * StaffMatcher — deterministic staff identity resolution.
 * Order: staff number/external identity → exact official name → verified alias/display name
 * → verified email → approximate suggestion for manual review only.
 * Never auto-creates staff identities.
 */

const TITLE_TOKENS_ = [
  'PM', 'DR', 'DRS', 'DRA', 'PROF', 'MADYA', 'ASSOC', 'ASSOCIATE', 'HAJI', 'HAJJAH', 'HJ', 'HJH',
  'TUAN', 'PUAN', 'ENCIK', 'CIK', 'MR', 'MRS', 'MS', 'IR', 'TS', 'DATUK', 'DATO', 'SIR', 'MADAM',
  'USTAZ', 'USTAZAH', 'EN', 'PN'
];

function normaliseName_(value) {
  let text = normaliseUnicode_(value);
  text = stripDiacritics_(text).toUpperCase();
  text = text.replace(/[^A-Z0-9]+/g, ' ').trim();
  return text.replace(/\s+/g, ' ');
}

function stripLeadingTitles_(normalised) {
  const tokens = normaliseName_(normalised).split(' ').filter(Boolean);
  while (tokens.length > 1 && TITLE_TOKENS_.indexOf(tokens[0]) !== -1) {
    tokens.shift();
  }
  return tokens.join(' ');
}

function nameVariants_(value) {
  const full = normaliseName_(value);
  const stripped = stripLeadingTitles_(full);
  const variants = [];
  if (full) variants.push(full);
  if (stripped && stripped !== full) variants.push(stripped);
  return variants;
}

function levenshtein_(a, b) {
  const s = String(a || '');
  const t = String(b || '');
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  let prev = [];
  for (let j = 0; j <= t.length; j++) prev[j] = j;
  for (let i = 1; i <= s.length; i++) {
    const cur = [i];
    for (let j = 1; j <= t.length; j++) {
      const cost = s.charAt(i - 1) === t.charAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[t.length];
}

function nameSimilarity_(a, b) {
  const va = nameVariants_(a);
  const vb = nameVariants_(b);
  let best = 0;
  va.forEach(function (x) {
    vb.forEach(function (y) {
      if (!x || !y) return;
      const maxLen = Math.max(x.length, y.length);
      const ratio = 1 - levenshtein_(x, y) / maxLen;
      const tax = x.split(' ');
      const tbx = y.split(' ');
      const setB = {};
      tbx.forEach(function (tok) { setB[tok] = true; });
      const shared = tax.filter(function (tok) { return setB[tok]; }).length;
      const jaccard = shared / Math.max(tax.length, tbx.length);
      const score = Math.max(ratio, jaccard * 0.95);
      if (score > best) best = score;
    });
  });
  return best;
}

function matchStaffRows_(staffRows, aliasRows, rawName, extras) {
  const opts = extras || {};
  const activeStaff = (staffRows || []).filter(function (s) { return s && isTruthy_(s.active) !== false && clean_(s.active) !== 'false'; });
  const result = {
    matchedStaffId: null,
    method: null,
    confidence: 0,
    candidates: [],
    ambiguous: false,
    suggestedStaffId: null
  };
  const staffById = {};
  activeStaff.forEach(function (s) { staffById[clean_(s.staff_id)] = s; });

  // 1. Verified official staff number / external identity
  const targetNumber = clean_(opts.staffNumber || '').toLowerCase();
  if (targetNumber) {
    const byNumber = activeStaff.filter(function (s) { return clean_(s.staff_number).toLowerCase() === targetNumber; });
    if (byNumber.length === 1) {
      result.matchedStaffId = clean_(byNumber[0].staff_id);
      result.method = 'STAFF_NUMBER';
      result.confidence = 1;
      return result;
    }
    if (byNumber.length > 1) {
      result.ambiguous = true;
      result.candidates = byNumber.map(function (s) { return { staffId: clean_(s.staff_id), displayName: clean_(s.display_name || s.full_name), score: 1, method: 'STAFF_NUMBER' }; });
      return result;
    }
  }

  const inputVariants = nameVariants_(rawName);
  if (!inputVariants.length) return result;

  function uniqueMatches(matches) {
    const seen = {};
    const out = [];
    matches.forEach(function (m) {
      const id = clean_(m.staffId);
      if (!seen[id]) {
        seen[id] = true;
        out.push(m);
      }
    });
    return out;
  }

  // 2. Exact official name match (includes normalised title-prefix variants)
  let matches = [];
  activeStaff.forEach(function (s) {
    const officialVariants = nameVariants_(s.full_name);
    const exact = inputVariants.some(function (v) { return officialVariants.indexOf(v) !== -1; });
    if (exact) {
      matches.push({ staffId: clean_(s.staff_id), displayName: clean_(s.display_name || s.full_name), score: 1, method: 'OFFICIAL_NAME' });
    }
  });
  matches = uniqueMatches(matches);
  if (matches.length === 1) {
    result.matchedStaffId = matches[0].staffId;
    result.method = matches[0].method;
    result.confidence = 1;
    return result;
  }
  if (matches.length > 1) {
    result.ambiguous = true;
    result.candidates = matches;
    return result;
  }

  // 3. Exact normalised verified alias / display name
  matches = [];
  (aliasRows || []).forEach(function (a) {
    if (!isTruthy_(a.verified)) return;
    const staff = staffById[clean_(a.staff_id)];
    if (!staff) return;
    const aliasName = clean_(a.alias_name) || clean_(a.normalised_alias);
    const aliasVariants = nameVariants_(aliasName);
    const exact = inputVariants.some(function (v) { return aliasVariants.indexOf(v) !== -1; });
    if (exact) {
      matches.push({ staffId: clean_(staff.staff_id), displayName: clean_(staff.display_name || staff.full_name), score: 0.99, method: 'ALIAS' });
    }
  });
  activeStaff.forEach(function (s) {
    const displayVariants = nameVariants_(s.display_name);
    const exact = displayVariants.length && inputVariants.some(function (v) { return displayVariants.indexOf(v) !== -1; });
    if (exact) {
      matches.push({ staffId: clean_(s.staff_id), displayName: clean_(s.display_name || s.full_name), score: 0.98, method: 'DISPLAY_NAME' });
    }
  });
  matches = uniqueMatches(matches);
  if (matches.length === 1) {
    result.matchedStaffId = matches[0].staffId;
    result.method = matches[0].method;
    result.confidence = matches[0].score;
    return result;
  }
  if (matches.length > 1) {
    result.ambiguous = true;
    result.candidates = matches;
    return result;
  }

  // 4. Verified email identity
  const targetEmail = clean_(opts.email || '').toLowerCase();
  if (targetEmail) {
    const byEmail = activeStaff.filter(function (s) { return clean_(s.email).toLowerCase() === targetEmail; });
    if (byEmail.length === 1) {
      result.matchedStaffId = clean_(byEmail[0].staff_id);
      result.method = 'EMAIL';
      result.confidence = 0.97;
      return result;
    }
    if (byEmail.length > 1) {
      result.ambiguous = true;
      result.candidates = byEmail.map(function (s) { return { staffId: clean_(s.staff_id), displayName: clean_(s.display_name || s.full_name), score: 0.97, method: 'EMAIL' }; });
      return result;
    }
  }

  // 5. Approximate suggestions — manual review only, never auto-match.
  const scored = activeStaff.map(function (s) {
    const score = Math.max(nameSimilarity_(rawName, s.full_name), nameSimilarity_(rawName, s.display_name));
    return { staffId: clean_(s.staff_id), displayName: clean_(s.display_name || s.full_name), score: Math.round(score * 100) / 100, method: 'APPROXIMATE' };
  }).filter(function (c) { return c.score >= 0.72; }).sort(function (a, b) { return b.score - a.score; });
  if (scored.length) {
    result.candidates = scored.slice(0, 5);
    result.suggestedStaffId = scored[0].staffId;
    if (scored.length > 1 && scored[0].score - scored[1].score < 0.08) result.ambiguous = true;
  }
  return result;
}

function matchStaffInDb_(ss, rawName, extras) {
  const staff = readTable_(ss, 'Staff');
  const aliases = readTable_(ss, 'Staff_Aliases');
  return matchStaffRows_(staff, aliases, rawName, extras);
}
