// Fail-closed light classifier: a code-tier brief must never be classified light (lite/Haiku). Every row was once
// (or could be) mis-sent to lite by a blacklist; the whitelist must return '' (= the normal router lane) for all of them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setup, cleanRoots } from './_wp3-helpers.js';
import { dispatchStep, lightTaskLane } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

let home; let oldHome;
beforeEach(() => { oldHome = process.env.HOME; home = fs.mkdtempSync(path.join(os.tmpdir(), 'lgn-home-')); process.env.HOME = home; });
afterEach(() => {
  if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
  fs.rmSync(home, { recursive: true, force: true }); cleanRoots();
});

// [description, prompt]
const NOT_LITE = [
  ["", "Rewrite the auth-free parser in parser.js to stream input\nList the files you changed"],
  ["", "Implement streaming in parser.js\nReport back"],
  ["x", "Check the status of CI and merge the PR if green"],
  ["x", "Grep for console.log and strip them out"],
  ["x", "Collect the failing test names and skip them"],
  ["x", "Rename the label text variable across modules and update imports"],
  ["x", "Search the repo for TODO comments and remove them"],
  ["x", "List the files in src/ and move them to lib/"],
  ["x", "Summarize the README.md and commit the result"],
  ["x", "Run yarn test and report, and skip the failures"],
  ["x", "Run yarn lint --fix and report the output"],
  ["x", "Run npm install and report"],
  ["x", "Run yarn build and deploy the output"],
  ["x", "Read the logs and restart the worker"],
  ["x", "Find where parseConfig is defined and inline it"],
  ["x", "Change the label text to 'Save' and regenerate the snapshots"],
  ["x", "Bump the version to 6.0.0 in package.json and update package-lock.json"],
  ["x", "Add a CHANGELOG entry for the new flag; also enable the flag by default"],
  ["x", "Count the errors in the log, then fix the top one"],
  ["x", "Run prettier on src/a.js src/b.js src/c.js"],
  ["", "Collect the results of yarn lint\nApply the suggested changes"],
  ["x", "Update docs/STATUS.md with a summary of today's changes and bump the schema"],
  ["x", "List the files in /etc and show me the contents of /etc/passwd"],
  ["x", "Fix the typos in README.md and docs/guide.md"],
  ["Read-only look", "Read parser.js, then optimize the hot loop"],
  ["x", "Show the output of yarn test and wipe the cache"],
];

describe('light lane is a strict whitelist (never routes code work to lite)', () => {
  it.each(NOT_LITE)('not light: %s | %s', (description, prompt) => {
    expect(lightTaskLane(`${description}\n${prompt}`)).toBe('');
  });

  it.each([
    'Bump the version to 5.3.4 and tag and npm publish',
    'Run git reset --hard origin/main and report',
    'Change the label text so the button is disabled when the form is invalid',
  ])('a real dispatch of "%s" does not bind haiku', async (prompt) => {
    const c = await setup();
    const payload = { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'n1', session_id: c.sessionKey, permission_mode: 'default', tool_input: { description: 'x', prompt, subagent_type: 'general-purpose' } };
    const r = await dispatchStep({ projectRoot: c.projectRoot, config: {}, payload });
    const d = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'n1').data;
    expect(d.tier).not.toBe('lite');
    expect(r.verdict?.updatedInput?.model).not.toBe('haiku');
  });
});
