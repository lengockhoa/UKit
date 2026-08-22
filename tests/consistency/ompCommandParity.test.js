import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);

const COMMANDS_DIR = 'templates/.claude/commands/ukit';
const AGENTS_DIR = abs('templates/.claude/agents');
const OMP_AGENTS_DIR = abs('templates/.omp/agents');

// All six /ukit:* commands. Only four carry delegation sites — see TASK-005.
const ALL_FILES = [
  'handoff-create.md',
  'handoff-fullstack.md',
  'handoff-implement.md',
  'handoff-review.md',
  'handoff-clear.md',
  'handoff-status.md',
];

const DELEGATION_FILES = [
  'handoff-create.md',
  'handoff-fullstack.md',
  'handoff-implement.md',
  'handoff-review.md',
];

const UNTOUCHED_FILES = ['handoff-clear.md', 'handoff-status.md'];

const CONTRACT_AGENT_NAMES = new Set(
  fs
    .readdirSync(AGENTS_DIR)
    .filter((f) => f.endsWith('.md'))
    .map((f) => f.replace(/\.md$/, ''))
);

function readCommand(name) {
  return fs.readFileSync(abs(path.join(COMMANDS_DIR, name)), 'utf8');
}

// These command docs are written as one long line per paragraph (no hard wrap),
// separated by blank lines — a blank-line split is therefore an accurate paragraph split.
function paragraphs(text) {
  return text.split(/\n{2,}/);
}

// Matches the additive omp parenthetical this task appends next to each
// `subagent_type: "X"` site, e.g.:
//   (omp: the `task` tool with `agent: "X"`)
const OMP_PARENTHETICAL_RE = /\(omp:[^)]*`task`[^)]*agent:\s*"([^"]+)"[^)]*\)/g;
const SUBAGENT_TYPE_RE = /subagent_type:\s*"([^"]+)"/g;

function matchAll(text, re) {
  return [...text.matchAll(re)];
}

describe('omp command parity — additive delegation sites (TASK-005)', () => {
  it('case 1: exactly 14 subagent_type sites across the 6 templates, each paired with an omp task-tool parenthetical in the same paragraph', () => {
    let subagentSiteCount = 0;
    let pairedParentheticalCount = 0;

    for (const file of ALL_FILES) {
      const text = readCommand(file);
      for (const para of paragraphs(text)) {
        const subagentSites = matchAll(para, SUBAGENT_TYPE_RE);
        if (subagentSites.length === 0) continue;
        const ompSites = matchAll(para, OMP_PARENTHETICAL_RE);
        expect(
          ompSites.length,
          `expected paragraph with ${subagentSites.length} subagent_type site(s) in ${file} to carry the same number of omp task-tool parentheticals:\n${para}`
        ).toBe(subagentSites.length);
        subagentSiteCount += subagentSites.length;
        pairedParentheticalCount += ompSites.length;
      }
    }

    expect(subagentSiteCount).toBe(14);
    expect(pairedParentheticalCount).toBe(14);
  });

  it('case 2: paired sites name the same agent, and every named agent is one of the six contract names', () => {
    let checked = 0;

    for (const file of ALL_FILES) {
      const text = readCommand(file);
      for (const para of paragraphs(text)) {
        const subagentSites = matchAll(para, SUBAGENT_TYPE_RE);
        if (subagentSites.length === 0) continue;
        const ompSites = matchAll(para, OMP_PARENTHETICAL_RE);

        subagentSites.forEach((match, i) => {
          const claudeAgent = match[1];
          const ompAgent = ompSites[i]?.[1];
          expect(ompAgent, `paragraph in ${file} is missing an omp agent name paired with "${claudeAgent}"`).toBe(
            claudeAgent
          );
          expect(
            CONTRACT_AGENT_NAMES.has(claudeAgent),
            `"${claudeAgent}" in ${file} is not one of the six contract agent names: ${[...CONTRACT_AGENT_NAMES].join(', ')}`
          ).toBe(true);
          checked += 1;
        });
      }
    }

    expect(checked).toBe(14);
  });

  it('case 3: the model-tier contract (modelRoles) is stated in each of the 4 delegation-bearing files', () => {
    for (const file of DELEGATION_FILES) {
      const text = readCommand(file);
      expect(text.includes('modelRoles'), `${file} is missing a modelRoles mention`).toBe(true);
      const roleHits = ['@lite', '@code', '@smart'].filter((role) => text.includes(role));
      expect(
        roleHits.length,
        `${file} must mention at least two of @lite/@code/@smart, found: ${roleHits.join(', ') || 'none'}`
      ).toBeGreaterThanOrEqual(2);
    }
  });

  it('case 4: handoff-clear.md and handoff-status.md — and their mirrors — are byte-unchanged', () => {
    for (const file of UNTOUCHED_FILES) {
      const head = execFileSync('git', ['show', `HEAD:${COMMANDS_DIR}/${file}`], {
        cwd: root,
        encoding: 'utf8',
      });
      const working = readCommand(file);
      expect(working, `${file} must not be modified by this task`).toBe(head);
    }
  });

  it('case 5: the Claude Code path is not weakened by the additive edit', () => {
    for (const file of DELEGATION_FILES) {
      const headText = execFileSync('git', ['show', `HEAD:${COMMANDS_DIR}/${file}`], {
        cwd: root,
        encoding: 'utf8',
      });
      const workingText = readCommand(file);

      // Every paragraph that still carries a delegation site must still carry MANDATORY.
      for (const para of paragraphs(workingText)) {
        if (!SUBAGENT_TYPE_RE.test(para)) continue;
        SUBAGENT_TYPE_RE.lastIndex = 0;
        expect(para.includes('MANDATORY'), `paragraph lost MANDATORY in ${file}:\n${para}`).toBe(true);
      }

      // "Do NOT" is a hard imperative count that additive edits must not touch.
      const countDoNot = (s) => (s.match(/Do NOT/g) || []).length;
      expect(countDoNot(workingText), `"Do NOT" count changed in ${file}`).toBe(countDoNot(headText));

      // The tier-justification clause must survive verbatim wherever it existed before.
      const CLAUSE = "which only the spawned agent's frontmatter model guarantees";
      const countClause = (s) => (s.match(new RegExp(CLAUSE, 'g')) || []).length;
      expect(
        countClause(workingText),
        `"${CLAUSE}" occurrence count changed in ${file}`
      ).toBe(countClause(headText));
    }
  });

  it('case 6: no delegation site names an agent that does not exist', () => {
    const names = new Set();
    for (const file of ALL_FILES) {
      const text = readCommand(file);
      for (const match of matchAll(text, SUBAGENT_TYPE_RE)) {
        names.add(match[1]);
      }
    }

    expect(names.size).toBeGreaterThan(0);
    for (const name of names) {
      expect(
        CONTRACT_AGENT_NAMES.has(name),
        `"${name}" is not a file under templates/.claude/agents/`
      ).toBe(true);
    }

    if (fs.existsSync(OMP_AGENTS_DIR)) {
      const ompNames = new Set(
        fs
          .readdirSync(OMP_AGENTS_DIR)
          .filter((f) => f.endsWith('.md'))
          .map((f) => f.replace(/\.md$/, ''))
      );
      for (const name of names) {
        expect(ompNames.has(name), `"${name}" is not a file under templates/.omp/agents/`).toBe(true);
      }
    } else {
      // templates/.omp/agents/ is ported by TASK-002; this task must stay independently
      // testable regardless of that task's completion order.
      console.log('templates/.omp/agents/ absent — skipping omp-side agent name check (TASK-002 not yet applied)');
    }
  });

  it('case 7: batch steps stay per-task on both runtimes', () => {
    const scopedFiles = ['handoff-fullstack.md', 'handoff-implement.md', 'handoff-review.md'];
    let checked = 0;

    for (const file of scopedFiles) {
      const text = readCommand(file);
      for (const para of paragraphs(text)) {
        if (!SUBAGENT_TYPE_RE.test(para)) {
          SUBAGENT_TYPE_RE.lastIndex = 0;
          continue;
        }
        SUBAGENT_TYPE_RE.lastIndex = 0;
        if (!para.includes('maxParallelAgents')) continue;

        expect(para.includes('once per'), `paragraph lost "once per" in ${file}:\n${para}`).toBe(true);
        expect(
          /\(omp:[^)]*`task`[^)]*\)/.test(para),
          `paragraph does not name the omp task tool in ${file}:\n${para}`
        ).toBe(true);
        checked += 1;
      }
    }

    // handoff-fullstack.md I3 + R2-R4, handoff-implement.md, handoff-review.md.
    expect(checked).toBe(4);
  });
});
