// @test-size small
// The secret-read guard knows the private-key names the write guard protects: security-key SSH keys (`id_*_sk`),
// PuTTY keys (`.ppk`) and the GnuPG 1.x secret keyring. Their public halves still read.
import { describe, expect, it } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';

const proj = process.platform === 'win32' ? 'C:/proj' : '/tmp/bh5312-keys-proj';
const H = ['', 'home', 'u'].join('/'); // a guard input only, never touched on disk
async function blocked(tool_name, tool_input) {
  const r = await runHook({ payload: { hook_event_name: 'PreToolUse', tool_name, cwd: proj, tool_input }, projectRoot: proj, env: { CLAUDE_PROJECT_DIR: proj }, deadlineMs: 5000 });
  return r.code === 2 || /"permissionDecision":"(deny|ask)"/.test(r.stdout || '');
}

describe('private key names', () => {
  it.each([`${H}/.ssh/id_ed25519_sk`, `${H}/.ssh/id_ecdsa_sk`, 'keys/deploy.ppk', `${H}/.gnupg/secring.gpg`])(
    'Read and cat of %s are blocked',
    async (file) => {
      expect(await blocked('Read', { file_path: file })).toBe(true);
      expect(await blocked('Bash', { command: `cat ${file}` })).toBe(true);
    },
  );

  it.each([`${H}/.ssh/id_ed25519_sk.pub`, 'docs/putty.ppk.md', `${H}/.gnupg/pubring.kbx`])(
    'the public or ordinary file %s still reads',
    async (file) => {
      expect(await blocked('Read', { file_path: file })).toBe(false);
      expect(await blocked('Bash', { command: `cat ${file}` })).toBe(false);
    },
  );
});
