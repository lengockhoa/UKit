import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { cachedTestPythonSite } from '../helpers/testPythonSite.mjs';
import { fileURLToPath } from 'node:url';

const REPO_ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// TASK-C91-026 — C90-13: `thumbnail.py --cols 0` (or negative) crashed through
// range(…, 0) ValueError inside create_grids once a real deck made it past the
// input check. cols is documented as the 3–6 range, so values below 3 must be
// rejected as a clean option error at argv time — argparse `error:` on stderr,
// exit 2 — which preempts the input check and makes the crash unreachable.
// 3/6 stay accepted (the run then stops at the missing-input exit 1), and >6
// keeps the existing clamp warning.
//
// Behavior is asserted on the tracked twin; the generated .claude/ copy is
// checked for byte-identity when present in this checkout.

const TRACKED_SCRIPT = path.join(REPO_ROOT_DIR, 'template_project/.claude/skills/pptx/scripts/thumbnail.py');
const GENERATED_SCRIPT = path.join(REPO_ROOT_DIR, '.claude/skills/pptx/scripts/thumbnail.py');

// deck.pptx intentionally does not exist — cols validation must fire before
// the input check, and accepted values fall through to that exit-1 path.
// thumbnail.py imports Pillow/python-pptx at module top level, so every spawn
// runs under the provisioned test venv interpreter (tests/helpers/testPythonSite.mjs,
// `yarn test:python:setup`) — under P0 HOME isolation the developer's user
// site-packages is neither visible nor a legitimate dependency source.
const pySite = cachedTestPythonSite();

function runThumbnail(args) {
  return spawnSync(pySite.python, [TRACKED_SCRIPT, 'deck.pptx', ...args], {
    encoding: 'utf8',
    timeout: 30_000,
    // No bytecode: the script lives in the tracked template tree, and a __pycache__ written there
    // mutates the release candidate fingerprint mid-verify.
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
}

describe('C91-026 thumbnail.py --cols validation', () => {
  it('rejects --cols 0 with a clean option error, not the ValueError crash', () => {
    const res = runThumbnail(['--cols', '0']);
    const out = `${res.stdout}${res.stderr}`;
    expect(res.error).toBeUndefined();
    expect(res.status).toBe(2);
    expect(out).toMatch(/error:.*(col|--cols)/i);
    expect(out).not.toContain('Traceback');
    expect(out).not.toContain('ValueError');
  });

  it('rejects --cols -3 below the documented 3-6 range', () => {
    const res = runThumbnail(['--cols', '-3']);
    const out = `${res.stdout}${res.stderr}`;
    expect(res.status).toBe(2);
    expect(out).toMatch(/error:.*(col|--cols)/i);
    expect(out).not.toContain('Traceback');
  });

  it.each([3, 6])('accepts --cols %i at the range bounds', (cols) => {
    const res = runThumbnail(['--cols', String(cols)]);
    const out = `${res.stdout}${res.stderr}`;
    // argv accepted — falls through to the missing-input error (exit 1).
    expect(res.status).toBe(1);
    expect(out).toContain('Invalid PowerPoint file');
    expect(out).not.toContain('Traceback');
  });

  it('keeps the clamp warning for --cols above 6', () => {
    const res = runThumbnail(['--cols', '9']);
    expect(`${res.stdout}${res.stderr}`).toContain('Columns limited to 6');
  });

  it('keeps the generated .claude twin byte-identical when installed', () => {
    if (!fs.existsSync(GENERATED_SCRIPT)) return;
    expect(fs.readFileSync(GENERATED_SCRIPT)).toEqual(
      fs.readFileSync(TRACKED_SCRIPT)
    );
  });
});
