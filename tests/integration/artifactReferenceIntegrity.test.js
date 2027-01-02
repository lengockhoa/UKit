import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { npmExecAsync } from '../helpers/npmExec.mjs';

const execFileAsync = promisify(execFile);
const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

// ---------------------------------------------------------------------------
// Reference extraction + resolution (SPEC §8)
//
// Every internal command/file referenced by a shipped instruction/skill doc
// (`template_project/**/*.md`, code spans + fenced blocks) must resolve into the
// `npm pack` artifact, a repo path, or the declared allowlist below.
// Failure format: `<file>: '<token>' → expected <path> missing from npm pack artifact`
// ---------------------------------------------------------------------------

// Minimal allowlist — every entry MUST carry a non-empty justification.
// Key = literal token as extracted from doc text (after punctuation trim).
const ALLOWLIST = {
  // Installed-name remaps / runtime-generated state (never shipped as files)
  '.claude/CLAUDE.md': 'consumer project .claude/CLAUDE.md installed-name reference in CREATION-LOG narrative',
  '.claude/ukit/skill-router-state.json': 'runtime-generated shared router state, created on install',
  '.codex/settings.local.json': 'machine-local overrides file created by the user, never shipped',
  '.codex/skills/': 'symlink mirror directory created at install, not a packed file',
  '.ukit/storage/cache/tee/': 'runtime-generated raw tool-output dir, created at session time',
  '.ukit/storage/cache/vision/': 'runtime-generated vision-analysis cache dir, created at session time',
  '.ukit/security/protected-core.json': 'owner-authored /ukit:security protected-core manifest in the consumer project, never shipped',
  '.ukit/storage/security/incidents/': 'runtime-generated /ukit:security incident hash manifests, created by `security incident`',
  '.ukit/storage/security/reports/': 'runtime-generated /ukit:security owner/corporate reports, created by `security report`',
  '.ukit/storage/uiux/evidence/': 'runtime-generated /ukit:uiux verify evidence dir (screenshots + evidence.json), created by `uiux.mjs verify`',
  '.ukit/storage/sol-review/': 'runtime-generated /ukit:sol-review state dir (per session), created on activation',
  '.ukit/storage/sol-review/plan-': 'runtime plan file prefix the main session writes during /ukit:sol-review',
  'docs/AI_HANDOFF/RUN.md': 'runtime handoff run cursor created per cycle in the consumer project and deleted at close, never shipped',
  '.ukit/playbooks/': 'project-level playbook dir seeded/managed at runtime, not a packed file',
  '.ukit/storage/test-batches.json': 'optional user-created test-batches.mjs project config (budgets/categories/exceptions), never shipped',
  'tests/smoke/': 'example of a consumer project\'s own mandatory tests in the test-batches.json documentation, never shipped',
  '.ukit/storage/test-batches/runs/': 'runtime-generated test-batches.mjs run reports dir, created by a run',
  '.ukit/storage/memory/v2/records.json': 'runtime-generated memory store, created at session time',
  '.ukit/storage/cache/dispatch-records.jsonl': 'runtime-generated dispatch/review record log written by runtime/dispatch-record.mjs, never shipped',
  '.ukit/storage/learning/tuned.json': 'runtime-generated self-improve overlay written by src/learning/tunedOverlay.js (TUNED_REL), never shipped',

  // Consumer-project docs referenced as conventions, not shipped/owned by ukit
  'src/a.js': 'delegation-routing code-mode.md example program (files of the consumer project it runs in), never shipped',
  'src/b.js': 'delegation-routing code-mode.md example program (files of the consumer project it runs in), never shipped',
  'src/c.js': 'delegation-routing code-mode.md example program (files of the consumer project it runs in), never shipped',
  'docs/TASKS.md': 'consumer-project local AI task queue doc, seeded/managed at runtime not shipped',
  'docs/CHANGELOG.md': 'consumer-project changelog convention (root CHANGELOG.md is shipped, docs/CHANGELOG.md is not)',
  'docs/WORKLOG_ARCHIVE.md': 'created in consumer project by the WORKLOG archive workflow',
  'docs/README.md': 'docs-manager skill consumer-project doc convention example',
  'docs/agents/agent-roles.md': 'docs-manager skill consumer-project doc convention example',
  'docs/architecture/overview.md': 'docs-manager skill consumer-project doc convention example',
  'docs/architecture/data-model.md': 'docs-manager skill consumer-project doc convention example',
  'docs/standards/coding-conventions.md': 'docs-manager skill consumer-project doc convention example',
  'docs/standards/error-handling.md': 'docs-manager skill consumer-project doc convention example',
  'docs/standards/security.md': 'docs-manager skill consumer-project doc convention example',
  'docs/workflows/development.md': 'docs-manager skill consumer-project doc convention example',
  'docs/workflows/debugging.md': 'docs-manager skill consumer-project doc convention example',
  'docs/workflows/code-review.md': 'docs-manager skill consumer-project doc convention example',
  'docs/context/known-issues.md': 'docs-manager skill consumer-project doc convention example',
  'docs/context/constraints.md': 'docs-manager skill consumer-project doc convention example',
  'docs/context/business-rules.md': 'docs-manager skill consumer-project doc convention example',
  'docs/guides/troubleshooting.md': 'docs-manager skill consumer-project doc convention example',
  'docs/guides/onboarding.md': 'docs-manager skill consumer-project doc convention example',
  'docs/research/2025-01-09_better-auth-figma-oauth.md': 'research skill worked-example filename for consumer projects',
  'docs/research/2025-01-09_drizzle-vs-prisma.md': 'research skill worked-example filename for consumer projects',
  'docs/research/2025-01-09_nextjs-server-action-undefined.md': 'research skill worked-example filename for consumer projects',
  'docs/research/2025-01-09_react-19-changes.md': 'research skill worked-example filename for consumer projects',
  'docs/research/2025-01-09_vercel-auth-patterns.md': 'research skill worked-example filename for consumer projects',
  'docs/api-reference/text-prompt-caching.md': 'upstream vendor doc path cited in PROMPT_CACHING.md, not a ukit doc',

  // Placeholder / worked-example paths inside shipped templates
  'src/router/index.js': 'project-intelligence document-template worked-example keyFile for a consumer project',
  'docs/AI_HANDOFF/tasks/TASK-xxx.md': 'placeholder task filename used in handoff docs prose',
  'docs/AI_HANDOFF/tasks/TASK-001.md': 'placeholder first-task filename in handoff-create/handoff-fullstack prose — cycle-specific, never shipped',
  'docs/AI_HANDOFF/tasks/TASK-002.md': 'placeholder second-task filename in handoff-planner prose — cycle-specific, never shipped',
  'docs/AI_HANDOFF/SOURCE.md': 'durable owner-source snapshot written by handoff-create in the consumer project per cycle (Step 0.5), never shipped',
  'docs/AI_HANDOFF/archive/cycle-NNN.md': 'placeholder archive filename used in handoff-clear docs prose',
  'tests/auth/login.test.js': 'illustrative example test path in AI_HANDOFF/RULES.md',
  'tests/core/x.test.js': 'placeholder test path in AI_HANDOFF task _TEMPLATE.md',
  'tests/path/to/file.test.js': 'placeholder test path in AI_HANDOFF task _TEMPLATE.md',
  'scripts/smoke.mjs': 'consumer-project example script name in AI_HANDOFF/PLAN.md template',
  'src/components/': 'illustrative consumer-project example in project-learning SKILL.md',
  'src/auth/': 'illustrative consumer-project example in docs/PROJECT.md template',
  'src/orders/': 'illustrative consumer-project example in docs/PROJECT.md template',
  'src/pricing.ts': 'illustrative consumer-project example in docs/PROJECT.md template',

  // Known shipped-doc helper gap (roadmap §6.1 class): pdf-processing*
  // skill docs reference helper scripts not present under the skill dirs.
  'scripts/analyze_form.py': 'pdf-processing SKILL.md references helper script not shipped under skill dir (pre-existing gap)',
  'scripts/fill_form.py': 'pdf-processing* docs reference helper script not shipped under skill dir (pre-existing gap)',
  'scripts/extract_tables.py': 'pdf-processing* docs reference helper script not shipped under skill dir (pre-existing gap)',
  'scripts/validate_form.py': 'pdf-processing-pro docs reference helper script not shipped under skill dir (pre-existing gap)',
  'scripts/flatten_form.py': 'pdf-processing-pro docs reference helper script not shipped under skill dir (pre-existing gap)',
  'scripts/extract_text.py': 'pdf-processing-pro docs reference helper script not shipped under skill dir (pre-existing gap)',
  'scripts/merge_pdfs.py': 'pdf-processing-pro docs reference helper script not shipped under skill dir (pre-existing gap)',
  'scripts/split_pdf.py': 'pdf-processing-pro docs reference helper script not shipped under skill dir (pre-existing gap)',
  'scripts/validate_pdf.py': 'pdf-processing-pro docs reference helper script not shipped under skill dir (pre-existing gap)',

  // `ukit handoff-clear` in prose refers to the Claude slash command
  // (template_project/.claude/commands/ukit/handoff-clear.md), not a CLI subcommand.
  'ukit handoff-clear': 'Claude slash command (/ukit:handoff-clear), not a src/cli/commands subcommand',

  // Same-wave forward reference: the diversity-review contract (TASK-002) names the
  // aggregation CLI that TASK-004 ships in the same wave. Remove once the script lands.
  '.claude/ukit/index/review-panel-aggregate.mjs': 'forward ref to TASK-004 script landing in the same wave; contract text must name the CLI verbatim',
};

// Command set: src/cli/commands/*.js basenames minus internal helpers,
// plus subcommands dispatched in src/cli/index.js that live in shared modules.
const INTERNAL_COMMAND_FILES = new Set(['indexArgs', 'indexTools']);
const EXTRA_DISPATCHED_COMMANDS = ['index', 'build', 'help', 'version']; // dispatched in src/cli/index.js

const EXTRACT_PATTERNS = [
  /\.claude\/[\w./-]+\.(?:mjs|sh|md|json)/g,
  /\.codex\/(?:skills|ukit|agents)\/[\w./-]+/g,
  /\.omp\/[\w./-]+\.(?:js|mjs|md|yml|yaml|json)/g,
  /\.ukit\/[\w./-]+/g,
  /(?<![\w/])(?:bin|scripts|src|manifests|tests)\/[\w./-]*[\w-](?:\/|\.[\w]+)/g,
  /\bdocs\/[\w./-]+\.md/g,
  /\bukit [a-z][\w-]*/g,
];

const NON_LITERAL = /[*<>]|\.\./;

function buildCommandSet(packageRoot = PACKAGE_ROOT) {
  const dir = path.join(packageRoot, 'src/cli/commands');
  const set = new Set(
    fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.js'))
      .map((name) => name.slice(0, -3))
      .filter((name) => !INTERNAL_COMMAND_FILES.has(name)),
  );
  for (const cmd of EXTRA_DISPATCHED_COMMANDS) set.add(cmd);
  return set;
}

// Extract candidate reference tokens from markdown content.
export function collectRefs(content) {
  const tokens = [];
  for (const re of EXTRACT_PATTERNS) {
    for (const match of content.matchAll(re)) {
      const token = match[0].replace(/[.,;:)]+$/, '');
      if (NON_LITERAL.test(token)) continue;
      tokens.push(token);
    }
  }
  return [...new Set(tokens)];
}

// Resolve one extracted token.
// ctx: { packed:Set<string>, packedList:string[], sourceFile:string, packageRoot:string, commands:Set<string> }
// Returns { ok, expected } — expected is the path that was looked up.
export function resolveRef(token, ctx) {
  const { packed, packedList, sourceFile, packageRoot, commands } = ctx;
  const inPack = (p) => packed.has(p);
  const inPackPrefix = (p) => packedList.some((f) => f.startsWith(p));
  const repoExists = (p) => fs.existsSync(path.join(packageRoot, p));
  const repoPrefix = (p) => {
    try {
      return fs
        .readdirSync(path.join(packageRoot, path.posix.dirname(p)))
        .some((n) => n.startsWith(path.posix.basename(p)));
    } catch {
      return false;
    }
  };
  const fileRes = (expected) => {
    if (expected.endsWith('/')) {
      return inPackPrefix(expected) || repoExists(expected.slice(0, -1))
        ? { ok: true, expected }
        : { ok: false, expected };
    }
    return inPack(expected) ? { ok: true, expected } : { ok: false, expected };
  };

  let m;
  if ((m = token.match(/^ukit ([a-z][\w-]*)$/))) {
    const expected = `src/cli/commands/${m[1]}.js`;
    return commands.has(m[1]) ? { ok: true, expected } : { ok: false, expected };
  }
  if (token.startsWith('.claude/')) return fileRes(`template_project/${token}`);
  if ((m = token.match(/^\.codex\/(skills|ukit|agents)\/(.+)$/))) {
    // .codex/<group>/<rest> is an install-time symlink mirror of .claude/<group>/<rest>
    return fileRes(`template_project/.claude/${m[1]}/${m[2]}`);
  }
  if (token.startsWith('.codex/')) return fileRes(`template_project/${token}`);
  if (token.startsWith('.omp/')) return fileRes(`template_project/${token}`);
  if (token.startsWith('.ukit/')) {
    return fileRes(`template_project/${token.replace(/^\.ukit\//, 'ukit/')}`);
  }
  if (/^(?:bin|scripts|src|manifests|tests)\//.test(token)) {
    if (inPack(token) || repoExists(token)) return { ok: true, expected: token };
    // Skill-relative helper refs (e.g. `scripts/x.py` inside a skill doc)
    const dir = path.posix.dirname(sourceFile);
    for (const ext of ['', '.py', '.mjs', '.js', '.sh', '.md']) {
      const candidate = path.posix.join(dir, token + ext);
      if (inPack(candidate)) return { ok: true, expected: candidate };
    }
    if (token.endsWith('/') && (inPackPrefix(token) || repoPrefix(token))) {
      return { ok: true, expected: token };
    }
    return { ok: false, expected: token };
  }
  if (token.startsWith('docs/')) {
    const templated = `template_project/${token}`;
    if (inPack(templated)) return { ok: true, expected: templated };
    if (repoExists(token)) return { ok: true, expected: token };
    return { ok: false, expected: templated };
  }
  return { ok: true, expected: token };
}

function* walkMarkdown(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walkMarkdown(full);
    else if (entry.isFile() && entry.name.endsWith('.md')) yield full;
  }
}

// ---------------------------------------------------------------------------
// Test context: real `npm pack --dry-run --json` file list (harness pattern
// shared with tests/integration/packageArtifact.test.js)
// ---------------------------------------------------------------------------

let packedList;
let packedSet;
let commands;

beforeAll(async () => {
  const cacheDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-ref-npm-cache-'));
  const { stdout } = await npmExecAsync(['pack', '--dry-run', '--json'], {
    cwd: PACKAGE_ROOT,
    env: { ...process.env, npm_config_cache: cacheDir },
  });
  const [packResult] = JSON.parse(stdout);
  packedList = packResult.files.map((f) => f.path);
  packedSet = new Set(packedList);
  commands = buildCommandSet();
  await fsp.rm(cacheDir, { recursive: true, force: true });
}, 120_000);

function ctx(sourceFile) {
  return {
    packed: packedSet,
    packedList,
    sourceFile,
    packageRoot: PACKAGE_ROOT,
    commands,
  };
}

describe('artifact reference integrity', () => {
  it('every internal ref in shipped docs resolves into the npm pack artifact', () => {
    const failures = [];
    const templatesDir = path.join(PACKAGE_ROOT, 'template_project');
    for (const file of walkMarkdown(templatesDir)) {
      const rel = path.relative(PACKAGE_ROOT, file).split(path.sep).join('/');
      const content = fs.readFileSync(file, 'utf8');
      for (const token of collectRefs(content)) {
        if (ALLOWLIST[token]) continue;
        const result = resolveRef(token, ctx(rel));
        if (!result.ok) {
          failures.push(
            `${rel}: '${token}' → expected ${result.expected} missing from npm pack artifact`,
          );
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('reports a synthetic missing helper ref (extractor can fail, not just pass)', () => {
    const content = 'run `node .claude/ukit/index/definitely-missing-helper.mjs` first';
    const refs = collectRefs(content);
    expect(refs).toContain('.claude/ukit/index/definitely-missing-helper.mjs');
    const result = resolveRef(
      '.claude/ukit/index/definitely-missing-helper.mjs',
      ctx('template_project/CLAUDE.md'),
    );
    expect(result.ok).toBe(false);
    expect(result.expected).toBe(
      'template_project/.claude/ukit/index/definitely-missing-helper.mjs',
    );
  });

  it('resolves .codex symlink paths through the .claude mirror', () => {
    const skill = resolveRef('.codex/skills/docs-quality/SKILL.md', ctx('x.md'));
    expect(skill.expected).toBe('template_project/.claude/skills/docs-quality/SKILL.md');
    expect(skill.ok).toBe(true);

    const helper = resolveRef('.codex/ukit/index/triage.mjs', ctx('x.md'));
    expect(helper.expected).toBe('template_project/.claude/ukit/index/triage.mjs');
    expect(helper.ok).toBe(true);
  });

  it('maps docs/X.md through shipped templates then repo docs (two-context)', () => {
    const viaTemplate = resolveRef('docs/MEMORY.md', ctx('template_project/CLAUDE.md'));
    expect(viaTemplate.expected).toBe('template_project/docs/MEMORY.md');
    expect(viaTemplate.ok).toBe(true);

    // Repo-only doc: no shipped template, exists at repo docs/
    const repoOnly = resolveRef('docs/STATUS.md', ctx('template_project/CLAUDE.md'));
    expect(repoOnly.ok).toBe(true);

    const missing = resolveRef('docs/DEFINITELY-MISSING.md', ctx('template_project/CLAUDE.md'));
    expect(missing.ok).toBe(false);
    expect(missing.expected).toBe('template_project/docs/DEFINITELY-MISSING.md');
  });

  it('resolves runtime .ukit/ paths via packed templates or declared allowlist', () => {
    const cfg = resolveRef('.ukit/storage/config.json', ctx('template_project/CLAUDE.md'));
    expect(cfg.expected).toBe('template_project/ukit/storage/config.json');
    expect(cfg.ok).toBe(true);

    // Every allowlist entry must carry a non-empty justification.
    for (const [token, reason] of Object.entries(ALLOWLIST)) {
      expect(typeof reason === 'string' && reason.trim().length > 0).toBe(true);
      expect(token.trim().length > 0).toBe(true);
    }
  });

  it('resolves `ukit <cmd>` tokens against the real command set', () => {
    for (const cmd of ['install', 'update', 'uninstall', 'doctor', 'diff', 'memory', 'index', 'status']) {
      expect(commands.has(cmd)).toBe(true);
      expect(resolveRef(`ukit ${cmd}`, ctx('x.md')).ok).toBe(true);
    }
    const bogus = resolveRef('ukit frobnicate', ctx('x.md'));
    expect(bogus.ok).toBe(false);
    expect(bogus.expected).toBe('src/cli/commands/frobnicate.js');
  });
});
