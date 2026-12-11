// @test-size small
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';

let base; let home;
beforeAll(() => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w11stamp-'))); home = path.join(base, 'home'); fs.mkdirSync(home); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

function repo(name, installed) {
  const root = path.join(base, name);
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name }));
  if (installed) fs.mkdirSync(path.join(root, '.ukit'));
  return root;
}

describe('identity stamp is written only where UKit is installed', () => {
  it('a foreign repo never gets a ukit directory created', async () => {
    const root = repo('foreign', false);
    await resolveProjectIdentity(root, { homeDir: home });
    await resolveProjectIdentity(root, { homeDir: home });
    expect(fs.existsSync(path.join(root, '.ukit'))).toBe(false);
  });

  it('an installed root gets the stamp matching its project id', async () => {
    const root = repo('installed', true);
    const { projectId } = await resolveProjectIdentity(root, { homeDir: home });
    const stamp = JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'project-identity.json'), 'utf8'));
    expect(stamp.projectId).toBe(projectId);
  });
});
