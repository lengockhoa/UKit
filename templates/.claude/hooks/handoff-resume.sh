#!/bin/bash
# SessionStart hook: resume an interrupted handoff-fullstack run.
#
# Why this exists:
#   A one-shot pipeline is only one-shot if an interruption is recoverable without the human
#   retyping anything. Compaction, a crash, or closing the terminal all end the session while
#   the cycle is still mid-flight. docs/AI_HANDOFF/RUN.md is the cursor the command writes
#   after every step; this hook reads it back at session start and injects the continuation
#   instruction, so the very next turn picks up where the run stopped.
#
#   Pairs with context-window-guard.sh, which stops telling the agent to halt for /compact
#   while a run is active. Between them: never stop mid-cycle, and if the session ends anyway,
#   resume automatically.
#
# Fires on every SessionStart source (startup / resume / clear / compact). `compact` is the
# important one — that is the path the command's own Final Report tells the user to take
# between cycles, and the path an over-full session takes mid-cycle.
#
# ADVISORY ONLY — always exit 0. A resume hint must never be able to block a session from
# starting.

INPUT=$(cat)
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"

INPUT="$INPUT" PROJECT_ROOT="$PROJECT_ROOT" node <<'NODE' || true
const fs = require('fs');
const path = require('path');

const payload = (() => {
  try {
    const parsed = JSON.parse(process.env.INPUT || '');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
})();

const projectRoot = process.env.PROJECT_ROOT;
const runPath = path.join(projectRoot, 'docs', 'AI_HANDOFF', 'RUN.md');

let text;
try {
  text = fs.readFileSync(runPath, 'utf8');
} catch {
  // No cursor file: nothing was running, or the last cycle was cleared. Stay silent —
  // a resume banner on every ordinary session start would be pure noise.
  process.exit(0);
}

const field = (name) => (text.match(new RegExp(`^${name}:\\s*(.+)$`, 'm'))?.[1] || '').trim();

const phase = field('Phase');
// `done` means the last cycle finished cleanly. Anything else means a step was in flight.
if (!phase || /^done$/i.test(phase)) process.exit(0);

const goal = field('Goal');
const base = field('Base');
const cursor = field('Cursor');
const next = field('Next');
const source = typeof payload.source === 'string' ? payload.source : 'startup';

const out = [
  'UKIT HANDOFF RESUME — an unfinished handoff-fullstack run was found on disk.',
  `  Goal:   ${goal || '(not recorded)'}`,
  `  Base:   ${base || '(not recorded)'}`,
  `  Phase:  ${phase}`,
  `  Cursor: ${cursor || '(not recorded)'}`,
  `  Next:   ${next || '(not recorded)'}`,
  '',
  'This is a CONTINUATION, not a new cycle. Do not re-plan, do not overwrite PLAN.md or the',
  'task files, and do not ask the user whether to continue — they already asked for a',
  'one-shot run and the pipeline was interrupted, not cancelled.',
  '',
  'Read docs/AI_HANDOFF/RUN.md and docs/AI_HANDOFF/INDEX.md, then execute the `Next:` step',
  'above using .claude/commands/ukit/handoff-fullstack.md as the procedure. Skip tasks',
  'already `done` or `pending_review`; pick up `ready`, `in_progress`, `changes_requested`',
  'and `blocked` ones. Keep writing the cursor after every step.',
];

if (source === 'compact') {
  out.push('');
  out.push('The session was just compacted, so the window is clean — this is the ideal moment');
  out.push('to continue. Resume immediately rather than reporting status and waiting.');
}

process.stdout.write(`${out.join('\n')}\n`);
process.exit(0);
NODE

exit 0
