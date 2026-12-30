// The security scan must not report UKit's own installed runtime (.claude/ukit, the omp bridge) as the project's code.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../../template_project/.claude/ukit/security/security.mjs';
import { discoverProject, isUkitRuntime } from '../../template_project/.claude/ukit/security/discover.mjs';

const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

// A line the builtin SAST flags (fs call with a request value), as UKit's own helpers contain.
const UKIT_LINE = 'export const read = (req) => fs.readFileSync(path.join(root, req.query.f));\n';

function project() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bh5320-sec-'));
  dirs.push(tmp);
  const root = path.join(tmp, 'proj');
  const home = path.join(tmp, 'home');
  const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  fs.mkdirSync(home, { recursive: true });
  put('package.json', '{"name":"c","version":"1.0.0"}\n');
  put('src/add.js', 'module.exports = (a, b) => a + b;\n');
  put('.claude/ukit/index/query-index.mjs', UKIT_LINE);
  put('.omp/hooks/pre/ukit-bridge.js', UKIT_LINE);
  return { root, home, put };
}
async function scan(root, home) {
  let out = '';
  await main(['scan', '--offline', '--json'], { cwd: root, env: { HOME: home, PATH: process.env.PATH }, homeDir: home, stdout: (s) => { out += s; } });
  return JSON.parse(out).findings;
}

describe('security scan skips the UKit runtime', () => {
  it('discovery lists the project files but not the installed UKit runtime', () => {
    const { root, put } = project();
    put('.claude/hooks/own-hook.js', 'module.exports = 1;\n');
    const files = discoverProject(root).files;
    expect(files).toContain('src/add.js');
    expect(files).toContain('.claude/hooks/own-hook.js');
    expect(files.some((f) => f.startsWith('.claude/ukit/') || f === '.omp/hooks/pre/ukit-bridge.js')).toBe(false);
    expect(isUkitRuntime('.claude/ukit/a.mjs')).toBe(true);
    expect(isUkitRuntime('.claude/ukitx/a.mjs')).toBe(false);
  });

  it('a clean project gets no findings from UKit files, and a stored older finding there is dropped', async () => {
    const { root, home, put } = project();
    const stored = { findings: [{ id: 'SEC-old', fingerprint: 'fp-old', status: 'suspected', origin: 'scanner', title: 'old', severity: 'high', location: { file: '.claude/ukit/index/query-index.mjs', line: 1 }, provenance: [{ providerId: 'builtin-sast' }], history: [], relatedFindings: [], refs: {} }], baseline: null };
    put('.ukit/storage/security/state.json', JSON.stringify(stored));
    const findings = await scan(root, home);
    expect(findings.filter((f) => isUkitRuntime(f.location?.file))).toEqual([]);
  });

  it('the project code is still scanned', async () => {
    const { root, home, put } = project();
    put('src/run.js', 'module.exports = (req) => eval(req.query.code);\n');
    const findings = await scan(root, home);
    expect(findings.some((f) => f.location?.file === 'src/run.js')).toBe(true);
  });
});
