// Cap23 guard (requirements 562-567): the orchestration modules (Director dispatch, lanes, allocation, escalation, prioritisation,
// Sol Review) never import Code Mode, so it cannot change who owns a task, lane rules, priorities, agent allocation or escalation.
// A static import-graph check, and the reverse direction: Code Mode imports no orchestration decision module.
// Cases: 5
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const UKIT = path.resolve('template_project/.claude/ukit');
const RUNTIME = path.join(UKIT, 'runtime');
const ORCHESTRATION = [
  ...['plan-dispatch', 'dispatch-record', 'worktree-allocation', 'omp-task-dispatch-guard', 'decision-lease', 'handoff-intent', 'handoff-provenance', 'handoff-task-scope', 'sol-review', 'sol-advisor', 'stop-coordinator', 'stop-handback', 'task-record-reconciliation', 'task-watchdog'].map((n) => path.join(RUNTIME, `${n}.mjs`)),
  ...fs.readdirSync(path.join(RUNTIME, 'mission')).filter((n) => n.endsWith('.mjs')).map((n) => path.join(RUNTIME, 'mission', n)),
  path.join(UKIT, 'index', 'lane-signals.mjs'), path.join(UKIT, 'index', 'tier-lane.mjs'), path.join(UKIT, 'index', 'handoff-doc-validator.mjs'),
];
const CODEMODE_DIR = path.join(UKIT, 'codemode');

const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const SPEC = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;
const specifiers = (file) => [...strip(fs.readFileSync(file, 'utf8')).matchAll(SPEC)].map((m) => m[1]);
function resolve(from, spec) {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(from), spec);
  return [base, `${base}.mjs`, `${base}.js`].find((f) => fs.existsSync(f) && fs.statSync(f).isFile()) ?? null;
}
function closure(entries) {
  const seen = new Set(); const queue = [...entries];
  while (queue.length) {
    const f = queue.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    for (const s of specifiers(f)) { const r = resolve(f, s); if (r) queue.push(r); }
  }
  return seen;
}

describe('orchestration is independent of Code Mode (562-567)', () => {
  it('the orchestration module list exists', () => {
    for (const f of ORCHESTRATION) expect(fs.existsSync(f), f).toBe(true);
    expect(ORCHESTRATION.length).toBeGreaterThan(20);
  });

  it('no orchestration module names a Code Mode path, package name or server in an import or string reference', () => {
    for (const f of ORCHESTRATION) {
      const src = strip(fs.readFileSync(f, 'utf8'));
      expect(/codemode|code-mode|ukit-codemode/i.test(src.replace(/\bcode-mode-free\b/g, '')), `${path.relative(UKIT, f)} refers to Code Mode`).toBe(false);
    }
  });

  it('the transitive import closure of every orchestration module contains no Code Mode file (preserves Director ownership, lane rules, priorities, allocation, escalation)', () => {
    const reach = closure(ORCHESTRATION);
    const leaked = [...reach].filter((f) => f.startsWith(`${CODEMODE_DIR}${path.sep}`));
    expect(leaked).toEqual([]);
    expect(reach.size).toBeGreaterThan(ORCHESTRATION.length);
  });

  it('Code Mode imports no orchestration decision module, only utilities, the existing guards and the owner-STOP reader', () => {
    const codemodeFiles = fs.readdirSync(CODEMODE_DIR).filter((n) => n.endsWith('.mjs')).map((n) => path.join(CODEMODE_DIR, n));
    const outside = new Set();
    for (const f of codemodeFiles) for (const s of specifiers(f)) { const r = resolve(f, s); if (r && !r.startsWith(`${CODEMODE_DIR}${path.sep}`)) outside.add(path.relative(UKIT, r).split(path.sep).join('/')); }
    expect(outside.has('runtime/sensitive-value-scanner.mjs')).toBe(true);
    // utilities, the existing file/secret guards (authorization stays enforced by them) and the owner-STOP reader in the ledger
    const ALLOWED = new Set(['runtime/sensitive-value-scanner.mjs', 'runtime/mission/hostproc.mjs', 'index/lib/native.mjs', '../hooks/protect-files.mjs', '../hooks/sensitive-data-guard.mjs', 'runtime/execution-ledger.mjs']);
    for (const o of outside) expect(ALLOWED.has(o), `${o} is an orchestration or unexpected dependency of Code Mode`).toBe(true);
  });

  it('the host-independent Code Mode entry points are not imported by the runtime hook or skill router path', () => {
    for (const rel of ['runtime/skill-router-core.mjs', 'runtime/hook-chain-runner.mjs', 'runtime/reinject-context.mjs', 'runtime/stop-coordinator.mjs']) {
      const reach = closure([path.join(UKIT, rel)]);
      expect([...reach].some((f) => f.startsWith(`${CODEMODE_DIR}${path.sep}`)), rel).toBe(false);
    }
  });
});
