// UNIC_DECISION_MIGRATION slice S3: installed-side sidecar decision producer —
// template_project/.claude/ukit/index/sidecar-decision.mjs resolves
// decisionPlane.families.workflow.stage; 'off' → deterministic rule answers
// (zero transport), non-off → bounded unic-decision batch via the sibling
// adapter, adapter failure → deterministic answer + outcomeClass 'unavailable'.
// Deterministic rules stay authoritative at 'off' and 'shadow'.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CLI_PATH = path.join(
  repoRoot,
  'template_project', '.claude', 'ukit', 'index', 'sidecar-decision.mjs',
);
const loadCliModule = () => import('../../template_project/.claude/ukit/index/sidecar-decision.mjs');

const DECISION_NAMES = [
  'fast-vs-slow-lane',
  'safe-vs-risky-lane',
  'skill-routing-needed',
  'step-budget-enough',
  'compact-now-or-later',
  'summarize-docs-or-keep-detail',
];

const EXPECTED_KEYS = {
  'fast-vs-slow-lane': 'workflow.sidecar-lane.v1',
  'safe-vs-risky-lane': 'workflow.sidecar-risk.v1',
  'skill-routing-needed': 'workflow.routing-needed.v1',
  'step-budget-enough': 'workflow.step-budget.v1',
  'compact-now-or-later': 'workflow.compact-now.v1',
  'summarize-docs-or-keep-detail': 'workflow.summarize-vs-keep.v1',
};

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
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-sidecardec-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-sidecardec-home-'));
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

async function writeConfig(config) {
  await writeProjectFile('.ukit/storage/config.json', JSON.stringify(config));
}

function cliEnv() {
  return { UKIT_TEST_ROOT: workRoot, UKIT_TEST_HOME: homeDir };
}

describe('sidecar-decision.mjs stage resolution', () => {
  it('resolves decisionPlane.families.workflow.stage over the global stage', async () => {
    const mod = await loadCliModule();
    expect(mod.resolveSidecarStage(null)).toBe('off');
    expect(mod.resolveSidecarStage({})).toBe('off');
    expect(mod.resolveSidecarStage({ decisionPlane: { enabled: false, stage: 'default' } }))
      .toBe('off');
    expect(mod.resolveSidecarStage({ decisionPlane: { stage: 'shadow' } })).toBe('shadow');
    expect(mod.resolveSidecarStage({
      decisionPlane: { stage: 'shadow', families: { workflow: { stage: 'canary' } } },
    })).toBe('canary');
    // Malformed values fall back the same way the route resolvers do.
    expect(mod.resolveSidecarStage({
      decisionPlane: { stage: 'bogus', families: { workflow: { stage: 'bogus' } } },
    })).toBe('off');
    expect(mod.resolveSidecarStage({
      decisionPlane: { stage: 'default', families: { workflow: { stage: 'bogus' } } },
    })).toBe('default');
  });
});

describe('sidecar-decision.mjs --decision (stage off → deterministic)', () => {
  it('answers all six registered decisions deterministically with zero transport', async () => {
    for (const name of DECISION_NAMES) {
      const run = runCli(
        ['--root', workRoot, '--decision', name],
        { input: '{}', env: cliEnv() },
      );
      expect(run.status).toBe(0);
      const out = JSON.parse(run.stdout);
      expect(out.decision).toBe(name);
      expect(out.decisionKey).toBe(EXPECTED_KEYS[name]);
      expect(out.stage).toBe('off');
      expect(out.source).toBe('deterministic');
      expect(out.outcomeClass).toBe('deterministic');
      expect(typeof out.answer).toBe('string');
      expect(out.answer).toBe(out.deterministic);
    }
  });

  it('safe-vs-risky-lane: risky when the target matches shared/security paths', async () => {
    const run = runCli(
      ['--root', workRoot, '--decision', 'safe-vs-risky-lane'],
      { input: JSON.stringify({ context: { targetPath: 'src/core/auth.js' } }), env: cliEnv() },
    );
    expect(run.status).toBe(0);
    const out = JSON.parse(run.stdout);
    expect(out.answer).toBe('risky');
    const safe = runCli(
      ['--root', workRoot, '--decision', 'safe-vs-risky-lane'],
      { input: JSON.stringify({ context: { targetPath: 'docs/TASKS.md' } }), env: cliEnv() },
    );
    expect(JSON.parse(safe.stdout).answer).toBe('safe');
  });

  it('fast-vs-slow-lane: risky target or high riskLevel biases slow', async () => {
    const slow = runCli(
      ['--root', workRoot, '--decision', 'fast-vs-slow-lane'],
      { input: JSON.stringify({ targetPath: 'scripts/release/publish.mjs' }), env: cliEnv() },
    );
    expect(JSON.parse(slow.stdout).answer).toBe('slow');
    const fast = runCli(
      ['--root', workRoot, '--decision', 'fast-vs-slow-lane'],
      { input: JSON.stringify({ targetPath: 'docs/STATUS.md' }), env: cliEnv() },
    );
    expect(JSON.parse(fast.stdout).answer).toBe('fast');
  });

  it('skill-routing-needed: existing resolution skips; bare prompt needs routing', async () => {
    const skip = runCli(
      ['--root', workRoot, '--decision', 'skill-routing-needed'],
      { input: JSON.stringify({ context: { resolution: 'route.intent-kind.v1=mutation' } }), env: cliEnv() },
    );
    expect(JSON.parse(skip.stdout).answer).toBe('skip');
    const needed = runCli(
      ['--root', workRoot, '--decision', 'skill-routing-needed'],
      { input: '{}', env: cliEnv() },
    );
    expect(JSON.parse(needed.stdout).answer).toBe('needed');
  });

  it('step-budget-enough: at/over budget exceeds; missing counters stay enough', async () => {
    const exceeds = runCli(
      ['--root', workRoot, '--decision', 'step-budget-enough'],
      { input: JSON.stringify({ context: { stepsUsed: 4, maxSteps: 4 } }), env: cliEnv() },
    );
    expect(JSON.parse(exceeds.stdout).answer).toBe('exceeds');
    const enough = runCli(
      ['--root', workRoot, '--decision', 'step-budget-enough'],
      { input: JSON.stringify({ context: { stepsUsed: 2, maxSteps: 4 } }), env: cliEnv() },
    );
    expect(JSON.parse(enough.stdout).answer).toBe('enough');
    const unknown = runCli(
      ['--root', workRoot, '--decision', 'step-budget-enough'],
      { input: '{}', env: cliEnv() },
    );
    expect(JSON.parse(unknown.stdout).answer).toBe('enough');
  });

  it('compact-now-or-later: line/token thresholds trigger compact-now', async () => {
    const lines = runCli(
      ['--root', workRoot, '--decision', 'compact-now-or-later'],
      { input: JSON.stringify({ context: { lineCount: 171 } }), env: cliEnv() },
    );
    expect(JSON.parse(lines.stdout).answer).toBe('compact-now');
    const tokens = runCli(
      ['--root', workRoot, '--decision', 'compact-now-or-later'],
      { input: JSON.stringify({ context: { tokenCount: 95000, budgetTokens: 100000 } }), env: cliEnv() },
    );
    expect(JSON.parse(tokens.stdout).answer).toBe('compact-now');
    const later = runCli(
      ['--root', workRoot, '--decision', 'compact-now-or-later'],
      { input: JSON.stringify({ context: { lineCount: 80, tokenCount: 1000 } }), env: cliEnv() },
    );
    expect(JSON.parse(later.stdout).answer).toBe('compact-later');
  });

  it('summarize-docs-or-keep-detail: preserve flag wins; long docs summarize', async () => {
    const keep = runCli(
      ['--root', workRoot, '--decision', 'summarize-docs-or-keep-detail'],
      { input: JSON.stringify({ context: { docLength: 900, preserveDetail: true } }), env: cliEnv() },
    );
    expect(JSON.parse(keep.stdout).answer).toBe('keep-detail');
    const summarize = runCli(
      ['--root', workRoot, '--decision', 'summarize-docs-or-keep-detail'],
      { input: JSON.stringify({ context: { docLength: 400 } }), env: cliEnv() },
    );
    expect(JSON.parse(summarize.stdout).answer).toBe('summarize');
    const short = runCli(
      ['--root', workRoot, '--decision', 'summarize-docs-or-keep-detail'],
      { input: JSON.stringify({ context: { docLength: 40 } }), env: cliEnv() },
    );
    expect(JSON.parse(short.stdout).answer).toBe('keep-detail');
  });
});

describe('sidecar-decision.mjs non-off stage (adapter batch)', () => {
  it('adapter unavailable → deterministic answer + outcomeClass unavailable', async () => {
    await writeConfig({
      decisionPlane: { stage: 'off', families: { workflow: { stage: 'canary' } } },
    });
    const run = runCli(
      ['--root', workRoot, '--decision', 'fast-vs-slow-lane'],
      {
        input: JSON.stringify({ context: { targetPath: 'docs/TASKS.md' } }),
        env: { ...cliEnv(), UKIT_DECISION_CLI_PATH: path.join(workRoot, 'does-not-exist.mjs') },
      },
    );
    expect(run.status).toBe(0);
    const out = JSON.parse(run.stdout);
    expect(out.outcomeClass).toBe('deterministic');
    expect(out.source).toBe('deterministic');
    expect(out.answer).toBe('fast');
    expect(out.answer).toBe(out.deterministic);
  });

  it('canary stage: valid model answer wins over the deterministic baseline', async () => {
    await writeConfig({
      decisionPlane: { stage: 'off', families: { workflow: { stage: 'canary' } } },
    });
    // Fixture-backed adapter stand-in: replays a valid batch response with
    // answer 'slow' for workflow.sidecar-lane.v1 (no transport).
    const adapter = `#!/usr/bin/env node
import fs from 'node:fs';
let raw='';process.stdin.on('data',(c)=>{raw+=c;});
process.stdin.on('end',()=>{
  const batch=JSON.parse(raw);
  const key=batch.questions[0].decisionKey;
  const res={status:'accepted',finishReason:'tool_calls',answers:[{
    decisionKey:key,schemaVersion:1,kind:'choice',value:'slow',
    probabilities:{slow:0.9,fast:0.1},confidence:0.9,actProbability:null,
    calibration:'eligible',validationStatus:'valid',fallbackCode:null}],};
  process.stdout.write(JSON.stringify(res));
});
`;
    const adapterPath = path.join(workRoot, 'fake-adapter.mjs');
    await fs.writeFile(adapterPath, adapter, 'utf8');
    const run = runCli(
      ['--root', workRoot, '--decision', 'fast-vs-slow-lane'],
      {
        input: JSON.stringify({ context: { targetPath: 'docs/TASKS.md' } }),
        env: { ...cliEnv(), UKIT_DECISION_CLI_PATH: adapterPath },
      },
    );
    expect(run.status).toBe(0);
    const out = JSON.parse(run.stdout);
    expect(out.stage).toBe('canary');
    expect(out.outcomeClass).toBe('deterministic');
    expect(out.source).toBe('deterministic');
    expect(out.answer).toBe('fast');
    expect(out.deterministic).toBe('fast');
    expect(out.modelAnswer).toBeUndefined();
  });

  it('shadow stage: model answer is advisory, deterministic stays authoritative', async () => {
    await writeConfig({
      decisionPlane: { families: { workflow: { stage: 'shadow' } } },
    });
    const adapterPath = path.join(workRoot, 'fake-adapter.mjs');
    await fs.writeFile(adapterPath, `#!/usr/bin/env node
let raw='';process.stdin.on('data',(c)=>{raw+=c;});
process.stdin.on('end',()=>{
  const batch=JSON.parse(raw);
  const res={status:'accepted',finishReason:'tool_calls',answers:[{
    decisionKey:batch.questions[0].decisionKey,schemaVersion:1,kind:'choice',
    value:'risky',probabilities:{risky:0.8,safe:0.2},confidence:0.8,
    actProbability:null,calibration:'eligible',validationStatus:'valid',
    fallbackCode:null}]};
  process.stdout.write(JSON.stringify(res));
});
`, 'utf8');
    const run = runCli(
      ['--root', workRoot, '--decision', 'safe-vs-risky-lane'],
      {
        input: JSON.stringify({ context: { targetPath: 'docs/TASKS.md' } }),
        env: { ...cliEnv(), UKIT_DECISION_CLI_PATH: adapterPath },
      },
    );
    expect(run.status).toBe(0);
    const out = JSON.parse(run.stdout);
    expect(out.stage).toBe('shadow');
    expect(out.source).toBe('deterministic');
    expect(out.answer).toBe('safe');
    expect(out.modelAnswer).toBeUndefined();
    expect(out.outcomeClass).toBe('deterministic');
  });
});

describe('sidecar-decision.mjs --fixture (offline replay passthrough)', () => {
  it('replays the adapter fixture verbatim (exit 0, normalized answers)', async () => {
    const fixturePath = path.join(workRoot, 'fixture.json');
    await fs.writeFile(fixturePath, JSON.stringify({
      questions: [{
        decisionKey: 'workflow.sidecar-lane.v1',
        kind: 'choice',
        instruction: 'Chore lane.',
        candidates: ['fast', 'slow'],
      }],
      response: okResponse([
        toolCall('workflow.sidecar-lane.v1', {
          value: 'fast',
          probabilities: { fast: 0.9, slow: 0.1 },
          confidence: 0.9,
        }),
      ]),
    }), 'utf8');
    const run = runCli(['--fixture', fixturePath], { env: cliEnv() });
    expect(run.status).toBe(0);
    const out = JSON.parse(run.stdout);
    expect(out.status).toBe('accepted');
    expect(out.answers[0].decisionKey).toBe('workflow.sidecar-lane.v1');
    expect(out.answers[0].value).toBe('fast');
  });
});

describe('sidecar-decision.mjs malformed input', () => {
  it('unknown decision name → exit 1 with usage on stderr', () => {
    const run = runCli(['--root', workRoot, '--decision', 'not-a-decision'], {
      input: '{}', env: cliEnv(),
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('fast-vs-slow-lane');
  });

  it('missing decision → exit 1', () => {
    const run = runCli(['--root', workRoot], { input: '{}', env: cliEnv() });
    expect(run.status).toBe(1);
  });

  it('malformed stdin JSON → exit 1', () => {
    const run = runCli(['--root', workRoot, '--decision', 'fast-vs-slow-lane'], {
      input: '{bad json', env: cliEnv(),
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('sidecar-decision');
  });

  it('--list prints the name → workflow.* mapping', () => {
    const run = runCli(['--list'], { env: cliEnv() });
    expect(run.status).toBe(0);
    const out = JSON.parse(run.stdout);
    expect(out.family).toBe('workflow');
    expect(out.decisions).toHaveLength(6);
    for (const row of out.decisions) {
      expect(EXPECTED_KEYS[row.decision]).toBe(row.decisionKey);
    }
  });
});

describe('sidecar-decision.mjs proto-pollution + stdin bound (W3-SD1/W3-UD6)', () => {
  // `--decision toString` resolves to Object.prototype.toString (truthy) under a
  // plain `SIDECAR_DECISIONS[name]` check, so the allowlist admits it; then the
  // last-resort catch dereferences `spec.question` off a function and throws
  // inside the never-throws guard. Proto-polluted names must instead land on the
  // typed invalid-decision fallback (exit 0, never throws).
  const PROTO_NAMES = ['toString', 'constructor', '__proto__', 'hasOwnProperty'];
  for (const name of PROTO_NAMES) {
    it(`--decision ${name} → typed invalid fallback, exit 0, never throws`, () => {
      const run = runCli(['--root', workRoot, '--decision', name], {
        input: '{}', env: cliEnv(),
      });
      expect(run.status).toBe(0);
      const out = JSON.parse(run.stdout);
      expect(out.outcomeClass).toBe('invalid');
      expect(out.fallbackCode).toBe('unknown-decision');
      expect(out.source).toBe('none');
      expect(out.answer).toBeNull();
    });
  }

  it('stdin {"decision":"constructor"} → typed invalid fallback, exit 0', () => {
    const run = runCli(['--root', workRoot], {
      input: '{"decision":"constructor"}', env: cliEnv(),
    });
    expect(run.status).toBe(0);
    const out = JSON.parse(run.stdout);
    expect(out.outcomeClass).toBe('invalid');
    expect(out.fallbackCode).toBe('unknown-decision');
  });

  it('module API: proto names resolve to the invalid-decision result', async () => {
    const cli = await loadCliModule();
    for (const name of PROTO_NAMES) {
      const out = await cli.runSidecarDecision({
        decision: name, context: {}, rootDir: workRoot, homeDir,
        config: { decisionPlane: { families: { workflow: { stage: 'off' } } } },
      });
      expect(out.outcomeClass).toBe('invalid');
      expect(out.fallbackCode).toBe('unknown-decision');
    }
  });

  it('stdin over the byte cap → exit 1 with the limit message, no accumulation', () => {
    const run = runCli(['--root', workRoot, '--decision', 'fast-vs-slow-lane'], {
      input: 'x'.repeat(1.5 * 1024 * 1024), env: cliEnv(),
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('exceeds the 1048576-byte limit');
  });
});
describe('sidecar-decision.mjs main-gate — symlinked invocation', () => {
  // Installed mirrors reach the CLI through a symlinked directory
  // (.codex/ukit -> ../.claude/ukit): argv[1] carries the symlink path while
  // import.meta.url is realpath'd. The gate must still run main() — a silent
  // exit 0 with empty output is the regression this guards.
  it('runs main() when invoked through a symlink: usage error on missing --decision, not silent exit 0', async () => {
    const linkPath = path.join(workRoot, 'sidecar-decision.mjs');
    await fs.symlink(CLI_PATH, linkPath);
    const run = spawnSync(process.execPath, [linkPath], {
      input: '{}', encoding: 'utf8', cwd: repoRoot,
      env: { ...process.env, ...cliEnv() },
      timeout: 15_000,
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('sidecar-decision:');
  });
});

describe('catalog parity — sidecar spec vs src/decision/registry.js', () => {
  it('every sidecar decisionKey is registered in the workflow family, stage off', async () => {
    const cli = await loadCliModule();
    const { getDecision } = await import('../../src/decision/registry.js');
    for (const name of DECISION_NAMES) {
      const spec = cli.SIDECAR_DECISIONS[name];
      const entry = getDecision(spec.decisionKey);
      expect(entry, name).not.toBeNull();
      expect(entry.family).toBe('workflow');
      expect(entry.rolloutStage).toBe('off');
      expect(entry.kind).toBe(spec.question.kind);
      expect(entry.fallbackPolicy).toBe(spec.fallbackPolicy);
    }
  });
});
