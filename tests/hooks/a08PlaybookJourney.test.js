// A08 journey: installed router hook injects a playbook, `ukit mission reply-check --playbook <id>` accepts a
// compliant reply and rejects one that misses steps. Codex path = no hook, CLI only.
import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest';
import { cloneSandbox, installGolden, disposeGolden, cleanupAll, ukit, runInstalledHook, TIMEOUT } from '../e2e/journeys/_harness.js';

let golden;
beforeAll(() => { golden = installGolden('claude'); }, TIMEOUT);
afterAll(() => disposeGolden(golden));
afterEach(cleanupAll);

const SID = 'a08-session';
const BUG = 'The export crashes with TypeError when the report is empty, please fix this bug';
const GOOD = 'Broken: crash. Root cause: cache. Fix: clear. Verified: the repro now passes.';

describe('A08 playbook journey', () => {
  it('Claude path: router injects bug-fix, compliant reply accepted, step-missing reply rejected', () => {
    const s = cloneSandbox(golden);
    const r = runInstalledHook(s, 'UserPromptSubmit', null, { session_id: SID, prompt: BUG });
    expect(r.json.hookSpecificOutput.additionalContext).toContain('<ukit-playbook id="bug-fix">');
    const bad = ukit(s, ['mission', 'reply-check', '--playbook', 'bug-fix', 'Done, all good.', '--session', SID]);
    expect(bad.status).toBe(1);
    expect(bad.out).toMatch(/reply lacks/);
    const good = ukit(s, ['mission', 'reply-check', '--playbook', 'bug-fix', GOOD, '--session', SID]);
    expect(good.status).toBe(0);
    expect(good.out).toMatch(/Reply contract covered/);
  }, TIMEOUT * 3);

  it('Codex CLI path: no hook ran, reply-check names the playbook directly; unknown id fails', () => {
    const s = cloneSandbox(golden);
    const bad = ukit(s, ['mission', 'reply-check', '--playbook', 'bug-fix', 'Done.', '--session', 'a08-codex']);
    expect(bad.status).toBe(1);
    expect(bad.out).toMatch(/reply lacks/);
    const good = ukit(s, ['mission', 'reply-check', '--playbook', 'bug-fix', GOOD, '--session', 'a08-codex']);
    expect(good.status).toBe(0);
    expect(good.out).toMatch(/Reply contract covered/);
    const unknown = ukit(s, ['mission', 'reply-check', '--playbook', 'no-such-playbook', GOOD, '--session', 'a08-codex']);
    expect(unknown.status).not.toBe(0);
    expect(unknown.out).toMatch(/unknown playbook/);
  }, TIMEOUT * 3);
});
