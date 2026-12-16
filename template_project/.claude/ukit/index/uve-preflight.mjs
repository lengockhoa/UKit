// UVE environment preflight: pure checks for known release-verify environment failures.
// Failures are ENVIRONMENT errors (class: 'environment'), never test failures.
import fs from 'node:fs';
import path from 'node:path';

// Managed instructions AND managed configuration (settings.json, config.yml, ...) can carry unrendered tokens.
const MANAGED_TEXT_RE = /\.(md|json|ya?ml|toml)$/;
function walkManaged(dir, out = [], depth = 0) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    // .claude/worktrees holds whole checkouts (incl. unrendered templates), not this tree's mirror.
    if (e.isDirectory()) { if (e.name !== 'node_modules' && !(depth === 0 && e.name === 'worktrees')) walkManaged(p, out, depth + 1); } else if (MANAGED_TEXT_RE.test(e.name)) out.push(p);
  }
  return out;
}

// Generated index artifacts UVE planning reads (loadIndex): missing any of them means a half-built index.
const GENERATED_INDEX_FILES = Object.freeze(['meta.json', 'imports.json', 'files.json']);

const pkgName = (dir) => { try { const n = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))?.name; return typeof n === 'string' && n ? n : null; } catch { return null; } };

/** Nested copies of the source tree inside itself: the root's absolute path re-created under the root
 *  (copy with a full path), or a top-level directory that is the same package (cp -R into an existing dir). */
function nestedSourceCopies(rootDir) {
  const root = path.resolve(rootDir);
  const found = [];
  const rel = root.replace(/^[A-Za-z]:/, '').replace(/^[\\/]+/, '');
  if (rel && fs.existsSync(path.join(root, rel))) found.push(rel.split(/[\\/]/)[0]);
  const name = pkgName(root);
  if (name) {
    let entries = [];
    try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { /* unreadable root */ }
    for (const e of entries) if (e.isDirectory() && e.name !== 'node_modules' && e.name !== '.git' && !found.includes(e.name) && pkgName(path.join(root, e.name)) === name) found.push(e.name);
  }
  return found;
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

  const bad = walkManaged(path.join(root, '.claude')).filter((f) => { try { return PLACEHOLDER_RE.test(fs.readFileSync(f, 'utf8')); } catch { return false; } });
  add('unresolved-placeholders', bad.length === 0, `unresolved ${PLACEHOLDER_TEXT} in: ${bad.slice(0, 5).map((f) => path.relative(root, f)).join(', ')}`, 'rerender instructions (node scripts/docs/render-instructions.mjs) or rerun `ukit install`');

  for (const f of ['CLAUDE.md', 'AGENTS.md']) add(`root-${f}`, exists(f), `root ${f} is missing`, 'render root instructions (node scripts/docs/render-instructions.mjs)');

  add('ukit-config', exists('.ukit/storage/config.json'), '.ukit/storage/config.json is missing', 'rerun `ukit install` to create runtime config');
  add('tests-map', exists('.cache/index/tests-map.json'), '.cache/index/tests-map.json is missing', 'run `node .claude/ukit/index/refresh-index.mjs`');
  const missingGen = GENERATED_INDEX_FILES.filter((f) => !exists(`.cache/index/${f}`));
  add('index-generated', missingGen.length === 0, `generated index files missing: ${missingGen.map((f) => `.cache/index/${f}`).join(', ')}`, 'run `node .claude/ukit/index/refresh-index.mjs`');

  const nested = nestedSourceCopies(root);
  add('nested-source-copy', nested.length === 0, `nested copy of the source tree inside the root: ${nested.join(', ')}`, 'remove the nested copy (copy the tree into an empty target, never with its absolute path) and re-run');

  let isLink = false;
  try { isLink = fs.lstatSync(path.join(root, 'node_modules')).isSymbolicLink(); } catch { /* absent */ }
  add('node-modules-symlink', !isLink, 'node_modules is a symlink', 'install real dependencies in this tree (yarn install --frozen-lockfile); do not symlink node_modules');

  const norm = root.replace(/\\/g, '/');
  add('root-not-tmp', !(norm === '/tmp' || norm.startsWith('/tmp/') || norm === '/private/tmp' || norm.startsWith('/private/tmp/')), `root ${root} is under /tmp`, 'use a worktree outside /tmp (e.g. a dedicated release dir on a real volume)');
  return res;
}

// KEEP (test-only export): covered by uvePreflight.test.js as the failing-checks view of checkVerifyEnvironment.
export const environmentFailures = (rootDir) => checkVerifyEnvironment(rootDir).filter((c) => !c.ok);
