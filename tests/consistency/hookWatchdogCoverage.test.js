import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 2.4.1 fixed the orphan-leak class for exactly one hook (skill-router.sh): a node
// child spawned by a hook that hangs gets reparented to launchd (ppid=1) when the
// host kills the bash wrapper, then spins forever — one orphan per run, hundreds
// over days. This test closes the class: EVERY hook that spawns node must arm the
// same wall-clock self-deadline, inline (heredoc / node -e) or via the env-gated
// arming in the runtime script it wraps (UKIT_HOOK_DEADLINE_MS). CLI usage never
// sets that env var, so the gated arming in shared runtime modules is hook-only.
//
// Enforcement is per BLOCK, not per file: a file whose heredoc arms while a sibling
// `node -e` block runs bare still leaks an orphan from that bare block (the live
// counterexample that motivated this check: skill-router.sh armed its heredoc while
// three `node -e` guards ran unarmed). Each inline spawn block must carry its own
// INLINE_ARM + EXIT_ARM pair, and each `node "$SCRIPT"`/`node "$SCRIPT_PATH"`
// wrapper spawn must pass UKIT_HOOK_DEADLINE_MS on its own spawn line.

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LIVE_HOOKS_DIR = path.join(PACKAGE_ROOT, '.claude', 'hooks');
const TEMPLATE_HOOKS_DIR = path.join(PACKAGE_ROOT, 'templates', '.claude', 'hooks');
const TEMPLATE_UKIT_DIR = path.join(PACKAGE_ROOT, 'templates', '.claude', 'ukit');

const INLINE_SPAWN = [/\bnode\s*<<'NODE'/, /\bnode\s+-e\s*'/];
const WRAPPER_SPAWN = [
  /\|\s*(?:[A-Z_][A-Z0-9_]*=\S+\s+)*node\s+"\$\{?(SCRIPT|SCRIPT_PATH)\b/,
  /^[ \t]*node\s+"\$\{?(SCRIPT|SCRIPT_PATH)\b/m,
];
// The arm's exit CODE is posture, not coverage: exit(0) fails open for advisory
// hooks; BUG-C21-06 pre-checks must exit non-zero so a stall falls through
// instead of matching; BUG-C21-03 fail-closed gates must exit 2. What matters
// is that a wall-clock watchdog exists — any literal exit code satisfies it.
const EXIT_ARM = /setTimeout\(\(\) => process\.exit\(\d+\), HOOK_DEADLINE_MS\)\.unref\(\)/;
// BUG-C21-03 exception: a fail-closed gate's deadline must BLOCK (exit 2 with a
// §8 reason), never pass silently — its arm is a function body, not the bare
// exit shape above. Still an armed wall-clock watchdog, different posture.
const EXIT_ARM_FAILCLOSED = /setTimeout\(\(\) => \{[\s\S]*?process\.exit\(2\)[\s\S]*?\}, HOOK_DEADLINE_MS\)\.unref\(\)/;
// BUG-C22-08 posture: a fail-open arm that announces the degrade before exit(0) —
// same watchdog, function body with an emission instead of the bare exit shape.
const EXIT_ARM_FAILOPEN_EMITTING = /setTimeout\(\(\) => \{[\s\S]*?process\.exit\(0\)[\s\S]*?\}, HOOK_DEADLINE_MS\)\.unref\(\)/;
const INLINE_ARM = new RegExp(
  `const HOOK_DEADLINE_MS = Number\\.parseInt\\(process\\.env\\.UKIT_HOOK_DEADLINE_MS \\|\\| (?:''|""), 10\\) \\|\\| \\d+;`,
);
const SCRIPT_ARM = /const HOOK_DEADLINE_MS = Number\.parseInt\(process\.env\.UKIT_HOOK_DEADLINE_MS \|\| '', 10\);/;

// Extract every inline node spawn block body.
// - `node -e '<js>'`: bash single quotes terminate at the next apostrophe, and the
//   JS bodies of these hooks are forbidden to contain one (an apostrophe silently
//   truncates the -e program and has broken a live hook before), so [^']* is the
//   exact body, not a heuristic.
// - `node <<'TAG'`: the body runs to the terminator line.
function extractInlineBlocks(source) {
  const blocks = [];
  let m;
  const evalRe = /\bnode\s+-e\s*'([^']*)'/g;
  while ((m = evalRe.exec(source))) {
    blocks.push({
      kind: 'node -e',
      line: source.slice(0, m.index).split('\n').length,
      body: m[1],
    });
  }
  const heredocRe = /\bnode\s*<<'(\w+)'/g;
  while ((m = heredocRe.exec(source))) {
    const tag = m[1];
    const rest = source.slice(m.index + m[0].length);
    const end = new RegExp(`^[ \\t]*${tag}[ \\t]*$`, 'm').exec(rest);
    blocks.push({
      kind: `heredoc <<'${tag}'`,
      line: source.slice(0, m.index).split('\n').length,
      body: end ? rest.slice(0, end.index) : rest,
    });
  }
  return blocks;
}

// Every `node "$SCRIPT"` / `node "$SCRIPT_PATH"` spawn line (the wrapper lane).
function wrapperSpawnSites(source) {
  return source
    .split('\n')
    .map((text, index) => ({ line: index + 1, text }))
    .filter((site) => WRAPPER_SPAWN.some((re) => re.test(site.text)));
}

function hookScriptPaths(source) {
  const paths = [];
  const re = /(?:SCRIPT|SCRIPT_PATH)="\$PROJECT_ROOT\/\.claude\/ukit\/(index|runtime)\/([\w./-]+\.mjs)"/g;
  let m;
  while ((m = re.exec(source))) paths.push(path.join(TEMPLATE_UKIT_DIR, m[1], m[2]));
  const re2 = /SCRIPT_PATH="\$HOOK_DIR\/\.\.\/(ukit\/[\w./-]+\.mjs)"/g;
  while ((m = re2.exec(source))) paths.push(path.join(TEMPLATE_HOOKS_DIR, '..', m[1]));
  return paths;
}

function hasNodeSpawn(source) {
  return [...INLINE_SPAWN, ...WRAPPER_SPAWN].some((re) => re.test(source));
}

function hasWrapperSpawn(source) {
  return WRAPPER_SPAWN.some((re) => re.test(source));
}

function scanHooksDir(dir, label) {
  const entries = fs.readdirSync(dir).filter((f) => f.endsWith('.sh'));
  expect(entries.length, `${label}: expected the shipped hook set`).toBeGreaterThanOrEqual(21);
  for (const entry of entries) {
    const source = fs.readFileSync(path.join(dir, entry), 'utf8');
    if (!hasNodeSpawn(source)) continue;

    // Per-BLOCK: EVERY inline spawn block must arm its own watchdog. An armed
    // sibling anywhere else in the file no longer satisfies this — that weaker
    // per-file pass is exactly how skill-router.sh's three bare `node -e` guards
    // slipped through while its heredoc carried the only arm.
    const unarmedInline = extractInlineBlocks(source)
      .filter((block) => !(INLINE_ARM.test(block.body)
        && (EXIT_ARM.test(block.body) || EXIT_ARM_FAILCLOSED.test(block.body) || EXIT_ARM_FAILOPEN_EMITTING.test(block.body))))
      .map((block) => `${label}/${entry}:${block.line} (${block.kind})`);
    expect(
      unarmedInline,
      unarmedInline.length > 0
        ? 'every inline node block must arm the wall-clock watchdog INSIDE its own block '
          + `(const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || <ms>; `
          + `setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref()) — unarmed blocks:\n`
          + unarmedInline.join('\n')
        : 'every inline node block must arm the wall-clock watchdog inside its own block',
    ).toEqual([]);

    if (hasWrapperSpawn(source)) {
      // Per-SPAWN: EVERY wrapper spawn line must pass UKIT_HOOK_DEADLINE_MS itself,
      // so a second bare spawn added next to an armed one cannot hide.
      const unarmedWrappers = wrapperSpawnSites(source)
        .filter((site) => !/UKIT_HOOK_DEADLINE_MS=/.test(site.text))
        .map((site) => `${label}/${entry}:${site.line} (node "$SCRIPT"/"$SCRIPT_PATH")`);
      expect(
        unarmedWrappers,
        unarmedWrappers.length > 0
          ? 'every node "$SCRIPT"/"$SCRIPT_PATH" wrapper spawn must pass UKIT_HOOK_DEADLINE_MS '
            + 'on the spawn line — unarmed spawns:\n' + unarmedWrappers.join('\n')
          : 'every wrapper spawn must pass UKIT_HOOK_DEADLINE_MS on the spawn line',
      ).toEqual([]);

      for (const scriptPath of hookScriptPaths(source)) {
        expect(fs.existsSync(scriptPath), `${entry}: wrapped script missing: ${scriptPath}`).toBe(true);
        const scriptSource = fs.readFileSync(scriptPath, 'utf8');
        // BUG-C23 fallout repair: deadline arms that ANNOUNCE the degrade before
        // exit (function-body shape, C23 §8 posture) satisfy the same watchdog
        // requirement as the bare-exit shape — accept either.
        const armed = SCRIPT_ARM.test(scriptSource)
          && (EXIT_ARM.test(scriptSource)
            || EXIT_ARM_FAILOPEN_EMITTING.test(scriptSource)
            || EXIT_ARM_FAILCLOSED.test(scriptSource));
        expect(
          armed,
          `${path.relative(PACKAGE_ROOT, scriptPath)}: wrapped runtime script must arm the env-gated watchdog`,
        ).toBe(true);
      }
    }
  }
}

describe('hot-hook deadline hygiene (TASK-015)', () => {
  // A self-deadline can only preempt work that yields to the event loop.
  // execFileSync blocks the loop, so the unref'd watchdog timer can never fire
  // while it runs; Atomics.wait blocks the loop the same way. Both are banned
  // from the two deadline-scoped hot hooks: vision-router must async-spawn the
  // extractor with an abort, verification-guard must poll the mkdir lock
  // asynchronously.
  it('keeps execFileSync and blocking Atomics.wait out of the deadline-scoped hot hooks', () => {
    for (const entry of ['vision-router.sh', 'verification-guard.sh']) {
      const source = fs.readFileSync(path.join(TEMPLATE_HOOKS_DIR, entry), 'utf8');
      expect(
        source,
        `${entry}: execFileSync blocks the event loop so the self-deadline can never fire — use async spawn with an abort`,
      ).not.toMatch(/execFileSync/);
      expect(
        source,
        `${entry}: Atomics.wait blocks the event loop so the self-deadline can never fire — poll asynchronously`,
      ).not.toMatch(/Atomics\.wait/);
    }
  });
});

describe('hot-hook synchronous-fs hygiene (TASK-015 fix round 1)', () => {
  // R4.5 review finding: execFileSync/Atomics.wait were removed, but the same
  // deadline-blindness survived one layer down. Every synchronous fs call parks
  // the event loop, so the unref'd watchdog CANNOT fire while it runs; in the
  // deadline-scoped hot hooks even ordinary hot-path reads (a per-prompt payload
  // read, a per-match path probe, a per-attempt state/progress mutation) are
  // banned — awaited fs/promises equivalents share the ONE libuv thread pool, so
  // an empty pool is the only stall the 3s deadline cannot preempt (that caveat
  // matches the pre-existing async-lock module).
  const SYNC_FS =
    /\b(?:fs|fsPromises|require\(['"]node:fs['"]\)|require\(['"]fs['"]\))\.(?:readFileSync|writeFileSync|appendFileSync|existsSync|mkdirSync|renameSync|rmSync|rmdirSync|unlinkSync|statSync|lstatSync|readdirSync|copyFileSync|openSync|utimesSync|accessSync|chmodSync|mkdtempSync|realpathSync)\b/g;

  function nodeBodies(source) {
    const bodies = [];
    let m;
    const evalRe = /\bnode\s+-e\s*'([^']*)'/g;
    while ((m = evalRe.exec(source))) bodies.push({ line: source.slice(0, m.index).split('\n').length, body: m[1] });
    const heredocRe = /\bnode\s*<<'(\w+)'/g;
    while ((m = heredocRe.exec(source))) {
      const tag = m[1];
      const rest = source.slice(m.index + m[0].length);
      const end = new RegExp(`^[ \\t]*${tag}[ \\t]*$`, 'm').exec(rest);
      bodies.push({
        line: source.slice(0, m.index).split('\n').length,
        body: end ? rest.slice(0, end.index) : rest,
      });
    }
    return bodies;
  }

  // A comment may NAME the banned call (the hook documents why), so comments are
  // stripped before scanning — the ban is on live code, not on the rationale.
  function stripComments(code) {
    return code.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  }

  it('keeps synchronous fs calls out of the deadline-scoped hot hooks', () => {
    for (const entry of ['vision-router.sh', 'verification-guard.sh']) {
      const source = fs.readFileSync(path.join(TEMPLATE_HOOKS_DIR, entry), 'utf8');
      const offenses = [];
      for (const { line, body } of nodeBodies(source)) {
        const code = stripComments(body);
        let hit;
        SYNC_FS.lastIndex = 0;
        while ((hit = SYNC_FS.exec(code))) {
          const offsetInBody = hit.index;
          const absLine = line + code.slice(0, offsetInBody).split('\n').length;
          offenses.push(`${entry}:${absLine} ${hit[0]}`);
        }
      }
      expect(
        offenses,
        'a synchronous fs call parks the event loop, so the unref\'d self-deadline '
          + 'timer can never fire while it runs — use awaited fs/promises equivalents:\n'
          + offenses.join('\n'),
      ).toEqual([]);
    }
  });

  it('rejects the sync-fs scanner when handed a file that still uses them (self-check)', () => {
    const synthetic = [
      '#!/bin/bash',
      "node <<'NODE'",
      "const fs = require('fs');",
      "const raw = fs.readFileSync(process.env.INPUT_FILE || '', 'utf8');",
      'NODE',
      '',
    ].join('\n');
    const findings = nodeBodies(synthetic).flatMap(({ body }) => (stripComments(body).match(SYNC_FS) || []));
    expect(findings.length).toBeGreaterThan(0);
    // And a comment naming the banned call must NOT trip the scanner.
    expect(stripComments('// fs.readFileSync is banned here\nconst x = 1;')).not.toMatch(SYNC_FS);
  });
});

describe('hook watchdog coverage (orphan-leak class, 2.4.1 follow-up)', () => {
  it('arms the self-deadline watchdog in every shipped node-spawning hook', () => {
    scanHooksDir(TEMPLATE_HOOKS_DIR, 'templates');
  });

  it('keeps the live installed hooks byte-identical to the shipped templates', () => {
    if (!fs.existsSync(LIVE_HOOKS_DIR)) return;
    for (const entry of fs.readdirSync(TEMPLATE_HOOKS_DIR).filter((f) => f.endsWith('.sh'))) {
      const livePath = path.join(LIVE_HOOKS_DIR, entry);
      if (!fs.existsSync(livePath)) continue;
      expect(
        fs.readFileSync(livePath, 'utf8'),
        `live .claude/hooks/${entry} drifted from templates copy — reapply the patch to both`,
      ).toBe(fs.readFileSync(path.join(TEMPLATE_HOOKS_DIR, entry), 'utf8'));
    }
  });
});
