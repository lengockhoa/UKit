import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

import {
  parseSections,
  renderAll,
  renderInstructionsFromDisk,
  checkRenderedInstructions,
} from '../../src/render/instructionRenderer.js';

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
    const rules = rendered.get('templates/.omp/RULES.md');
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
  it('renderAll throws when a source ## section is referenced by zero outputs', () => {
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

  it('parseSections throws on duplicate ## heading', () => {
    const md = '## Skills\n\none\n\n## Skills\n\ntwo\n';
    expect(() => parseSections(md)).toThrow(/Skills/);
  });

  it('repo output with leftover {{ }} throws naming the var', () => {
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
    expect(() => renderAll(layout, sourceTexts, {})).toThrow(/project\.name/);
  });
});

describe('instructionRenderer — repo/template boundary', () => {
  it('Release Policy present in root outputs, absent from template outputs', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot, write: false });
    expect(rendered.get('CLAUDE.md')).toContain('## Release Policy');
    expect(rendered.get('AGENTS.md')).toContain('## Release Policy');
    expect(rendered.get('templates/CLAUDE.md')).not.toContain('## Release Policy');
    expect(rendered.get('templates/AGENTS.md')).not.toContain('## Release Policy');
    expect(rendered.get('templates/.omp/RULES.md')).not.toContain('## Release Policy');
  });

  it('markers from TASK-003 survive rendering', async () => {
    const rendered = await renderInstructionsFromDisk({ repoRoot, write: false });
    const claude = rendered.get('templates/CLAUDE.md');
    const manifest = YAML.parse(read('manifests/instructionRules.yaml'));
    const byId = new Map(manifest.rules.map((r) => [r.id, r]));
    for (const id of ['EXEC-01', 'CTX-01', 'IDX-02']) {
      const rule = byId.get(id);
      expect(rule, `manifest must declare ${id}`).toBeTruthy();
      expect(rule.marker_in).toContain('templates/CLAUDE.md');
      const markerRe = new RegExp(`<!--\\s*RULES?:[^>]*\\b${id}\\b[^>]*-->`);
      expect(markerRe.test(claude), `rendered templates/CLAUDE.md lost marker ${id}`).toBe(true);
    }
  });
});
