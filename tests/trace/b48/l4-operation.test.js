// @test-size large
// b48 lane 4 on the packed, installed UKit: one operation with its input, result and effect (task claims), a managed file that a newer
// package no longer ships, what a host cannot do or see, and where the A33/A34 evidence reaches (V5-13, V5-15). Cases: 4.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeCheck } from './l5-cargo.js';
import { commitAll, mkBase, packPrefix, project, readJson, REPO, sha256, ukit, write } from './l5-installed.js';

const S = 'sess-one'; const RETIRED = '.claude/ukit/runtime/handoff-queue.mjs'; // removed from the package by the lean change of this branch
const FILES = {
  'package.json': '{"name":"shop","type":"module","scripts":{"test":"node --test"}}\n',
  '.gitignore': '.claude/\n.codex/\n.agents/\n.omp/\n.ukit/\n.cache/\nCLAUDE.md\nAGENTS.md\nPROJECT_IMPORTANT.md\ndocs/\n',
  'src/price.js': 'export const discount = (price, percent) => price - price * percent;\n', 'src/label.js': "export const label = (n) => `${n} USD`;\n",
  'tests/price.test.js': "import { test } from 'node:test'; import assert from 'node:assert';\nimport { discount } from '../src/price.js';\ntest('discount', () => assert.equal(discount(100, 10), 90));\n",
};
let base; let prefix; let seed; let n = 0;
beforeAll(() => { base = mkBase('operation'); prefix = packPrefix(base); seed = project(base, 'seed', FILES, prefix); commitAll(seed); }, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
const fresh = (from = seed) => { const root = path.join(base, `p${n += 1}`); fs.cpSync(from, root, { recursive: true, verbatimSymlinks: true }); return root; };
const mission = (root, ...args) => { const r = ukit(prefix, root, ['mission', ...args]); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
const close = (root) => closeCheck({ mission: (_, a) => mission(root, ...a) }, root);
const runtime = (root, ...args) => { const r = spawnSync(process.execPath, ['.claude/ukit/runtime/resumable-run.mjs', ...args], { cwd: root, encoding: 'utf8', env: prefix.env, timeout: 60_000 }); return { code: r.status, body: JSON.parse(r.stdout) }; };
/** An edit as the host makes it: every PreToolUse command of the installed settings, the write when none refuses, then PostToolUse. */
function edit(root, rel, text) {
  const file = path.join(root, rel); const input = { session_id: S, cwd: root, tool_name: 'Edit', tool_use_id: `e${n += 1}`, tool_input: { file_path: file, old_string: fs.readFileSync(file, 'utf8'), new_string: text } };
  const hooks = (event) => (readJson(path.join(root, '.claude/settings.json')).hooks[event] ?? []).filter((g) => !g.matcher || new RegExp(`^(?:${g.matcher})$`).test('Edit')).flatMap((g) => g.hooks)
    .map((h) => spawnSync(h.command, { cwd: root, shell: true, encoding: 'utf8', timeout: 60_000, env: { ...prefix.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ hook_event_name: event, ...input }) }));
  const no = hooks('PreToolUse').filter((r) => r.status === 2 || /"permissionDecision"\s*:\s*"deny"|"decision"\s*:\s*"block"/.test(r.stdout)); if (no.length) return no.map((r) => `${r.stdout}${r.stderr}`).join('\n');
  fs.writeFileSync(file, text); hooks('PostToolUse'); return null;
}
const table = (rows) => `# Handoff Task Index\n\n| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|----|-------|----------|------|--------|-------|----------|------|\n${rows.map(([id, st]) => `| ${id} | t | P1 | S | ${st} | - | r | tasks/${id}.md |`).join('\n')}\n`;

describe.skipIf(process.platform === 'win32')('b48 l4: installed operations', () => {
  it('V5-13:270 a claim takes a task and an owner, answers granted or who holds it, and the next ordinary edit is let through or refused by it', () => {
    const root = fresh(); write(root, 'docs/AI_HANDOFF/INDEX.md', table([['TASK-001', 'in_progress'], ['TASK-002', 'ready']])); write(root, 'docs/AI_HANDOFF/RUN.md', 'Command: handoff-fullstack\nGoal: all\nPhase: I2\n');
    for (const [id, f] of [['TASK-001', 'src/label.js'], ['TASK-002', 'src/price.js']]) write(root, `docs/AI_HANDOFF/tasks/${id}.md`, `# ${id}\n- Status: ready\n- Files: ${f}\n`);
    const claim = (id, who) => runtime(root, 'claim', '.', id, '--owner', who); const fixed = FILES['src/price.js'].replace('* percent;', '* percent / 100;');
    expect(claim('TASK-001', 'main:sess-two')).toMatchObject({ code: 0, body: { ok: true, claim: { owner: 'main:sess-two' } } });
    const refused = edit(root, 'src/price.js', fixed); expect(refused).toMatch(/claim/i); expect(fs.readFileSync(path.join(root, 'src/price.js'), 'utf8')).toBe(FILES['src/price.js']);
    // a usable diagnostic: the refusal names the operation that helps, and a held task names its holder
    expect(claim('TASK-001', `main:${S}`)).toMatchObject({ code: 3, body: { ok: false, reason: 'active-claim', claim: { owner: 'main:sess-two' } } });
    expect(claim('TASK-002', `main:${S}`)).toMatchObject({ code: 0, body: { ok: true } }); expect(edit(root, 'src/price.js', fixed)).toBe(null); expect(spawnSync('npm', ['test'], { cwd: root, env: prefix.env, encoding: 'utf8' }).status).toBe(0);
    // and giving it back has the opposite effect
    expect(runtime(root, 'release', '.', 'TASK-002', '--owner', `main:${S}`).code).toBe(0); expect(edit(root, 'src/price.js', `${fixed}// more\n`)).toMatch(/claim/i);
  }, 180_000);

  it('V5-13:319 a retirement that was not observed yet stays open with exactly what it needs, and closes once the update was really seen', () => {
    // the predecessor: the same package while it still shipped the file
    const older = path.join(base, 'older'); fs.cpSync(path.join(prefix.pkg, '..'), path.join(older, '@ngockhoale'), { recursive: true, verbatimSymlinks: true }); const old = { ...prefix, pkg: path.join(older, '@ngockhoale/ukit') };
    write(old.pkg, `template_project/${RETIRED}`, 'export const queue = 1;\n'); expect(fs.existsSync(path.join(prefix.pkg, 'template_project', RETIRED))).toBe(false);
    const root = project(base, 'retire', FILES, old); const there = () => fs.existsSync(path.join(root, RETIRED)); expect(there()).toBe(true);
    write(root, '.claude/ukit/runtime/mine.mjs', 'export const mine = 1;\n'); expect(mission(root, 'capture', `After the update ${RETIRED} must be gone.`).code).toBe(0); const needs = 'an update of this project with the package that no longer ships the file';
    const none = mission(root, 'verify', 'all', 'test', `unavailable: ${needs}`); expect(none).toMatchObject({ code: 1, out: expect.stringContaining('unavailable-evidence') });
    const open = () => { const c = close(root); return [c.verdict, mission(root, 'close-check').out.includes(`not observed yet: ${needs}`)]; }; expect(open()).toEqual(['not-closable', true]);
    // the check itself says no while the file is there, and that is not a pass either
    const check = `test ! -e ${RETIRED}`; expect(mission(root, 'verify', 'all', 'test', check, '--run').code).toBe(1); expect(close(root).verdict).toBe('not-closable');
    expect(ukit(prefix, root, ['install']).status).toBe(0); expect([there(), fs.existsSync(path.join(root, '.claude/ukit/runtime/mine.mjs'))]).toEqual([false, true]); expect(close(root).verdict).toBe('not-closable'); // done, but still not observed
    expect(mission(root, 'verify', 'all', 'test', check, '--run').code).toBe(0); expect(close(root).verdict).toBe('closable'); expect(open()[1]).toBe(false);
  }, 240_000);

  it('V5-15:095 what a host cannot check or carry out during a narrow fix is named for that host, and the unseen part is never counted as done', () => {
    const out = ukit(prefix, seed, ['doctor', '--conformance']).stdout; const status = (host, kind) => new RegExp(`${host} · ${kind}: (.*)$`, 'm').exec(out)?.[1];
    expect(status('codex', 'host-enforced')).toMatch(/^degraded \(no PreToolUse hook surface; .+\)$/); expect(status('codex', 'state-checked')).toMatch(/^degraded \(no Stop hook; .+\)$/); for (const h of ['claude-code', 'omp']) for (const k of ['host-enforced', 'state-checked']) expect(status(h, k), h).toMatch(/^enforced /);
    // the statement is true of what was installed: the Codex files register no hook, the other two do
    const hooks = JSON.stringify(readJson(path.join(seed, '.claude/settings.json')).hooks); expect(hooks).toContain('post-edit-verify'); expect(fs.existsSync(path.join(seed, '.omp/hooks/pre/ukit-bridge.js'))).toBe(true);
    const codex = fs.readdirSync(path.join(seed, '.codex')).filter((f) => /^(config\.toml|hooks\.json)$/.test(f)).map((f) => fs.readFileSync(path.join(seed, '.codex', f), 'utf8')).join('\n'); expect(codex).not.toMatch(/post-edit-verify|PreToolUse|\[hooks/);
    const root = fresh(); const as = (host, ...args) => { const r = ukit(prefix, root, ['mission', ...args], { UKIT_HOST: host }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
    as('codex', 'capture', 'Fix the discount in src/price.js and reuse label from src/label.js.'); fs.writeFileSync(path.join(root, 'src/price.js'), FILES['src/price.js'].replace('* percent;', '* percent / 100;'));
    const why = 'Codex runs no hook after an edit, so this edit was not checked by the host'; expect(as('codex', 'verify', 'all', 'test', `unknown: ${why}`).code).toBe(1); expect(as('codex', 'close-check')).toMatchObject({ code: 1, out: expect.stringContaining(`not observed yet: ${why}`) });
    // what can be observed on that host is a run of the check itself
    expect(as('codex', 'verify', 'all', 'test', 'npm test', '--run', '--files', 'src/price.js').code).toBe(0); expect(as('codex', 'close-check').out).not.toContain('not observed yet');
  }, 180_000);

  it('V5-13:387 the A33 and A34 records are read at the scope they really cover, and this machine shows its own part again', () => {
    const at = (f) => readJson(path.join(REPO, 'docs/release/evidence', f)); const a33 = at('v5-b48-l3-a33.json'); const a34 = at('v5-b48-l5-platform-cells.json'); const shipped = readJson(path.join(REPO, 'prebuilds/manifest.json')).targets;
    // A33: one platform, two published predecessors, really updated to the candidate
    expect(a33.platform).toMatch(/^darwin arm64/); const step = (k, l) => a33[k].steps.find((s) => s.label === l); expect(['work', 'old'].map((k) => step(k, 'predecessor version').out.trim())).toEqual(['ukit 5.2.83', 'ukit 3.10.4']); for (const k of ['work', 'old']) { expect(step(k, 'interrupted update').observed.signal).toBe('SIGKILL'); expect(step(k, 'retry').exit).toBe(0); }
    // A34: every shipped target was run on its own platform with the binary that is shipped now; what was not run is listed
    const cells = a34.runs.map((r) => /^PASS (\S+) node v(\S+) package (\w{12}) binary (\w{12})/.exec(r.output)).filter(Boolean); for (const c of cells) expect(shipped[c[1]].sha256.slice(0, 12), c[1]).toBe(c[4]);
    const seen = new Set(cells.map((c) => c[1])); const missing = Object.keys(shipped).filter((k) => !seen.has(k)); expect(missing.sort()).toEqual(['win32-arm64', 'win32-x64']); // Windows ran elsewhere: CI jobs with the same binaries but not with this package, and the record says that itself
    for (const j of ['windows-latest', 'windows-11-arm']) expect(a34.runs.some((r) => r.output.startsWith(`PASS ${j} / node 22`) && r.output.includes('commit 81cdce9c')), j).toBe(true); expect(a34.notCovered.find((x) => x.startsWith('Windows from this package'))).toMatch(/commit 81cdce9c, whose eight prebuilt binaries are byte-identical/); expect(a34.notCovered.some((x) => /real x64 hardware/.test(x))).toBe(true);
    for (const k of missing) expect(sha256(path.join(REPO, 'prebuilds', shipped[k].path ?? `${k}/ukit-native.exe`)), k).toBe(shipped[k].sha256)
    // here and now: an update over an earlier install without a Rust compiler, with the shipped program for this platform
    const key = `${process.platform}-${process.arch}`; const target = Object.keys(shipped).find((k) => k.startsWith(key)); const bin = path.join(base, 'nobuild'); fs.mkdirSync(bin); for (const t of ['cargo', 'rustc']) fs.writeFileSync(path.join(bin, t), '#!/bin/sh\necho called >> "$0.log"\nexit 1\n', { mode: 0o755 });
    const root = fresh(); write(root, '.claude/skills/mine/SKILL.md', '---\nname: mine\ndescription: d\n---\nkeep\n'); const r = ukit(prefix, root, ['install'], { PATH: `${bin}${path.delimiter}${process.env.PATH}` }); expect(r.status).toBe(0);
    expect(fs.readdirSync(bin).filter((f) => f.endsWith('.log'))).toEqual([]); expect(fs.readFileSync(path.join(root, '.claude/skills/mine/SKILL.md'), 'utf8')).toContain('keep'); if (target) { const m = readJson(path.join(root, '.claude/ukit/native/manifest.json')); expect(shipped[m.platform].sha256).toBe(m.sha256); expect(sha256(path.join(root, '.claude/ukit/native/ukit-native'))).toBe(m.sha256); }
  }, 180_000);
});
