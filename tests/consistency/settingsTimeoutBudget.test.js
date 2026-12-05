import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

// TASK-068 — BUG-C22-22/23/24: several hooks' registered `timeout` (seconds) was
// at or below their own internal worst case (stdin stage + Σ sequential node
// deadlines), so the host SIGKILLed a legally-running gate mid-evaluation —
// silent-kill, orphaned child, decision lost. Contract: registered timeout must
// strictly EXCEED the hook's internal worst case with margin.

const SETTINGS = ['.claude/settings.json', 'template_project/.claude/settings.json'];

// Internal worst cases measured from the shipped scripts (ms):
//   stage 2000 (UKIT_HOOK_STAGE_MS default) + each sequential node block's deadline.
const WORST_CASE_MS = {
  // :35 stage 2000 + :66-68 jq-fallback 3000 + :145-147 main 8000 = 13000
  'auto-allow-bash.mjs': 2000 + 3000 + 8000,
  // :36 stage 2000 + orchestration 3000 + worktree 3000 + sidechain 3000 + main 3000
  //   + compact-threshold prompt child (UKIT_COMPACT_CLI_DEADLINE_MS 4000) = 18000
  'skill-router.sh': 2000 + 3000 + 3000 + 3000 + 3000 + 4000,
  // :35 stage 2000 + :84 worktree pre-check 3000 + main 3000 = 8000
  // v4 M6: in-proc step — no stdin stage, worktree predicate in-proc; single 3000 ms deadline
  // (the :11 slot keeps the .sh-era headroom).
  'stale-spec-guard.mjs': 3000,
};

const MARGIN_MS = 1000; // minimum headroom over internal worst case

function hookTimeouts(settingsPath) {
  const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
  const out = {};
  const walk = (node) => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node && typeof node === 'object') {
      if (typeof node.command === 'string') {
        // TASK-234: consolidated groups carry per-script timeouts as
        // `"<path>.sh":<seconds>` suffixes inside one chain-runner command;
        // legacy rows still carry a numeric `timeout` field. Parse both.
        const suffixRe = /hooks\/([a-z0-9-]+\.(?:sh|mjs))"?:(\d+)/g;
        let sm;
        while ((sm = suffixRe.exec(node.command)) !== null) {
          out[sm[1]] = Number(sm[2]);
        }
        if (Number.isFinite(node.timeout)) {
          const m = node.command.match(/hooks\/([a-z0-9-]+\.(?:sh|mjs))/);
          if (m && !(m[1] in out)) out[m[1]] = node.timeout;
        }
      }
      Object.values(node).forEach(walk);
    }
  };
  walk(parsed);
  return out;
}

for (const settingsPath of SETTINGS) {
  describe(`BUG-C22-22/23/24 registered timeout budget (${settingsPath})`, () => {
    const timeouts = hookTimeouts(settingsPath);
    for (const [hook, worstMs] of Object.entries(WORST_CASE_MS)) {
      it(`${hook}: registered timeout exceeds internal worst case ${worstMs}ms + margin`, () => {
        const registered = timeouts[hook];
        expect(registered, `${hook} not registered`).toBeTypeOf('number');
        expect(registered * 1000).toBeGreaterThan(worstMs + MARGIN_MS);
      });
    }
  });
}
