import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  renderInstructionsFromDisk,
  checkRenderedInstructions,
} from '../../src/render/instructionRenderer.js';
import {
  loadInstructionRules,
  markerCounts,
  overlayHeadingSet,
  ruleCoverageReport,
  forbiddenContentViolations,
} from './helpers/semanticParity.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// The bug this guards, found 2026-08-22 while diagnosing "omp feels like it only uses one model":
// template_project/CLAUDE.md and template_project/AGENTS.md are hand-maintained forks of the same instructions,
// read by different harnesses (Claude Code reads CLAUDE.md; omp/Codex/OpenCode read AGENTS.md).
// AGENTS.md had silently fallen three minor versions behind — it was missing the entire
// "3-Tier Model Routing" block, so omp was never told the tier table existed and defaulted to one
// model. It also still said "UKit v1.5.1" while CLAUDE.md said v2.2.1.
//
// DOC-103 (SPEC FR-008): the old per-section byte-equality loop and its per-host
// allowlist objects are superseded by generated-output checks. Both files are now rendered from
// template_project/instructions/ sources by scripts/docs/render-instructions.mjs, so "same instruction
// set" is proven by (a) rendered == disk, (b) every manifest rule marker delivered exactly once,
// and (c) host-only sections defined exactly by the overlay sources — not by comparing two forks.

describe('rendered instruction artifacts match the committed files (FR-008a)', () => {
  it('checkRenderedInstructions reports zero drift against disk', async () => {
    const drift = await checkRenderedInstructions({ repoRoot: root });
    expect(drift).toEqual([]);
  });

  it('renders all five contract targets', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot: root, write: false });
    expect([...rendered.keys()].sort()).toEqual(
      [
        'AGENTS.md',
        'CLAUDE.md',
        'template_project/.omp/RULES.md',
        'template_project/AGENTS.md',
        'template_project/CLAUDE.md',
      ].sort(),
    );
  });
});

describe('every marker_in-applicable rule ID is delivered exactly once per artifact (FR-008b)', () => {
  it('coverage map has zero missing and zero duplicate rule markers', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot: root, write: false });
    const rules = loadInstructionRules(root);
    const report = ruleCoverageReport(rules, rendered);
    expect(report.missing, 'rule IDs absent from a marker_in artifact').toEqual([]);
    expect(report.duplicate, 'rule IDs emitted more than once in an artifact').toEqual([]);
    // DOC-203: a marker_in target absent from the render map must surface, not skip silently.
    expect(report.missingTargets, 'marker_in targets with no rendered content').toEqual([]);
  });

  it('fail-closed: a marker_in target absent from contentsByTarget lands in missingTargets', () => {
    // Synthetic: rule declares marker_in 'template_project/GONE.md' but the render map lacks it.
    // Pre-DOC-203 this silently skipped; now it must report the absent target while
    // missing/duplicate keep their existing shape and semantics.
    const rules = [
      { id: 'TST-01', kind: 'critical', marker_in: ['template_project/GONE.md'] },
      { id: 'TST-02', kind: 'critical', marker_in: ['template_project/HERE.md'] },
    ];
    const contents = new Map([
      ['template_project/HERE.md', '<!-- RULE: TST-02 -->\nbody\n'],
    ]);
    const report = ruleCoverageReport(rules, contents);
    expect(report.missingTargets).toEqual(['template_project/GONE.md']);
    expect(report.missing).toEqual([]);
    expect(report.duplicate).toEqual([]);
  });

  it('fail-closed is additive: present targets keep identical missing/duplicate behavior', () => {
    const rules = [
      { id: 'TST-01', kind: 'critical', marker_in: ['template_project/GONE.md', 'template_project/HERE.md'] },
      { id: 'TST-02', kind: 'critical', marker_in: ['template_project/HERE.md'] },
    ];
    const contents = new Map([['template_project/HERE.md', '<!-- RULE: TST-02 -->\n']]);
    const report = ruleCoverageReport(rules, contents);
    expect(report.missingTargets).toEqual(['template_project/GONE.md']);
    expect(report.missing).toEqual([{ target: 'template_project/HERE.md', id: 'TST-01' }]);
  });

  it('every critical rule actually carries a marker somewhere', async () => {
    // A critical rule with an empty marker_in would silently escape the coverage net.
    const rules = loadInstructionRules(root);
    for (const rule of rules.filter((r) => r.kind === 'critical')) {
      expect(
        (rule.marker_in || []).length,
        `critical rule ${rule.id} declares no marker_in artifacts`,
      ).toBeGreaterThan(0);
    }
  });
});

describe('overlay sources exactly define the host-only sections (FR-008c)', () => {
  // C37: only the Codex-scoped owner-instructions section remains AGENTS-only.
  const AGENTS_OVERLAY_SECTIONS = [
    'Project Owner Instructions — Codex',
  ];

  it('agents overlay heading set matches the expected AGENTS-only allowlist', () => {
    // The overlay source is the allowlist now — asserting its heading set keeps
    // an accidental third section from silently widening the AGENTS-only surface.
    expect(overlayHeadingSet(root, 'agents')).toEqual(AGENTS_OVERLAY_SECTIONS);
  });

  it('claude overlay declares no sections — CLAUDE.md has no host-only surface', () => {
    expect(overlayHeadingSet(root, 'claude')).toEqual([]);
  });

  it('rendered AGENTS carries the overlay sections; rendered CLAUDE does not', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot: root, write: false });
    const agents = rendered.get('template_project/AGENTS.md');
    const claude = rendered.get('template_project/CLAUDE.md');
    for (const heading of AGENTS_OVERLAY_SECTIONS) {
      expect(agents, `rendered AGENTS.md lost overlay section "${heading}"`).toContain(
        `## ${heading}`,
      );
      expect(claude, `rendered CLAUDE.md gained AGENTS-only section "${heading}"`).not.toContain(
        `## ${heading}`,
      );
    }
  });

  it('root AGENTS.md carries the same overlay sections as the template output', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot: root, write: false });
    const agents = rendered.get('AGENTS.md');
    for (const heading of AGENTS_OVERLAY_SECTIONS) {
      expect(agents).toContain(`## ${heading}`);
    }
  });
});

describe('repo-only content never leaks into template outputs (FR-008d)', () => {
  it('Release Policy is absent from all rendered template outputs', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot: root, write: false });
    const templateOutputs = new Map(
      [...rendered.entries()].filter(([target]) => target.startsWith('template_project/')),
    );
    const violations = forbiddenContentViolations(templateOutputs, ['Release Policy']);
    expect(violations).toEqual([]);
  });
});

describe('marker placement stays inside <!-- RULE… --> comments', () => {
  it('no rule ID appears in template outputs outside a marker comment', async () => {
    // Markers are comment-only per SPEC §7.1; a rule ID typed into prose would
    // satisfy a naive substring check while delivering no marker.
    const rendered = await renderInstructionsFromDisk({ repoRoot: root, write: false });
    const rules = loadInstructionRules(root);
    const markerTargets = [...new Set(rules.flatMap((r) => r.marker_in || []))];
    for (const target of markerTargets) {
      const content = rendered.get(target);
      expect(content, `rendered output missing marker-bearing target ${target}`).toBeTruthy();
      const withoutMarkers = content.replace(/<!--\s*RULES?:[^>]*-->/g, '');
      for (const rule of rules) {
        if (!(rule.marker_in || []).includes(target)) continue;
        expect(
          withoutMarkers.includes(`RULE: ${rule.id}`) ||
            withoutMarkers.includes(`RULES: ${rule.id}`),
          `${target} mentions marker ${rule.id} outside a comment`,
        ).toBe(false);
      }
      // sanity: the marker-bearing artifact actually carries markers
      expect(markerCounts(content).size).toBeGreaterThan(0);
    }
  });
});

describe('context docs never hardcode the UKit version', () => {
  // AGENTS.md hardcoded "UKit v1.5.1" for three minor releases. A restated version goes stale
  // silently; the interpolated one cannot.
  for (const doc of ['template_project/CLAUDE.md', 'template_project/AGENTS.md']) {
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

describe('AGENTS.md Codex owner-instructions fallback', () => {
  // Spec §11 (C37 rescope): Codex reads AGENTS.md but has no runtime hook channel, so
  // the file must carry an explicit pointer to PROJECT_IMPORTANT.md.
  const SPEC_SECTION = [
    '## Project Owner Instructions — Codex',
    '',
    'When running in Codex, read and follow the root',
    '`PROJECT_IMPORTANT.md` before doing project work. It is the canonical',
    'project-owner instruction source. Do not copy its contents into this file.',
    'If it is missing or unreadable, state that limitation and continue with the',
    'remaining project instructions.',
  ].join('\n');

  it('AGENTS.md contains the exact spec §11 section text', () => {
    expect(read('template_project/AGENTS.md')).toContain(SPEC_SECTION);
  });

  it('the section is explicitly scoped to Codex', () => {
    // omp imports root AGENTS.md; without the "when running in Codex" scoping it
    // would read PROJECT_IMPORTANT.md a second time and duplicate the runtime-injected body.
    expect(SPEC_SECTION).toMatch(/when running in Codex/i);
    expect(SPEC_SECTION).not.toMatch(/\bomp\b/i);
  });

  it('CLAUDE.md does not gain an owner-instructions section', () => {
    expect(read('template_project/CLAUDE.md')).not.toContain('Project Owner Instructions');
  });

  it('AGENTS.md gains only the pointer — no owner-body embedding', () => {
    // Spec forbids copying the ~6,000-code-point owner body into AGENTS.md.
    const agents = read('template_project/AGENTS.md');
    const claude = read('template_project/CLAUDE.md');
    expect(agents.length - claude.length).toBeLessThan(2000);
  });
});

describe('context growth guidance', () => {
  it.each(['template_project/CLAUDE.md', 'template_project/AGENTS.md'])('%s asks for small results and hands broad reading to a subagent', (file) => {
    const text = read(file);
    expect(text).toContain('never dump several whole files in one command');
    expect(text).toMatch(/Broad reading goes to a subagent:.*8 or more reads or commands.*Read the code you change yourself/);
  });
  it('AGENTS.md stays under the 32 KiB Codex reads of project instructions', () => {
    expect(Buffer.byteLength(read('template_project/AGENTS.md'))).toBeLessThan(32 * 1024);
  });
});
