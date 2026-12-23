// @test-size small
// Where a project lies on the disk must not choose the lane of a worker. The brief is the one a live session sent
// (docs/release/evidence/v5-b48-l3-a11.json); only its "Project root" line differs between the cases. Cases: 3
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { dispatchStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { cleanRoots, mkRoot } from '../../mission/_wp3-helpers.js';

const a = JSON.parse(fs.readFileSync(new URL('../../../docs/release/evidence/v5-b48-l3-a11.json', import.meta.url), 'utf8')).assignments[0];
const lane = async (prompt, type = a.type, description = a.description) => {
  const root = mkRoot(); const tool_input = { subagent_type: type, description, prompt };
  await dispatchStep({ projectRoot: root, config: { orchestration: { criticalFreeMb: 0 } }, payload: { session_id: 's', hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 't', permission_mode: 'bypassPermissions', tool_input } });
  return goalStatus(root, ensureMission({ projectRoot: root, sessionKey: 's' }).missionId, 's').dispatches[0];
};
afterEach(cleanRoots);

describe('the lane of an assignment and the place of the project', { timeout: 30000 }, () => {
  it('V5-04:301 the same read-only listing gets the same lane under any project directory', async () => {
    for (const dir of [['', 'home', 'dev', 'shop'], ['', 'home', 'dev', 'build', 'shop'], ['', 'home', 'dev', 'fix-login'], ['', 'srv', 'deploy', 'release-tool'], ['D:', 'work', 'build', 'crash']]) {
      const sep = dir[0] ? '\\' : '/'; expect(await lane(a.brief.replace('<run>/project', dir.join(sep))), dir.join(' ')).toMatchObject({ lane: 'informational', tier: 'lite' });
    }
  });
  it('a file or a URL path in the brief still counts', async () => {
    const own = await lane('Fix the crash in the /api/auth/login endpoint so that a missing token returns 401.', 'feature-implementer', 'fix login');
    expect(own).toMatchObject({ tier: 'smart', effort: 'high' }); expect(own.laneReason).toMatch(/high-risk/);
  });
  it('the work itself still decides: the same directory with a real fix order is a fix', async () => {
    const dir = ['', 'home', 'dev', 'build', 'shop'].join('/');
    expect(await lane(`Project root: ${dir}\nFix the crash in src/label.js when the name is missing.`, 'feature-implementer', 'fix crash')).toMatchObject({ tier: 'code', lane: 'local-fix' });
  });
});
