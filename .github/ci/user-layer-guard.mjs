// CI-only (not packaged): hash the real User Layer before/after the test steps and fail on any diff.
//   node .github/ci/user-layer-guard.mjs snapshot <file>
//   node .github/ci/user-layer-guard.mjs verify <file>
// Covers ~/.ukit and the Documents "UKit Support" dir via the OS-native home (USERPROFILE on Windows).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [mode, file] = process.argv.slice(2);
if (!['snapshot', 'verify'].includes(mode) || !file) {
  console.error('usage: user-layer-guard.mjs <snapshot|verify> <file>');
  process.exit(2);
}

const home = os.homedir();
const roots = [path.join(home, '.ukit'), path.join(home, 'Documents', 'UKit Support')];

function walk(dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.isFile()) out.push(p);
  }
}

function snapshot() {
  const lines = [];
  for (const root of roots) {
    const files = [];
    walk(root, files);
    lines.push(`${root} exists=${fs.existsSync(root)} files=${files.length}`);
    for (const f of files) {
      lines.push(`${path.relative(home, f)}\t${crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')}`);
    }
  }
  return lines.join('\n') + '\n';
}

const current = snapshot();
if (mode === 'snapshot') {
  fs.writeFileSync(file, current);
  console.log(`[user-layer-guard] snapshot: ${current.split('\n').length - 1} lines (home=${home})`);
} else {
  const before = fs.readFileSync(file, 'utf8');
  if (before !== current) {
    console.error('[user-layer-guard] USER LAYER CHANGED during tests');
    console.error('--- before\n' + before + '--- after\n' + current);
    process.exit(1);
  }
  console.log('[user-layer-guard] User Layer identical before/after');
}
