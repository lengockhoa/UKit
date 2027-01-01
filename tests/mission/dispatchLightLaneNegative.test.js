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
  ["Fix failures", "Summarize the failures and fix them"],
  ["Cleanup", "List files and delete the unused ones"],
  ["Label", "Change the label text and its click handler"],
  ["Release", "Bump the version and publish"],
  ["Changelog", "Add a CHANGELOG entry and update the parser"],
  ["Port", "Read config.js and change the default port"],
  ["Migrate", "Run the migration and report"],
  ["Replace", "Search and replace foo with bar across the repo"],
  ["Copyright", "Update the copyright year in every file"],
  ["Two step", "List the failing tests\nThen implement the fixes in parser.js"],
  ["Two step", "Implement the parser fix in parser.js\nList the files you changed"],
  ["Implement parser refactor", "List the files"],
  ["x", "Change the label text so the button is disabled when the form is invalid"],
  ["x", "Update the text in Login.jsx to show an error when password is wrong"],
  ["x", "Change the label text in Button.tsx and also wire it to onSubmit"],
  ["x", "Bump the version to 5.3.4 and tag and npm publish"],
  ["x", "Set the version to 1.2.3 in package.json then run the release"],
  ["x", "Add a CHANGELOG entry then rewrite the parser to handle nulls"],
  ["x", "Run yarn build and report, then fix any errors"],
  ["x", "Run the db reset script and report"],
  ["x", "Run rm -rf dist and report"],
  ["x", "Find the bug in parser.js and correct it"],
  ["x", "Search for TODOs and resolve them"],
  ["x", "Read parser.js and tell me why null input crashes"],
  ["x", "Count the lines and set the limit accordingly in limits.js"],
  ["x", "Show the diff and then revert it"],
  ["x", "List unused exports and prune them"],
  ["x", "Find duplicated helpers and consolidate them into utils.js"],
  ["x", "Replace the text string in auth.js with a call to getToken()"],
  ["x", "Change the wording of the error so it throws instead of returning null"],
  ["x", "Update the docs note and the handler to return 404"],
  ["x", "Run the tests and report which fail and why, then correct the code"],
  ["x", "Fix the typos in README.md and the off-by-one in loop.js"],
  ["x", "Run git reset --hard origin/main and report"],
  ["x", "Run the seed script against production and report"],
  ["x", "Look up the API key in .env and put it in config.js"],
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
