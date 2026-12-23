// V5-07:247: which host, reviewer configuration and call path the recorded live review really used.
import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const rec = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l7-review-live.json'), 'utf8'));
const { live } = rec;

it('V5-07:247 the live record names the host, the reviewer configuration class and the call path from the owner command to the reviewer', () => {
  expect(rec).toMatchObject({ origin: 'live', platform: expect.stringMatching(/^\w+-\w+$/), version: expect.stringMatching(/^\d+\.\d+\.\d+$/) });
  expect(live.host).toMatch(/^claude-code \d/);
  // configuration class: the owner's Codex CLI login with a gateway alias; the separate /codex plugin commands are not on this path
  expect(live.reviewer).toMatchObject({ cli: expect.stringMatching(/^codex-cli \d/), alias: 'unic-sol', details: { reviewerModel: 'unic-sol', effort: 'high' } });
  const template = (f) => fs.readFileSync(path.join(ROOT, 'template_project/.claude', f), 'utf8');
  expect(template('ukit/runtime/sol-review.mjs')).toMatch(/'exec'[\s\S]{0,400}'read-only'/);
  expect(template('commands/ukit/sol-review.md')).toContain('Native `/codex:*` commands are separate');
  // call path: owner command, review entry of the installed copy for plan and result, one reviewer job for each
  expect(live.task.requirements[0].text).toMatch(/^\/ukit:sol-review /);
  const calls = live.steps.filter((s) => s.tool === 'Bash').flatMap((s) => [...s.what.matchAll(/\.claude\/ukit\/runtime\/sol-review\.mjs (\w+)/g)].map((m) => m[1]));
  expect(calls).toContain('final');
  expect(live.jobs.map((j) => [j.phase, j.status])).toEqual([['plan', 'done'], ['final', 'done']]);
  for (const j of live.jobs) expect(Date.parse(j.endedAt)).toBeGreaterThan(Date.parse(j.startedAt));
});
