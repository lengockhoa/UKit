// @test-size medium
// V5-13 wave 9: one suspected duplicate consolidated with its callers traced first. sol-review.mjs carried its own copy of
// the secret-path filter (sensitivePath) next to the canonical one in sol-advisor.mjs; the review bundle now imports the
// advisor filter. These cases characterize the shared contract through both real callers (advisor file context and
// review bundle) so a divergence or a removed filter fails. Temp git repos only, no network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);
const rev = await import(pathToFileURL(path.join(RT, 'sol-review.mjs')).href);

const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const g = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: ['ignore', 'pipe', 'ignore'] });
function repo(files) {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w93lean-'))); dirs.push(d);
  g(d, 'init', '-q');
  fs.writeFileSync(path.join(d, 'README.md'), 'x\n');
  g(d, 'add', '.'); g(d, '-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'i');
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); }
  return d;
}
const bundle = (root) => {
  const dir = rev._buildBundleForTest({ projectRoot: root, phase: 'final', planText: 'P', approvedPlan: 'P' });
  const t = fs.readFileSync(path.join(dir, 'bundle.md'), 'utf8'); fs.rmSync(dir, { recursive: true, force: true }); return t;
};
const SENSITIVE = ['.env', 'pkg/.env.local', 'keys/tls.pem', 'certs/a.key', 'store.p12', 'id_ed25519', 'credentials.json', 'src/credentials-form.vue', '.npmrc', 'ci/build.npmrc', '.netrc', '.pgpass', '.git-credentials', 'bundle.pfx', '.ukit/storage/config.json', '.claude/ukit/runtime/x.mjs', '.env.example', 'id_ed25519.pub'];
// S36 audit (030c9e3d): any .env* (including .env.example) and any id_* SSH key file (including .pub) is withheld from Sol packets.
const SAFE = ['src/env.js', 'docs/keys.md'];

describe('V5-13 canonical secret path filter shared by the Sol advisor and the Sol review bundle', () => {
  // V5-13 #81
  // V5-13 #105
  it('sol-review has no private copy and resolves the filter exported by sol-advisor', () => {
    const src = fs.readFileSync(path.join(RT, 'sol-review.mjs'), 'utf8');
    expect(src).not.toMatch(/function sensitivePath\(/);
    expect(src).toMatch(/import \{[^}]*\bsensitivePath\b[^}]*\} from '\.\/sol-advisor\.mjs'/);
    expect(typeof adv.sensitivePath).toBe('function');
  });

  // V5-13 #61
  // V5-13 #64
  it('the shared filter withholds every secret and runtime path both former copies withheld and keeps ordinary names', () => {
    for (const p of SENSITIVE) expect([p, adv.sensitivePath(p)]).toEqual([p, true]);
    for (const p of SAFE) expect([p, adv.sensitivePath(p)]).toEqual([p, false]);
  });

  // V5-13 #63
  it('windows separators and non string input keep the same verdict on every platform', () => {
    expect(adv.sensitivePath(['pkg', '.env'].join(path.sep))).toBe(true);
    expect(adv.sensitivePath(['.ukit', 'storage', 'a.json'].join(path.sep))).toBe(true);
    expect(adv.sensitivePath(42)).toBe(false);
  });

  // V5-13 #92
  // V5-13 #163
  it('the review bundle withholds untracked secret files by name through the shared filter and includes ordinary files', () => {
    const root = repo({ '.env': 'TOKEN=abc\n', 'ci/build.npmrc': 'registry=x\n', 'src/new.js': 'export const ok = 1;\n' });
    const t = bundle(root);
    expect(t).toContain('# NEW FILE src/new.js\nexport const ok = 1;');
    expect(t).not.toContain('TOKEN=abc');
    expect(t).not.toContain('registry=x');
    const skipped = t.split('# SKIPPED (sensitive policy)\n')[1] || '';
    expect(skipped.split('\n')).toEqual(expect.arrayContaining(['.env', 'ci/build.npmrc']));
  });

  // V5-13 #86
  // V5-13 #489
  it('the advisor file context uses the same filter so both callers skip the same secret path', async () => {
    const root = repo({ 'ci/build.npmrc': 'registry=x\n', 'src/a.js': 'export const a = 1;\n' });
    const { text } = await adv.buildAdvisorContext({ projectRoot: root, sessionId: 's1', stage: 'review', question: 'q', engine: 'codex', files: ['ci/build.npmrc', 'src/a.js'] });
    expect(text).toContain('export const a = 1;');
    expect(text).not.toContain('registry=x');
    expect(bundle(root)).not.toContain('registry=x');
  });

  // V5-13 #122
  // V5-13 #123
  it('a tracked secret change is withheld from the review diff while an ordinary tracked change is kept', () => {
    const root = repo({});
    fs.writeFileSync(path.join(root, '.env'), 'A=1\n'); fs.writeFileSync(path.join(root, 'app.js'), 'let v = 1;\n');
    g(root, 'add', '.'); g(root, '-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'two');
    fs.writeFileSync(path.join(root, '.env'), 'A=SECRETVALUE2\n'); fs.writeFileSync(path.join(root, 'app.js'), 'let v = 2;\n');
    const t = bundle(root);
    expect(t).toContain('+let v = 2;');
    expect(t).not.toContain('SECRETVALUE2');
    expect((t.split('# SKIPPED (sensitive policy)\n')[1] || '').split('\n')).toContain('.env');
  });
});
