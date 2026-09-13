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

// The 2.4.0 section runs from its heading to the next top-level release heading.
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

let publishMeta;

beforeAll(async () => {
  const cacheDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-release240-cache-'));
  try {
    const { stdout } = await execFileAsync(
      'npm',
      ['publish', '--dry-run', '--json', '--cache', cacheDir],
      { cwd: PACKAGE_ROOT, env: { ...process.env, npm_config_cache: cacheDir } },
    );
    publishMeta = JSON.parse(stdout);
  } finally {
    await fsp.rm(cacheDir, { recursive: true, force: true });
  }
}, 120_000);

describe('release 2.4.0 truthfulness', () => {
  it('pins package.json to 2.4.0 and carries a matching CHANGELOG entry', () => {
    expect(pkg.version).toBe('2.4.0');

    const section = extractReleaseSection(changelog, '2.4.0');
    expect(section, 'CHANGELOG must have a "## 2.4.0 - <date>" section at the top').not.toBeNull();

    const lower = section.toLowerCase();
    expect(lower).toContain('delivery');
    expect(lower).toContain('feature-implementer');
    expect(lower).toContain('reviewer');
    expect(lower).toContain('offline');

    // The 2.4.0 heading must be the newest (first) release entry.
    const firstHeading = /^## \d+\.\d+\.\d+ - /m.exec(changelog);
    expect(firstHeading && firstHeading[0]).toContain('2.4.0');
  });

  it('ships the new wording and none of the offline instruments', () => {
    expect(publishMeta.version).toBe('2.4.0');
    const paths = (publishMeta.files || []).map((entry) => entry.path);

    expect(paths.filter((p) => p.startsWith('tests/'))).toEqual([]);
    expect(paths.filter((p) => p.startsWith('.ukit/'))).toEqual([]);
    expect(paths.filter((p) => p.startsWith('scripts/benchmarks/'))).toEqual([]);
    expect(
      paths.filter((p) => /(^|\/)(benchmarks?|run-artifacts|transcripts)\//i.test(p)),
    ).toEqual([]);

    expect(paths).toContain('templates/.claude/skills/delivery/SKILL.md');
    expect(paths).toContain('templates/.claude/agents/feature-implementer.md');
  });

  it('claims no measured token/LOC/cost saving for this change set', () => {
    const section = extractReleaseSection(changelog, '2.4.0');
    expect(section, 'CHANGELOG must have a "## 2.4.0" section').not.toBeNull();

    expect(section).toContain('Savings are unverified');

    const measuredClaim = /-?\d+(\.\d+)?%\s*(token|LOC|cost)/i;
    const match = measuredClaim.exec(section);
    expect(match && match[0], 'no measured %-saving claim may appear in the 2.4.0 entry').toBeFalsy();
  });
});
