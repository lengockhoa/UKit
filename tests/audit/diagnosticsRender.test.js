// TASK-009 audit tests — diagnostics/render/skill/learning/stack/context/bug/manifest.
// Cases 1–6 from the task Test Cases table plus one regression test per defect fixed.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import { renderTemplateString } from '../../src/render/renderTemplate.js';
import { renderAll } from '../../src/render/instructionRenderer.js';
import { detectProjectContext } from '../../src/context/detectProjectContext.js';
import { detectStack } from '../../src/stack/detectStack.js';
import { classifyHang, HANG_CLASSES, UNKNOWN_CLASS } from '../../src/diagnostics/classifyHang.js';
import { loadManifest } from '../../src/manifest/loadManifest.js';
import { validateManifest } from '../../src/manifest/validateManifest.js';
import { listLedgerFiles } from '../../src/diagnostics/ledgerFiles.js';
import { collectRouteOutcomes } from '../../src/diagnostics/routeOutcomes.js';
import { proposeFromPatterns } from '../../src/learning/patternProposals.js';
import { statusSkillAudit, recordAuditEntry } from '../../src/skill/auditSkill.js';
import { triageBug } from '../../src/bug/triageBug.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-audit009-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// ─── Case 1: renderTemplate/instructionRenderer — no unresolved placeholders ──

describe('case 1 — renderTemplate / instructionRenderer substitution', () => {
  it('renderTemplateString substitutes every declared variable — no {{ }} leaks', () => {
    const out = renderTemplateString(
      'name={{project.name}} root={{project.root}} pm={{runtime.packageManager}} v={{ukit.version}}',
      {
        project: { name: 'demo', root: '/tmp/demo' },
        runtime: { packageManager: 'yarn' },
        ukit: { version: '1.2.3' },
      },
    );
    expect(out).not.toMatch(/\{\{/);
    expect(out).toBe('name=demo root=/tmp/demo pm=yarn v=1.2.3');
  });

  it('renderAll with resolve_vars emits no {{ tokens when all vars supplied', () => {
    const layout = {
      version: 1,
      outputs: [
        {
          target: 'OUT.md',
          h1: '# Out',
          banner: '<!-- generated -->',
          resolve_vars: true,
          sections: [{ from: 'core', heading: '*' }],
        },
      ],
    };
    const sources = { core: '## A\n\nproject={{project.name}}\n\n## B\n\nv={{ukit.version}}\n' };
    const rendered = renderAll(layout, sources, {
      project: { name: 'demo' },
      ukit: { version: '9.9.9' },
    });
    const out = rendered.get('OUT.md');
    expect(out).not.toMatch(/\{\{/);
    expect(out).toContain('project=demo');
    expect(out).toContain('v=9.9.9');
  });
});

// ─── Case 2: corrupt package.json degrades, never throws ─────────────────────

describe('case 2 — corrupt package.json degrades to defaults', () => {
  it('detectProjectContext degrades to basename naming, no throw', async () => {
    await fs.writeFile(path.join(tmpDir, 'package.json'), '{bad');
    const ctx = await detectProjectContext(tmpDir);
    expect(ctx.project.name).toBe(path.basename(tmpDir));
    expect(ctx.scripts).toEqual({});
  });

  it('detectStack degrades to core pack, no throw (regression: SyntaxError escaped)', async () => {
    await fs.writeFile(path.join(tmpDir, 'package.json'), '{bad');
    const stack = await detectStack(tmpDir);
    expect(stack.detectedPacks).toEqual(['core']);
    expect(stack.flags.frontend).toBe(false);
  });
});

// ─── Case 3: classifyHang threshold boundaries ───────────────────────────────

describe('case 3 — classifyHang boundary verdicts', () => {
  it('empty bundle → unknown, never a false lane', () => {
    const verdict = classifyHang({});
    expect(verdict.class).toBe(UNKNOWN_CLASS);
    expect(HANG_CLASSES).not.toContain(verdict.class);
  });

  it('stream idle below the negotiated timeout → not a gateway stall', () => {
    const verdict = classifyHang({ stream: { idleMs: 500, idleTimeoutMs: 1000 } });
    expect(verdict.class).toBe(UNKNOWN_CLASS);
  });

  it('stream idle at/over the timeout with no hook → gateway-stream-idle', () => {
    const verdict = classifyHang({ stream: { idleMs: 1500, idleTimeoutMs: 1000 } });
    expect(verdict.class).toBe('gateway-stream-idle');
  });

  it('context estimate below cap → not context-capacity; at cap → context-capacity', () => {
    expect(classifyHang({ context: { capTokens: 1000, estimatedTokens: 999 } }).class)
      .toBe(UNKNOWN_CLASS);
    expect(classifyHang({ context: { capTokens: 1000, estimatedTokens: 1000 } }).class)
      .toBe('context-capacity');
  });
});

// ─── Case 4: malformed manifest → named validation failure ───────────────────

describe('case 4 — malformed manifest produces named errors', () => {
  it('loadManifest throws a validation error naming the missing field', async () => {
    const manifestPath = path.join(tmpDir, 'm.yaml');
    await fs.writeFile(manifestPath, 'version: 1\nitems:\n  - id: x\n');
    await expect(loadManifest(manifestPath)).rejects.toThrow(/Manifest validation failed/);
    await expect(loadManifest(manifestPath)).rejects.toThrow(/name/);
  });

  it('validateManifest names the problem for a missing name', () => {
    const result = validateManifest({ version: 1, items: [{ id: 'x' }] });
    expect(result.valid).toBe(false);
    expect(result.errors.join('\n')).toMatch(/name/);
  });

  it('validateManifest rejects a non-object root without crashing', () => {
    const result = validateManifest('not an object');
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toMatch(/object/);
  });
});

describe('case 5 — diagnostics exports reachability', () => {
  async function collectSources(dir) {
    const out = [];
    let entries = [];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return out;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
        out.push(...await collectSources(full));
      } else if (/\.(js|mjs|cjs)$/.test(entry.name)) {
        out.push(full);
      }
    }
    return out;
  }

  it('orphan exports are exactly the recorded finding set', async () => {
    const diagDir = path.join(repoRoot, 'src', 'diagnostics');
    const consumers = [];
    for (const dir of ['src', 'scripts', 'template_project']) {
      consumers.push(...await collectSources(path.join(repoRoot, dir)));
    }
    const consumerTexts = new Map();
    for (const file of consumers) {
      consumerTexts.set(file, await fs.readFile(file, 'utf8'));
    }

    const orphans = [];
    const files = (await fs.readdir(diagDir)).filter((f) => f.endsWith('.js'));
    for (const file of files) {
      const source = await fs.readFile(path.join(diagDir, file), 'utf8');
      const exported = [...source.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+([A-Za-z0-9_]+)/g)]
        .map((m) => m[1]);
      for (const name of exported) {
        const referenced = [...consumerTexts.entries()].some(([consumer, text]) => (
          consumer !== path.join(diagDir, file)
          && new RegExp(`\\b${name}\\b`).test(text)
        ));
        if (!referenced) orphans.push(`${file}:${name}`);
      }
    }
    // Recorded finding: classifyHang's exports are consumed only by the liveness
    // test suites (no ukit doctor/metrics/script caller yet). isLedgerFilename is
    // exported for tests only. Any NEW orphan fails this test.
    expect(orphans.sort()).toEqual([
      'classifyHang.js:C19_LANE_MAP',
      'classifyHang.js:EVIDENCE_KINDS',
      'classifyHang.js:HANG_CLASSES',
      'classifyHang.js:UNKNOWN_CLASS',
      'classifyHang.js:classifyHang',
      'ledgerFiles.js:isLedgerFilename',
    ]);
  });
});

// ─── Case 6 / per-defect regressions ─────────────────────────────────────────

describe('regression — renderTemplateString prototype-chain tokens', () => {
  it('{{constructor}} stays literal — inherited Object.prototype keys must not resolve', () => {
    const out = renderTemplateString('x={{constructor}}', { name: 'demo' });
    expect(out).toBe('x={{constructor}}');
  });

  it('{{hasOwnProperty}} and {{toString}} stay literal', () => {
    const out = renderTemplateString('{{hasOwnProperty}}|{{toString}}', {});
    expect(out).toBe('{{hasOwnProperty}}|{{toString}}');
  });

  it('own keys still resolve after the fix', () => {
    const out = renderTemplateString('{{a.b}}', { a: { b: 'ok' } });
    expect(out).toBe('ok');
  });
});

describe('regression — patternProposals signature dedupe', () => {
  it('pending candidate with same signature but different text → duplicate, not proposed', async () => {
    const storageDir = path.join(tmpDir, '.ukit', 'storage');
    const cacheDir = path.join(storageDir, 'cache');
    await fs.mkdir(cacheDir, { recursive: true });
    // Pin the legacy memory path: autoMigrate off keeps v2 records.json absent.
    await fs.writeFile(
      path.join(storageDir, 'config.json'),
      JSON.stringify({ memoryV2: { autoMigrate: false } }),
    );
    // Legacy memory store: seed a pending candidate carrying a signature.
    const projectId = 'audit009';
    const projectsDir = path.join(storageDir, 'memory', 'projects');
    await fs.mkdir(projectsDir, { recursive: true });
    await fs.writeFile(
      path.join(projectsDir, `${projectId}.json`),
      JSON.stringify({
        patternCandidates: [
          {
            id: 'pc_seed',
            text: 'Verification pattern "yarn test" failed 3× across 2 sessions — check a.test.js before retrying.',
            signature: 'yarn test',
            status: 'pending',
          },
        ],
      }),
    );
    // Mined artifact: same signature, different count → different candidate text.
    await fs.writeFile(
      path.join(cacheDir, 'failure-patterns.json'),
      JSON.stringify({
        patterns: [
          { signature: 'yarn test', count: 9, sessions: 4, commands: ['yarn test a'], files: ['b.test.js'] },
        ],
      }),
    );

    const result = await proposeFromPatterns(tmpDir, projectId, { minCount: 3, dryRun: true });
    expect(result.error).toBeUndefined();
    expect(result.proposed).toHaveLength(1);
    expect(result.proposed[0].status).toBe('duplicate');
  });
});

describe('regression — statusSkillAudit malformed history entries', () => {
  it('null entries inside rationalizationsFound do not crash status', async () => {
    const auditDir = path.join(tmpDir, 'docs', 'skill-audits', 'demo');
    await fs.mkdir(auditDir, { recursive: true });
    await fs.writeFile(
      path.join(auditDir, 'history.json'),
      JSON.stringify([
        { date: '2026-01-01', phase: 'RED', rationalizationsFound: [null, { text: 'x', closed: true }, { text: 'y' }] },
      ]),
    );
    const status = await statusSkillAudit({ rootDir: tmpDir, skillName: 'demo' });
    expect(status.entryCount).toBe(1);
    // closed item filtered out; null and open item remain.
    expect(status.openRationalizations).toHaveLength(2);
  });
});

describe('regression — triageBug honours packageManager field', () => {
  it('packageManager: pnpm@… yields a pnpm test command without a lockfile', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'demo', packageManager: 'pnpm@9.0.0' }),
    );
    const result = await triageBug({ rootDir: tmpDir, signature: 'some error signature' });
    expect(result.recommendedTestCommand).toMatch(/^pnpm test /);
  });
});

describe('regression — listLedgerFiles omitted limit', () => {
  it('returns all ledger files when limit is omitted (was: empty array)', async () => {
    const dir = path.join(tmpDir, 'ledger');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'a.json'), '{}');
    await fs.writeFile(path.join(dir, 'b.json'), '{}');
    await fs.writeFile(path.join(dir, 'x.journal.json'), '{}');
    const names = await listLedgerFiles(dir);
    expect(names.sort()).toEqual(['a.json', 'b.json']);
  });
});

describe('routeOutcomes — ledger discipline (dedup guard)', () => {
  it('journal/quarantine/counter files are not scanned as ledgers', async () => {
    const cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
    const ledgerDir = path.join(cacheDir, 'exec-ledger');
    await fs.mkdir(ledgerDir, { recursive: true });
    await fs.writeFile(path.join(cacheDir, 'route-audit.json'), JSON.stringify({ entries: [] }));
    await fs.writeFile(path.join(ledgerDir, 'real.json'), JSON.stringify({ requestKey: 'k1' }));
    await fs.writeFile(path.join(ledgerDir, 'a.journal.json'), '{bad');
    await fs.writeFile(path.join(ledgerDir, 'b.quarantine.json'), '{bad');
    await fs.writeFile(path.join(ledgerDir, 'gate-crash-counter.json'), '{bad');
    const result = await collectRouteOutcomes(tmpDir);
    expect(result.ledgersScanned).toBe(1);
    expect(result.error).toBeUndefined();
  });
});
