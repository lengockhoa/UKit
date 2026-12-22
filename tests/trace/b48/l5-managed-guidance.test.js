// @test-size large
// b48 lane 5: managed Skills and Playbooks in a really packed and installed UKit: what selects them, who owns them,
// where they are validated, and when a claim about them may count (V5-16).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FILES, planFor, TARGET } from './l5-cargo.js';
import { commitAll, mkBase, packPrefix, project, readJson, REPO, sha256, ukit, write } from './l5-installed.js';
import { ledger, tree } from './l5-update.js';

let base; let prefix; let seed; let n = 0;
beforeAll(() => {
  base = mkBase('guide'); prefix = packPrefix(base);
  seed = project(base, 'seed', { ...FILES, 'package.json': '{"name":"app","type":"module"}\n', 'src/a.js': 'export const alphaOne = () => 1;\n' }, prefix);
  commitAll(seed);
}, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
const fresh = () => { const root = path.join(base, `g${n += 1}`); fs.cpSync(seed, root, { recursive: true, verbatimSymlinks: true }); return root; };
const helper = (root, name, ...args) => { const r = spawnSync(process.execPath, [path.join(root, '.claude/ukit/index', name), ...args], { cwd: root, env: prefix.env, encoding: 'utf8', timeout: 60_000 }); return { code: r.status, out: r.stdout, err: r.stderr }; };
const mission = (root, ...args) => { const r = ukit(prefix, root, ['mission', ...args]); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
const close = (root) => { const r = mission(root, 'close-check', '--json'); return JSON.parse(r.out.slice(r.out.indexOf('{'), r.out.lastIndexOf('}') + 1)); };
const SKILL = '.claude/skills/rust/SKILL.md'; const playbook = (id) => path.join(prefix.env.HOME, '.ukit/playbooks', `${id}.md`);
/** The same package with one change, as a separate prefix sharing the isolated home. */
function altered(change) { const pkg = path.join(base, `p${n += 1}`, 'ukit'); fs.cpSync(prefix.pkg, pkg, { recursive: true }); change(pkg); return { ...prefix, pkg }; }

describe('b48 l5: managed Skills and Playbooks', () => {
  it('V5-16:091 the prompt that selects a playbook, the lines it prints, its exit code and the state it writes are all observable', () => {
    const root = fresh(); const state = path.join(root, '.claude/ukit/skill-router-state.json'); const before = tree(root);
    expect(fs.existsSync(state)).toBe(false);
    const hit = helper(root, 'route-task.mjs', 'fix the crash in src/a.js when alphaOne throws');
    expect(hit.code).toBe(0);
    expect(hit.out).toMatch(/^playbook: bug-fix\b/m);
    const block = /<ukit-playbook id="bug-fix"[^>]*>([\s\S]*?)<\/ukit-playbook>/.exec(hit.out);
    const steps = fs.readFileSync(playbook('bug-fix'), 'utf8').match(/^\d+\. .*$/gm);
    expect(steps.length).toBeGreaterThan(2); expect(block[1]).toContain(steps[0]);
    expect(readJson(state).routeSummary).toMatchObject({ playbookId: 'bug-fix', workflowPolicySource: 'user' });
    // the only side effects are UKit's own route state, never the project's or the managed files
    const after = tree(root); const changed = Object.keys({ ...before, ...after }).filter((f) => before[f] !== after[f]);
    expect(changed.filter((f) => !/^(\.claude\/ukit\/[\w-]+(cache|state)\.json|\.ukit\/|\.cache\/)/.test(f))).toEqual([]);
    const plain = fresh(); const none = helper(plain, 'route-task.mjs', 'thanks');
    expect(none.code).toBe(0); expect(none.out).not.toContain('<ukit-playbook');
    expect(readJson(path.join(plain, '.claude/ukit/skill-router-state.json')).routeSummary.playbookId ?? null).toBe(null);
  }, 120_000);

  it('V5-16:096 a package whose Skill is missing or whose target leaves the project is refused before install or update writes a managed file', () => {
    const cases = [
      [(pkg) => fs.rmSync(path.join(pkg, 'template_project', SKILL)), /rust-skill.*missing or unreadable template/s],
      [(pkg) => { const f = path.join(pkg, 'manifests/platform.full.yaml'); const t = fs.readFileSync(f, 'utf8'); expect(t.split(`sourceTemplate: ${SKILL}`).length).toBe(2); fs.writeFileSync(f, t.replace(`sourceTemplate: ${SKILL}`, `sourceTemplate: ../${SKILL}`)); }, /Manifest validation failed.*path traversal/s],
    ];
    const home = () => Object.fromEntries(fs.readdirSync(path.dirname(playbook('x'))).map((f) => [f, sha256(path.join(path.dirname(playbook('x')), f))]));
    for (const [change, why] of cases) {
      const bad = altered(change); const root = fresh(); fs.rmSync(path.join(root, '.claude/skills/delivery/SKILL.md'));
      const before = tree(root); const books = home();
      const again = ukit(bad, root, ['install']);
      expect(again.status).not.toBe(0); expect(`${again.stdout}${again.stderr}`).toMatch(why);
      expect(tree(root)).toEqual(before); expect(home()).toEqual(books);
      const empty = project(base, `e${n += 1}`, { 'src/a.js': 'export const a = 1;\n' });
      expect(ukit(bad, empty, ['install']).status).not.toBe(0);
      expect(fs.existsSync(path.join(empty, '.claude'))).toBe(false); expect(fs.existsSync(path.join(empty, 'CLAUDE.md'))).toBe(false);
      expect(ukit(prefix, root, ['install']).status).toBe(0);
      expect(fs.existsSync(path.join(root, '.claude/skills/delivery/SKILL.md'))).toBe(true);
    }
  }, 240_000);

  it('V5-16:099 the package owns the managed text and the owner owns a playbook they edited; an edit of managed text is set aside and named, never adopted', () => {
    const root = fresh(); const file = path.join(root, SKILL); const source = path.join(prefix.pkg, 'template_project', SKILL); const canonical = sha256(source);
    // every adapter reads the one canonical file, not a copy of its own
    expect(fs.realpathSync(path.join(root, '.codex/skills/rust/SKILL.md'))).toBe(fs.realpathSync(file));
    const own = playbook('bug-fix'); const seedText = fs.readFileSync(own, 'utf8'); const other = playbook('refactor'); const otherText = fs.readFileSync(other, 'utf8');
    try {
      fs.writeFileSync(own, `${seedText}\nOwner step.\n`); fs.rmSync(other);
      fs.appendFileSync(file, '\n## Team note\n\nMeasured here: parser tests take 2 s.\n'); const edited = fs.readFileSync(file, 'utf8');
      const r = ukit(prefix, root, ['install']); expect(r.status).toBe(0);
      expect(fs.readFileSync(own, 'utf8')).toBe(`${seedText}\nOwner step.\n`);
      expect(`${r.stdout}${r.stderr}`).toMatch(/Kept your edited user playbooks.*playbooks\/bug-fix\.md/);
      expect(fs.readFileSync(other, 'utf8')).toBe(otherText);
      // the edited copy did not become the Skill, and what was written into it is not lost
      expect(sha256(file)).toBe(canonical); expect(sha256(source)).toBe(canonical); expect(sha256(path.join(REPO, 'template_project', SKILL))).toBe(canonical);
      expect(r.stdout).toMatch(/Replaced managed file\(s\) you edited.*\.claude\/skills\/rust\/SKILL\.md/);
      const kept = path.join(root, '.claude/ukit/.ukit/backups/.claude/skills/rust'); const baks = fs.readdirSync(kept);
      expect(baks).toHaveLength(1); expect(fs.readFileSync(path.join(kept, baks[0]), 'utf8')).toBe(edited);
      expect(ledger(root).files.some((e) => e.p === SKILL)).toBe(true);
    } finally { fs.writeFileSync(own, seedText); fs.writeFileSync(other, otherText); }
  }, 180_000);

  it('V5-16:292 V5-16:296 a claimed Skill refresh stays open with the exact missing check until the installed file is seen to match its source', () => {
    const root = fresh();
    write(root, 'check-skill.mjs', `import fs from 'node:fs';\nprocess.exit(fs.existsSync('${SKILL}') && fs.readFileSync('${SKILL}').equals(fs.readFileSync(${JSON.stringify(path.join(prefix.pkg, 'template_project', SKILL))})) ? 0 : 1);\n`);
    fs.rmSync(path.join(root, SKILL)); commitAll(root);
    mission(root, 'capture', 'Restore the managed rust Skill in this project.');
    const cmd = 'node check-skill.mjs';
    const claim = mission(root, 'verify', 'all', 'test', cmd);
    expect(claim.code).toBe(1); expect(claim.out).toContain(`no passing run of \`${cmd}\` is recorded`); expect(claim.out).toContain(`ukit mission verify all test ${cmd} --run`);
    expect(close(root)).toMatchObject({ verdict: 'not-closable', requirements: { satisfied: 0 } });
    expect(mission(root, 'verify', 'all', 'test', cmd, '--run').code).not.toBe(0);
    const open = close(root); expect(open.verdict).toBe('not-closable'); expect(open.items.join('\n')).toContain('R-1');
    expect(ukit(prefix, root, ['install']).status).toBe(0);
    // the effect is there now, but it still counts only once it is observed
    expect(close(root).verdict).toBe('not-closable');
    expect(mission(root, 'verify', 'all', 'test', cmd, '--run').code).toBe(0);
    expect(close(root)).toMatchObject({ verdict: 'closable', requirements: { satisfied: 1 } });
  }, 180_000);

  it('V5-16:097 a Rust plan and a component finding are reused while their evidence is unchanged and made again when it changes', () => {
    const root = fresh(); const cache = path.join(root, '.claude/ukit/verify-context-cache.json');
    const first = planFor(root, TARGET); expect(first.commands).toContain('cargo test --features fast -p core-lib parser');
    // mark the stored finding: a run that prints the mark reused it, one that does not derived it again
    const stored = readJson(cache); for (const e of [stored, ...stored.entries]) if (e.result) e.result.notes = ['stored finding']; fs.writeFileSync(cache, JSON.stringify(stored));
    expect(planFor(root, TARGET)).toMatchObject({ commands: first.commands, notes: 'stored finding' });
    write(root, 'crates/core/Cargo.toml', FILES['crates/core/Cargo.toml'].replace('fast = []\n', ''));
    const renewed = planFor(root, TARGET); expect(renewed.notes).not.toContain('stored finding'); expect(renewed.commands.some((c) => c.includes('--features'))).toBe(false);

    const facts = JSON.parse(helper(root, 'project-intel.mjs', 'collect').out); const at = path.join(base, `facts${n += 1}.json`);
    for (const c of facts.components) c.finding = `read ${c.path}`; fs.writeFileSync(at, JSON.stringify(facts));
    const found = () => Object.fromEntries(JSON.parse(helper(root, 'project-intel.mjs', 'refresh', at).out).components.filter((c) => c.path.startsWith('crates/')).map((c) => [c.path, c.finding ?? null]));
    expect(found()).toEqual({ 'crates/app': 'read crates/app', 'crates/core': 'read crates/core', 'crates/other': 'read crates/other' });
    fs.appendFileSync(path.join(root, TARGET), '// changed\n');
    expect(found()).toEqual({ 'crates/app': 'read crates/app', 'crates/core': null, 'crates/other': 'read crates/other' });
  }, 120_000);
});
