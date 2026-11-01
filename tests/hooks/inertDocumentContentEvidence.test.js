import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// False-positive evidence (P0 follow-up): a command that merely WRITES text mentioning a test command
// (python/cat heredoc body, echo, printf, quoted log) is inert data, not a verification invocation. It
// must mint no verification receipt and must not invalidate earlier valid evidence. Real runners —
// including ones whose pipeline exit is masked — keep their existing treatment (never loosened).

const SESSION = 'sess-inert-doc';
const OK = { output: 'ok', exitCode: 0 };
let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-inert-doc-')); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

async function record(command, response = OK) {
  await recordExecutionReceipt({
    projectRoot: root,
    payload: { hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: SESSION, tool_input: { command }, tool_output: response },
    harness: 'claude-code',
  });
  const file = path.join(root, '.ukit/storage/cache/exec-ledger', `${SESSION}.json`);
  const ledger = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { receipts: [] };
  return ledger.receipts.filter((r) => r.kind === 'verification');
}

// The exact shape of the incident write: a Python heredoc (quoted delimiter) that appends a WORKLOG line
// containing backticked `yarn test` text, followed by an ordinary git command.
const WORKLOG_HEREDOC = [
  'cd /repo; python3 - <<\'E\'',
  'p=\'docs/WORKLOG.md\'',
  's=open(p).read().split(\'\\n\')',
  'entry="- Verified: `yarn test` 11739 pass; `yarn test:handoff` 369/369; npx vitest run tests/docs"',
  's.insert(1,entry)',
  'open(p,\'w\').write(\'\\n\'.join(s))',
  'E',
  'git diff --stat | tail -3',
].join('\n');

describe('inert document content is not a verification invocation', () => {
  it.each([
    ['python heredoc (quoted delimiter) writing WORKLOG text with backticked commands', WORKLOG_HEREDOC],
    ['cat heredoc into a markdown file', "cat > docs/x.md <<'EOF'\nyarn test\nnpx vitest run tests/docs\nEOF"],
    ['cat heredoc, double-quoted delimiter', 'cat > docs/x.md <<"EOF"\nyarn test\nEOF'],
    ['cat heredoc, <<- with tab-indented terminator', "cat > docs/x.md <<-'EOF'\n\tyarn test\n\tEOF"],
    ['unquoted heredoc whose body only names a command in plain text', 'cat > docs/x.md <<EOF\nrun yarn test\nnpx vitest run\nEOF'],
    ['echo into a file', "echo 'npx vitest run tests/docs' >> docs/WORKLOG.md"],
    ['printf of a quoted log', 'printf "%s\\n" "yarn test exit=0" > docs/log.md'],
  ])('%s mints no verification receipt', async (_label, command) => {
    expect(await record(command)).toEqual([]);
  });

  it('does not invalidate earlier valid evidence on the same task', async () => {
    const first = await record('npx vitest run tests/docs');
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ success: true, verdict: { kind: 'test-verified' } });
    const after = await record(WORKLOG_HEREDOC);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ success: true, verdict: { kind: 'test-verified' } });
  });
});

describe('real executions are still recognised (no loosening)', () => {
  it.each([
    ['bare runner', 'npx vitest run tests/docs'],
    ['yarn test', 'yarn test'],
    ['cd then runner', 'cd /tmp/x && npx vitest run tests/docs'],
    ['runner AFTER a heredoc write', "cat > a.md <<'EOF'\nnote\nEOF\nnpx vitest run tests/docs"],
    ['runner BEFORE a heredoc write', "npx vitest run tests/docs\ncat > a.md <<'EOF'\nnote\nEOF"],
  ])('%s still mints a verification receipt', async (_label, command) => {
    const receipts = await record(command);
    expect(receipts).toHaveLength(1);
  });

  it('an UNQUOTED heredoc really expands command substitution, so a runner inside it is executed (unproven, never ignored)', async () => {
    const receipts = await record('cat > a.md <<EOF\n$(yarn test)\nEOF');
    expect(receipts).toHaveLength(1);
    expect(receipts[0].success).toBe(false);
    expect(receipts[0].exitStatusUnproven).toBe(true);
  });

  it('masked pipeline exits stay unproven (heredoc handling must not weaken the pipeline rule)', async () => {
    for (const command of ['npx vitest run tests/docs | tail -5', 'npx vitest run tests/docs 2>&1 | grep -E "Tests "', 'npx vitest run; echo $?']) {
      const receipts = await record(command);
      expect(receipts.at(-1), command).toMatchObject({ success: false, exitStatusUnproven: true });
    }
  });

  it('a runner piped to a heredoc-fed filter is still masked', async () => {
    const receipts = await record("npx vitest run | python3 - <<'E'\nprint('ok')\nE");
    expect(receipts.at(-1)).toMatchObject({ success: false, exitStatusUnproven: true });
  });

  // Incident: a `cd …; python3 - <<'E' … E` edit script followed by a runner in the SAME command. The heredoc is
  // classified correctly (inert); what made the receipt "unproven" was the runner's masked exit (`; echo exit=$?; grep … | head`).
  describe('heredoc edit script combined with a runner in one command', () => {
    const EDIT = "cd /repo; python3 - <<'E'\ns=open('a').read()\ns+='npx vitest run tests/a.test.js'\nopen('a','w').write(s)\nE\n";
    it('the write-only heredoc alone mints no verification receipt', async () => {
      expect(await record(EDIT)).toHaveLength(0);
    });
    it('a native, unmasked runner after the heredoc is proven by its own exit', async () => {
      const receipts = await record(`${EDIT}npx vitest run tests/a.test.js > /tmp/f.log 2>&1`);
      expect(receipts.at(-1)).toMatchObject({ success: true });
      expect(receipts.at(-1).exitStatusUnproven).not.toBe(true);
    });
    it('the same runner with a trailing echo/grep tail is genuinely unproven (not a heredoc misclassification)', async () => {
      const receipts = await record(`${EDIT}npx vitest run tests/a.test.js > /tmp/f.log 2>&1; echo exit=$?; grep -E Tests /tmp/f.log | head`);
      expect(receipts.at(-1)).toMatchObject({ success: false, exitStatusUnproven: true });
    });
  });
});
