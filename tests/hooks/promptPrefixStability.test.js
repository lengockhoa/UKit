import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { compressLine } from '../../template_project/.claude/ukit/runtime/token-utils.mjs';
import { renderTemplateString } from '../../src/render/renderTemplate.js';

// TASK-B4 (O5, PLAN-ENDUR-B §B4): byte-stability locks for the UKit-owned STATIC
// prompt prefix. The static segment must render byte-identically under varying
// clock/pid/cwd conditions (CTX-01), carry no date/UUID/counter (CTX-04), keep
// its safety wording hash-stable, deliver volatile values only in the tail, and
// preserve role/order (CTX-02). Correctness beats the cache (CTX-06): nothing
// here edits content semantics — if a defect is proven, only the volatile value
// moves, never the instruction text.
//
// Surfaces audited (UKit-owned static injection):
//   1. reinject-context.mjs static guidance block (PreCompact, via .sh wrapper)
//   2. session-start.md static template (install-time renderTemplateString)
//   3. project-important.sh static degrade line (SessionStart advisory hook)
// Renderer-content volatility (user-owned PROJECT_IMPORTANT.md) and whole-output
// determinism are covered by promptAssemblyDeterminism.test.js — this file is
// segment-scoped: static prefix vs volatile tail.

const PROJECT_ROOT = path.resolve(process.cwd());
const HOOKS_DIR = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks');
const REINJECT_CONTEXT_HOOK = path.join(HOOKS_DIR, 'reinject-context.sh');
const PROJECT_IMPORTANT_HOOK = path.join(HOOKS_DIR, 'project-important.sh');
const SESSION_START_TEMPLATE_PATH = path.join(HOOKS_DIR, 'session-start.md');

const REINJECT_HEADER = '=== PROJECT CONTEXT (post-compaction) ===';
const REINJECT_FOOTER = '=== END ===';

// The UKit-owned static guidance block of the PreCompact reinject injection,
// pinned from buildStaticGuidanceLines (reinject-context.mjs, compact=true
// branch, taskType='simple'). This wording is safety text: any change here must
// be a conscious edit of this pin, not a drive-by rewording.
const STATIC_GUIDANCE_SOURCE_LINES = [
  '- Current lane: simple => read docs/MEMORY.md; use context resolver for related files.',
  '- WORKLOG: read only for continuation/debugging.',
  '- If one safe path is clear, execute it; ask only when choices or risk need a user decision.',
  '- Reuse existing code; use yarn; verify after changes with scope-matched effort.',
  '- Auto-activate matching project-local skills from prompt + tool/file signals.',
];
// The hook renders through the shared compactor (compressLine), which rewrites
// `;` -> `:` on non-structured lines. Derive the expected rendered bytes with
// the same exported pipeline helper instead of hand-copying transformed text.
const STATIC_GUIDANCE_RENDERED_LINES = STATIC_GUIDANCE_SOURCE_LINES.map(compressLine);

// Seeded volatile payload: must survive into the output TAIL, never the prefix.
const VOLATILE_MARKER = 'UKIT-B4-VOLATILE-MARKER lint pass 42 files green';

// CTX-04 volatile-token scan: no wall date, no timestamp, no random ID, no
// epoch counter in the static segment.
const VOLATILE_PATTERNS = [
  { name: 'ISO date', re: /\b\d{4}-\d{2}-\d{2}\b/ },
  { name: 'ISO datetime', re: /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/ },
  { name: 'UUID', re: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i },
  { name: 'epoch millis', re: /\b1[0-9]{12}\b/ },
  { name: 'epoch seconds', re: /\b1[0-9]{9}\b/ },
];

const SESSION_START_PLACEHOLDER_ALLOWLIST = [
  'project.name',
  'project.stack',
  'runtime.packageManager',
];

const PROJECT_IMPORTANT_UNREADABLE_WARNING = '[UKit] PROJECT_IMPORTANT.md was not injected: the file could not be read. Run `ukit doctor`.';

// Dynamic (state-derived) line roles — extraction of the static prefix stops at
// the first of these. A dynamic line appearing above the static block therefore
// shortens the extracted prefix and fails the pin assertions below.
const DYNAMIC_LINE_PREFIXES = [
  '- Recent skill signals:',
  '- Recent routed lane:',
  '- Recent delegation hint:',
  '- Current approach:',
  '- Completion debt:',
  '- Continue rule:',
  '- Execution rule:',
  '- Continuation required:',
  '- Stuck-lane rescue:',
  '- Rescue rule:',
  '- Decision rule:',
  '- Previous context:',
  '- Recent command output:',
  '- Context resolver available:',
  '- Resumed ',
  '- DuraOne active:',
  '- Post-compact discipline:',
  '- If Claude hooks block',
];

function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

let tmpRoots = [];

async function makeReinjectFixtureRoot() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-b4-prefix-'));
  tmpRoots.push(root);
  await fs.mkdir(path.join(root, '.claude', 'ukit'), { recursive: true });
  await fs.mkdir(path.join(root, '.ukit', 'storage', 'cache'), { recursive: true });
  // Route state: deterministic shape; the `ts` epoch is deliberately volatile
  // seed data — the test asserts it never leaks into the static prefix.
  await fs.writeFile(
    path.join(root, '.claude', 'ukit', 'skill-router-state.json'),
    `${JSON.stringify({
      ts: Date.now(),
      routingContext: {
        taskType: 'simple',
        promptText: 'Fix login redirect bug',
        lastExplicitUserPromptText: 'Fix login redirect bug',
      },
      routeSummary: { line: 'task=simple | next=verify' },
    }, null, 2)}\n`,
    'utf8',
  );
  // Recent-output history: the volatile marker must be delivered in the tail.
  await fs.writeFile(
    path.join(root, '.ukit', 'storage', 'cache', 'output-history.json'),
    `${JSON.stringify({
      entries: [
        { timestamp: Date.now(), summary: VOLATILE_MARKER },
      ],
    }, null, 2)}\n`,
    'utf8',
  );
  return root;
}

function runHookSync(hookPath, cwd, extraEnv = {}) {
  return execFileSync(hookPath, [], {
    cwd,
    input: '',
    env: { ...process.env, ...extraEnv, CLAUDE_PROJECT_DIR: cwd },
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

// Render twice under different clock/pid/cwd conditions: separate fixture roots
// (cwd), opposite TZ settings (wall-clock rendering), and two distinct spawn
// processes (pid differs by construction). Each fixture is cold (fresh dir), so
// both renders take the real render path, never the prompt cache.
async function renderReinjectTwice() {
  const rootA = await makeReinjectFixtureRoot();
  const rootB = await makeReinjectFixtureRoot();
  return {
    outputA: runHookSync(REINJECT_CONTEXT_HOOK, rootA, { TZ: 'UTC' }),
    outputB: runHookSync(REINJECT_CONTEXT_HOOK, rootB, { TZ: 'Asia/Ho_Chi_Minh' }),
  };
}

function splitStaticPrefix(output) {
  const lines = output.split('\n');
  const staticLines = [];
  let cursor = 1; // lines[0] is the header
  while (
    cursor < lines.length
    && lines[cursor].startsWith('- ')
    && !DYNAMIC_LINE_PREFIXES.some((prefix) => lines[cursor].startsWith(prefix))
  ) {
    staticLines.push(lines[cursor]);
    cursor += 1;
  }
  return { lines, headerLine: lines[0], staticLines, tailStartIndex: cursor };
}

function expectNoVolatileTokens(segment, label) {
  for (const { name, re } of VOLATILE_PATTERNS) {
    expect(re.test(segment), `${label}: ${name} leaked into static segment (${re})`).toBe(false);
  }
}

beforeEach(() => {
  tmpRoots = [];
});

afterEach(async () => {
  await Promise.all(tmpRoots.map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('TASK-B4 — reinject static prompt prefix stability (O5)', () => {
  it('renders the static guidance prefix byte-identically across clock/pid/cwd conditions', async () => {
    const { outputA, outputB } = await renderReinjectTwice();
    const prefixA = splitStaticPrefix(outputA);
    const prefixB = splitStaticPrefix(outputB);

    // Two renders equal: byte-identical static prefix (CTX-01).
    expect(prefixA.staticLines.join('\n')).toBe(prefixB.staticLines.join('\n'));
    expect(sha256(prefixA.staticLines.join('\n'))).toBe(sha256(prefixB.staticLines.join('\n')));
  });

  it('static prefix carries no date/uuid/counter and no seeded volatile value (CTX-04)', async () => {
    const { outputA } = await renderReinjectTwice();
    const { headerLine, staticLines } = splitStaticPrefix(outputA);
    const segment = [headerLine, ...staticLines].join('\n');

    expectNoVolatileTokens(segment, 'reinject static segment');
    expect(segment).not.toContain(VOLATILE_MARKER);
  });

  it('safety/instruction text hash unchanged vs pinned source-derived bytes', async () => {
    const { outputA } = await renderReinjectTwice();
    const { staticLines } = splitStaticPrefix(outputA);

    // Rendered static block must equal the pinned instruction text after the
    // same shared compaction transform — i.e. the safety wording is untouched.
    expect(staticLines).toEqual(STATIC_GUIDANCE_RENDERED_LINES);
    expect(sha256(staticLines.join('\n'))).toBe(sha256(STATIC_GUIDANCE_RENDERED_LINES.join('\n')));
  });

  it('volatile data is still delivered after the static prefix', async () => {
    const { outputA } = await renderReinjectTwice();
    const { lines, staticLines, tailStartIndex } = splitStaticPrefix(outputA);

    const staticEndIndex = tailStartIndex - 1;
    const markerIndex = lines.findIndex((line) => line.includes(VOLATILE_MARKER));
    expect(markerIndex, 'seeded recent-output marker must survive rendering').toBeGreaterThan(-1);
    expect(markerIndex, 'marker must land in the tail, after the static prefix').toBeGreaterThan(staticEndIndex);

    const laneIndex = lines.findIndex((line) => line.startsWith('- Recent routed lane:'));
    expect(laneIndex, 'routed-lane state line must land in the tail').toBeGreaterThan(staticEndIndex);
    expect(staticLines.length).toBe(STATIC_GUIDANCE_RENDERED_LINES.length);
  });

  it('role/order preserved: header first, static block contiguous, footer last (CTX-02)', async () => {
    const { outputA, outputB } = await renderReinjectTwice();
    for (const output of [outputA, outputB]) {
      const { lines, staticLines } = splitStaticPrefix(output);
      expect(lines[0]).toBe(REINJECT_HEADER);
      expect(lines.slice(1, 1 + STATIC_GUIDANCE_RENDERED_LINES.length)).toEqual(STATIC_GUIDANCE_RENDERED_LINES);
      expect(lines[lines.length - 1]).toBe(REINJECT_FOOTER);

      // Roles keep their relative order: routed-lane state before recent output,
      // both strictly after the static instruction block.
      const laneIndex = lines.findIndex((line) => line.startsWith('- Recent routed lane:'));
      const markerIndex = lines.findIndex((line) => line.includes(VOLATILE_MARKER));
      expect(laneIndex).toBeGreaterThan(-1);
      expect(markerIndex).toBeGreaterThan(laneIndex);
      expect(staticLines).toEqual(STATIC_GUIDANCE_RENDERED_LINES);
    }
  });
});

describe('TASK-B4 — session-start.md static template stability', () => {
  it('template carries no date/uuid/counter literals and only identity placeholders (CTX-04)', async () => {
    const template = await fs.readFile(SESSION_START_TEMPLATE_PATH, 'utf8');

    expectNoVolatileTokens(template, 'session-start.md template');
    const tokens = [...template.matchAll(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g)].map((match) => match[1]);
    expect(tokens.length).toBeGreaterThan(0);
    for (const token of tokens) {
      expect(SESSION_START_PLACEHOLDER_ALLOWLIST, `unexpected placeholder {{ ${token} }}`).toContain(token);
    }
  });

  it('renders byte-identically twice and preserves instruction text and order (CTX-01/CTX-02)', async () => {
    const template = await fs.readFile(SESSION_START_TEMPLATE_PATH, 'utf8');
    const templateLines = template.split('\n');
    const variables = {
      project: { name: 'demo-app', stack: 'core' },
      runtime: { packageManager: 'yarn' },
    };

    const renderedA = renderTemplateString(template, variables);
    // Extra/unused variables and a different project.root must not leak bytes.
    const renderedB = renderTemplateString(template, {
      ...variables,
      project: { ...variables.project, root: '/somewhere/else' },
      extra: { pid: process.pid, now: new Date().toISOString() },
    });

    expect(renderedA).toBe(renderedB);
    expect(sha256(renderedA)).toBe(sha256(renderedB));

    // Role/order: title first, snapshot line second, instruction lines untouched.
    const renderedLines = renderedA.split('\n');
    expect(renderedLines[0]).toBe(templateLines[0]);
    expect(renderedLines.slice(2)).toEqual(templateLines.slice(2));
    expect(sha256(renderedLines.slice(2).join('\n')))
      .toBe(sha256(templateLines.slice(2).join('\n')));
  });
});

describe('TASK-B4 — project-important.sh static output stability', () => {
  it('emits the byte-identical static degrade line across clock/pid/cwd conditions', async () => {
    const rootA = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-b4-pi-'));
    const rootB = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-b4-pi-'));
    tmpRoots.push(rootA, rootB);

    const outputA = runHookSync(PROJECT_IMPORTANT_HOOK, rootA, { TZ: 'UTC' });
    const outputB = runHookSync(PROJECT_IMPORTANT_HOOK, rootB, { TZ: 'Asia/Ho_Chi_Minh' });

    expect(outputA).toBe(`${PROJECT_IMPORTANT_UNREADABLE_WARNING}\n`);
    expect(outputB).toBe(outputA);
    expect(sha256(outputA)).toBe(sha256(outputB));
    expectNoVolatileTokens(outputA, 'project-important degrade output');
  });
});
