import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// C88 TASK-C88-001 (PB-U04 / SPEC FR-001): the hillclimb sub-playbook file
// ships under the performance work-group — a sustained metric-optimization
// program (one metric, one target, hypothesis loop, per-iteration ledger),
// reachable via the performance group-lead dispatch line and
// `ukit playbook show hillclimb`. It carries NO routing-table row of its own:
// sub-playbooks are instruction-mediated, so routing prompts still resolve
// `performance`. Every iteration's hypothesis → measurement → verdict lands
// on the exec-ledger surface (`.ukit/storage/cache/exec-ledger/`) in the
// milestone Progress-entry grammar.

import {
  loadRegistry,
  resolvePlaybookRoute,
} from '../../src/index/playbookRegistry.js';
import { resolvePlaybook } from '../../src/core/userPlaybooks.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BUILTIN_PLAYBOOK_DIR = path.join(PACKAGE_ROOT, 'template_user', 'playbooks');
const PLAYBOOK_PATH = path.join(BUILTIN_PLAYBOOK_DIR, 'hillclimb.md');

let tmpDir;
let projectRoot;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(path.join(os.tmpdir()), 'ukit-hillclimb-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// Real builtin dir (template_user/playbooks) + empty project/user tiers so the
// fixture sees exactly the shipped files.
function routeArgs(promptText, extra = {}) {
  return {
    promptText,
    executionMode: 'local-build',
    escalationTriggers: [],
    projectRoot,
    homeDir,
    ...extra,
  };
}

async function readShippedPlaybook() {
  return fs.readFile(PLAYBOOK_PATH, 'utf8');
}

describe('hillclimb — file + registry contract', () => {
  it('case 1: builtin file exists, registers as hillclimb with performance-row lanes, resolves a body', async () => {
    const stat = await fs.stat(PLAYBOOK_PATH);
    expect(stat.isFile()).toBe(true);

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir: BUILTIN_PLAYBOOK_DIR });
    const record = records.find((r) => r.file.endsWith('hillclimb.md'));
    expect(record).toBeDefined();
    expect(record.playbookId).toBe('hillclimb');
    expect(record.frontmatterValid).toBe(true);
    expect(record.lanes).toEqual(['local-build', 'find-cause']);

    const resolved = await resolvePlaybook('hillclimb', {
      projectRoot,
      homeDir,
      builtinDir: BUILTIN_PLAYBOOK_DIR,
    });
    expect(resolved).not.toBeNull();
    expect(resolved.id).toBe('hillclimb');
    expect(resolved.body.trim().length).toBeGreaterThan(0);
  });
});

describe('hillclimb — iteration-loop contract', () => {
  it('case 2: pin → one hypothesis → measure → accept/reject → repeat; per-iteration ledger on exec-ledger', async () => {
    const raw = await readShippedPlaybook();

    // Step openers in order — the mandatory PB-U04 sequence must appear as
    // the numbered program, not just vocabulary anywhere in the file.
    const steps = [...raw.matchAll(/^\d+\.\s+(.+)$/gm)].map((m) => m[1]);
    expect(steps.length).toBeGreaterThanOrEqual(5);
    expect(steps[0]).toMatch(/metric/i);
    expect(steps[0]).toMatch(/target/i);
    expect(steps[0]).toMatch(/measure|harness/i);
    expect(steps[1]).toMatch(/hypothesis/i);
    expect(steps[1]).toMatch(/\bone\b/i);
    expect(steps[2]).toMatch(/measure/i);
    expect(steps[3]).toMatch(/accept|reject|verdict/i);
    expect(steps[4]).toMatch(/repeat|iterate|loop/i);
    expect(steps[4]).toMatch(/until/i);
    expect(steps[4]).toMatch(/target|budget|stop/i);

    // The repeat step names the finish predicate: target reached OR the
    // stated budget/stop criterion exhausted.
    expect(raw).toMatch(/budget/i);
    expect(raw).toMatch(/stop criterion|stop condition/i);

    // Per-iteration ledger: hypothesis → measurement → verdict, on the
    // exec-ledger surface, using the milestone Progress-entry grammar.
    expect(raw).toMatch(/\.ukit\/storage\/cache\/exec-ledger\//);
    expect(raw).toMatch(/hypothesis/i);
    expect(raw).toMatch(/verdict/i);
    expect(raw).toMatch(/milestone:\s*\S+/);
    expect(raw).toMatch(/last-green:/);
  });
});

describe('hillclimb — sub-playbook posture', () => {
  it('case 3 (boundary): explicit performance≠hillclimb re-route; no routing row of its own', async () => {
    const raw = await readShippedPlaybook();

    // Corpus rule "Performance Fix != Hillclimb": a single measured perf
    // issue belongs to the performance playbook, not this program.
    expect(raw).toMatch(/perf[^\n]*issue|single[^\n]*perf/i);
    expect(raw).toMatch(/re-route|route[^\n]*to[^\n]*performance|performance[^\n]*playbook/i);
    expect(raw).toMatch(/performance/i);

    // Sub-playbook posture: the file is reached via the performance
    // work-group dispatch, never by claiming its own routing row.
    expect(raw).not.toMatch(/routes? (?:the prompt |asks? )?to hillclimb/i);

    // No routing row → a hillclimb-shaped ask still resolves `performance`.
    const route = await resolvePlaybookRoute(
      routeArgs('keep improving the dashboard p95 latency toward 200ms'),
    );
    expect(route.playbookId).toBe('performance');
    expect(route.playbookId).not.toBe('hillclimb');
  });

  it('case 4 (malformed): id present but no lanes → frontmatterValid false, routing untouched', async () => {
    const malformedDir = path.join(tmpDir, 'builtin-malformed');
    await fs.mkdir(malformedDir, { recursive: true });
    await fs.writeFile(
      path.join(malformedDir, 'hillclimb.md'),
      '---\nid: hillclimb\n---\nbody without lanes\n',
      'utf8',
    );

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir: malformedDir });
    const malformed = records.find((r) => r.file.endsWith('hillclimb.md'));
    expect(malformed.frontmatterValid).toBe(false);
    expect(malformed.reason).toBe('malformed-frontmatter');

    // Sub-playbook rows are never routed — the malformed file changes
    // nothing about where a hillclimb-shaped ask lands.
    const route = await resolvePlaybookRoute({
      promptText: 'keep improving the dashboard p95 latency toward 200ms',
      executionMode: 'local-build',
      projectRoot,
      homeDir,
      builtinDir: malformedDir,
    });
    expect(route.playbookId).not.toBe('hillclimb');
  });

  it('case 5 (empty/budget): stop criterion stated up front AND rejected iterations still get a verdict', async () => {
    const raw = await readShippedPlaybook();

    // Budget/stop criterion is pinned in the program-bounding step, not
    // discovered at exhaustion.
    const stopIndex = raw.search(/stop criterion|stop condition/i);
    const repeatIndex = raw.search(/repeat|iterate/i);
    expect(stopIndex).toBeGreaterThan(-1);
    expect(repeatIndex).toBeGreaterThan(-1);
    expect(stopIndex).toBeLessThan(repeatIndex);

    // Rejection is a ledgered outcome, not silence — the verdict vocabulary
    // covers both accept and reject sides.
    expect(raw).toMatch(/accept[^\n]*reject|reject[^\n]*accept/i);
    expect(raw).toMatch(/reject[^\n]*\n[^\n]*verdict|verdict[^\n]*reject|reject\w*[^\n]*verdict/i);
  });
});
