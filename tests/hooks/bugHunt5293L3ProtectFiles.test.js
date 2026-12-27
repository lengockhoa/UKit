import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evaluateFileGuard } from '../../template_project/.claude/hooks/protect-files.mjs';

describe('protect-files: folder destinations, sed --expression, env templates (5.2.93)', () => {
  let project;
  beforeAll(() => {
    project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l3-pf-')));
    fs.mkdirSync(path.join(project, 'conf'));
  });
  afterAll(() => fs.rmSync(project, { recursive: true, force: true }));
  const rule = (command) => evaluateFileGuard(
    { tool_name: 'Bash', tool_input: { command }, cwd: project }, { projectRoot: project },
  )?.ruleId ?? 'allowed';

  it.each([
    'sed --expression=s/a/b/ -i .env',
    'cp secrets/.env .',
    'cp ../other/id_rsa conf',
    'rsync backup/.env ./',
    'rsync -a hooks .git/ --exclude x',
  ])('refuses %s', (command) => {
    expect(rule(command)).not.toBe('allowed');
  });

  it.each([
    'sed --expression=s/a/b/ -i src/a.js',
    'cp .env backup',
    'rsync -a --exclude .env src/ out/',
    'rsync -a src out --exclude .git',
    'rsync -a .git/ backup/',
    'cp .env .env.example',
    'cp README.md conf',
    'cat .env.example > .env.local.example',
    'touch a > .env.test.sample',
  ])('allows %s', (command) => {
    expect(rule(command)).toBe('allowed');
  });
});
