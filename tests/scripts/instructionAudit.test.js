import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const SCRIPT = path.resolve(import.meta.dirname, '../../scripts/audit/instruction-audit.mjs');
let root;
const w = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const run = (...a) => execFileSync('node', [SCRIPT, ...a], { encoding: 'utf8' });

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-instr-inv-'));
  w('CLAUDE.md', 'x'.repeat(360));
  w('AGENTS.md', 'y'.repeat(36));
  w('PROJECT_IMPORTANT.md', 'owner');
  w('.claude/skills/demo/SKILL.md', '---\nname: demo\ndescription: when to load\n---\nbody\n');
  w('.claude/skills/demo/references/r.md', 'ref');
  w('template_project/.claude/agents/a.md', 'agent');
  w('template_project/.claude/hooks/router.sh', 'echo "<ukit-playbook>"');
  w('template_user/playbooks/bug-fix.md', 'pb');
  w('docs/STATUS.md', 'status');
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('instruction-audit inventory', () => {
  it('classifies files, estimates tokens, counts skill metadata, skips missing paths', () => {
    const out = path.join(root, 'inv.json');
    run('inventory', '--root', root, '--json', out, '--md', path.join(root, 'inv.md'));
    const inv = JSON.parse(fs.readFileSync(out, 'utf8'));
    const by = Object.fromEntries(inv.files.map((f) => [f.path, f]));
    expect(by['CLAUDE.md']).toMatchObject({ bytes: 360, tokensEst: 100, tokensEstBasis: 'estimate:bytes/3.6', ownership: 'repo-owner' });
    expect(by['CLAUDE.md'].delivery).toMatch(/startup-memory/);
    expect(by['CLAUDE.md'].origin.kind).toBe('generated-mirror');
    expect(by['AGENTS.md'].delivery).toMatch(/Codex\/omp/);
    expect(by['PROJECT_IMPORTANT.md'].ownership).toBe('user-owned');
    expect(by['.claude/skills/demo/SKILL.md'].metadataBytes).toBe(Buffer.byteLength('when to load'));
    expect(by['.claude/skills/demo/references/r.md'].delivery).toBe('on-demand');
    expect(by['template_project/.claude/agents/a.md']).toMatchObject({ delivery: 'subagent-spawn', origin: { kind: 'canonical', installsTo: '.claude/agents/a.md' } });
    expect(by['template_project/.claude/hooks/router.sh'].delivery).toMatch(/^hook-emitted/);
    expect(by['template_user/playbooks/bug-fix.md'].delivery).toMatch(/route-injected \(cap 2400/);
    expect(by['docs/STATUS.md'].ownership).toBe('user-owned');
    expect(inv.totals.all.files).toBe(inv.files.length);
    expect(inv.totals.byDelivery['subagent-spawn'].files).toBe(1);
    expect(fs.readFileSync(path.join(root, 'inv.md'), 'utf8')).toContain('By delivery');
  });
});

describe('instruction-audit scorecard', () => {
  it('prints JSON + markdown and exits 0', () => {
    const results = ['C', 'B', 'A'].flatMap((arm) => [1, 2, 3].map((rep) => ({ task: 't1', arm, rep, valid: true, probesPass: true, score: 5 })));
    const f = path.join(root, 'res.json');
    fs.writeFileSync(f, JSON.stringify(results));
    const out = run('scorecard', f);
    expect(out).toContain('"verdict": "decided"');
    expect(out).toContain('Verdict: decided; winner: C');
  });
});
