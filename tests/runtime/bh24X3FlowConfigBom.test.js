import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readAdvisorConfig } from '../../template_project/.claude/ukit/runtime/sol-advisor.mjs';
import { readSolReviewConfig } from '../../template_project/.claude/ukit/runtime/sol-review.mjs';
import { defaultToolsDir } from '../../template_project/.claude/ukit/security/acquire.mjs';
import { loadUserTargets } from '../../template_project/.claude/ukit/security/scope.mjs';

const made = [];
afterEach(() => { for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

function expectHonoured(bom) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit bom-'));
  made.push(dir);
  const toolsDir = path.join(dir, 'my tools');
  fs.mkdirSync(path.join(dir, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'config.json'), `${bom}{"solReview":{"enabled":false}}`);
  fs.writeFileSync(path.join(dir, '.ukit', 'config.json'), bom + JSON.stringify({ security: { toolsDir, runtimeTargets: [{ origin: 'https://staging.example.com', active: true }] } }));
  expect(readAdvisorConfig(dir).enabled).toBe(false);
  expect(readSolReviewConfig(dir).enabled).toBe(false);
  expect(defaultToolsDir(dir)).toBe(toolsDir);
  expect(loadUserTargets(dir)).toEqual([{ origin: 'https://staging.example.com', active: true }]);
}

it('settings saved without a byte order mark are honoured', () => expectHonoured(''));
it('settings saved with a byte order mark are honoured', () => expectHonoured('\uFEFF'));
