#!/usr/bin/env node
// Predecessor -> candidate migration check (maintainer-only; excluded from npm via package.json "files").
// Usage: node scripts/release/migration-check.mjs <predecessorVersion> <candidate.tgz>
// Installs the predecessor from the real npm registry into an isolated HOME/npm prefix, installs it into a
// disposable consumer project, adds owner data, runs the predecessor's real `ukit update` against a local
// registry serving the candidate tarball, verifies the result, then rolls back to the predecessor and re-verifies.
// Prints PASS/FAIL per check; exit 0 only when all pass. Tmp dirs are left in place (never deleted).
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG = '@ngockhoale/ukit';
const SELF = fileURLToPath(import.meta.url);
const run = (cmd, args, { cwd, env, timeout = 600000 } = {}) => {
  const r = spawnSync(cmd, args, { cwd, env, input: '', encoding: 'utf8', timeout, maxBuffer: 64 << 20 });
  return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};

function manifestOf(tgz) {
  const r = spawnSync('tar', ['-xOf', tgz, 'package/package.json'], { encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) throw new Error(`cannot read package.json from ${tgz}`);
  return JSON.parse(r.stdout);
}

if (process.argv[2] === '--serve') {
  const [file] = process.argv.slice(3);
  const buf = fs.readFileSync(file);
  const manifest = manifestOf(file);
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url.endsWith('.tgz')) { res.setHeader('content-type', 'application/octet-stream'); res.end(buf); return; }
    if (url === `/${PKG}`) {
      const dist = {
        tarball: `http://127.0.0.1:${server.address().port}/${path.basename(file)}`,
        shasum: crypto.createHash('sha1').update(buf).digest('hex'),
        integrity: `sha512-${crypto.createHash('sha512').update(buf).digest('base64')}`,
      };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ name: PKG, 'dist-tags': { latest: manifest.version }, versions: { [manifest.version]: { ...manifest, dist } } }));
      return;
    }
    res.statusCode = 404; res.end('{}');
  });
  server.listen(0, '127.0.0.1', () => process.stdout.write(`${server.address().port}\n`));
} else {
  process.exitCode = await main(process.argv.slice(2));
}

async function main([pred, tgzArg]) {
  if (!pred || !tgzArg) { console.error('usage: migration-check.mjs <predecessorVersion> <candidate.tgz>'); return 2; }
  const tgz = path.resolve(tgzArg);
  const cand = manifestOf(tgz).version;
  if (cand === pred) { console.error(`candidate version ${cand} equals predecessor — bump the version before checking`); return 2; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-migration-check-'));
  const home = path.join(tmp, 'home'); const prefix = path.join(tmp, 'prefix'); const proj = path.join(tmp, 'proj');
  for (const d of [home, prefix, proj]) fs.mkdirSync(d, { recursive: true });
  const npmrcLocal = path.join(tmp, 'npmrc-local'); const npmrcDefault = path.join(tmp, 'npmrc-default');
  fs.writeFileSync(npmrcDefault, '');
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), npm_config_prefix: prefix, NPM_CONFIG_USERCONFIG: npmrcDefault, CI: '1',
    npm_config_cache: path.join(tmp, 'npm-cache'), PATH: `${path.join(prefix, 'bin')}${path.delimiter}${process.env.PATH}` };
  delete env.CLAUDE_PROJECT_DIR;
  const ukit = (args, e = env) => run('ukit', args, { cwd: proj, env: e });
  const results = [];
  const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${String(detail).replace(/\s+/g, ' ').slice(0, 240)}` : ''}`); };
  const p = (...s) => path.join(proj, ...s);
  const read = (f) => { try { return fs.readFileSync(p(f), 'utf8'); } catch { return ''; } };
  console.log(`[migration-check] ${pred} -> ${cand} (${tgz}); tmp=${tmp}`);

  const reg = spawn(process.execPath, [SELF, '--serve', tgz], { stdio: ['ignore', 'pipe', 'inherit'], timeout: 3600000 });
  try {
    const port = await new Promise((res, rej) => { reg.once('error', rej); reg.stdout.once('data', (d) => res(Number(String(d).trim()))); });
    fs.writeFileSync(npmrcLocal, `@ngockhoale:registry=http://127.0.0.1:${port}/\n`);

    let r = run('npm', ['install', '-g', `${PKG}@${pred}`], { env });
    check('predecessor-installed-from-registry', r.status === 0, r.out.slice(-150));
    if (r.status !== 0) return 1;
    run('git', ['init', '-q'], { cwd: proj, env });
    fs.mkdirSync(p('src'), { recursive: true });
    fs.writeFileSync(p('package.json'), '{"name":"consumer-fixture","version":"0.0.0"}\n');
    fs.writeFileSync(p('src', 'app.js'), 'export const answer = 42;\n');
    r = ukit(['install']);
    check('predecessor-project-install', r.status === 0, r.out.slice(-150));

    // Owner data
    fs.appendFileSync(p('CLAUDE.md'), '\n## OWNER-CLAUDE-SENTINEL\nUser rule kept.\n');
    fs.mkdirSync(p('.claude'), { recursive: true });
    const localSettings = { permissions: { allow: ['Bash(echo OWNER-SETTING-SENTINEL:*)'] }, ownerKey: 'OWNER-SETTING-SENTINEL' };
    fs.writeFileSync(p('.claude', 'settings.local.json'), `${JSON.stringify(localSettings, null, 2)}\n`);
    fs.mkdirSync(p('docs'), { recursive: true });
    fs.appendFileSync(p('docs', 'MEMORY.md'), '\n- OWNER-MEMORY-SENTINEL-42 decision record\n');
    // Extended owner state: custom skill/playbooks, config edits, memory record, active mission + STOP.
    const SKILL = '---\nname: owner-custom\ndescription: OWNER-SKILL-SENTINEL\n---\nOWNER-SKILL-SENTINEL body\n';
    const PLAYBOOK = '# owner-playbook\n\nOWNER-PLAYBOOK-SENTINEL steps.\n';
    fs.mkdirSync(p('.claude', 'skills', 'owner-custom'), { recursive: true });
    fs.writeFileSync(p('.claude', 'skills', 'owner-custom', 'SKILL.md'), SKILL);
    fs.mkdirSync(p('.ukit', 'playbooks'), { recursive: true });
    fs.writeFileSync(p('.ukit', 'playbooks', 'owner-playbook.md'), PLAYBOOK); // project tier (src/core/userPlaybooks.js)
    fs.mkdirSync(path.join(home, '.ukit', 'playbooks'), { recursive: true });
    fs.writeFileSync(path.join(home, '.ukit', 'playbooks', 'owner-home-playbook.md'), PLAYBOOK); // user tier, isolated HOME
    const cfgPath = p('.ukit', 'storage', 'config.json');
    let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch { /* */ }
    cfg.orchestration = { ...(cfg.orchestration ?? {}), maxConcurrentSubagents: 4 };
    cfg.modelRoles = { ...(cfg.modelRoles ?? {}), ownerRole: 'OWNER-MODEL-SENTINEL' };
    fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
    fs.writeFileSync(cfgPath, `${JSON.stringify(cfg, null, 2)}\n`);
    const memText = 'OWNER-RECALL-SENTINEL always run yarn lint before commit in consumer-fixture';
    r = ukit(['memory', 'propose', memText]);
    const memId = /Proposed (\S+)/.exec(r.out)?.[1];
    if (memId) r = ukit(['memory', 'approve', memId]);
    check('seed-memory-record', Boolean(memId) && r.status === 0, `${memId} ${r.out.slice(-100)}`);
    const GOAL = 'Ship OWNER-MISSION-GOAL-SENTINEL billing export';
    r = ukit(['mission', 'capture', GOAL]); check('seed-mission-capture', r.status === 0, r.out.slice(-120));
    r = ukit(['mission', 'capture', 'STOP']); check('seed-mission-stop', r.status === 0, r.out.slice(-120));
    let restoreShown = false; let restoreN = 0; // restore dedupes per session, so each call uses a fresh session key
    const restoreOut = () => ukit(['mission', 'restore', '--session', `mc-${++restoreN}`]).out;
    console.log('N/A release grant/authorization: no project-level grant file in the v4 runtime (worktree allocation authorization is run-owned, not owner-seeded)');
    const snap = {
      '.claude/skills/owner-custom/SKILL.md': () => read('.claude/skills/owner-custom/SKILL.md'),
      '.ukit/playbooks/owner-playbook.md': () => read('.ukit/playbooks/owner-playbook.md'),
      'home playbook': () => { try { return fs.readFileSync(path.join(home, '.ukit', 'playbooks', 'owner-home-playbook.md'), 'utf8'); } catch { return ''; } },
      '.claude/settings.local.json': () => read('.claude/settings.local.json'),
      'docs/MEMORY.md': () => read('docs/MEMORY.md'), 'src/app.js': () => read('src/app.js'),
    };
    const before = Object.fromEntries(Object.entries(snap).map(([k, f]) => [k, f()]));
    const cfgOwnerOk = () => { try { const c = JSON.parse(read('.ukit/storage/config.json')); return c.orchestration?.maxConcurrentSubagents === 4 && c.modelRoles?.ownerRole === 'OWNER-MODEL-SENTINEL'; } catch { return false; } };
    const userState = (label) => {
      const changed = Object.keys(snap).filter((k) => snap[k]() !== before[k]);
      check(`${label}-owner-files-byte-identical`, changed.length === 0, changed.join(','));
      check(`${label}-config-edits-preserved`, cfgOwnerOk(), read('.ukit/storage/config.json').slice(0, 120));
      // `mission restore` dedupes an unchanged context per mission (returns a short "unchanged" line), so the first
      // restore must show goal + STOP; later ones may be that dedupe line, backed by recall of both prompts.
      const rs = restoreOut();
      const full = rs.includes('OWNER-MISSION-GOAL-SENTINEL') && /OWNER STOP|\[STOPPED\]/.test(rs);
      if (!restoreShown) restoreShown = full;
      const rcl = ukit(['mission', 'recall', 'STOP']).out; const rcg = ukit(['mission', 'recall', 'billing']).out;
      check(`${label}-mission-restore-goal-and-stop`, (full || (restoreShown && /context unchanged since last restore/.test(rs))) && rcl.includes('"P-2"') && rcg.includes('"P-1"'), rs.slice(0, 160));
      const rc = ukit(['memory', 'recall', 'OWNER-RECALL-SENTINEL yarn lint before commit']);
      check(`${label}-memory-recall-finds-record`, rc.out.includes('OWNER-RECALL-SENTINEL'), rc.out.slice(0, 160));
    };
    const ownerOk = () => ({
      claude: read('CLAUDE.md').includes('OWNER-CLAUDE-SENTINEL'),
      localSettings: read('.claude/settings.local.json').includes('OWNER-SETTING-SENTINEL') && (() => { try { JSON.parse(read('.claude/settings.local.json')); return true; } catch { return false; } })(),
      memory: read('docs/MEMORY.md').includes('OWNER-MEMORY-SENTINEL-42'),
      src: read('src/app.js').includes('answer = 42'),
    });
    const owner = (label) => { const o = ownerOk(); check(`${label}-owner-data-preserved`, Object.values(o).every(Boolean), JSON.stringify(o)); };

    // Update via the predecessor's real updater
    r = ukit(['update'], { ...env, NPM_CONFIG_USERCONFIG: npmrcLocal });
    check('update-exit-0', r.status === 0, r.out.slice(-200));
    const gv = (() => { try { return JSON.parse(fs.readFileSync(path.join(prefix, 'lib', 'node_modules', PKG, 'package.json'), 'utf8')).version; } catch { return null; } })();
    check('global-is-candidate', gv === cand, `${gv} vs ${cand}`);
    let inst = null; try { inst = JSON.parse(read('.claude/ukit/.ukit/install.json')); } catch { /* */ }
    check('install-json-version-candidate', inst?.version === cand, inst?.version);
    owner('update');
    const pkgFiles = new Set(spawnSync('tar', ['-tf', tgz], { encoding: 'utf8', timeout: 60000, maxBuffer: 64 << 20 }).stdout.split('\n'));
    const needed = ['.claude/ukit/runtime/mission/language.mjs', '.claude/ukit/runtime/hook-span.mjs', '.claude/ukit/runtime/playbook-reply.mjs']
      .filter((f) => pkgFiles.has(`package/template_project/${f}`));
    check('candidate-runtime-files-present', needed.length > 0 && needed.every((f) => fs.existsSync(p(f))), needed.join(','));
    let settings = null; try { settings = JSON.parse(read('.claude/settings.json')); } catch { /* */ }
    check('settings-json-valid', Boolean(settings?.hooks));
    const missing = [];
    for (const g of Object.values(settings?.hooks ?? {}).flat()) for (const h of g.hooks ?? []) {
      for (const m of String(h.command ?? '').matchAll(/(?:\$CLAUDE_PROJECT_DIR|"\$CLAUDE_PROJECT_DIR")\/?"?(\.claude\/[^\s"']+)/g)) if (!fs.existsSync(p(m[1]))) missing.push(m[1]);
    }
    check('settings-hooks-reference-existing-files', settings && missing.length === 0, missing.slice(0, 5).join(','));
    // CLAUDE.md is merge-managed (UKit sections may refresh): owner section must survive; afterwards it must be stable.
    check('update-claude-md-owner-section-preserved', read('CLAUDE.md').includes('## OWNER-CLAUDE-SENTINEL\nUser rule kept.'));
    snap['CLAUDE.md'] = () => read('CLAUDE.md'); before['CLAUDE.md'] = read('CLAUDE.md');
    userState('update');
    const hookCmds = () => { try { return Object.values(JSON.parse(read('.claude/settings.json')).hooks ?? {}).flat().flatMap((g) => (g.hooks ?? []).map((h) => `${g.matcher ?? ''}|${h.command}`)); } catch { return null; } };
    const dupes = (a) => (a ? a.length - new Set(a).size : -1);
    const runtimeDirs = () => fs.readdirSync(p('.claude', 'ukit')).filter((d) => fs.statSync(p('.claude', 'ukit', d)).isDirectory()).sort().join(',');
    check('update-no-duplicate-hooks', dupes(hookCmds()) === 0, `dupes=${dupes(hookCmds())}`);
    // Idempotency: second update changes nothing owner-owned.
    const hooksAfter1 = JSON.stringify(hookCmds()); const dirsAfter1 = runtimeDirs();
    r = ukit(['update'], { ...env, NPM_CONFIG_USERCONFIG: npmrcLocal });
    check('idempotent-second-update-exit-0', r.status === 0, r.out.slice(-200));
    userState('idempotent');
    check('idempotent-hooks-and-runtime-unchanged', JSON.stringify(hookCmds()) === hooksAfter1 && runtimeDirs() === dirsAfter1, runtimeDirs());
    r = ukit(['doctor']); check('idempotent-doctor-ok', r.status === 0, r.out.slice(-150));
    // Interrupted upgrade: documented fault seam (src/core/installJournal.js, UKIT_TEST_FAULT_AT) aborts after the
    // 'apply' checkpoint is durable, leaving install.journal.json in-progress; the rerun must recover.
    const journalFile = p('.claude', 'ukit', '.ukit', 'install.journal.json');
    const journalStatus = () => { try { return JSON.parse(fs.readFileSync(journalFile, 'utf8')).status; } catch { return null; } };
    r = ukit(['update'], { ...env, NPM_CONFIG_USERCONFIG: npmrcLocal, UKIT_TEST_FAULT_AT: 'apply' });
    check('interrupted-update-left-in-progress-journal', journalStatus() === 'in-progress', `exit=${r.status} journal=${journalStatus()} ${r.out.slice(-120)}`);
    r = ukit(['update'], { ...env, NPM_CONFIG_USERCONFIG: npmrcLocal });
    check('recovery-update-exit-0', r.status === 0, r.out.slice(-200));
    check('recovery-journal-complete-or-cleared', journalStatus() === null || journalStatus() === 'complete', journalStatus());
    userState('recovery');
    check('recovery-single-runtime-no-duplicate-hooks', dupes(hookCmds()) === 0 && runtimeDirs() === dirsAfter1 && JSON.stringify(hookCmds()) === hooksAfter1, `dupes=${dupes(hookCmds())} dirs=${runtimeDirs()}`);
    r = ukit(['doctor']); check('recovery-doctor-ok', r.status === 0, r.out.slice(-150));
    r = run('node', ['.claude/ukit/index/refresh-index.mjs'], { cwd: proj, env }); check('recovery-index-build', r.status === 0, r.out.slice(-150));
    r = ukit(['doctor']); check('doctor-ok', r.status === 0, r.out.slice(-150));
    r = run('node', ['.claude/ukit/index/refresh-index.mjs'], { cwd: proj, env }); check('index-build', r.status === 0, r.out.slice(-150));
    r = ukit(['mission', 'status']); check('mission-status', r.status === 0, r.out.slice(-150));

    // Rollback: supported path = reinstall predecessor globally, then `ukit install` in the project.
    r = run('npm', ['install', '-g', `${PKG}@${pred}`], { env });
    check('rollback-global-reinstall', r.status === 0, r.out.slice(-150));
    r = ukit(['install']); check('rollback-project-install-exit-0', r.status === 0, r.out.slice(-200));
    try { inst = JSON.parse(read('.claude/ukit/.ukit/install.json')); } catch { inst = null; }
    check('rollback-install-json-version-predecessor', inst?.version === pred, inst?.version);
    owner('rollback');
    r = ukit(['doctor']); check('rollback-doctor-ok', r.status === 0, r.out.slice(-150));
    r = run('node', ['.claude/ukit/index/refresh-index.mjs'], { cwd: proj, env }); check('rollback-index-build', r.status === 0, r.out.slice(-150));
  } finally { reg.kill(); if (!process.env.UKIT_MIGRATION_KEEP_TMP) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ } } }
  const failed = results.filter((x) => !x).length;
  console.log(`[migration-check] ${failed === 0 ? 'PASS' : 'FAIL'} (${results.length - failed}/${results.length})`);
  return failed === 0 ? 0 : 1;
}
