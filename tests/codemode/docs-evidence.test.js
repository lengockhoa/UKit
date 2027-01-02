// Cap23 Package 1: the inventory / compatibility / gateway / baseline docs exist, cover their requirement IDs,
// cite files that exist (line numbers inside the file) and tag every compatibility claim. Read-only, no runtime.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIR = 'docs/design/code-mode';
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const NEW_DOCS = ['ARCHITECTURE-INVENTORY.md', 'COMPATIBILITY.md', 'GATEWAY.md', 'BASELINE.md'];
const ALL_DOCS = [...NEW_DOCS, 'README.md', 'RESEARCH.md'];
const pad = (n) => String(n).padStart(3, '0');
const ROOTS = /^(src|template_project|native|docs|tests|scripts|manifests|\.github)\//;
const TAGS = ['verified', 'simulated', 'upstream', 'unverified'];

/** Backticked repo paths with an optional :line or :a-b suffix. */
function citations(text) {
  const out = [];
  for (const m of text.matchAll(/`([A-Za-z0-9_.\-/]+)(?::(\d+)(?:-(\d+))?)?`/g)) {
    if (ROOTS.test(m[1]) && !m[1].includes('*')) out.push({ file: m[1], from: m[2] ? Number(m[2]) : null, to: m[3] ? Number(m[3]) : null, raw: m[0] });
  }
  return out;
}

describe('Cap23 P1 docs evidence', () => {
  it('the four new docs exist and are non-trivial', () => {
    for (const f of NEW_DOCS) {
      expect(fs.existsSync(path.join(root, DIR, f)), f).toBe(true);
      expect(read(`${DIR}/${f}`).length, f).toBeGreaterThan(1500);
    }
  });

  it('the inventory has one section per requirement 001-020, each with a path:line citation', () => {
    const text = read(`${DIR}/ARCHITECTURE-INVENTORY.md`);
    for (let n = 1; n <= 20; n++) {
      const id = pad(n);
      const m = new RegExp(`^## ${id} [^\\n]*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm').exec(text);
      expect(m, `section ${id}`).not.toBeNull();
      expect(citations(m[1]).length, `citations in ${id}`).toBeGreaterThan(0);
    }
  });

  it('gateway, baseline, research, compatibility and README cover their other requirement IDs', () => {
    const need = {
      'GATEWAY.md': ['101', '120', '121', '122'],
      'BASELINE.md': ['037', '038', '039'],
      'RESEARCH.md': ['244', '253', '256', '258'],
      'COMPATIBILITY.md': ['540', '560', '796'],
      'README.md': ['602'],
      'ARCHITECTURE-INVENTORY.md': ['621', '629', '630', '641', '642'],
    };
    for (const [file, ids] of Object.entries(need)) {
      const text = read(`${DIR}/${file}`);
      for (const id of ids) expect(text, `${file} ${id}`).toMatch(new RegExp(`\\b${id}\\b`));
    }
  });

  it('every cited repo path exists and every cited line is inside the file', () => {
    const bad = [];
    for (const f of ALL_DOCS) {
      for (const c of citations(read(`${DIR}/${f}`))) {
        const abs = path.join(root, c.file);
        if (!fs.existsSync(abs)) { bad.push(`${f}: ${c.raw} missing`); continue; }
        if (c.from !== null && fs.statSync(abs).isFile()) {
          const lines = fs.readFileSync(abs, 'utf8').split('\n').length;
          if (c.from < 1 || c.from > lines || (c.to !== null && (c.to < c.from || c.to > lines))) bad.push(`${f}: ${c.raw} outside 1..${lines}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('every compatibility and gateway claim row carries a status tag', () => {
    const rows = [];
    for (const f of ['COMPATIBILITY.md', 'GATEWAY.md']) {
      for (const line of read(`${DIR}/${f}`).split('\n')) {
        if (/^\| (H\d+|D\d+) /.test(line) || /\| (verified|simulated|upstream|unverified)/.test(line)) rows.push(line);
      }
    }
    expect(rows.length).toBeGreaterThan(10);
    const untagged = rows.filter((r) => !TAGS.some((t) => r.includes(t)));
    expect(untagged).toEqual([]);
    const host = read(`${DIR}/COMPATIBILITY.md`).split('\n').filter((l) => /^\| H\d+ /.test(l));
    expect(host.length).toBeGreaterThanOrEqual(10);
    expect(host.filter((l) => !TAGS.some((t) => l.includes(t)))).toEqual([]);
  });

  it('no claim is marked verified live (no live host or billable run was authorized)', () => {
    const text = NEW_DOCS.map((f) => read(`${DIR}/${f}`)).join('\n');
    expect(text).not.toMatch(/verified live\s*\|/i);
    expect(text).not.toMatch(/\|\s*verified live\b/i);
    expect(read(`${DIR}/COMPATIBILITY.md`)).toMatch(/live .*unverified/is);
  });

  it('the OS matrix lists every prebuild platform key', () => {
    const text = read(`${DIR}/COMPATIBILITY.md`);
    for (const key of ['darwin-arm64', 'darwin-x64', 'linux-x64-gnu', 'linux-arm64-gnu', 'linux-x64-musl', 'linux-arm64-musl', 'win32-x64', 'win32-arm64']) {
      expect(text, key).toContain(key);
    }
  });

  it('each new doc is registered in manifests/documentation.yaml', () => {
    const reg = yaml.parse(read('manifests/documentation.yaml'));
    const paths = new Set(reg.entries.map((e) => e.path));
    for (const f of NEW_DOCS) expect(paths.has(`${DIR}/${f}`), f).toBe(true);
  });
});
