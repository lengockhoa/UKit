import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);

function walkFiles(dir, ext, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, ext, out);
    else if (entry.name.endsWith(ext)) out.push(full);
  }
  return out;
}

// A template that carries {{ variables }} is rendered on install, so it is expected
// to differ from the active copy. Every other template must stay byte-identical —
// that invariant is what keeps `.claude/` and `template_project/.claude/` from drifting.
describe('template_project/.claude stays in sync with .claude', () => {
  const templateDocs = walkFiles(abs('template_project/.claude'), '.md');

  it('finds template docs to check', () => {
    expect(templateDocs.length).toBeGreaterThan(0);
  });

  for (const templatePath of templateDocs) {
    const rel = path.relative(abs('template_project'), templatePath);
    const activePath = abs(rel);
    if (!fs.existsSync(activePath)) continue;

    const templateBuf = fs.readFileSync(templatePath);
    if (templateBuf.includes('{{')) continue;

    it(`${rel} is byte-identical to its active copy`, () => {
      expect(fs.readFileSync(activePath).equals(templateBuf)).toBe(true);
    });
  }
});

describe('handoff config stays in sync between active and template', () => {
  const active = JSON.parse(fs.readFileSync(abs('.ukit/storage/config.json'), 'utf8'));
  const template = JSON.parse(fs.readFileSync(abs('template_project/ukit/storage/config.json'), 'utf8'));

  it('has the same handoff settings in both copies', () => {
    // Compared value-by-value: key order between the two files is not meaningful.
    expect(active.handoff).toEqual(template.handoff);
  });
});

// The bug this guards: `maxParallelAgents` was raised to 12 in config.json while eight
// doc lines still said "default 10". Docs may point at a config key, but must never
// restate its value — a restated number goes stale silently.
describe('docs never hardcode a handoff config value', () => {
  const { handoff } = JSON.parse(fs.readFileSync(abs('.ukit/storage/config.json'), 'utf8'));

  const numericSettings = [];
  (function collect(node) {
    for (const [key, value] of Object.entries(node ?? {})) {
      if (key === '_help') continue;
      if (typeof value === 'number') numericSettings.push([key, value]);
      else if (value && typeof value === 'object' && !Array.isArray(value)) collect(value);
    }
  })(handoff);

  const docs = [
    ...walkFiles(abs('.claude/commands/ukit'), '.md'),
    ...walkFiles(abs('.claude/agents'), '.md'),
    ...walkFiles(abs('template_project/.claude/commands/ukit'), '.md'),
    ...walkFiles(abs('template_project/.claude/agents'), '.md'),
    // docs/AI_HANDOFF/archive/ is a historical record and is deliberately not scanned.
    abs('docs/AI_HANDOFF/RULES.md'),
  ].filter((p) => fs.existsSync(p));

  it('collects the numeric settings and docs to scan', () => {
    expect(numericSettings.length).toBeGreaterThan(0);
    expect(docs.length).toBeGreaterThan(0);
  });

  for (const [key, value] of numericSettings) {
    it(`no doc states a stale default for ${key}`, () => {
      const stale = [];
      for (const doc of docs) {
        const text = fs.readFileSync(doc, 'utf8');
        const pattern = new RegExp(`${key}[^\\n]{0,160}?(?:default|mặc định)\\D{0,12}(\\d+)`, 'gi');
        for (const match of text.matchAll(pattern)) {
          if (Number(match[1]) !== value) {
            stale.push(`${path.relative(root, doc)}: says ${match[1]}, config says ${value}`);
          }
        }
      }
      expect(stale).toEqual([]);
    });
  }
});

// The bug this guards: a `ukit install` run inside this repo (self-install) overwrites root
// CLAUDE.md/AGENTS.md from template_project/, silently wiping the repo-local Release Policy mirror
// that docs/PROJECT.md mandates at the top of both files. PROJECT.md says the copies "can be
// wiped … if missing, restore them"; this test fails loudly the moment that happens instead of
// leaving it to be noticed by hand. Root CLAUDE.md/AGENTS.md are gitignored dev mirrors, so the
// check skips on a fresh clone (no rendered copy) exactly like the byte-parity check above.
describe('root CLAUDE.md/AGENTS.md keep the Release Policy mirror', () => {
  const RELEASE_POLICY = '## Release Policy';

  for (const rel of ['CLAUDE.md', 'AGENTS.md']) {
    const file = abs(rel);
    if (!fs.existsSync(file)) continue;

    it(`${rel} carries the repo-local Release Policy section`, () => {
      expect(fs.readFileSync(file, 'utf8')).toContain(RELEASE_POLICY);
    });
  }

  const claude = abs('CLAUDE.md');
  const agents = abs('AGENTS.md');
  // Fresh clone / worktree: the gitignored mirrors are absent.
  if (!fs.existsSync(claude) && !fs.existsSync(agents)) it('mirrors absent (fresh clone): git ignores both, so their absence is no loss', () => {
    for (const f of ['CLAUDE.md', 'AGENTS.md']) expect(fs.readFileSync(abs('.gitignore'), 'utf8').split('\n')).toContain(`/${f}`);
  });
  if (fs.existsSync(claude) && fs.existsSync(agents)) {
    it('both copies carry the same Release Policy section', () => {
      const block = (file) =>
        fs
          .readFileSync(file, 'utf8')
          .split('\n')
          .reduce((acc, line) => {
            if (line.startsWith('## ')) acc.capture = line.startsWith(RELEASE_POLICY);
            if (acc.capture) acc.lines.push(line);
            return acc;
          }, { capture: false, lines: [] }).lines.join('\n');
      expect(block(claude)).toBe(block(agents));
    });
  }
});
