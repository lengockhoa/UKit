import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

import {
  parseSections,
  renderAll,
  renderInstructionsFromDisk,
  checkRenderedInstructions,
} from '../../src/render/instructionRenderer.js';
import {
  loadInstructionRules,
  ruleCoverageReport,
  forbiddenContentViolations,
} from './helpers/semanticParity.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(repoRoot, p);
const read = (p) => fs.readFileSync(abs(p), 'utf8');

describe('instructionRenderer — committed render matches disk (DOC-102)', () => {
  it('checkRenderedInstructions returns [] against disk', async () => {
    const drift = await checkRenderedInstructions({ repoRoot });
    expect(drift).toEqual([]);
  });

  it('repeat render is byte-stable and equals disk bytes', async () => {
    const first = await renderInstructionsFromDisk({ repoRoot, write: false });
    const second = await renderInstructionsFromDisk({ repoRoot, write: false });
    expect([...first.keys()]).toEqual([...second.keys()]);
    for (const [target, content] of first) {
      expect(second.get(target), `${target} changed between renders`).toBe(content);
      expect(read(target), `${target} differs from rendered bytes`).toBe(content);
    }
  });

  it('RULES.md preamble block reproduced verbatim between banner and ## 1.', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot, write: false });
    const rules = rendered.get('template_project/.omp/RULES.md');
    expect(rules).toBeTruthy();
    const preamble =
      'omp re-attaches this file near every turn from its native location (`.omp/RULES.md` only, never a\n' +
      'copy elsewhere). It carries the always-apply subset of root `AGENTS.md` that must survive even when\n' +
      'nothing else is loaded. Keep this short: every line here is a per-turn tax.';
    expect(rules).toContain(preamble);
    // preamble sits between the generated banner and the first numbered section, with no ## prefix
    const bannerIdx = rules.indexOf('<!-- generated:');
    const preambleIdx = rules.indexOf('omp re-attaches this file');
    const firstSectionIdx = rules.indexOf('## 1.');
    expect(bannerIdx).toBeGreaterThan(-1);
    expect(preambleIdx).toBeGreaterThan(bannerIdx);
    expect(firstSectionIdx).toBeGreaterThan(preambleIdx);
    expect(rules.slice(0, preambleIdx)).not.toMatch(/##\s*omp re-attaches/);
  });
});

describe('instructionRenderer — strictness (FR-006)', () => {
  // FR-017(c): the strict zero-reference contract still applies to shipped
  // sources (core); only overlay:* sources degrade to warn + keep.
  it('renderAll throws when a shipped core ## section is referenced by zero outputs', () => {
    const layout = {
      version: 1,
      outputs: [
        {
          target: 'out.md',
          h1: '# out',
          banner: 'b',
          resolve_vars: false,
          sections: [{ from: 'core', heading: 'Used' }],
        },
      ],
    };
    const sourceTexts = { core: '## Used\n\nbody\n\n## Unused Section\n\norphan\n' };
    expect(() => renderAll(layout, sourceTexts, {})).toThrow(/Unused Section/);
  });

  it('parseSections warns and keeps FIRST on duplicate ## heading (FR-017b)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const md = '## Skills\n\none\n\n## Skills\n\ntwo\n';
      const sections = parseSections(md);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Skills'));
      expect([...sections.keys()]).toEqual(['Skills']);
      // keep-first: the duplicate heading line + its body stay inside the first
      // section's verbatim body slice — no user content is dropped.
      expect(sections.get('Skills')).toBe('\n\none\n\n## Skills\n\ntwo\n');
    } finally {
      warn.mockRestore();
    }
  });

  it('resolve_vars output with leftover {{ }} warns and emits token verbatim (FR-017d)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const layout = {
        version: 1,
        outputs: [
          {
            target: 'out.md',
            h1: '# out — {{project.name}}',
            banner: 'b',
            resolve_vars: true,
            sections: [{ from: 'core', heading: 'Only' }],
          },
        ],
      };
      const sourceTexts = { core: '## Only\n\nbody\n' };
      const rendered = renderAll(layout, sourceTexts, {});
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('project.name'));
      expect(rendered.get('out.md')).toContain('{{project.name}}');
    } finally {
      warn.mockRestore();
    }
  });
});

// FR-017 (SPEC §5, C79-17): a user overlay (repo.md) must not brick
// `ukit install`/`docs:render` — `## ` inside fenced code blocks is not a
// section boundary, and overlay-only strictness downgrades to console.warn.
describe('instructionRenderer — fence-aware scan + lenient overlays (TASK-013)', () => {
  const overlayLayout = (heading) => ({
    version: 1,
    outputs: [
      {
        target: 'out.md',
        h1: '# out',
        banner: 'b',
        resolve_vars: false,
        sections: [{ from: 'overlay:repo', heading }],
      },
    ],
  });

  it('## line inside ``` fenced block is not a section boundary', () => {
    const text = '## Real\n\n```md\n## Example\ninside\n```\n\ntail\n';
    const sections = parseSections(text);
    expect([...sections.keys()]).toEqual(['Real']);
    expect(sections.get('Real')).toContain('## Example');
    const rendered = renderAll(overlayLayout('Real'), { 'overlay:repo': text }, {});
    expect(rendered.get('out.md')).toContain('## Example');
  });

  it('## line inside ~~~ fenced block is not a section boundary', () => {
    const text = '## Real\n\n~~~\n## Example\ninside\n~~~\n\ntail\n';
    const sections = parseSections(text);
    expect([...sections.keys()]).toEqual(['Real']);
    expect(sections.get('Real')).toContain('## Example');
  });

  it('## headings after a closed fence still split sections', () => {
    const text = '## A\n\n```\n## inside\n```\n\n## B\n\nbody\n';
    expect([...parseSections(text).keys()]).toEqual(['A', 'B']);
  });

  it('a tilde fence does not close a backtick fence (fence char tracked)', () => {
    const text = '## A\n\n```\n~~~\n## still inside\n```\n\n## B\n\nbody\n';
    expect([...parseSections(text).keys()]).toEqual(['A', 'B']);
  });

  it('unreferenced ## section in an overlay warns + section retained, render completes', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const layout = overlayLayout('Used');
      const sourceTexts = { 'overlay:repo': '## Used\n\nbody\n\n## Extra\n\norphan\n' };
      const rendered = renderAll(layout, sourceTexts, {});
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Extra'));
      expect(rendered.get('out.md')).toContain('body');
      // overlay source map still carries the unreferenced section
      expect(parseSections(sourceTexts['overlay:repo']).has('Extra')).toBe(true);
    } finally {
      warn.mockRestore();
    }
  });

  it('duplicate ## heading in a user overlay warns + renders without throwing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const layout = overlayLayout('Notes');
      const sourceTexts = { 'overlay:repo': '## Notes\n\nfirst\n\n## Notes\n\nsecond\n' };
      const rendered = renderAll(layout, sourceTexts, {});
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Notes'));
      expect(rendered.get('out.md')).toContain('first');
      expect(rendered.get('out.md')).toContain('second');
    } finally {
      warn.mockRestore();
    }
  });
});

describe('instructionRenderer — repo/template boundary', () => {
  it('Release Policy present in root outputs, absent from template outputs', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot, write: false });
    expect(rendered.get('CLAUDE.md')).toContain('## Release Policy');
    expect(rendered.get('AGENTS.md')).toContain('## Release Policy');
    expect(rendered.get('template_project/CLAUDE.md')).not.toContain('## Release Policy');
    expect(rendered.get('template_project/AGENTS.md')).not.toContain('## Release Policy');
    expect(rendered.get('template_project/.omp/RULES.md')).not.toContain('## Release Policy');
  });

  it('markers from TASK-003 survive rendering', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot, write: false });
    const claude = rendered.get('template_project/CLAUDE.md');
    const manifest = YAML.parse(read('manifests/instructionRules.yaml'));
    const byId = new Map(manifest.rules.map((r) => [r.id, r]));
    for (const id of ['EXEC-01', 'CTX-01', 'IDX-02']) {
      const rule = byId.get(id);
      expect(rule, `manifest must declare ${id}`).toBeTruthy();
      expect(rule.marker_in).toContain('template_project/CLAUDE.md');
      const markerRe = new RegExp(`<!--\\s*RULES?:[^>]*\\b${id}\\b[^>]*-->`);
      expect(markerRe.test(claude), `rendered template_project/CLAUDE.md lost marker ${id}`).toBe(true);
    }
  });
});

// FR-009 (SPEC §11): semantic checks must fail for the INTENDED reason on
// synthetic mutations — assert on report/error content, never just "throws".
describe('instructionRenderer — semantic-check mutations fail for the intended reason (FR-009)', () => {
  it('deleting a critical marker → coverage report names that ID missing for that target', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot, write: false });
    const rules = loadInstructionRules(repoRoot);

    const mutated = new Map(rendered);
    const agents = mutated.get('template_project/AGENTS.md');
    expect(agents).toContain('<!-- RULE: EXEC-01 -->');
    mutated.set('template_project/AGENTS.md', agents.replace('<!-- RULE: EXEC-01 -->\n', ''));

    const report = ruleCoverageReport(rules, mutated);
    expect(report.missing).toContainEqual({ target: 'template_project/AGENTS.md', id: 'EXEC-01' });
    // intended reason only — no collateral missing/duplicate elsewhere
    expect(report.missing).toHaveLength(1);
    expect(report.duplicate).toEqual([]);
  });

  it('duplicating a marker → coverage report names that ID duplicate with its count', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot, write: false });
    const rules = loadInstructionRules(repoRoot);

    const mutated = new Map(rendered);
    const agents = mutated.get('template_project/AGENTS.md');
    expect(agents).toContain('<!-- RULE: IDX-02 -->');
    mutated.set('template_project/AGENTS.md', `${agents}\n<!-- RULE: IDX-02 -->\n`);

    const report = ruleCoverageReport(rules, mutated);
    expect(report.duplicate).toContainEqual({
      target: 'template_project/AGENTS.md',
      id: 'IDX-02',
      count: 2,
    });
    expect(report.duplicate).toHaveLength(1);
    expect(report.missing).toEqual([]);
  });

  it('dropping a section reference from the layout → renderAll throws naming the dropped heading', () => {
    const layout = YAML.parse(read('template_project/instructions/layout.yaml'));
    const sourceTexts = {
      core: read('template_project/instructions/core.md'),
      'overlay:claude': read('template_project/instructions/overlays/claude.md'),
      'overlay:agents': read('template_project/instructions/overlays/agents.md'),
      'overlay:omp-rules': read('template_project/instructions/overlays/omp-rules.md'),
      'overlay:repo': read('template_project/instructions/overlays/repo.md'),
    };

    // mutation: remove the reference from EVERY output so the heading is truly
    // referenced by zero outputs (dropping it from one output only would leave
    // the other four referencing it).
    let removed = 0;
    for (const spec of layout.outputs) {
      const idx = spec.sections.findIndex((s) => s.heading === 'Compact Instructions');
      if (idx >= 0) {
        spec.sections.splice(idx, 1);
        removed += 1;
      }
    }
    expect(removed).toBeGreaterThan(0);

    expect(() => renderAll(layout, sourceTexts, {})).toThrow(
      /## section 'Compact Instructions' referenced by zero outputs/,
    );
  });

  it('Release Policy inserted into a template output → forbidden-content check fails on that target', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot, write: false });

    const mutated = new Map(
      [...rendered.entries()].filter(([target]) => target.startsWith('template_project/')),
    );
    mutated.set(
      'template_project/AGENTS.md',
      `${mutated.get('template_project/AGENTS.md')}\n## Release Policy (mandatory — never replace)\n`,
    );

    const violations = forbiddenContentViolations(mutated, ['Release Policy']);
    expect(violations).toEqual([
      { target: 'template_project/AGENTS.md', needle: 'Release Policy' },
    ]);
  });
});

// DOC-104 (SPEC §9.2, FR-010/011/012): post-shrink budgets + extraction
// guarantees. Critical rule fidelity is asserted against the RENDERED
// artifacts, not just committed bytes, so a future core edit that drops an
// anchor fails here even if --check is bypassed.
describe('DOC-104 shrink — budgets, anchors, extraction', () => {
  const markerFiles = [
    'template_project/CLAUDE.md',
    'template_project/AGENTS.md',
    'CLAUDE.md',
    'AGENTS.md',
  ];

  it('rendered contract line budgets met', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot, write: false });
    const lines = (t) => rendered.get(t).split('\n').length - 1; // trailing \n
    expect(lines('template_project/CLAUDE.md')).toBeLessThanOrEqual(216);
    expect(lines('template_project/AGENTS.md')).toBeLessThanOrEqual(229);
    const rules = rendered.get('template_project/.omp/RULES.md');
    expect(lines('template_project/.omp/RULES.md')).toBeLessThan(80);
    // marker-free by SPEC §7.1 policy
    expect(rules).not.toMatch(/<!--\s*RULES?:/);
  });

  it('every critical rule keeps marker AND anchor in rendered output', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot, write: false });
    const manifest = YAML.parse(read('manifests/instructionRules.yaml'));
    for (const rule of manifest.rules) {
      if (rule.kind !== 'critical') continue;
      for (const target of rule.marker_in) {
        expect(markerFiles, `marker_in target ${target} must be a marker file`).toContain(target);
        const text = rendered.get(target);
        expect(text, `${target} missing from rendered map`).toBeTruthy();
        const markerRe = new RegExp(`<!--\\s*RULES?:[^>]*\\b${rule.id}\\b[^>]*-->`, 'g');
        const hits = text.match(markerRe) || [];
        expect(hits, `${target} marker count for ${rule.id}`).toHaveLength(1);
        expect(text, `${target} lost anchor for ${rule.id}`).toContain(rule.anchor);
      }
    }
  });

  it('moved detail exists in shipped docs, not dropped', async () => {
    const internalsPath = 'template_project/docs/UKIT_INTERNALS.md';
    expect(fs.existsSync(abs(internalsPath)), 'UKIT_INTERNALS.md must ship').toBe(true);
    const internals = read(internalsPath);
    expect(internals).toContain('# UKIT Internal Orchestration');
    for (const needle of ['unic-lite', 'ukit-small-task-maintainer', '3-Tier']) {
      expect(internals, `UKIT_INTERNALS.md missing ${needle}`).toContain(needle);
    }
    expect(read('template_project/docs/AI_HANDOFF/RULES.md')).toContain('RUN.md');
    // PROMPT_CACHING.md unchanged-or-grew vs its tracked size floor. The floor is
    // derived from manifests/documentation.yaml when a per-file registry entry
    // (or the covering `tpl-docs-dir` entry) declares `budget.min_lines`;
    // otherwise fall back to the named constant below, which mirrors the
    // registry contract for `template_project/docs/` (entry `tpl-docs-dir`).
    const TPL_PROMPT_CACHING_PATH = 'template_project/docs/PROMPT_CACHING.md';
    const TPL_PROMPT_CACHING_MIN_LINES_FALLBACK = 120; // registry: tpl-docs-dir covers this path; no budget.min_lines declared yet
    const docRegistry = YAML.parse(read('manifests/documentation.yaml'));
    const tplEntry =
      docRegistry.entries.find((e) => e.path === TPL_PROMPT_CACHING_PATH) ||
      docRegistry.entries.find((e) => e.id === 'tpl-docs-dir');
    const minLinesFloor =
      tplEntry?.budget?.min_lines ?? TPL_PROMPT_CACHING_MIN_LINES_FALLBACK;
    expect(read(TPL_PROMPT_CACHING_PATH).split('\n').length).toBeGreaterThanOrEqual(minLinesFloor);
  });

  it('docs/PROMPT_CACHING.md split: canonical keeps ruleset, vendor evidence moved (DOC-206)', () => {
    const canonical = read('docs/PROMPT_CACHING.md');
    // Canonical file points at the extracted vendor-evidence research file.
    expect(canonical).toContain('docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md');
    // Canonical file retains the full CTX ruleset + once-per-epoch note.
    for (const id of ['CTX-01', 'CTX-02', 'CTX-03', 'CTX-04', 'CTX-05', 'CTX-06', 'CTX-07', 'CTX-08', 'CTX-09', 'CTX-10']) {
      expect(canonical, `canonical lost ${id}`).toContain(id);
    }
    expect(canonical).toMatch(/once per context epoch/i);
    // No orphan claims: vendor URLs/domains must not remain in canonical file.
    expect(canonical.match(/anthropic|openai|deepseek|z\.ai|minimax/i)).toBeNull();
    // Canonical file stays within its post-split budget.
    expect(canonical.split('\n').length).toBeLessThanOrEqual(230);
    // Vendor evidence lives verbatim under docs/research/ with provenance.
    const evidence = read('docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md');
    for (const heading of ['## Anthropic', '## OpenAI', '## DeepSeek', '## GLM', '## MiniMax', '## Non-items']) {
      expect(evidence, `evidence missing ${heading}`).toContain(heading);
    }
    expect(evidence.match(/checked 2026-09-13/g)?.length).toBeGreaterThanOrEqual(5);
    expect(evidence).toContain('docs/PROMPT_CACHING.md');
  });

  it('Release Policy still absent from templates, present in roots', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot, write: false });
    for (const t of markerFiles) {
      const has = rendered.get(t).includes('Release Policy');
      expect(has, `${t} Release Policy boundary flipped`).toBe(!t.startsWith('template_project/'));
    }
  });

  it('post-shrink render still byte-stable', async () => {
    const first = await renderInstructionsFromDisk({ repoRoot, write: false });
    const second = await renderInstructionsFromDisk({ repoRoot, write: false });
    for (const [target, content] of first) {
      expect(second.get(target)).toBe(content);
      expect(read(target), `${target} drifted`).toBe(content);
    }
  });

  it('docs-ukit-internals manifest item valid', () => {
    const platform = YAML.parse(read('manifests/platform.full.yaml'));
    const items = platform.items || platform.files || [];
    const item = items.find((i) => i.id === 'docs-ukit-internals');
    expect(item, 'platform.full.yaml missing docs-ukit-internals').toBeTruthy();
    expect(item.sourceTemplate).toBe('docs/UKIT_INTERNALS.md');
    expect(item.targetPath).toBe('docs/UKIT_INTERNALS.md');
    expect(item.enabledByDefault).toBe(true);
    expect(item.packs).toContain('core');
    const registry = YAML.parse(read('manifests/documentation.yaml'));
    const entry = registry.entries.find((e) => e.id === 'tpl-docs-ukit-internals');
    expect(entry, 'documentation.yaml missing tpl-docs-ukit-internals').toBeTruthy();
    expect(entry.path).toBe('template_project/docs/UKIT_INTERNALS.md');
  });
});

// FR-015/FR-016 (SPEC §5): renderInstructionsFromDisk must name the failing
// input in every read error and must create a target's parent directories
// before writing. Fixtures build a minimal partial checkout under os.tmpdir —
// the 5-source layout is what renderInstructionsFromDisk actually requires.
describe('instructionRenderer — typed read errors + mkdir before write (TASK-010)', () => {
  const tmpRoots = [];

  function makeFixture() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-render-io-'));
    tmpRoots.push(root);
    const instDir = path.join(root, 'template_project/instructions');
    fs.mkdirSync(path.join(instDir, 'overlays'), { recursive: true });
    fs.writeFileSync(
      path.join(instDir, 'layout.yaml'),
      [
        'version: 1',
        'outputs:',
        '  - target: docs/generated/OUT.md',
        "    h1: '# out'",
        "    banner: 'b'",
        '    resolve_vars: false',
        '    sections:',
        "      - { from: 'overlay:claude', heading: '*' }",
        '',
      ].join('\n'),
    );
    fs.writeFileSync(path.join(instDir, 'repo-vars.yaml'), 'version: 1\nproject:\n  name: t\n');
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"t","version":"0.0.1"}\n');
    for (const name of ['core', 'agents', 'omp-rules', 'repo']) {
      const target =
        name === 'core'
          ? path.join(instDir, 'core.md')
          : path.join(instDir, 'overlays', `${name}.md`);
      fs.writeFileSync(target, `${name} source\n`);
    }
    fs.writeFileSync(path.join(instDir, 'overlays/claude.md'), '## Only\n\nbody\n');
    return root;
  }

  function readText(root, rel) {
    return fs.readFileSync(path.join(root, rel), 'utf8');
  }

  async function readError(root) {
    try {
      await renderInstructionsFromDisk({ repoRoot: root, write: false });
    } catch (err) {
      return err;
    }
    throw new Error('renderInstructionsFromDisk unexpectedly succeeded');
  }

  it('renders all inputs present and writes targets (happy path)', async () => {
    const root = makeFixture();
    const rendered = await renderInstructionsFromDisk({ repoRoot: root, write: true });
    expect(rendered.has('docs/generated/OUT.md')).toBe(true);
    expect(readText(root, 'docs/generated/OUT.md')).toBe(rendered.get('docs/generated/OUT.md'));
  });

  it('creates missing parent directories for a target before writing', async () => {
    const root = makeFixture();
    expect(fs.existsSync(path.join(root, 'docs'))).toBe(false);
    await renderInstructionsFromDisk({ repoRoot: root, write: true });
    expect(fs.existsSync(path.join(root, 'docs/generated/OUT.md'))).toBe(true);
  });

  it('missing overlay throws a typed error naming the input rel path', async () => {
    const root = makeFixture();
    fs.rmSync(path.join(root, 'template_project/instructions/overlays/agents.md'));
    const err = await readError(root);
    expect(err.message).toMatch(
      /^Failed to read render input template_project\/instructions\/overlays\/agents\.md: ENOENT/,
    );
  });

  it('missing layout.yaml throws a typed error naming the input rel path', async () => {
    const root = makeFixture();
    fs.rmSync(path.join(root, 'template_project/instructions/layout.yaml'));
    const err = await readError(root);
    expect(err.message).toMatch(
      /^Failed to read render input template_project\/instructions\/layout\.yaml: ENOENT/,
    );
  });

  it('malformed package.json throws a typed error naming the input rel path', async () => {
    const root = makeFixture();
    fs.writeFileSync(path.join(root, 'package.json'), '{not json');
    const err = await readError(root);
    expect(err.message).toMatch(/^Failed to read render input package\.json: /);
  });

  it('partial checkout error is diagnosable — typed message, not a bare fs stack', async () => {
    const root = makeFixture();
    fs.rmSync(path.join(root, 'template_project/instructions/repo-vars.yaml'));
    const err = await readError(root);
    expect(err.message).toMatch(
      /^Failed to read render input template_project\/instructions\/repo-vars\.yaml: ENOENT/,
    );
    expect(err.message).not.toMatch(/^ENOENT:/);
  });

  it('cleans up tmp fixture roots', () => {
    for (const root of tmpRoots.splice(0)) {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
