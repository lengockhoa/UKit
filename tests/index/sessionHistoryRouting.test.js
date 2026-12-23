import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

// TASK-C85-013 (BL-013), cases 2 + 3: the hook path (skill-router.sh →
// payload.transcript_path → extractor → route state + audit row) and the helper
// path (route-task.mjs --transcript → route state + audit row + decisions.tsv
// feature packet) emit identical bounded counters on the same transcript, and
// no raw transcript text reaches either sink.

const PROJECT_ROOT = path.resolve(process.cwd());
const SKILL_ROUTER_HOOK = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'hooks',
  'skill-router.sh',
);
const ROUTE_TASK = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'ukit',
  'index',
  'route-task.mjs',
);
const ROUTE_CATALOG_TEMPLATE = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'ukit',
  'index',
  'route-catalog.mjs',
);
const EXTRACTOR_TEMPLATE = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'ukit',
  'index',
  'session-history-extractor.mjs',
);

const PROMPT = 'fix the save button';
const CANARY = 'CANARY-PHRASE-9f2-transcript-must-never-leak';

let tmpDir;
let transcriptPath;

function runHookSync({ input }) {
  return execFileSync(SKILL_ROUTER_HOOK, [], {
    cwd: tmpDir,
    env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
    input: JSON.stringify(input),
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function runRouteTask(args) {
  return execFileSync(
    process.execPath,
    [ROUTE_TASK, '--root', tmpDir, ...args],
    {
      cwd: tmpDir,
      env: { ...process.env, UKIT_SELF_IMPROVE: '0' },
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );
}

async function readRouterState() {
  try {
    return JSON.parse(
      await fs.readFile(
        path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
        'utf8',
      ),
    );
  } catch {
    return null;
  }
}

async function readAuditEntries() {
  try {
    const parsed = JSON.parse(
      await fs.readFile(
        path.join(tmpDir, '.ukit', 'storage', 'cache', 'route-audit.json'),
        'utf8',
      ),
    );
    return Array.isArray(parsed?.entries) ? parsed.entries : [];
  } catch {
    return [];
  }
}

async function readDecisionsTsv() {
  try {
    return await fs.readFile(
      path.join(tmpDir, '.ukit', 'storage', 'decisions.tsv'),
      'utf8',
    );
  } catch {
    return '';
  }
}

async function seedSkill(id) {
  const dir = path.join(tmpDir, '.claude', 'skills', id);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'SKILL.md'), `# ${id}\n`, 'utf8');
}

function routeMarker({ requestKey, outcome }) {
  return JSON.stringify({ type: 'ukit-route', requestKey, outcome });
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-history-routing-'));
  transcriptPath = path.join(tmpDir, 'session-transcript.jsonl');
  await fs.mkdir(path.join(tmpDir, '.claude', 'ukit', 'index'), { recursive: true });
  await fs.copyFile(
    ROUTE_CATALOG_TEMPLATE,
    path.join(tmpDir, '.claude', 'ukit', 'index', 'route-catalog.mjs'),
  );
  await fs.copyFile(
    path.join(path.dirname(ROUTE_CATALOG_TEMPLATE), 'lane-signals.mjs'),
    path.join(tmpDir, '.claude', 'ukit', 'index', 'lane-signals.mjs'),
  );
  // The hook loads the extractor lazily from the project's installed index —
  // seed it from the template so the tmp project exercises the real module.
  await fs.copyFile(
    EXTRACTOR_TEMPLATE,
    path.join(tmpDir, '.claude', 'ukit', 'index', 'session-history-extractor.mjs'),
  );
  await fs.mkdir(path.join(tmpDir, '.claude', 'ukit', 'index', 'lib'), { recursive: true });
  await fs.copyFile(path.join(path.dirname(EXTRACTOR_TEMPLATE), 'lib', 'kit.mjs'), path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'kit.mjs')); // the extractor imports it
  await seedSkill('debugging-toolkit');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('hook path emits historySignals into route state (case 2)', () => {
  it('re-ask on a failed same-requestKey attempt lands bounded counters in skill-router-state.json', async () => {
    // Bootstrap: first route establishes the requestKey this prompt resolves to.
    runHookSync({ input: { prompt: PROMPT } });
    const first = await readRouterState();
    expect(first?.requestKey).toBeTruthy();

    // Two-prompt fixture: the earlier route on the same requestKey failed, and
    // the current prompt is the re-ask (the last user entry).
    await fs.writeFile(
      transcriptPath,
      [
        routeMarker({ requestKey: first.requestKey, outcome: 'failed' }),
        JSON.stringify({ type: 'user', message: { content: PROMPT } }),
        JSON.stringify({ type: 'user', message: { content: CANARY } }),
      ].join('\n') + '\n',
      'utf8',
    );

    runHookSync({ input: { prompt: PROMPT, transcript_path: transcriptPath } });

    const state = await readRouterState();
    const signals = state?.routeSummary?.historySignals;
    expect(signals, 'route state must carry historySignals').toBeTruthy();
    expect(signals.priorAttemptCount).toBeGreaterThanOrEqual(1);
    expect(signals.fixLoopCount).toBeGreaterThanOrEqual(1);
    expect(signals.sameSymptomReask).toBe(true);
    expect(signals.degraded).toBe(false);

    // Privacy: no raw transcript text in the state file.
    expect(JSON.stringify(state)).not.toContain(CANARY);
  });

  it('a missing transcript degrades to a zeroed struct instead of dropping routing', async () => {
    runHookSync({ input: { prompt: PROMPT } });
    runHookSync({
      input: {
        prompt: `${PROMPT} please`,
        transcript_path: path.join(tmpDir, 'never-existed.jsonl'),
      },
    });

    const state = await readRouterState();
    const signals = state?.routeSummary?.historySignals;
    expect(signals).toMatchObject({
      priorAttemptCount: 0,
      fixLoopCount: 0,
      degraded: true,
    });
    expect(signals.reason).toBeTruthy();
    // The route itself still resolved.
    expect(state?.fingerprint).toBeTruthy();
  });
});

describe('helper path emits identical counters + decisions.tsv packet (cases 2+3)', () => {
  it('route-task with --transcript reports the same counters the hook computed', async () => {
    // Bootstrap the helper FIRST: its index refresh creates .cache/index —
    // the artifact feeds the requestKey on both surfaces, so keys are stable
    // for every subsequent run.
    runRouteTask([PROMPT]);
    const helperFirst = await readRouterState();
    expect(helperFirst?.requestKey).toBeTruthy();

    runHookSync({ input: { prompt: PROMPT } });
    const hookFirst = await readRouterState();
    expect(hookFirst?.requestKey).toBeTruthy();

    // Transcript carries one failed marker for EACH surface's requestKey —
    // same route asked through both router surfaces.
    await fs.writeFile(
      transcriptPath,
      [
        routeMarker({ requestKey: hookFirst.requestKey, outcome: 'failed' }),
        routeMarker({ requestKey: helperFirst.requestKey, outcome: 'failed' }),
        JSON.stringify({ type: 'user', message: { content: PROMPT } }),
      ].join('\n') + '\n',
      'utf8',
    );

    runHookSync({ input: { prompt: PROMPT, transcript_path: transcriptPath } });
    const hookSignals = (await readRouterState())?.routeSummary?.historySignals;
    expect(hookSignals?.priorAttemptCount).toBeGreaterThanOrEqual(1);
    const helperOut = runRouteTask([PROMPT, '--transcript', transcriptPath]);
    expect(helperOut).toMatch(/history:/i);
    const historyLine = helperOut.split('\n').find((l) => /history:/i.test(l));
    expect(historyLine).toContain(`prior=${hookSignals.priorAttemptCount}`);
    expect(historyLine).toContain(`loop=${hookSignals.fixLoopCount}`);
  });

  it('decisions.tsv + route-audit carry bounded counters and zero transcript text', async () => {
    runRouteTask([PROMPT]);
    const helperFirst = await readRouterState();
    expect(helperFirst?.requestKey).toBeTruthy();

    await fs.writeFile(
      transcriptPath,
      [
        routeMarker({ requestKey: helperFirst.requestKey, outcome: 'failed' }),
        JSON.stringify({ type: 'user', message: { content: CANARY } }),
        JSON.stringify({ type: 'user', message: { content: PROMPT } }),
      ].join('\n') + '\n',
      'utf8',
    );

    // Clear shared state so the rerun takes the full finalize path (which
    // emits the decisions.tsv packet + audit row) rather than the reuse path.
    await fs.rm(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), { force: true });
    await fs.rm(path.join(tmpDir, '.claude', 'ukit', 'route-cache.json'), { force: true });
    await fs.rm(path.join(tmpDir, '.ukit'), { recursive: true, force: true });

    runRouteTask([PROMPT, '--transcript', transcriptPath]);

    const state = await readRouterState();
    const signals = state?.routeSummary?.historySignals;
    expect(signals?.priorAttemptCount).toBeGreaterThanOrEqual(1);
    expect(signals?.fixLoopCount).toBeGreaterThanOrEqual(1);

    const audit = await readAuditEntries();
    expect(audit.length).toBeGreaterThan(0);
    expect(audit[0].historySignals?.priorAttemptCount).toBeGreaterThanOrEqual(1);

    const decisions = await readDecisionsTsv();
    expect(decisions).toContain('route-history');
    expect(decisions).toContain('prior=1');
    expect(decisions).toContain('loop=1');

    // Privacy (case 3): grep the sinks — zero transcript strings.
    expect(decisions).not.toContain(CANARY);
    expect(JSON.stringify(audit)).not.toContain(CANARY);
    expect(JSON.stringify(state)).not.toContain(CANARY);
  });
});
