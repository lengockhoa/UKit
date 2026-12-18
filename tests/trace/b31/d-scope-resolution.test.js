// @test-size small
// b31 lane scope — ledger rows V5-01:007 .. V5-20:007 (all 20; the shared master sentence;
// every row file records the same text-sha aa2ae486d0c58842; V5-07:007 joins per the audit round):
//   "Resolve the exact accepted scope from the full master, authentic steering, and repository policy."
// Drives the REAL master-admission path (template_project/.claude/ukit/runtime/sol-advisor.mjs):
// buildAdvisorContext — the function that resolves what one advisor session is bound to — over a
// real temp git project whose mission journal carries a >32 KiB original master (numbered 001-500,
// inline-capped by the journal, restored whole by originalText for plan/final reviews, sol-advisor
// renderPrompts line 287), a later owner steering prompt, and repo policy files (CLAUDE.md +
// PROJECT_IMPORTANT.md read by projectRules). runAdvise then proves the real admission path sends
// that resolved scope in the reviewer packet. Cases: 26 (6 clause/identity cases + 20 per-row cases, one
// literal it() per row for the ledger refs).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { pathToFileURL } from 'node:url';

const REPO = path.resolve(import.meta.dirname, '../../..');
const RT = path.resolve('template_project/.claude/ukit/runtime');
const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);
const journal = await import(pathToFileURL(path.join(RT, 'mission', 'journal.mjs')).href);
const store = await import(pathToFileURL(path.join(RT, 'mission', 'store.mjs')).href);

const SENTENCE = 'Resolve the exact accepted scope from the full master, authentic steering, and repository policy.';
const sentenceSha = () => createHash('sha256').update(SENTENCE.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16);
// the lane's rows: every V5 row (the audit round added V5-07 back — its sentence is the shared one)
const SCOPE_ROWS = Array.from({ length: 20 }, (_, i) => `V5-${String(i + 1).padStart(2, '0')}`);

const SID = 'sess-b31-scope';
const MASTER_TAIL = 'SCOPE-MASTER-TAIL: this final numbered requirement of the full master must reach the advisor whole, never as a clipped prefix.';
// a >32 KiB numbered master (the journal caps inline prompt text at PROMPT_TEXT_CAP=32 KiB, so the
// restore path is the only way the tail can arrive)
const MASTER = [
  '001. [UKit v5 | V5-31 | scope probe] Work the accepted scope of this probe from the full master below.',
  ...Array.from({ length: 498 }, (_, i) => `${String(i + 2).padStart(3, '0')}. Scope-probe master requirement ${i + 2}: keep resolving the accepted scope from the full master, steering and repository policy. ${'filler so the journal caps the inline copy and the whole-master restore is required'.padEnd(60, '.')}`),
  `500. ${MASTER_TAIL}`,
].join('\n');
const STEERING = 'B31-STEERING-MARKER: the owner narrows this probe to the real admission path only — no extra lanes.';
const POLICY_CLAUDE = '# CLAUDE.md\n\nB31-REPO-POLICY-MARKER: keep the accepted scope resolved from master, steering and this policy file.\n';
const POLICY_IMPORTANT = '# PROJECT_IMPORTANT\n\nB31-OWNER-AUTHORITY-MARKER: owner instructions outrank defaults.\n';

let tmp;
const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: tmp, stdio: 'pipe' });

beforeEach(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b31-scope-')));
  fs.writeFileSync(path.join(tmp, 'CLAUDE.md'), POLICY_CLAUDE);
  fs.writeFileSync(path.join(tmp, 'PROJECT_IMPORTANT.md'), POLICY_IMPORTANT);
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'base');
  const { missionId } = store.ensureMission({ projectRoot: tmp, sessionKey: SID });
  await journal.recordPrompt({ projectRoot: tmp, missionId, sessionKey: SID, sessionId: SID, engine: 'claude', origin: 'user', text: MASTER });
  await journal.recordPrompt({ projectRoot: tmp, missionId, sessionKey: SID, sessionId: SID, engine: 'claude', origin: 'user', text: STEERING });
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const resolveScope = () => adv.buildAdvisorContext({
  projectRoot: tmp,
  sessionId: SID,
  stage: 'planning',
  question: 'Is the accepted scope resolved from the full master, authentic steering and repository policy?',
});
const rowSha = (row) => JSON.parse(fs.readFileSync(path.join(REPO, `docs/release/v5-trace/${row}.json`), 'utf8'))
  .requirements.find((r) => r.id === '007')?.textSha ?? null;

const expectAllClauses = (text) => {
  // full master: the whole original arrives (tag + the numbered tail beyond the journal cap)
  expect(text).toContain('(complete text, ');
  expect(text).toContain(MASTER_TAIL);
  expect(text).toContain('ORIGINAL');
  // authentic steering: the later owner prompt, labelled, plus the revisions section naming it
  expect(text).toContain('# STEERING REVISIONS');
  expect(text).toMatch(/## P-\d+ STEERING (LATEST )?@ /);
  expect(text).toContain(STEERING);
  // repository policy: the repo's own instruction files are folded into PROJECT RULES
  expect(text).toContain('# PROJECT RULES');
  expect(text).toContain('B31-REPO-POLICY-MARKER');
  expect(text).toContain('B31-OWNER-AUTHORITY-MARKER');
};

// the rows' shared sentence: the real admission path resolves all three sources, per row
const expectRowClauses = async (row) => {
  expect(sentenceSha(), `${row} text-sha`).toBe(rowSha(row));
  const ctx = await resolveScope();
  expectAllClauses(ctx.text);
};

describe('b31 lane scope: the real master-admission path resolves scope from full master, steering and repo policy', () => {
  it('[scope sentence identity] sha256(master sentence) prefix equals the ledger text-sha recorded for every scope row, and every listed row exists', () => {
    for (const row of SCOPE_ROWS) expect(sentenceSha(), row).toBe(rowSha(row));
  });

  it('[scope clause: full master] buildAdvisorContext binds the original master whole: the numbered tail beyond the journal cap arrives complete', async () => {
    const first = journal.listPrompts(tmp, store.readActive(tmp).activeMissionId, { origin: 'user' })[0];
    expect(first.truncated).toBe(true); // the journal really capped the inline copy
    const ctx = await resolveScope();
    expect(ctx.text).toContain('(complete text, ');
    expect(ctx.text).toContain(MASTER_TAIL);
    expect(ctx.text).toContain('001. [UKit v5 | V5-31 | scope probe]');
  });

  it('[scope clause: exact accepted scope] the resolved bundle is a complete scope resolution: request, prompts, steering, revision binding and rules sections all present', async () => {
    const ctx = await resolveScope();
    expect(ctx.promptCount).toBe(2);
    expect(ctx.binding.promptRevs).toHaveLength(2); // original + steering prompt revisions bound to the scope
    for (const section of ['# REQUEST', '# USER PROMPTS', '# STEERING REVISIONS', '# CANDIDATE REVISION', '# PROJECT RULES', '# WORKING TREE DIFF vs HEAD']) {
      expect(ctx.text, section).toContain(section);
    }
  });

  it('[scope clause: authentic steering] the owner steering prompt is folded in with its STEERING tag and the revisions section names it after the original', async () => {
    const ctx = await resolveScope();
    expect(ctx.text).toContain('# STEERING REVISIONS');
    expect(ctx.text).toMatch(/## P-\d+ STEERING (LATEST )?@ /);
    expect(ctx.text).toContain('LATEST');
    expect(ctx.text).toContain(STEERING);
    expect(ctx.text.indexOf(STEERING)).toBeGreaterThan(ctx.text.indexOf(MASTER_TAIL)); // steering follows the original
  });

  it('[scope clause: repository policy] the repo policy (CLAUDE.md and PROJECT_IMPORTANT.md) is folded into PROJECT RULES', async () => {
    const ctx = await resolveScope();
    const rules = ctx.text.slice(ctx.text.indexOf('# PROJECT RULES'), ctx.text.indexOf('# WORKING TREE DIFF'));
    expect(rules).toContain('# PROJECT RULES');
    expect(rules).toContain('B31-REPO-POLICY-MARKER');
    expect(rules).toContain('### CLAUDE.md');
    expect(rules).toContain('B31-OWNER-AUTHORITY-MARKER');
  });

  it('[scope end to end] the real advisor admission path (runAdvise) sends the resolved scope — master whole, steering and repo policy — in the reviewer packet', async () => {
    const packets = [];
    const spawn = (cmd, args) => {
      const ch = new EventEmitter();
      ch.pid = 0;
      ch.stderr = new EventEmitter();
      ch.kill = () => {};
      ch.stdin = {
        on() {},
        end(text) {
          packets.push(String(text));
          // the real cmd build passes the reply file after `-o` (sol-advisor spawn args)
          fs.writeFileSync(args[args.indexOf('-o') + 1], JSON.stringify({ assessment: 'on-track', summary: 's', items: [] }));
          setImmediate(() => ch.emit('close', 0));
        },
      };
      return ch;
    };
    const r = await adv.runAdvise({
      projectRoot: tmp,
      sessionId: SID,
      stage: 'planning',
      question: 'plan review',
      ownerStop: () => false,
      spawn,
    });
    expect(r.status).toBe('done');
    expect(packets).toHaveLength(1);
    expectAllClauses(packets[0]);
  });

  // One it() per row over the rows' shared sentence, with a literal per-row name for the ledger ref.
  it('[V5-01:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-01'));
  it('[V5-02:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-02'));
  it('[V5-03:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-03'));
  it('[V5-04:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-04'));
  it('[V5-05:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-05'));
  it('[V5-06:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-06'));
  it('[V5-07:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-07'));
  it('[V5-08:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-08'));
  it('[V5-09:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-09'));
  it('[V5-10:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-10'));
  it('[V5-11:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-11'));
  it('[V5-12:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-12'));
  it('[V5-13:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-13'));
  it('[V5-14:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-14'));
  it('[V5-15:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-15'));
  it('[V5-16:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-16'));
  it('[V5-17:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-17'));
  it('[V5-18:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-18'));
  it('[V5-19:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-19'));
  it('[V5-20:007] accepted scope resolves from the full master, authentic steering and repository policy (real buildAdvisorContext over the journaled session)', async () => expectRowClauses('V5-20'));
});
