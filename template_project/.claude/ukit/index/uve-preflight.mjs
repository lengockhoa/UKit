// UVE environment preflight: pure checks for known release-verify environment failures.
// Failures are ENVIRONMENT errors (class: 'environment'), never test failures.
import fs from 'node:fs';
import net from 'node:net';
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

/** Nested copies of the source tree inside itself: the root's absolute path re-created under the root
 *  (copy with a full path). Same-named package folders (dist/, app/) are legitimate and never reported. */
// KEEP (test-only export): uvePreflightEnvironmentClasses.test.js pins the single-segment root rule.
export function nestedSourceCopies(rootDir) {
  const root = path.resolve(rootDir);
  const found = [];
  const rel = root.replace(/^[A-Za-z]:/, '').replace(/^[\\/]+/, '');
  // A one-segment root (/app in a container) re-created under itself is an ordinary folder
  // (Next.js/Rails app/), not a copy made with an absolute path: need at least two segments.
  if (rel.split(/[\\/]/).filter(Boolean).length < 2) return found;
  if (fs.existsSync(path.join(root, rel))) found.push(rel.split(/[\\/]/)[0]);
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
  add('nested-source-copy', nested.length === 0, `nested copy of the source tree inside the root: ${nested.join(', ')}`, 'ask the owner to confirm it is a stray copy before removing it (copy the tree into an empty target, never with its absolute path), then re-run');

  let isLink = false;
  try { isLink = fs.lstatSync(path.join(root, 'node_modules')).isSymbolicLink(); } catch { /* absent */ }
  add('node-modules-symlink', !isLink, 'node_modules is a symlink', 'install real dependencies in this tree (yarn install --frozen-lockfile); do not symlink node_modules');

  const norm = root.replace(/\\/g, '/');
  add('root-not-tmp', !(norm === '/tmp' || norm.startsWith('/tmp/') || norm === '/private/tmp' || norm.startsWith('/private/tmp/')), `root ${root} is under /tmp`, 'use a worktree outside /tmp (e.g. a dedicated release dir on a real volume)');
  return res;
}

// KEEP (test-only export): covered by uvePreflight.test.js as the failing-checks view of checkVerifyEnvironment.
export const environmentFailures = (rootDir) => checkVerifyEnvironment(rootDir).filter((c) => !c.ok);

// ---------------------------------------------------------------- what the project says its tests need

const SERVICE_TIMEOUT_MS = 1500;
const reachable = (host, port, timeoutMs) => new Promise((resolve) => {
  const sock = net.connect({ host, port });
  const done = (ok) => { sock.destroy(); resolve(ok); };
  sock.setTimeout(timeoutMs, () => done(false));
  sock.once('connect', () => done(true));
  sock.once('error', () => done(false));
});

/**
 * `"requires": { "env": ["DATABASE_URL", "TZ=UTC"], "services": ["127.0.0.1:5432"] }` in .ukit/storage/test-batches.json,
 * checked before the first test starts. A check that cannot be performed (unreadable config, unknown kind, malformed
 * entry) is a failure, never a pass. Values of environment variables are never put in the result.
 */
export async function checkRequirements(rootDir, { env = process.env, timeoutMs = SERVICE_TIMEOUT_MS } = {}) {
  const file = path.join(path.resolve(rootDir), '.ukit/storage/test-batches.json');
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return []; raw = ''; }
  const fail = (id, detail, remedy) => ({ id, ok: false, detail, remedy, class: 'environment' });
  const notRun = (id, why) => fail(id, `required check was not performed: ${why}`, 'fix .ukit/storage/test-batches.json');
  let config;
  try { config = JSON.parse(raw); } catch { return [notRun('project-config', '.ukit/storage/test-batches.json is not readable JSON')]; }
  const requires = config?.requires;
  if (requires === undefined) return [];
  if (!requires || typeof requires !== 'object' || Array.isArray(requires)) return [notRun('requires', '"requires" is not an object')];
  const jobs = [];
  for (const [kind, list] of Object.entries(requires)) {
    if (!['env', 'services'].includes(kind) || !Array.isArray(list)) { jobs.push(notRun(`requires.${kind}`, `unknown kind or not a list (known: env, services)`)); continue; }
    for (const entry of list) {
      if (kind === 'env') {
        const [, name, want] = /^([A-Za-z_][A-Za-z0-9_]*)(?:=(.*))?$/s.exec(String(entry)) ?? [];
        const id = `env:${name ?? '?'}`;
        if (!name) jobs.push(notRun(id, 'an env entry is "NAME" or "NAME=value"'));
        else if (!env[name]) jobs.push(fail(id, `environment variable ${name} is not set`, `set ${name} before running the tests`));
        else if (want !== undefined && env[name] !== want) jobs.push(fail(id, `environment variable ${name} differs from the value this project declares`, `set ${name} to the value in .ukit/storage/test-batches.json`));
        else jobs.push({ id, ok: true });
      } else {
        const [, host, port] = /^(?:\[?([^\]\s]+?)\]?):(\d{1,5})$/.exec(String(entry)) ?? [];
        const id = `service:${host ? `${host}:${port}` : '?'}`;
        if (!host || Number(port) < 1 || Number(port) > 65535) jobs.push(notRun(id, 'a service entry is "host:port"'));
        else jobs.push(reachable(host, Number(port), timeoutMs).then((ok) => (ok ? { id, ok } : fail(id, `nothing answers at ${host}:${port}`, 'start the service, then rerun'))));
      }
    }
  }
  return Promise.all(jobs);
}
