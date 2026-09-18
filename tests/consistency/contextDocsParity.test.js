import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// The bug this guards, found 2026-08-22 while diagnosing "omp feels like it only uses one model":
// templates/CLAUDE.md and templates/AGENTS.md are hand-maintained forks of the same instructions,
// read by different harnesses (Claude Code reads CLAUDE.md; omp/Codex/OpenCode read AGENTS.md).
// AGENTS.md had silently fallen three minor versions behind — it was missing the entire
// "3-Tier Model Routing" block, so omp was never told the tier table existed and defaulted to one
// model. It also still said "UKit v1.5.1" while CLAUDE.md said v2.2.1.
//
// Five section PAIRS had also been renamed apart (Core Rule/Core UKit Rule, Fast Classification/
// Fast Task Classification, ...), which is what let the drift hide: once the headings differ, no
// diff lines up and the gap is invisible. Hence this compares by heading NAME, not by position.
//
// Rule enforced here: every `## ` section must exist in BOTH files with byte-identical bodies,
// unless it is listed below with a reason for being harness-specific.

const CLAUDE_ONLY = {
  // Empty on purpose. Anything Claude Code needs, omp/Codex/OpenCode need too — the harnesses
  // differ in how they LAUNCH things, not in the rules they follow. If you are about to add an
  // entry here, prefer phrasing the section so it covers every harness instead.
};

const AGENTS_ONLY = {
  'Session Start — OpenCode':
    'OpenCode reads AGENTS.md at session start but does NOT auto-load .claude/skills/, so it ' +
    'needs an explicit read-the-SKILL.md routine. Claude Code and omp both discover skills ' +
    'natively and would only be slowed down by it.',
  'Project Owner Instructions — Codex and OpenCode':
    'Claude gets the project-owner instructions through a runtime hook, and omp gets them ' +
    'through its runtime hook too. Codex and OpenCode have no verified runtime include ' +
    'channel, so they need an in-file pointer. Copying the section to CLAUDE.md would create ' +
    'an unnecessary correctness dependency on a doc Claude never needs to re-read.',
};

/** Split a doc into `## `-level sections. `###` subsections stay inside their parent. */
function sections(text) {
  const out = new Map();
  // Deliberately not a global-regex split: a fenced code block containing "## " would corrupt
  // the boundaries. These two docs have no such fence today, and the line-walk stays correct
  // if one is ever added at a `###` level.
  let name = null;
  let buf = [];
  for (const line of text.split('\n')) {
    const m = /^## (?!#)(.+)$/.exec(line);
    if (m) {
      if (name !== null) out.set(name, buf.join('\n').trim());
      name = m[1].trim();
      buf = [];
    } else if (name !== null) {
      buf.push(line);
    }
  }
  if (name !== null) out.set(name, buf.join('\n').trim());
  return out;
}

describe('CLAUDE.md and AGENTS.md stay one instruction set across harnesses', () => {
  const claude = sections(read('templates/CLAUDE.md'));
  const agents = sections(read('templates/AGENTS.md'));

  it('parses both docs into sections', () => {
    expect(claude.size).toBeGreaterThan(10);
    expect(agents.size).toBeGreaterThan(10);
  });

  it('neither doc has a section the other lacks without a stated reason', () => {
    const onlyClaude = [...claude.keys()].filter((k) => !agents.has(k) && !(k in CLAUDE_ONLY));
    const onlyAgents = [...agents.keys()].filter((k) => !claude.has(k) && !(k in AGENTS_ONLY));

    expect(onlyClaude, 'sections in CLAUDE.md but not AGENTS.md').toEqual([]);
    expect(onlyAgents, 'sections in AGENTS.md but not CLAUDE.md').toEqual([]);
  });

  it('every allowlisted harness-only section actually exists', () => {
    // Otherwise a stale allowlist entry silently excuses nothing while looking like it does.
    for (const name of Object.keys(CLAUDE_ONLY)) {
      expect(claude.has(name), `CLAUDE_ONLY lists "${name}" but CLAUDE.md has no such section`).toBe(
        true,
      );
    }
    for (const name of Object.keys(AGENTS_ONLY)) {
      expect(agents.has(name), `AGENTS_ONLY lists "${name}" but AGENTS.md has no such section`).toBe(
        true,
      );
    }
  });

  const shared = [...claude.keys()].filter((k) => agents.has(k));

  it('finds shared sections to compare', () => {
    expect(shared.length).toBeGreaterThan(10);
  });

  for (const name of shared) {
    it(`"${name}" is byte-identical in both docs`, () => {
      expect(agents.get(name)).toBe(claude.get(name));
    });
  }
});

describe('context docs never hardcode the UKit version', () => {
  // AGENTS.md hardcoded "UKit v1.5.1" for three minor releases. A restated version goes stale
  // silently; the interpolated one cannot.
  for (const doc of ['templates/CLAUDE.md', 'templates/AGENTS.md']) {
    it(`${doc} interpolates the version instead of restating it`, () => {
      const text = read(doc);
      expect(text).toContain('## UKit v{{ukit.version}} Shared Runtime');
      expect(text, `${doc} restates a literal version number`).not.toMatch(
        /## UKit v\d+\.\d+\.\d+/,
      );
    });
  }
});

describe('both context docs are shipped with the same variable set', () => {
  // AGENTS.md gained {{project.root}}, {{runtime.os}}, {{runtime.nodeVersion}}, {{providers.unic}}
  // and {{ukit.version}} when the Project Snapshot and Shared Runtime sections were unified. The
  // manifest `variables` list is metadata rather than a render input, so nothing would have failed
  // — it would just have described the item wrongly.
  const manifest = read('manifests/platform.full.yaml');

  const varsFor = (id) => {
    const start = manifest.indexOf(`  - id: ${id}\n`);
    expect(start, `manifest has no item "${id}"`).toBeGreaterThan(-1);
    const block = manifest.slice(start, manifest.indexOf('\n  - id: ', start + 1));
    const varsIdx = block.indexOf('    variables:\n');
    expect(varsIdx, `item "${id}" declares no variables`).toBeGreaterThan(-1);
    return block
      .slice(varsIdx)
      .split('\n')
      .slice(1)
      .filter((l) => l.startsWith('      - '))
      .map((l) => l.slice(8).trim())
      .sort();
  };

  it('root-agents-md declares the same variables as root-claude-md', () => {
    expect(varsFor('root-agents-md')).toEqual(varsFor('root-claude-md'));
  });
});

describe('AGENTS.md Codex/OpenCode owner-instructions fallback', () => {
  // Spec §11: Codex and OpenCode read AGENTS.md but have no runtime hook channel, so the file
  // must carry an explicit pointer to PROJECT_IMPORTANT.md. The section is verbatim spec text.
  const SPEC_SECTION = [
    '## Project Owner Instructions — Codex and OpenCode',
    '',
    'When running in Codex or OpenCode, read and follow the root',
    '`PROJECT_IMPORTANT.md` before doing project work. It is the canonical',
    'project-owner instruction source. Do not copy its contents into this file.',
    'If it is missing or unreadable, state that limitation and continue with the',
    'remaining project instructions.',
  ].join('\n');

  it('AGENTS.md contains the exact spec §11 section text', () => {
    expect(read('templates/AGENTS.md')).toContain(SPEC_SECTION);
  });

  it('the section is explicitly scoped to Codex and OpenCode', () => {
    // omp imports root AGENTS.md; without the "when running in Codex or OpenCode" scoping it
    // would read PROJECT_IMPORTANT.md a second time and duplicate the runtime-injected body.
    expect(SPEC_SECTION).toMatch(/when running in Codex or OpenCode/i);
    expect(SPEC_SECTION).not.toMatch(/\bomp\b/i);
  });

  it('CLAUDE.md does not gain an owner-instructions section', () => {
    expect(read('templates/CLAUDE.md')).not.toContain('Project Owner Instructions');
  });

  it('AGENTS.md gains only the pointer — no owner-body embedding', () => {
    // Spec forbids copying the ~6,000-code-point owner body into AGENTS.md.
    const agents = read('templates/AGENTS.md');
    const claude = read('templates/CLAUDE.md');
    expect(agents.length - claude.length).toBeLessThan(2000);
  });
});
