// S2 / UNIC_DECISION_MIGRATION: installed-side review-verdict adapter —
// template_project/.claude/ukit/index/review-verdict.mjs is a standalone CLI
// in the unic-decision.mjs mold: stdin/--file findings in, stage-gated
// unic-decision batch out. At decisionPlane.families.review.stage='off' the
// verdict is deterministic (any critical → CHANGES-REQUESTED, ≥1
// important/unclassified → APPROVED-WITH-MINOR, else APPROVED), byte-stable,
// and makes zero model calls; --fixture replays a recorded batch response
// offline; malformed input never throws and never prints APPROVED.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CLI_PATH = path.join(
  repoRoot,
  'template_project', '.claude', 'ukit', 'index', 'review-verdict.mjs',
);
const loadCliModule = () => import('../../template_project/.claude/ukit/index/review-verdict.mjs');
const loadSrcModule = () => import('../../src/decision/reviewVerdict.js');

const FINDINGS = [
  { id: 'F1', severity: 'critical', file: 'src/a.js', line: 12, claim: 'Null deref on empty list' },
  { id: 'F2', severity: 'important', file: 'src/b.js', line: 40, claim: 'Missing edge-case test' },
  { id: 'F3', severity: 'minor', file: 'src/c.js', line: 7, claim: 'Naming nit' },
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
let savedEnvUrl;
let savedEnvToken;

beforeEach(async () => {
  workRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-rvcli-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-rvcli-home-'));
  savedHome = process.env.HOME;
  savedUserProfile = process.env.USERPROFILE;
  savedEnvUrl = process.env.ANTHROPIC_BASE_URL;
  savedEnvToken = process.env.ANTHROPIC_AUTH_TOKEN;
  process.env.HOME = homeDir;
  process.env.USERPROFILE = homeDir;
  // Ensure no ambient gateway leaks into "zero model call" assertions.
  delete process.env.ANTHROPIC_BASE_URL;
  delete process.env.ANTHROPIC_AUTH_TOKEN;
});

afterEach(async () => {
  if (savedHome === undefined) delete process.env.HOME;
  else process.env.HOME = savedHome;
  if (savedUserProfile === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = savedUserProfile;
  if (savedEnvUrl === undefined) delete process.env.ANTHROPIC_BASE_URL;
  else process.env.ANTHROPIC_BASE_URL = savedEnvUrl;
  if (savedEnvToken === undefined) delete process.env.ANTHROPIC_AUTH_TOKEN;
  else process.env.ANTHROPIC_AUTH_TOKEN = savedEnvToken;
  await fs.rm(workRoot, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

async function writeConfig(config) {
  const dir = path.join(workRoot, '.ukit', 'storage');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'config.json'), JSON.stringify(config), 'utf8');
}

describe('review-verdict.mjs — stage off (deterministic, zero model calls)', () => {
  it('prints the deterministic verdict and never contacts the gateway', () => {
    const run = runCli(['--root', workRoot], { input: JSON.stringify({ findings: FINDINGS }) });
    expect(run.status).toBe(0);
    const out = JSON.parse(run.stdout);
    expect(out).toMatchObject({
      schema: 'review-verdict/v1',
      mode: 'solo',
      stage: 'off',
      outcomeClass: 'skipped',
      verdict: 'CHANGES-REQUESTED',
      verdictSource: 'deterministic',
      fallbackCode: 'stage-off',
    });
    expect(out.buckets).toEqual([
      { findingId: 'F1', bucket: 'Act on', bucketStatus: 'deterministic' },
      { findingId: 'F2', bucket: 'Act on', bucketStatus: 'deterministic' },
      { findingId: 'F3', bucket: 'Noted', bucketStatus: 'deterministic' },
    ]);
  });

  it('off-stage output is byte-deterministic across runs', () => {
    const input = JSON.stringify({ findings: FINDINGS });
    const a = runCli(['--root', workRoot], { input });
    const b = runCli(['--root', workRoot], { input });
    expect(a.status).toBe(0);
    expect(a.stdout).toBe(b.stdout);
  });

  it('severity ladder: important-only → APPROVED-WITH-MINOR, clean → APPROVED', () => {
    const important = runCli(['--root', workRoot], {
      input: JSON.stringify({ findings: [FINDINGS[1]] }),
    });
    expect(JSON.parse(important.stdout).verdict).toBe('APPROVED-WITH-MINOR');
    const clean = runCli(['--root', workRoot], { input: '[]' });
    expect(JSON.parse(clean.stdout).verdict).toBe('APPROVED');
  });

  it('family override stays off even when the global stage is on', async () => {
    await writeConfig({ decisionPlane: { enabled: true, stage: 'shadow', families: { review: { stage: 'off' } } } });
    const run = runCli(['--root', workRoot], { input: JSON.stringify({ findings: FINDINGS }) });
    expect(run.status).toBe(0);
    const out = JSON.parse(run.stdout);
    expect(out.stage).toBe('off');
    expect(out.verdictSource).toBe('deterministic');
  });
});

describe('review-verdict.mjs — stage enabled', () => {
  it('non-off stage with no gateway → fallback verdict + outcomeClass unavailable', async () => {
    await writeConfig({
      decisionPlane: {
        enabled: true,
        stage: 'off',
        families: { review: { stage: 'shadow' } },
      },
    });
    // No credentials still reaches the default endpoint. Use a freshly closed
    // loopback port so this offline fixture tests refusal, not public-network timing.
    const server = net.createServer();
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const port = server.address().port;
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    const run = runCli(['--root', workRoot], {
      input: JSON.stringify({ findings: FINDINGS }),
      env: { UKIT_TEST_HOME: homeDir, UKIT_DECISION_BASE_URL: `http://127.0.0.1:${port}` },
    });
    expect(run.status).toBe(0);
    const out = JSON.parse(run.stdout);
    expect(out.stage).toBe('shadow');
    expect(out.outcomeClass).toBe('unavailable');
    expect(out.verdict).toBe('CHANGES-REQUESTED'); // deterministic fallback
    expect(out.verdictSource).toBe('deterministic');
  });
});

describe('review-verdict.mjs --fixture (offline replay)', () => {
  it('replays a recorded response: model verdict + folded buckets, zero transport', async () => {
    const fixturePath = path.join(workRoot, 'fixture.json');
    await fs.writeFile(fixturePath, JSON.stringify({
      findings: FINDINGS,
      response: okResponse([
        toolCall('review.verdict.v1', { value: 'APPROVED-WITH-MINOR', confidence: 0.8 }),
        toolCall('review.finding-bucket.v1#F1', { value: 'Act on' }),
        toolCall('review.finding-bucket.v1#F2', { value: 'Consider' }),
        toolCall('review.finding-bucket.v1#F3', { value: 'Dismissed' }),
      ]),
    }), 'utf8');

    const run = runCli(['--fixture', fixturePath]);
    expect(run.status).toBe(0);
    const out = JSON.parse(run.stdout);
    expect(out).toMatchObject({
      outcomeClass: 'accepted',
      verdict: 'CHANGES-REQUESTED',
      verdictSource: 'deterministic',
      fallbackCode: 'safety-floor',
    });
    expect(out.buckets).toEqual([
      { findingId: 'F1', bucket: 'Act on', bucketStatus: 'valid' },
      { findingId: 'F2', bucket: 'Act on', bucketStatus: 'clamp:safety-floor' },
      { findingId: 'F3', bucket: 'Dismissed', bucketStatus: 'valid' },
    ]);
  });

  it('fixture with abstained/invalid answers falls back to the deterministic verdict', async () => {
    const fixturePath = path.join(workRoot, 'abstain.json');
    await fs.writeFile(fixturePath, JSON.stringify({
      findings: FINDINGS,
      response: okResponse([]),
    }), 'utf8');

    const run = runCli(['--fixture', fixturePath]);
    expect(run.status).toBe(0);
    const out = JSON.parse(run.stdout);
    expect(out.outcomeClass).toBe('abstained');
    expect(out.verdict).toBe('CHANGES-REQUESTED');
    expect(out.verdictSource).toBe('deterministic');
  });

  it('missing fixture file exits 1 (usage error, still never-throws)', () => {
    const run = runCli(['--fixture', path.join(workRoot, 'nope.json')]);
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('cannot read fixture');
  });
});

describe('review-verdict.mjs — malformed input never throws', () => {
  it('unparseable stdin → fallback CHANGES-REQUESTED, exit 0', () => {
    const run = runCli(['--root', workRoot], { input: '{not json' });
    expect(run.status).toBe(0);
    const out = JSON.parse(run.stdout);
    expect(out.outcomeClass).toBe('invalid-input');
    expect(out.verdict).toBe('CHANGES-REQUESTED');
    expect(out.verdictSource).toBe('deterministic');
  });

  it('wrong-shape JSON → fallback verdict, never APPROVED', () => {
    for (const input of ['42', '"text"', '{"findings":"nope"}', 'null']) {
      const run = runCli(['--root', workRoot], { input });
      expect(run.status).toBe(0);
      const out = JSON.parse(run.stdout);
      expect(out.verdict).not.toBe('APPROVED');
      expect(out.outcomeClass).toBe('invalid-input');
    }
  });
});

describe('producer parity — mirror vs src/decision/reviewVerdict.js', () => {
  it('same batch/questions on shared findings', async () => {
    const cli = await loadCliModule();
    const src = await loadSrcModule();
    for (const mode of ['solo', 'panel']) {
      const a = cli.buildReviewVerdictBatch({ findings: FINDINGS, mode });
      const b = src.buildReviewVerdictBatch({ findings: FINDINGS, mode });
      expect(a.batch).toEqual(b.batch);
      expect(a.findings).toEqual(b.findings);
    }
    expect(cli.deriveDeterministicVerdict(FINDINGS))
      .toBe(src.deriveDeterministicVerdict(FINDINGS));
    expect(cli.deriveDeterministicBucket({ severity: 'minor' }))
      .toBe(src.deriveDeterministicBucket({ severity: 'minor' }));
  });

  it('same fold on a shared parsed response', async () => {
    const cli = await loadCliModule();
    const src = await loadSrcModule();
    const { questions, findings } = src.buildReviewVerdictBatch({ findings: FINDINGS });
    const parsed = {
      status: 'partial',
      answers: [
        { decisionKey: 'review.verdict.v1', kind: 'choice', value: 'APPROVED', validationStatus: 'valid' },
        { decisionKey: 'review.finding-bucket.v1#F1', kind: 'choice', value: 'Act on', validationStatus: 'valid' },
      ],
    };
    void questions;
    expect(cli.parseVerdictAnswer(parsed, { findings }))
      .toEqual(src.parseVerdictAnswer(parsed, { findings }));
  });
});
describe('review-verdict.mjs main-gate — symlinked invocation', () => {
  // Installed mirrors reach the CLI through a symlinked directory
  // (.codex/ukit -> ../.claude/ukit): argv[1] carries the symlink path while
  // import.meta.url is realpath'd. The gate must still run main() — a silent
  // exit 0 with empty output is the regression this guards.
  it('runs main() when invoked through a symlink: fallback verdict on empty stdin, not silent exit 0', async () => {
    const linkPath = path.join(workRoot, 'review-verdict.mjs');
    await fs.symlink(CLI_PATH, linkPath);
    const run = spawnSync(process.execPath, [linkPath], {
      input: '', encoding: 'utf8', cwd: repoRoot,
      env: { ...process.env, HOME: homeDir, USERPROFILE: homeDir },
      timeout: 15_000,
    });
    expect(run.status).toBe(0);
    expect(run.stderr).toContain('review-verdict:');
    const out = JSON.parse(run.stdout);
    expect(out.outcomeClass).toBe('invalid-input');
    expect(out.verdict).toBe('CHANGES-REQUESTED');
  });
});

// TASK-C91-017 (W3-RV1/RV2/UD6): verdict must be computed on the full
// finding set before MAX_FINDINGS truncation; an invalid verdict answer must
// not leave a stale approved pair; stdin is bounded.
describe('review-verdict.mjs — fail-closed beyond display bounds', () => {
  it('a critical finding past MAX_FINDINGS still forces CHANGES-REQUESTED', async () => {
    const cli = await loadCliModule();
    const findings = Array.from({ length: cli.MAX_FINDINGS }, (_, i) => ({
      id: `F${i + 1}`, severity: 'minor', claim: `nit ${i + 1}`,
    }));
    findings.push({ id: 'F25', severity: 'critical', claim: 'auth bypass' });
    const run = runCli(['--root', workRoot], {
      input: JSON.stringify({ findings }),
    });
    expect(run.status).toBe(0);
    const out = JSON.parse(run.stdout);
    expect(out.verdict).toBe('CHANGES-REQUESTED');
    // Display truncation still applies to the emitted finding set/buckets.
    expect(out.buckets.length).toBe(cli.MAX_FINDINGS);
  });

  it('verdict/verdictStatus stay paired: a trailing invalid verdict answer resets the valid one', async () => {
    const cli = await loadCliModule();
    const src = await loadSrcModule();
    for (const mod of [cli, src]) {
      const folded = mod.parseVerdictAnswer(
        {
          status: 'partial',
          answers: [
            { decisionKey: 'review.verdict.v1', kind: 'choice', value: 'APPROVED', validationStatus: 'valid' },
            { decisionKey: 'review.verdict.v1', kind: 'choice', value: 'bogus', validationStatus: 'invalid' },
          ],
        },
        { findings: [FINDINGS[0]] },
      );
      // An invalid verdict answer must clear the stale valid one — a
      // verdictStatus:'invalid' paired with verdict 'APPROVED' would
      // publish a stale approval.
      expect(folded.verdictStatus).toBe('invalid');
      expect(folded.verdict).toBeNull();
    }
  });

  it('stdin bound: oversized input degrades to the fallback verdict, exit 0', () => {
    const run = runCli(['--root', workRoot], {
      input: `[${'"x",'.repeat(3 * 1024 * 1024)}"y"]`,
    });
    expect(run.status).toBe(0);
    expect(run.stderr).toContain('review-verdict:');
    const out = JSON.parse(run.stdout);
    expect(out.outcomeClass).toBe('invalid-input');
    expect(out.verdict).toBe('CHANGES-REQUESTED');
  });
});
