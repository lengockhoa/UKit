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
// that invariant is what keeps `.claude/` and `templates/.claude/` from drifting.
describe('templates/.claude stays in sync with .claude', () => {
  const templateDocs = walkFiles(abs('templates/.claude'), '.md');

  it('finds template docs to check', () => {
    expect(templateDocs.length).toBeGreaterThan(0);
  });

  for (const templatePath of templateDocs) {
    const rel = path.relative(abs('templates'), templatePath);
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
  const template = JSON.parse(fs.readFileSync(abs('templates/ukit/storage/config.json'), 'utf8'));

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
    ...walkFiles(abs('templates/.claude/commands/ukit'), '.md'),
    ...walkFiles(abs('templates/.claude/agents'), '.md'),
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
