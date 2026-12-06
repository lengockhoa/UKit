// project-intel.mjs: redacted export end to end; exports never ship in the npm package.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { collect, snapshot, validate, parseDoc, SECTION_IDS, DEFAULT_OUT_DIR } from '../../template_project/.claude/ukit/index/project-intel.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pi-ex-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const w = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const ENV_VAL = 'Zq9fakeEnvPasswordValue7731';
const TOKEN = ['sk', 'ant', 'abcdefghijklmnopqrstuvwxyz0123'].join('-');
const KEY_BODY = 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7FAKEFAKEFAKEFAKE';
const DASH = '-----';
const PEM = `${DASH}BEGIN ${'PRIVATE'} KEY${DASH}\n${KEY_BODY}\n${DASH}END ${'PRIVATE'} KEY${DASH}`;

function fixture() {
  w('package.json', JSON.stringify({ name: 'demo', version: '1.0.0' }));
  w('src/app/main.js', 'export const main = 1;\n');
  w('src/app/util.js', 'export const util = 1;\n');
  w('src/app/more.js', 'export const more = 1;\n');
  w('.env', `DB_PASSWORD=${ENV_VAL}\nAPI_TOKEN=${TOKEN}\n`);
  w('server.key', PEM);
  w('config.json', JSON.stringify({ token: TOKEN }));
  const sections = SECTION_IDS.map((id) => `## ${id} Title\n\n${id === 'PI-05' ? `Config uses \`src/app/main.js:1\` token ${TOKEN}\n${PEM}\nDB_PASSWORD=${ENV_VAL}` : 'Content for this section with enough words.'}\n`).join('\n');
  w('draft.md', `---\ndoc_type: project-intelligence\nschema_version: 1.0\nscope: ["."]\n---\n# Demo\n\n${sections}`);
}

describe('redacted export end to end', () => {
  it('export artifact and collected facts contain no secret values', () => {
    fixture();
    const facts = JSON.stringify(collect(root));
    for (const s of [ENV_VAL, TOKEN, KEY_BODY]) expect(facts).not.toContain(s);
    expect(snapshot(path.join(root, 'draft.md'), { root, mode: 'export' }).code).toBe(4);
    const r = snapshot(path.join(root, 'draft.md'), { root, mode: 'export', redact: true });
    expect(r.code).toBe(0);
    const text = fs.readFileSync(path.join(root, r.file), 'utf8');
    for (const s of [ENV_VAL, TOKEN, KEY_BODY]) expect(text).not.toContain(s);
    expect(JSON.stringify(r)).not.toContain(TOKEN);
    expect(text).toContain('[REDACTED:');
    expect(parseDoc(text).meta.mode).toBe('export');
    expect(path.relative(path.join(root, DEFAULT_OUT_DIR), path.join(root, r.file)).startsWith('..')).toBe(false);
    expect(validate(path.join(root, r.file), { root }).findings.some((f) => f.severity === 'error' && f.category === 'metadata')).toBe(false);
  });
});

describe('npm package exclusion', () => {
  it('export dir is not covered by package.json files and not in the npm pack listing', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
    const roots = pkg.files.filter((f) => !f.startsWith('!'));
    expect(roots.some((f) => `${DEFAULT_OUT_DIR}/`.startsWith(f.replace(/\/?$/, '/')))).toBe(false);
    const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
    const listed = JSON.parse(out)[0].files.map((f) => f.path);
    expect(listed.length).toBeGreaterThan(0);
    expect(listed.filter((p) => p.startsWith(DEFAULT_OUT_DIR) || /PROJECT_INTELLIGENCE_/.test(p))).toEqual([]);
  }, 120000);
});
