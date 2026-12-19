import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

const pkg = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'));
const changelog = fs.readFileSync(path.join(PACKAGE_ROOT, 'CHANGELOG.md'), 'utf8');

// The release section runs from its heading to the next top-level release heading.
function extractReleaseSection(text, version) {
  const heading = new RegExp(`^## ${version.replace(/\./g, '\\.')} - \\d{4}-\\d{2}-\\d{2}\\s*$`, 'm');
  const start = heading.exec(text);
  if (!start || start.index === undefined) {
    return null;
  }
  const rest = text.slice(start.index + start[0].length);
  const next = /^## /m.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

let packMeta;

beforeAll(async () => {
  const cacheDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-release-cache-'));
  try {
    // Explicitly NON-publication: `npm pack --dry-run` yields the identical version/files
    // metadata without attempting a publish. `npm publish --dry-run` must NOT be used here —
    // it runs package.json#prepublishOnly, which is the 3.4.72 release publish gate and
    // refuses any publication attempt that lacks verification/review/authorization evidence
    // (gating behavior is covered by tests/release/publishGuard*.test.js).
    const { stdout } = await execFileAsync(
      'npm',
      ['pack', '--dry-run', '--json', '--cache', cacheDir],
      { cwd: PACKAGE_ROOT, env: { ...process.env, npm_config_cache: cacheDir } },
    );
    [packMeta] = JSON.parse(stdout);
  } finally {
    await fsp.rm(cacheDir, { recursive: true, force: true });
  }
}, 120_000);

// Truth chain enforced here (docs/PROJECT.md Release Policy): package.json version ==
// newest CHANGELOG section == version npm would actually publish. The former
// release241Truthfulness.test.js hardcoded "2.4.1" and went stale the moment the next
// release bumped the version; reading the version from package.json keeps the same
// invariants alive for every future release without per-release test edits.
describe('release truthfulness', () => {
  it('package.json version matches the newest CHANGELOG release section', () => {
    const section = extractReleaseSection(changelog, pkg.version);
    expect(section, `CHANGELOG must have a "## ${pkg.version} - <date>" section at the top`).not.toBeNull();
    expect(section.trim().length).toBeGreaterThan(0);

    // The package.json version must be the newest (first) release entry.
    const firstHeading = /^## \d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)? - /m.exec(changelog);
    expect(firstHeading && firstHeading[0]).toContain(pkg.version);
  });

  it('packs exactly the package.json version and none of the test/offline instruments (non-publication check)', () => {
    expect(packMeta.version).toBe(pkg.version);
    const paths = (packMeta.files || []).map((entry) => entry.path);

    expect(paths.filter((p) => p.startsWith('tests/'))).toEqual([]);
    expect(paths.filter((p) => p.startsWith('.ukit/'))).toEqual([]);
    expect(paths.filter((p) => p.startsWith('scripts/benchmarks/'))).toEqual([]);
    expect(
      paths.filter((p) => /(^|\/)(benchmarks?|run-artifacts|transcripts)\//i.test(p)),
    ).toEqual([]);

    expect(paths).toContain('template_project/.claude/hooks/skill-router.sh');
  });
});
