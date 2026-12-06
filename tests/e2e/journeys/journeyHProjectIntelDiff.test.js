// Journey H (snapshot/update/diff): the INSTALLED project-intel helper drives
// collect -> snapshot -> change a file -> refresh (update) -> snapshot -> compare, in a temp project.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { makeSandbox, cleanupAll, install, runNode, TIMEOUT } from './_harness.js';

afterEach(cleanupAll);

const SECTION_IDS = ['PI-01', 'PI-02', 'PI-03', 'PI-04', 'PI-05', 'PI-06', 'PI-07', 'PI-08', 'PI-09', 'PI-10', 'PI-11', 'PI-12', 'PI-A1', 'PI-A2', 'PI-A3'];
const FILES = {
  'package.json': '{"name":"pi-diff-app","version":"1.0.0"}',
  'src/a.js': 'export const a = 1;\n',
  'src/b.js': 'export const b = 2;\n',
};

const pi = (s, ...args) => runNode(s, [path.join(s.project, '.claude/ukit/index/project-intel.mjs'), ...args]);
const json = (r) => { expect(r.status, r.stderr + r.stdout).toBe(0); return JSON.parse(r.stdout); };

// Draft = frontmatter + all sections + the pi-facts block from the CURRENT `collect` output.
function writeDraft(s, name) {
  const facts = json(pi(s, 'collect', '--root', '.'));
  const sections = SECTION_IDS.map((id) => `## ${id} Title\n\nContent for this section with enough words to count.\n`).join('\n');
  const text = `---\ndoc_type: project-intelligence\nschema_version: 1.0\nscope: ["."]\n---\n# Demo\n\n${sections}\n\`\`\`pi-facts\n${JSON.stringify(facts)}\n\`\`\`\n`;
  fs.writeFileSync(path.join(s.project, name), text);
}
const snap = (s, draft, ...extra) => json(pi(s, 'snapshot', draft, '--root', '.', ...extra)).file;

describe('Journey H: PI snapshot -> change -> update -> compare through the installed helper', () => {
  it('reports the changed component after an edit, and an empty diff on an unchanged rerun', () => {
    const s = makeSandbox({ files: FILES });
    install(s);

    writeDraft(s, 'draft1.md');
    const first = snap(s, 'draft1.md');

    // change a file, update (incremental refresh from the prior facts), snapshot again
    fs.writeFileSync(path.join(s.project, 'src/a.js'), 'export const a = 100;\nexport const extra = 3;\n');
    writeDraft(s, 'draft2.md');
    const second = snap(s, 'draft2.md', '--previous', first);

    // nothing changes: a third snapshot
    writeDraft(s, 'draft3.md');
    const third = snap(s, 'draft3.md', '--previous', second);
    expect(new Set([first, second, third]).size).toBe(3);

    const changed = json(pi(s, 'compare', first, second)).steps[0];
    expect(changed.linked).toBe(true);
    expect(changed.semantic.components.changed.map((c) => c.id)).toEqual(['src']);
    expect(changed.components.added).toEqual([]);
    expect(changed.components.removed).toEqual([]);

    const same = json(pi(s, 'compare', second, third)).steps[0];
    expect(same.semantic.components).toEqual({ added: [], removed: [], moved: [], changed: [] });
    expect(same.semantic.dependencies).toEqual({ added: [], removed: [], changed: [] });
    expect(same.semantic.publicSurface).toEqual({ added: [], removed: [] });
    expect(same.dependencies).toEqual({ added: [], removed: [], changed: [] });
  }, TIMEOUT * 3);

  it('refresh after an edit reports the changed component evidence and an added file; unchanged refresh is identical', () => {
    const s = makeSandbox({ files: FILES });
    install(s);
    const before = json(pi(s, 'collect', '--root', '.'));
    fs.writeFileSync(path.join(s.base, 'facts.json'), JSON.stringify(before));

    const unchanged = json(pi(s, 'refresh', path.join(s.base, 'facts.json'), '--root', '.'));
    const hash = (f) => f.components.map((c) => [c.id, c.evidenceHash]);
    expect(hash(unchanged)).toEqual(hash(before));
    expect(unchanged.sourceFingerprint).toBe(before.sourceFingerprint);

    fs.writeFileSync(path.join(s.project, 'src/c.js'), 'export const c = 3;\n');
    const updated = json(pi(s, 'refresh', path.join(s.base, 'facts.json'), '--root', '.'));
    expect(updated.inventory.files).toBe(before.inventory.files + 1);
    expect(updated.sourceFingerprint).not.toBe(before.sourceFingerprint);
    expect(hash(updated)).not.toEqual(hash(before));
  }, TIMEOUT * 2);
});
