// project-intel plan-update after a snapshot of a dirty tree: files already uncommitted at snapshot time are not changes.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { collect, snapshot, planUpdate, parseDoc, SECTION_IDS } from '../../template_project/.claude/ukit/index/project-intel.mjs';

let root; let out;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pi-dirty-')); out = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pi-draft-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(out, { recursive: true, force: true }); });

const w = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const g = (...args) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });

function dirtyRepo() {
  w('pyproject.toml', '[project]\nname="pyapp"\nversion="0.1"\n');
  w('app/main.py', 'def r():\n    return 1\n');
  w('app/util.py', 'def u():\n    return 2\n');
  g('init', '-q'); g('config', 'user.email', 't@e.st'); g('config', 'user.name', 't'); g('add', '-A'); g('commit', '-qm', 'init');
  for (let i = 1; i <= 6; i++) w(`docs/notes/n${i}.md`, `# note ${i}\n`); // uncommitted, as after an install
  w('app/util.py', 'def u():\n    return 3\n'); // modified, not committed
  const fp = collect(root).sourceFingerprint;
  const sections = SECTION_IDS.map((id) => `## ${id} Title\n\nContent for this section with enough words to count, see \`app/main.py:1-2 — r\`.\n`).join('\n');
  const draft = path.join(out, 'draft.md');
  fs.writeFileSync(draft, `---\ndoc_type: project-intelligence\nschema_version: 1.0\nscope: ["."]\nsource_fingerprint: ${fp}\nstatus: complete\n---\n# Py\n\n${sections}`);
  const snap = snapshot(draft, { root });
  return path.join(root, snap.file);
}

describe('plan-update with a dirty baseline', () => {
  it('right after the snapshot nothing is changed and no full analysis is asked for', () => {
    const s = dirtyRepo();
    expect(parseDoc(fs.readFileSync(s, 'utf8')).meta.dirty_files).toHaveProperty(['docs/notes/n1.md']);
    const p = planUpdate(s, { root });
    expect(p.changedFiles).toBe(0);
    expect(p.fullAnalysisRequired).toBe(false);
  });

  it('counts only real edits: a new edit, a dirty file edited again, a dirty file reverted to the commit', () => {
    const s = dirtyRepo();
    w('app/main.py', 'def r():\n    return 9\n');
    expect(planUpdate(s, { root }).changedSample).toEqual(['app/main.py']);
    w('docs/notes/n1.md', '# note 1 edited\n');
    expect(planUpdate(s, { root }).changedSample.sort()).toEqual(['app/main.py', 'docs/notes/n1.md']);
    g('checkout', '--', 'app/util.py');
    const p = planUpdate(s, { root });
    expect(p.changedSample.sort()).toEqual(['app/main.py', 'app/util.py', 'docs/notes/n1.md']);
    expect(p.reasons.join(' ')).not.toMatch(/scope changed materially/);
  });
});
