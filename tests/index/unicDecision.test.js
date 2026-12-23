// @test-serial: it asserts a wall-clock limit of a few hundred ms
// TASK-005 (SPEC §5 FR-011, FR-008): installed-side UNIC decision adapter —
// template_project/.claude/ukit/index/unic-decision.mjs standalone CLI
// (--fixture offline replay, --health-probe no-tools request, stdin batch) and
// the stage-gated shadow hook in route-task.mjs. The mirror duplicates the
// src/decision/protocol.js encode/parse contract (parity-tested here); the
// route hook is byte-identical at decisionPlane.stage='off' and records a
// redacted decisions.tsv receipt row when a shadow batch is attempted.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CLI_PATH = path.join(
  repoRoot,
  'template_project', '.claude', 'ukit', 'index', 'unic-decision.mjs',
);
const loadCliModule = () => import('../../template_project/.claude/ukit/index/unic-decision.mjs');
const loadRouteTaskModule = () => import('../../template_project/.claude/ukit/index/route-task.mjs');
const loadSrcProtocol = () => import('../../src/decision/protocol.js');

const QUESTIONS = [
  {
    decisionKey: 'route.intent-kind.v1',
    kind: 'choice',
    instruction: 'Pick the intent kind.',
    candidates: ['informational', 'mutation', 'investigation', 'review', 'delivery'],
  },
  {
    decisionKey: 'route.rigor.v1',
    kind: 'score',
    instruction: 'Rigor level inside deterministic floors.',
    candidates: ['r0', 'r1', 'r2', 'r3', 'r4'],
  },
];

function toolCall(name, args) {
  return {
    id: `call_${name}`,
    type: 'function',
    function: { name, arguments: JSON.stringify(args) },
  };
}

function okResponse(calls) {
  return {
    choices: [
      {
        finish_reason: 'tool_calls',
        message: { role: 'assistant', content: null, tool_calls: calls },
      },
    ],
  };
}

function runCli(args, { input = '', env = {}, cwd } = {}) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    input,
    encoding: 'utf8',
    cwd: cwd ?? repoRoot,
    env: { ...process.env, ...env },
    timeout: 15_000,
  });
}

let workRoot;
let homeDir;
let savedHome;
let savedUserProfile;

beforeEach(async () => {
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-unicdec-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-unicdec-home-'));
  savedHome = process.env.HOME;
  savedUserProfile = process.env.USERPROFILE;
  process.env.HOME = homeDir;
  process.env.USERPROFILE = homeDir;
});

afterEach(async () => {
  if (savedHome === undefined) delete process.env.HOME;
  else process.env.HOME = savedHome;
  if (savedUserProfile === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = savedUserProfile;
  delete process.env.UKIT_DECISION_CLI_PATH;
  await fs.rm(workRoot, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

async function writeProjectFile(relativePath, contents) {
  const absolutePath = path.join(workRoot, relativePath);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, contents, 'utf8');
}

async function writeFixture(name, value) {
  const fixturePath = path.join(workRoot, name);
  await fs.writeFile(fixturePath, JSON.stringify(value), 'utf8');
  return fixturePath;
}

describe('unic-decision.mjs --fixture (offline replay)', () => {
  it('replays a valid batch response: normalized answers, exit 0, zero dispatch', async () => {
    const fixturePath = await writeFixture('valid.json', {
      questions: QUESTIONS,
      response: okResponse([
        toolCall('route.intent-kind.v1', {
          value: 'mutation',
          probabilities: { mutation: 0.8, investigation: 0.2 },
          confidence: 0.9,
        }),
        toolCall('route.rigor.v1', { value: 'r1' }),
      ]),
    });

    const run = runCli(['--fixture', fixturePath]);
    expect(run.status).toBe(0);
    const out = JSON.parse(run.stdout);
    expect(out.status).toBe('accepted');
    expect(out.finishReason).toBe('tool_calls');
    expect(out.answers).toHaveLength(2);
    const intent = out.answers.find((a) => a.decisionKey === 'route.intent-kind.v1');
    expect(intent).toMatchObject({
      kind: 'choice',
      value: 'mutation',
      validationStatus: 'valid',
      calibration: 'eligible',
      fallbackCode: null,
    });
    const rigor = out.answers.find((a) => a.decisionKey === 'route.rigor.v1');
    expect(rigor).toMatchObject({ kind: 'score', value: 2, validationStatus: 'valid' });
    // Calls are data only: the CLI parses arguments once and never dispatches —
    // no tool result is fed back and no second request is made (fixture mode
    // performs zero transport by construction).
  });
  it('malformed args / duplicate names invalidate only their question (partial, exit 0)', async () => {
    const threeQuestions = [
      ...QUESTIONS,
      {
        decisionKey: 'capability.impact.v1',
        kind: 'noul',
        instruction: 'P(the impact capability should activate).',
      },
    ];
    const fixturePath = await writeFixture('malformed.json', {
      questions: threeQuestions,
      response: okResponse([
        { id: 'c1', type: 'function', function: { name: 'route.intent-kind.v1', arguments: '{bad json' } },
        toolCall('route.rigor.v1', { value: 'r2' }),
        toolCall('route.rigor.v1', { value: 'r3' }),
        toolCall('capability.impact.v1', { value: true }),
      ]),
    });

    const run = runCli(['--fixture', fixturePath]);
    expect(run.status).toBe(0);
    const out = JSON.parse(run.stdout);
    expect(out.status).toBe('partial');
    const intent = out.answers.find((a) => a.decisionKey === 'route.intent-kind.v1');
    expect(intent.validationStatus).toBe('invalid');
    expect(intent.fallbackCode).toBe('malformed-arguments');
    const rigor = out.answers.find((a) => a.decisionKey === 'route.rigor.v1');
    expect(rigor.validationStatus).toBe('invalid');
    expect(rigor.fallbackCode).toBe('duplicate-answer');
    const capability = out.answers.find((a) => a.decisionKey === 'capability.impact.v1');
    expect(capability.validationStatus).toBe('valid');
    expect(capability.value).toBe(1);
  });
});

describe('unic-decision.mjs --health-probe', () => {
  it('builds a no-tools request; plain message.content is accepted only for the probe', async () => {
    const { runHealthProbe } = await loadCliModule();
    const seen = [];
    const transport = async (url, init) => {
      seen.push({ url, init });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'pong' } }],
        }),
      };
    };
    const result = await runHealthProbe({
      transport,
      env: { UKIT_DECISION_BASE_URL: 'https://unic.example.test', UKIT_DECISION_API_KEY: 'tok' },
      projectRoot: workRoot,
      homeDir,
    });
    expect(result.status).toBe('ok');
    expect(seen).toHaveLength(1);
    const body = JSON.parse(seen[0].init.body);
    expect(body.tools).toBeUndefined();
    expect(body.messages).toEqual([{ role: 'user', content: 'ping' }]);
    expect(seen[0].url).toBe('https://unic.example.test/v1/chat/completions');
    expect(seen[0].init.headers.Authorization).toBe('Bearer tok');
  });

  it('a content-only response is NOT a batch answer (invalid, not dispatched)', async () => {
    const { parseBatchResponse } = await loadCliModule();
    const result = parseBatchResponse(
      { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'mutation' } }] },
      QUESTIONS,
    );
    expect(result.status).toBe('invalid');
    expect(result.answers.every((a) => a.validationStatus === 'invalid')).toBe(true);
  });
});

describe('protocol parity — mirror vs src/decision/protocol.js', () => {
  it('same parse outcome on shared fixtures', async () => {
    const mirror = await loadCliModule();
    const src = await loadSrcProtocol();
    const fixtures = [
      okResponse([
        toolCall('route.intent-kind.v1', { value: 'mutation', probabilities: { mutation: 0.9 } }),
        toolCall('route.rigor.v1', { value: 'r1' }),
      ]),
      okResponse([
        { id: 'x', type: 'function', function: { name: 'route.intent-kind.v1', arguments: 'not-json' } },
        toolCall('route.rigor.v1', { value: 'r99' }),
      ]),
      okResponse([]),
      { choices: [{ finish_reason: 'stop', message: { content: 'text only' } }] },
      okResponse([toolCall('unknown.key.v1', { value: 'x' })]),
      okResponse([toolCall('route.intent-kind.v1', { value: 'not-in-enum' })]),
    ];
    for (const response of fixtures) {
      expect(mirror.parseBatchResponse(response, QUESTIONS))
        .toEqual(src.parseBatchResponse(response, QUESTIONS));
    }
  });

  it('same encoded request shape on shared questions', async () => {
    const mirror = await loadCliModule();
    const src = await loadSrcProtocol();
    const packet = { stateVersion: 1, taskClass: 'fix' };
    expect(mirror.encodeBatch({ model: 'm', statePacket: packet, questions: QUESTIONS }))
      .toEqual(src.encodeBatch({ model: 'm', statePacket: packet, questions: QUESTIONS }));
    expect(mirror.classifyLanguage('fix the bug')).toBe(src.classifyLanguage('fix the bug'));
    expect(mirror.classifyLanguage('sửa lỗi này')).toBe(src.classifyLanguage('sửa lỗi này'));
  });

  it('non-array candidates resolve to out-of-enum on both sides — no TypeError', async () => {
    const mirror = await loadCliModule();
    const src = await loadSrcProtocol();
    const questions = [
      { decisionKey: 'route.intent-kind.v1', kind: 'choice', instruction: 'Pick.' },
    ];
    const response = okResponse([toolCall('route.intent-kind.v1', { value: 'mutation' })]);
    const mirrorResult = mirror.parseBatchResponse(response, questions);
    expect(mirrorResult).toEqual(src.parseBatchResponse(response, questions));
    expect(mirrorResult.answers[0].fallbackCode).toBe('out-of-enum');
  });

  it('requestBatch resolves malformed-question — never throws — on a cyclic statePacket', async () => {
    const mirror = await loadCliModule();
    const statePacket = { stateVersion: 1, taskClass: 'fix' };
    statePacket.self = statePacket; // cyclic → stableStringify RangeError
    let transportCalls = 0;
    const result = await mirror.requestBatch(
      { statePacket, questions: QUESTIONS },
      {
        config: { decisionPlane: { enabled: true } },
        transport: async () => {
          transportCalls += 1;
          return okResponse([]);
        },
      },
    );
    expect(result).toMatchObject({
      status: 'invalid',
      fallbackCode: 'malformed-question',
      checkpoint: null,
    });
    expect(transportCalls).toBe(0);
  });

});

describe('route-task decision-plane shadow hook', () => {
  it('stage=off: byte-identical route output, zero adapter invocation', async () => {
    const markerPath = path.join(workRoot, 'adapter-called.marker');
    const fakeCli = path.join(workRoot, 'fake-cli.mjs');
    await fs.writeFile(
      fakeCli,
      `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(markerPath)}, 'called');\nprocess.stdout.write('{"status":"accepted","answers":[]}\\n');\n`,
      'utf8',
    );
    process.env.UKIT_DECISION_CLI_PATH = fakeCli;

    const { routeTask } = await loadRouteTaskModule();
    const input = {
      rootDir: workRoot,
      promptText: 'fix the typo in readme',
      targetFile: 'README.md',
      adapter: 'claude',
      commandNamespace: '.claude',
    };

    // Baseline: no decisionPlane key at all (absence = off).
    await writeProjectFile('.ukit/storage/config.json', JSON.stringify({ routing: {} }));
    const baseline = await routeTask(input, { deadlineMs: 20_000 });

    // Explicit off must produce the identical route shape.
    await writeProjectFile(
      '.ukit/storage/config.json',
      JSON.stringify({ routing: {}, decisionPlane: { enabled: true, stage: 'off' } }),
    );
    const offRun = await routeTask(input, { deadlineMs: 20_000 });

    expect(offRun.routeSummary).toEqual(baseline.routeSummary);
    expect(offRun.routeSummary.line).toBe(baseline.routeSummary.line);
    expect(offRun.routeSummary.decisionPlane).toBeUndefined();
    // Zero adapter invocation: the fake CLI was never spawned and no receipt row exists.
    await expect(fs.stat(markerPath)).rejects.toThrow();
    await expect(
      fs.stat(path.join(workRoot, '.ukit', 'storage', 'decisions.tsv')),
    ).rejects.toThrow();
  });

  it('stage=shadow: adapter runs, redacted decisions.tsv row is appended, route stays deterministic', async () => {
    const markerPath = path.join(workRoot, 'adapter-called.marker');
    const fakeCli = path.join(workRoot, 'fake-cli.mjs');
    await fs.writeFile(
      fakeCli,
      [
        `import fs from 'node:fs';`,
        `fs.writeFileSync(${JSON.stringify(markerPath)}, 'called');`,
        `process.stdout.write(JSON.stringify({`,
        `  status: 'accepted',`,
        `  checkpoint: 'unic-decision/laya-multilingual',`,
        `  latencyClass: 'fast',`,
        `  answers: [`,
        `    { decisionKey: 'route.intent-kind.v1', kind: 'choice', value: 'mutation',`,
        `      probabilities: { mutation: 0.9 }, validationStatus: 'valid', fallbackCode: null },`,
        `  ],`,
        `}) + '\\n');`,
      ].join('\n'),
      'utf8',
    );
    process.env.UKIT_DECISION_CLI_PATH = fakeCli;
    await writeProjectFile(
      '.ukit/storage/config.json',
      JSON.stringify({ decisionPlane: { routeShadow: { enabled: true, inline: true, maxPerDay: 1000 }, enabled: true, stage: 'shadow' } }),
    );

    const { routeTask } = await loadRouteTaskModule();
    const result = await routeTask(
      {
        rootDir: workRoot,
        promptText: 'fix the typo in readme',
        targetFile: 'README.md',
        adapter: 'claude',
        commandNamespace: '.claude',
      },
      { deadlineMs: 20_000 },
    );

    // Adapter ran (marker), receipt attached additively, deterministic fields unchanged.
    await fs.stat(markerPath);
    const receipt = result.routeSummary.decisionPlane;
    expect(receipt).toBeTruthy();
    expect(receipt.stage).toBe('shadow');
    // Default caps (8 questions / 11 labels) skip playbook.select.v1 (enum-cap) and
    // verification.depth.v1 (redundant): partial coverage is never reported as accepted.
    expect(receipt.outcomeClass).toBe('partial');
    // Only baseline-comparable questions are sent (unscorable ones are 'no-baseline').
    expect(receipt.coverage.total).toBe(10);
    expect(receipt.coverage.asked).toBeGreaterThanOrEqual(3);
    expect(receipt.coverage.asked).toBeLessThan(8);
    expect(receipt.coverage.complete).toBe(false);
    expect(receipt.decisionKeys).toContain('route.intent-kind.v1');
    expect(receipt.checkpoint).toBe('unic-decision/laya-multilingual');
    // Deterministic policy stays authoritative — the shadow answer never
    // rewrites the route's own fields.
    expect(result.routeSummary.executionMode).toBeTruthy();

    const tsvPath = path.join(workRoot, '.ukit', 'storage', 'decisions.tsv');
    const tsv = await fs.readFile(tsvPath, 'utf8');
    const lines = tsv.trim().split('\n');
    expect(lines[0]).toBe('ts\tphase\tdecision\twhy\tevidence\tresult');
    // BL-017: one decisions.tsv receipt per question in the batch (all rows
    // share the batchId inside the evidence cell) — header + >=3 question rows.
    expect(lines.length).toBeGreaterThanOrEqual(4);
    const row = lines[1].split('\t');
    expect(row[1]).toBe('decision-plane');
    expect(row[2]).toBe('route-shadow');
    // Codes/bands only — no prompt text, no state, no raw probabilities.
    expect(tsv).not.toContain('fix the typo');
    // ISO timestamps can contain `0.9` (e.g. seconds 00.903); inspect only payload cells.
    const payload = lines.slice(1).map((line) => line.split('\t').slice(1).join('\t')).join('\n');
    expect(payload).not.toContain('0.9');
    expect(row[5]).toContain('partial');
  });

  // Regression (fix round 1, reviewer finding 1): the rigor baseline lives at
  // routeSummary.execution.rigor ('R0'-'R4'), not routeSummary.rigor — and the
  // score answer (integer 1-5) maps to the candidate label before comparing.
  it('rigor score answers count in agreement via the execution.rigor baseline', async () => {
    const { runRouteDecisionShadow } = await loadRouteTaskModule();
    const config = {
      decisionPlane: { routeShadow: { enabled: true, inline: true, maxPerDay: 1000 },
        enabled: true,
        stage: 'shadow',
        families: { route: { stage: 'off' }, rigor: { stage: 'shadow' } },
      },
    };
    const spawnWithScore = (value) => () => ({
      status: 0,
      stdout: JSON.stringify({
        status: 'accepted',
        answers: [{
          decisionKey: 'route.rigor.v1', kind: 'score', value,
          probabilities: { r0: 0.1, r1: 0.2, r2: 0.6, r3: 0.1, r4: 0 },
          validationStatus: 'valid', fallbackCode: null,
        }],
      }),
    });
    const routeSummary = { execution: { rigor: 'R2' } };
    const agree = await runRouteDecisionShadow({
      rootDir: workRoot, config, routeSummary,
      spawnImpl: spawnWithScore(3), appendDecisionImpl: async () => {},
    });
    expect(agree.agreement).toBe('agree');
    const disagree = await runRouteDecisionShadow({
      rootDir: workRoot, config, routeSummary,
      spawnImpl: spawnWithScore(5), appendDecisionImpl: async () => {},
    });

    expect(disagree.agreement).toBe('disagree');
  });

  // BL-017 (case 3, endpoint down): a dead unic-decision endpoint must be a
  // typed failure — 'fallback' receipts are still appended (never silently
  // lost) and every deterministic route field stays byte-identical to the
  // stage='off' baseline.
  it('endpoint down: typed failure receipts + deterministic fallback, route output identical', async () => {
    const fakeCli = path.join(workRoot, 'dead-cli.mjs');
    await fs.writeFile(
      fakeCli,
      `process.stderr.write('endpoint down\\n');\nprocess.exit(2);\n`,
      'utf8',
    );
    process.env.UKIT_DECISION_CLI_PATH = fakeCli;
    const input = {
      rootDir: workRoot,
      promptText: 'fix the typo in readme',
      targetFile: 'README.md',
      adapter: 'claude',
      commandNamespace: '.claude',
    };

    const { routeTask } = await loadRouteTaskModule();
    await writeProjectFile(
      '.ukit/storage/config.json',
      JSON.stringify({ routing: {}, decisionPlane: { enabled: true, stage: 'off' } }),
    );
    const baseline = await routeTask(input, { deadlineMs: 20_000 });

    await writeProjectFile(
      '.ukit/storage/config.json',
      JSON.stringify({ routing: {}, decisionPlane: { routeShadow: { enabled: true, inline: true, maxPerDay: 1000 }, enabled: true, stage: 'shadow' } }),
    );
    const down = await routeTask(input, { deadlineMs: 20_000 });

    // The deterministic route is authoritative — every field except the
    // additive decisionPlane receipt equals the stage='off' run.
    const { decisionPlane: _dp, ...downFields } = down.routeSummary;
    expect(downFields).toEqual(baseline.routeSummary);

    const receipt = down.routeSummary.decisionPlane;
    expect(receipt.outcomeClass).toBe('unavailable');
    expect(receipt.fallbackCode).toBeTruthy();

    // Zero receipts lost silently: every enabled question leaves a typed
    // 'fallback' row with a shared batchId token.
    const tsv = await fs.readFile(
      path.join(workRoot, '.ukit', 'storage', 'decisions.tsv'),
      'utf8',
    );
    const rows = tsv.trim().split('\n').slice(1);
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows.every((line) => line.includes('route-fallback'))).toBe(true);
    expect(rows.every((line) => line.includes('unavailable'))).toBe(true);
    const batches = new Set(
      rows.map((line) => line.match(/batch=(\S+)/)?.[1]).filter(Boolean),
    );
    expect(batches.size).toBe(1);
  });

  // BL-017 (case 4, authority): a shadow answer that disagrees with the
  // deterministic route can only land on the additive decisionPlane block —
  // it never rewrites a route field.
  it('disagreeing shadow: decisionPlane is receipt-only, route fields untouched', async () => {
    const fakeCli = path.join(workRoot, 'disagree-cli.mjs');
    await fs.writeFile(
      fakeCli,
      [
        `process.stdout.write(JSON.stringify({`,
        `  status: 'accepted', checkpoint: 'test/ckpt', latencyClass: 'fast',`,
        `  answers: [`,
        `    { decisionKey: 'route.intent-kind.v1', kind: 'choice', value: 'delivery',`,
        `      probabilities: { delivery: 0.95 }, validationStatus: 'valid', fallbackCode: null },`,
        `    { decisionKey: 'playbook.select.v1', kind: 'choice', value: 'release',`,
        `      probabilities: { release: 0.9 }, validationStatus: 'valid', fallbackCode: null },`,
        `  ],`,
        `}) + '\\n');`,
      ].join('\n'),
      'utf8',
    );
    process.env.UKIT_DECISION_CLI_PATH = fakeCli;
    const input = {
      rootDir: workRoot,
      promptText: 'fix the typo in readme',
      targetFile: 'README.md',
      adapter: 'claude',
      commandNamespace: '.claude',
    };

    const { routeTask } = await loadRouteTaskModule();
    await writeProjectFile(
      '.ukit/storage/config.json',
      JSON.stringify({ routing: {}, decisionPlane: { enabled: true, stage: 'off' } }),
    );
    const baseline = await routeTask(input, { deadlineMs: 20_000 });

    await writeProjectFile(
      '.ukit/storage/config.json',
      JSON.stringify({ routing: {}, decisionPlane: { routeShadow: { enabled: true, inline: true, maxPerDay: 1000 }, enabled: true, stage: 'shadow' } }),
    );
    const shadowed = await routeTask(input, { deadlineMs: 20_000 });

    const { decisionPlane: _dp, ...shadowFields } = shadowed.routeSummary;
    expect(shadowFields).toEqual(baseline.routeSummary);
    expect(shadowed.routeSummary.decisionPlane.batchId).toBeTruthy();
    // The adapter picked 'delivery'/'release' for a mutation/fix route —
    // disagreement is recorded, not obeyed.
    expect(['disagree', 'mixed']).toContain(shadowed.routeSummary.decisionPlane.agreement);
  });

  // BL-017 (case 7, latency bound): the adapter deadline is capped at
  // DECISION_SHADOW_TIMEOUT_CAP_MS (+1s spawn margin) even when config asks
  // for longer — a slow endpoint always degrades to the deterministic
  // fallback and the route still completes.
  it('slow endpoint: timeout cap fires, deterministic fallback used, route unblocked', async () => {
    const slowCli = path.join(workRoot, 'slow-cli.mjs');
    await fs.writeFile(
      slowCli,
      `setTimeout(() => process.stdout.write('{"status":"accepted","answers":[]}\\n'), 60000);\n`,
      'utf8',
    );
    process.env.UKIT_DECISION_CLI_PATH = slowCli;
    await writeProjectFile(
      '.ukit/storage/config.json',
      JSON.stringify({
        routing: {},
        decisionPlane: { routeShadow: { enabled: true, inline: true, maxPerDay: 1000 }, enabled: true, stage: 'shadow', timeoutMs: 60000 },
      }),
    );

    const { routeTask } = await loadRouteTaskModule();
    const started = Date.now();
    const result = await routeTask(
      {
        rootDir: workRoot,
        promptText: 'fix the typo in readme',
        targetFile: 'README.md',
        adapter: 'claude',
        commandNamespace: '.claude',
      },
      { deadlineMs: 20_000 },
    );
    const elapsed = Date.now() - started;

    const receipt = result.routeSummary.decisionPlane;
    expect(receipt).toBeTruthy();
    expect(receipt.outcomeClass).toBe('unavailable');
    expect(receipt.fallbackCode).toBeTruthy();
    // The 3s cap (+1s spawn margin) held even though config asked for 60s.
    expect(elapsed).toBeLessThan(15_000);
    expect(result.routeSummary.executionMode).toBeTruthy();
  });

  // Regression (fix round 1, reviewer finding 2): probabilities are keyed by
  // candidate label ('r0'-'r4'), not the integer score — the band must resolve
  // instead of collapsing to 'unknown'.
  it('probabilityBands resolves score answers by candidate label, not integer value', async () => {
    const { runRouteDecisionShadow } = await loadRouteTaskModule();
    const config = {
      decisionPlane: { routeShadow: { enabled: true, inline: true, maxPerDay: 1000 },
        enabled: true,
        stage: 'shadow',
        families: { route: { stage: 'off' }, rigor: { stage: 'shadow' } },
      },
    };
    const receipt = await runRouteDecisionShadow({
      rootDir: workRoot,
      config,
      routeSummary: { execution: { rigor: 'R2' } },
      spawnImpl: () => ({
        status: 0,
        stdout: JSON.stringify({
          status: 'accepted',
          answers: [{
            decisionKey: 'route.rigor.v1', kind: 'score', value: 3,
            probabilities: { r0: 0.1, r1: 0.2, r2: 0.6, r3: 0.1, r4: 0 },
            validationStatus: 'valid', fallbackCode: null,
          }],
        }),
      }),
      appendDecisionImpl: async () => {},
    });
    expect(receipt.probabilityBands['route.rigor.v1']).toBe('medium');
  });
});
describe('unic-decision.mjs main-gate — symlinked invocation', () => {
  // Installed mirrors reach the CLI through a symlinked directory
  // (.codex/ukit -> ../.claude/ukit): argv[1] carries the symlink path while
  // import.meta.url is realpath'd. The gate must still run main() — a silent
  // exit 0 with empty output is the regression this guards.
  it('runs main() when invoked through a symlink: usage error on empty stdin, not silent exit 0', async () => {
    const linkPath = path.join(workRoot, 'unic-decision.mjs');
    await fs.symlink(CLI_PATH, linkPath);
    const run = spawnSync(process.execPath, [linkPath], {
      input: '', encoding: 'utf8', cwd: repoRoot,
      env: { ...process.env, HOME: homeDir, USERPROFILE: homeDir },
      timeout: 15_000,
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('unic-decision:');
  });
});

describe('unic-decision.mjs requestBatch — deadline + retry budget (TASK-C91-011)', () => {
  const env = {
    UKIT_DECISION_BASE_URL: 'https://unic.example.test',
    UKIT_DECISION_API_KEY: 'tok',
  };
  const batch = () => ({
    batchId: 'b1',
    statePacket: { stateVersion: 1, taskClass: 'fix' },
    questions: QUESTIONS,
  });
  const textResponse = (text) => ({ ok: true, status: 200, text: async () => text });
  const config = {
    decisionPlane: {
      enabled: true,
      checkpoints: {
        default: 'laya-multilingual',
        english: 'laya-en',
        unknownLanguage: 'laya-auto',
      },
    },
  };

  it('bounds a stalled response body by the deadline once headers arrived', async () => {
    const { requestBatch } = await loadCliModule();
    const transport = async () => ({
      ok: true,
      status: 200,
      // Headers resolve but the body stream never completes.
      text: () => new Promise(() => {}),
    });
    const verdict = await Promise.race([
      requestBatch(
        { ...batch(), deadlineMs: 60 },
        { transport, env, projectRoot: workRoot, homeDir },
      ),
      new Promise((r) => setTimeout(() => r('HUNG'), 1000)),
    ]);
    expect(verdict).not.toBe('HUNG');
    expect(verdict.status).toBe('timeout');
    expect(verdict.fallbackCode).toBe('deadline-exceeded');
  });

  it('charges retries against the cumulative caller budget, not a fresh deadline', async () => {
    const { requestBatch } = await loadCliModule();
    let transportCalls = 0;
    const transport = async () => {
      transportCalls += 1;
      if (transportCalls === 1) {
        await new Promise((r) => setTimeout(r, 80));
        return { ok: false, status: 500, text: async () => '{}' };
      }
      await new Promise((r) => setTimeout(r, 80));
      return textResponse(JSON.stringify(okResponse([])));
    };
    const t0 = Date.now();
    const result = await requestBatch(
      { ...batch(), deadlineMs: 100 },
      { transport, env, projectRoot: workRoot, homeDir },
    );
    const elapsed = Date.now() - t0;
    expect(transportCalls).toBe(2);
    // Old code re-armed the full deadline per attempt → >=160ms + body read.
    expect(elapsed).toBeLessThan(150);
    expect(result.status).toBe('timeout');
    expect(result.fallbackCode).toBe('deadline-exceeded');
  });

  it('fingerprints the bytes actually sent after a checkpoint fallback', async () => {
    const { requestBatch } = await loadCliModule();
    const bodies = [];
    const transport = async (url, init) => {
      bodies.push(init.body);
      if (bodies.length === 1) {
        return {
          ok: false,
          status: 400,
          clone() {
            return {
              text: async () => JSON.stringify({
                error: { code: 'model_not_found', message: 'no such model' },
              }),
            };
          },
        };
      }
      return textResponse(JSON.stringify(okResponse([
        toolCall('route.intent-kind.v1', { value: 'mutation' }),
        toolCall('route.rigor.v1', { value: 'r1' }),
      ])));
    };
    const result = await requestBatch(batch(), {
      transport, env, config, projectRoot: workRoot, homeDir,
    });
    expect(result.status).toBe('accepted');
    expect(bodies).toHaveLength(2);
    const sentFingerprint = createHash('sha256')
      .update(bodies[1])
      .digest('hex')
      .slice(0, 16);
    const staleFingerprint = createHash('sha256')
      .update(bodies[0])
      .digest('hex')
      .slice(0, 16);
    expect(sentFingerprint).not.toBe(staleFingerprint);
    expect(result.requestFingerprint).toBe(sentFingerprint);
  });

  it('joins multi-frame SSE tool_call deltas into one completion', async () => {
    const { requestBatch } = await loadCliModule();
    const frames = [
      'data: {"id":"x","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"role":"assistant","tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"route.intent-kind.v1","arguments":"{\\"val"}}]}}]}',
      'data: {"id":"x","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"ue\\":\\"mutation\\"}"}}]}}]}',
      'data: {"id":"x","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"tool_calls":[{"index":1,"id":"call_2","type":"function","function":{"name":"route.rigor.v1","arguments":"{\\"value\\":\\"r1\\"}"}}]},"finish_reason":"tool_calls"}]}',
      'data: [DONE]',
      '',
    ].join('\n');
    const transport = async () => textResponse(frames);
    const result = await requestBatch(batch(), {
      transport, env, projectRoot: workRoot, homeDir,
    });
    expect(result.status).toBe('accepted');
    const intent = result.answers.find((a) => a.decisionKey === 'route.intent-kind.v1');
    expect(intent).toMatchObject({ value: 'mutation', validationStatus: 'valid' });
  });

  it('returns malformed-response for SSE frames that cannot join — no hang', async () => {
    const { requestBatch } = await loadCliModule();
    const frames = 'data: not-json-at-all\ndata: [DONE]\n';
    const transport = async () => textResponse(frames);
    const result = await requestBatch(batch(), {
      transport, env, projectRoot: workRoot, homeDir,
    });
    expect(result.status).toBe('invalid');
    expect(result.fallbackCode).toBe('malformed-response');
  });

  it('health probe cancels the response body so the keep-alive socket is freed', async () => {
    const { runHealthProbe } = await loadCliModule();
    let cancelled = false;
    const transport = async () => ({
      ok: true,
      status: 200,
      body: { cancel: async () => { cancelled = true; } },
      text: async () => '{}',
    });
    const result = await runHealthProbe({
      transport, env, projectRoot: workRoot, homeDir,
    });
    expect(result.status).toBe('ok');
    expect(cancelled).toBe(true);
  });

  it('rejects stdin batches over the byte cap without accumulating them', async () => {
    const overLimit = 'x'.repeat(1.5 * 1024 * 1024);
    const run = runCli([], {
      input: overLimit,
      env: { UKIT_TEST_ROOT: workRoot, HOME: homeDir, USERPROFILE: homeDir },
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('exceeds');
    expect(run.stderr).not.toContain('expected a batch JSON');
  });
});
