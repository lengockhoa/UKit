// UVE environment preflight: pure checks for known release-verify environment failures.
// Failures are ENVIRONMENT errors (class: 'environment'), never test failures.
import fs from 'node:fs';
import path from 'node:path';

function walkMd(dir, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') walkMd(p, out); } else if (e.name.endsWith('.md')) out.push(p);
  }
  return out;
}

// Built without the literal token: the installer renders project-name tokens in every template file.
const PLACEHOLDER_TEXT = ['{', '{ project.name }', '}'].join('');
export const PLACEHOLDER_RE = /\{\{\s*project\.name\s*\}\}/;

export function checkVerifyEnvironment(rootDir) {
  const root = path.resolve(rootDir);
  const exists = (rel) => fs.existsSync(path.join(root, rel));
  const res = [];
  const add = (id, ok, detail, remedy) => res.push({ id, ok, detail: ok ? 'ok' : detail, remedy: ok ? '' : remedy, class: ok ? null : 'environment' });

  add('claude-mirror', exists('.claude') && fs.statSync(path.join(root, '.claude')).isDirectory(), '.claude mirror is missing', 'run `ukit install` or render the .claude mirror from template_project');

  const bad = walkMd(path.join(root, '.claude')).filter((f) => { try { return PLACEHOLDER_RE.test(fs.readFileSync(f, 'utf8')); } catch { return false; } });
  add('unresolved-placeholders', bad.length === 0, `unresolved ${PLACEHOLDER_TEXT} in: ${bad.slice(0, 5).map((f) => path.relative(root, f)).join(', ')}`, 'rerender instructions (node scripts/docs/render-instructions.mjs) or rerun `ukit install`');

  for (const f of ['CLAUDE.md', 'AGENTS.md']) add(`root-${f}`, exists(f), `root ${f} is missing`, 'render root instructions (node scripts/docs/render-instructions.mjs)');

  add('ukit-config', exists('.ukit/storage/config.json'), '.ukit/storage/config.json is missing', 'rerun `ukit install` to create runtime config');
  add('tests-map', exists('.cache/index/tests-map.json'), '.cache/index/tests-map.json is missing', 'run `node .claude/ukit/index/refresh-index.mjs`');

  let isLink = false;
  try { isLink = fs.lstatSync(path.join(root, 'node_modules')).isSymbolicLink(); } catch { /* absent */ }
  add('node-modules-symlink', !isLink, 'node_modules is a symlink', 'install real dependencies in this tree (yarn install --frozen-lockfile); do not symlink node_modules');

  const norm = root.replace(/\\/g, '/');
  add('root-not-tmp', !(norm === '/tmp' || norm.startsWith('/tmp/') || norm === '/private/tmp' || norm.startsWith('/private/tmp/')), `root ${root} is under /tmp`, 'use a worktree outside /tmp (e.g. a dedicated release dir on a real volume)');
  return res;
}

// KEEP (test-only export): covered by uvePreflight.test.js as the failing-checks view of checkVerifyEnvironment.
export const environmentFailures = (rootDir) => checkVerifyEnvironment(rootDir).filter((c) => !c.ok);
