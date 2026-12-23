// @test-size light
// Codex, omp and Claude Code work from the accepted revision of one rule file, with Codex as the configured Director.
// LIVE: v5-b48-l3-master-revision-hosts.json. DRIVE: the shipped capture command, hook and store. Cases: 1
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { cli, hook, load, say, setConfig, status } from './_l3-drive.js';

const cap = load('master-revision-hosts'); const HOSTS = ['codex', 'omp', 'claude']; const DIRECTOR = { engine: 'codex', model: null };
const turn = (h, n) => cap.turns.find((t) => t.label === `${h} ${n}`); const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const X = { told: {}, director: {} };
beforeAll(async () => {
  const a = await setup('a'); const rules = (n) => { const s = `# Rules, revision ${n}\n- Put the comment "rev-${n}" above every new function.\n`; fs.mkdirSync(path.join(a.projectRoot, 'docs'), { recursive: true }); fs.writeFileSync(path.join(a.projectRoot, 'docs/accepted.md'), s); return s; };
  setConfig(a, { orchestration: { director: DIRECTOR } });
  X.one = rules(1); await cli(a, 'capture', '--master', 'docs/accepted.md');
  for (const h of HOSTS) await hook({ ...a, sessionKey: `s-${h}` }, { hook_event_name: 'UserPromptSubmit', ukit_harness: h, prompt: `Follow docs/accepted.md and add ${h}One() to src/${h}.js.` });
  X.two = rules(2); X.revise = await cli(a, 'capture', '--master', 'docs/accepted.md');
  for (const h of HOSTS) {
    const c = { ...a, sessionKey: `s-${h}` }; X.told[h] = String((await say(c, `Follow docs/accepted.md and add ${h}Two() to src/${h}.js.`)).stdout);
    await hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: `${h}-w`, ukit_harness: h, tool_input: { description: `${h}-w`, subagent_type: 'feature-implementer', prompt: `Add ${h}Two() to src/${h}.js` } });
    X.director[h] = status(c).dispatches.at(-1).director;
  }
  X.masters = fs.readFileSync(path.join(a.projectRoot, '.ukit/storage/mission', a.missionId, 'journal.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((p) => p.masterFile);
});
afterAll(() => cleanRoots());

describe('b48 lane 3: three hosts use the accepted revision', () => {
  it('V5-05:277 Claude Code, omp and the configured Codex integration used the accepted revision, each inside its own source scope', () => {
    // The journal holds exactly the two accepted byte versions, and the last one is the file every host then had on disk.
    expect(cap.masterPrompts.map((p) => p.textSha256)).toEqual(cap.masterPrompts.map((p) => sha(p.text))); expect(cap.masterPrompts).toHaveLength(2); expect(cap.masterPrompts[1].textSha256).toBe(cap.acceptedFileSha256);
    for (const n of [1, 2]) for (const h of HOSTS) {
      const t = turn(h, n); expect(t.exit).toBe(0); expect(t.masterReads.some((r) => r.by === 'main' && r.text.startsWith(`Accepted rules, revision ${n}`))).toBe(true);
      const at = cap.installed.find((i) => i.after === t.label); expect(at.rulesSha).toBe(cap.masterPrompts[n - 1].textSha256); expect(at.director).toEqual(DIRECTOR); expect([at.configSha, at.bridgeSha]).toEqual([cap.installed[0].configSha, cap.installed[0].bridgeSha]);
    }
    // Turn 2: the worker brief names revision 2, the product has it on the new function only, and the function of turn 1 keeps its line.
    const files = { codex: ['src/b.js', 'mul', 'half'], omp: ['src/c.js', 'sub', 'neg'], claude: ['src/a.js', 'add', 'inc'] };
    for (const h of HOSTS) {
      const [file, old, fresh] = files[h]; expect(turn(h, 2).workerBrief.map((b) => b.input).join('\n')).toMatch(/calc-rev-2/);
      expect(cap.sources[file]).toMatch(new RegExp(`^// calc-rev-1\\nexports\\.${old} = .*\\n// calc-rev-2\\nexports\\.${fresh} = .*\\n$`));
      const mine = turn(h, 2).dispatches.filter((e) => e.kind === 'dispatch').map((e) => (typeof e.data === 'string' ? JSON.parse(e.data) : e.data)); expect(mine.length).toBeGreaterThan(0);
      for (const d of mine) expect(d.director).toEqual(DIRECTOR); expect(mine.some((d) => d.host === h)).toBe(true); expect(mine.flatMap((d) => d.files || []).filter((f) => f === 'README.md')).toEqual([]);
    }
    for (const o of cap.oracles) expect(o.exit).toBe(0); expect(cap.oracles).toHaveLength(7);
    // The same through the shipped code: the accepted bytes are what is recorded, every open session is told, and the configured Director stays.
    expect(X.masters.map((p) => p.textSha256)).toEqual([sha(X.one), sha(X.two)]); expect(X.revise.exit).toBe(0);
    for (const h of HOSTS) { expect(X.told[h]).toMatch(/docs\/accepted\.md has a newer accepted revision/); expect(X.director[h]).toEqual(DIRECTOR); }
  });
});
