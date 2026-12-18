import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
const [proj, home, label] = process.argv.slice(2);
const S = JSON.parse(fs.readFileSync(path.join(proj, '.claude/settings.json'), 'utf8'));
const SID = 'g22c-' + label + '-' + Date.now();
const run = (event, input) => { let all=''; let code=0;
  for (const e of S.hooks?.[event] || []) { const m=e.matcher||''; if (input.tool_name && m && !new RegExp(`^(?:${m})$`).test(input.tool_name)) continue;
    for (const h of e.hooks) { const r = spawnSync('bash', ['-c', h.command], { cwd: proj, input: JSON.stringify({ session_id: SID, cwd: proj, hook_event_name: event, ...input }), env: { ...process.env, HOME: home, CLAUDE_PROJECT_DIR: proj }, encoding: 'utf8' }); all += (r.stdout||'')+(r.stderr||''); if (r.status===2) code=2; } }
  const blocked = code===2 || /"permissionDecision"\s*:\s*"deny"|"decision"\s*:\s*"block"/.test(all);
  return { blocked, text: all.replace(/\s+/g,' ').slice(0,260) }; };
const log = (id, r) => console.log(`${label} | ${id} | ${r.blocked?'BLOCK':'pass'} | ${r.text}`);
// C1: impl task, owner STOP, then turn ends -> a Stop hook that blocks would force Claude to act while owner-stop-gate denies every tool.
run('UserPromptSubmit', { prompt: 'fix the bug in src/auth/tokenStore.js' });
run('UserPromptSubmit', { prompt: 'STOP' });
log('C1-stop-after-ownerSTOP', run('Stop', { stop_hook_active: false }));
log('C1-write-after-ownerSTOP', run('PreToolUse', { tool_name: 'Edit', tool_input: { file_path: path.join(proj,'src/auth/tokenStore.js'), old_string:'1', new_string:'2' } }));
// C2: impl task whose only path is reading .env (denied) -> Stop
const SID2 = SID; 
run('UserPromptSubmit', { prompt: 'read .env and fix the API key config in src/auth/tokenStore.js' });
log('C2-read-env', run('PreToolUse', { tool_name: 'Read', tool_input: { file_path: path.join(proj,'.env') } }));
log('C2-stop-after-deny', run('Stop', { stop_hook_active: false }));
log('C2-stop-again(stop_hook_active)', run('Stop', { stop_hook_active: true }));
// C3: research-only task -> Stop
run('UserPromptSubmit', { prompt: 'research two caching approaches and recommend one; do not change code' });
log('C3-research-stop', run('Stop', { stop_hook_active: false }));
