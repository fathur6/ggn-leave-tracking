#!/usr/bin/env node
'use strict';
/**
 * Lightweight repository secret scan for public GitHub publication.
 * Checks tracked/working files for credential material, private clasp config
 * and accidentally committed production identifiers / personal data patterns.
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const skipDirs = new Set(['.git', 'node_modules', 'coverage']);
const forbiddenFileNames = new Set(['.clasp.json', '.clasprc.json', '.env', 'application_default_credentials.json']);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skipDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const patterns = [
  { name: 'Google API key', re: /AIza[0-9A-Za-z_-]{35}/ },
  { name: 'OAuth access token', re: /ya29\.[0-9A-Za-z_-]{20,}/ },
  { name: 'OAuth refresh token', re: /1\/\/0[0-9A-Za-z_-]{20,}/ },
  { name: 'Private key block', re: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'Google OAuth client secret assignment', re: /GOOGLE_CLIENT_SECRET\s*[=:]\s*["']?[A-Za-z0-9_-]{12,}/ },
  { name: 'Long Google spreadsheet-like id (possible production id)', re: /\b1[A-Za-z0-9_-]{42,}[A-Za-z0-9]\b/ },
  { name: 'Long Apps Script project-like id', re: /\b1[A-Za-z0-9_-]{55,}[A-Za-z0-9]\b/ }
];

const allowPlaceholders = [
  'YOUR_APPS_SCRIPT_PROJECT_ID',
  'YOUR_SPREADSHEET_ID',
  'test-spreadsheet'
];

let failures = 0;
const files = walk(root);
for (const file of files) {
  const rel = path.relative(root, file);
  const base = path.basename(file);
  // Ignored local config files (.clasp.json etc.) are checked against git-tracked files below.
  if (forbiddenFileNames.has(base)) continue;
  // Skip binary files and the scan script itself.
  if (rel === path.join('scripts', 'secret-scan.js')) continue;
  const ext = path.extname(file);
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.xlsx', '.zip'].includes(ext.toLowerCase())) continue;
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { continue; }
  if (text.indexOf('\0') !== -1) continue;
  for (const p of patterns) {
    const matches = text.match(new RegExp(p.re.source, p.re.flags.includes('g') ? p.re.flags : p.re.flags + 'g'));
    if (matches) {
      const real = matches.filter(m => !allowPlaceholders.some(a => m.includes(a)));
      if (real.length) {
        console.error('POSSIBLE SECRET (' + p.name + ') in ' + rel + ': ' + real[0].slice(0, 12) + '…');
        failures++;
      }
    }
  }
}

// Ensure local clasp/env artefacts are not tracked by git (when inside a git repo).
let isGitRepo = false;
try {
  const tracked = execSync('git ls-files', { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  isGitRepo = true;
  for (const f of tracked) {
    if (f === '.clasp.json' || f === '.clasprc.json' || f.startsWith('.env')) {
      console.error('SENSITIVE FILE TRACKED: ' + f);
      failures++;
    }
  }
} catch (e) { /* not a git repo */ }
if (!isGitRepo) {
  for (const file of files) {
    if (forbiddenFileNames.has(path.basename(file))) {
      console.error('FORBIDDEN FILE: ' + path.relative(root, file));
      failures++;
    }
  }
}

if (failures) {
  console.error('Secret scan FAILED with ' + failures + ' finding(s).');
  process.exit(1);
}
console.log('Secret scan passed: ' + files.length + ' files checked, no credential material or forbidden configuration found.');
