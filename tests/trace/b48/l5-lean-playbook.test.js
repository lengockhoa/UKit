// @test-size heavy
// b48 lane 5: which Playbook rules a lean cleanup is under, and what each of them asks for, as the installed UKit tells it to
// the hosts with hooks (Claude Code, omp) and answers it on the command line (Codex), through to the final reply.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { closeCheck } from './l5-cargo.js';
import { hostless, mkBase, packPrefix, project, readJson, ukit } from './l5-installed.js';

const FILES = {
  'package.json': '{"name":"shop","type":"module"}\n', 'src/a.js': 'export const priceA = (p) => p * 2;\n', 'src/b.js': 'export const priceB = (p) => p * 2;\n',
  'src/cart.js': "import { priceA } from './a.js';\nimport { priceB } from './b.js';\nexport const total = (x) => priceA(x) + priceB(x);\n",
  'tests/cart.test.js': "import { test } from 'node:test'; import assert from 'node:assert';\nimport { total } from '../src/cart.js';\ntest('total', () => assert.equal(total(2), 8));\n",
};
const ASK = 'Refactor the two duplicate price helpers in src/a.js and src/b.js into one helper and delete the old one.';
let base; let prefix; let root;
beforeAll(() => { base = mkBase('play'); prefix = packPrefix(base); root = project(base, 'shop', FILES, prefix); }, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));

/** What the host is told for one owner prompt, through the commands the installed settings.json wires. */
const told = (session, prompt, stamp) => readJson(path.join(root, '.claude/settings.json')).hooks.UserPromptSubmit.flatMap((m) => m.hooks).map((h) => spawnSync(h.command, {
  cwd: root, shell: true, encoding: 'utf8', timeout: 60_000, env: { ...hostless(), HOME: prefix.env.HOME, CODEX_HOME: prefix.env.CODEX_HOME, CLAUDE_PROJECT_DIR: root },
  input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: session, cwd: root, prompt, ...stamp }),
}).stdout).join('\n').replaceAll('\\n', '\n').replaceAll('\\"', '"');
const rules = (text) => { const m = /<ukit-playbook id="([\w-]+)">\n([\s\S]*?)<\/ukit-playbook>/.exec(text); return m && { id: m[1], steps: [...m[2].matchAll(/^(\d)\. ([\s\S]*?)(?=\n\d\. |\nReply:)/gm)].map((s) => s[2].replace(/\s+/g, ' ')), reply: /Reply: ([\s\S]*?)\nAsk/.exec(m[2])[1].replace(/\s+/g, ' ') }; };
const mission = (session, ...args) => { const r = ukit(prefix, root, ['mission', '--session', session, ...args]); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };

describe('b48 l5: the Playbook rules of a lean cleanup', () => {
  it('V5-13:036 the cleanup gets the rules that govern it, each with its action or proof, and the reply is held to those proofs', () => {
    // The rule, and the action or proof it demands. A question on the same files is under other rules, none of which edits.
    const GOVERNS = [/^Pin the current behavior: .*A pin you cannot run is not a pin/, /^Apply the structural change in verifiable steps — re-run the pin after each/, /^Migrate every caller before deleting the old surface.*sweep until zero legacy references remain/, /^Re-run the pin with the new structure in place: green/, /^Delete the old surface and its dead code/];
    const CONTRACT = 'what moved, the pin evidence before-and-after, the caller sweep result.';
    for (const [host, stamp] of [['claude', {}], ['omp', { ukit_harness: 'omp' }]]) {
      const got = rules(told(`${host}-1`, ASK, stamp)); expect(got, host).toMatchObject({ id: 'refactor', reply: CONTRACT });
      expect(got.steps, host).toHaveLength(GOVERNS.length); GOVERNS.forEach((re, i) => expect(got.steps[i], host).toMatch(re));
      const other = rules(told(`${host}-2`, 'Why does src/cart.js use two price helpers?', stamp)); expect(other.id, host).toBe('investigation'); expect(other.steps.join(' ')).toMatch(/No edits/);
    }
    // Codex has no hooks: the project instructions name the choice, the command gives the same rules.
    const agents = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8'); expect(agents).toMatch(/structure only → `refactor`/); expect(agents).toContain('ukit mission reply-check --playbook <id>');
    const file = path.join(prefix.env.HOME, '.ukit/playbooks/refactor.md'); expect(rules(`<ukit-playbook id="refactor">\n${fs.readFileSync(file, 'utf8')}</ukit-playbook>`).steps.join(' ')).toBe(rules(told('again', ASK, {})).steps.join(' '));

    // The proof obligations are real: the pin runs before and after the change, and a stale one is not accepted.
    // In a project of its own: `verify all` answers for the calling session only, and the sessions above left requests of their own.
    root = project(base, 'shop-codex', FILES, prefix);
    const s = 'codex-1'; expect(mission(s, 'capture', ASK).code).toBe(0);
    const pin = () => mission(s, 'verify', 'all', 'test', 'node --test tests/cart.test.js', '--run', '--files', 'src/a.js,src/cart.js').code;
    const verdict = () => closeCheck({ mission: (_, a) => mission(s, ...a) }, root).verdict; expect(verdict()).toBe('not-closable'); expect(pin()).toBe(0); expect(verdict()).toBe('closable');
    const cart = path.join(root, 'src/cart.js');
    fs.rmSync(path.join(root, 'src/b.js')); expect(pin()).toBe(1); // deleting before the caller moved: rule 3 broken, the pin says so
    fs.writeFileSync(cart, "import { priceA } from './a.js';\nexport const total = (x) => priceA(x) + priceA(x);\n");
    expect(verdict()).toBe('not-closable'); expect(pin()).toBe(0); expect(verdict()).toBe('closable');
    fs.appendFileSync(cart, 'export const late = 1;\n'); expect(verdict()).toBe('not-closable'); expect(pin()).toBe(0); expect(verdict()).toBe('closable'); // green, but older than the code
    // And the reply must carry each of them; what is missing is named.
    const reply = (text) => mission(s, 'reply-check', '--playbook', 'refactor', text);
    expect(reply('Done.')).toMatchObject({ code: 1, out: expect.stringContaining('refactor reply lacks what moved; pin evidence before-and-after; caller sweep result') });
    const moved = 'Moved priceB from src/b.js into src/a.js. Pin evidence: 1 passed before, 1 passed after.';
    expect(reply(moved)).toMatchObject({ code: 1, out: expect.stringMatching(/reply lacks caller sweep result —/) });
    expect(reply(`${moved} Caller sweep: 0 references to priceB remain.`)).toMatchObject({ code: 0, out: expect.stringContaining('Reply contract covered') });
  }, 300_000);
});
