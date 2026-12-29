import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runToolCall, runToolResult, selectOrchestratorModel } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

let projectRoot;

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-hosts-omp-'));
});

afterEach(() => {
  fs.rmSync(projectRoot, { recursive: true, force: true });
});

// The runner receives [runner, payload or @file, ...scripts]; `answer` decides each script's result.
function fakePi(answer) {
  return {
    logger: { warn: () => {} },
    sendMessage: () => {},
    exec: async (_command, args) => {
      const payload = JSON.parse(args[1].startsWith('@') ? fs.readFileSync(args[1].slice(1), 'utf8') : args[1]);
      const results = [];
      for (const scriptPath of args.slice(2)) {
        const scriptName = path.basename(scriptPath);
        const entry = answer(scriptName, payload) ?? {};
        const code = entry.code ?? 0;
        results.push({ scriptName, code, stdout: entry.stdout ?? '', stderr: entry.stderr ?? '', killed: false });
        if (code !== 0) break;
      }
      return { code: 0, stdout: JSON.stringify({ results }), stderr: '', killed: false };
    },
  };
}

const bashResult = {
  toolName: 'bash',
  toolCallId: 't1',
  sessionId: 's1',
  input: { command: 'cat notes.txt' },
  content: [{ type: 'text', text: 'REAL-OUTPUT-42' }],
  details: { exitCode: 0 },
  isError: false,
};

describe('omp Bash tool_result', () => {
  it.each([
    ['compress-output.mjs'],
    ['record-execution.mjs'],
  ])('keeps the command output when %s only prints a notice', async (noisy) => {
    const pi = fakePi((name) => (name === noisy ? { stdout: '{"systemMessage":"NOTICE"}\n' } : null));
    const result = await runToolResult(pi, bashResult, { projectRoot, context: {} });
    const text = result.content.map((part) => part.text).join('\n');
    expect(text).toContain('REAL-OUTPUT-42');
    expect(text).toContain('NOTICE');
  });

  it('still replaces the output with a compressed summary', async () => {
    const pi = fakePi((name) => (name === 'compress-output.mjs' ? { stdout: '- Cmd: cat notes.txt\n- SUMMARY\n' } : null));
    const result = await runToolResult(pi, bashResult, { projectRoot, context: {} });
    const text = result.content.map((part) => part.text).join('\n');
    expect(text).toContain('SUMMARY');
    expect(text).not.toContain('REAL-OUTPUT-42');
  });
});

describe('omp bash cwd', () => {
  // Stands in for protect-files: refuses when the payload says the command runs inside .git.
  const guard = (name, payload) => (
    name === 'protect-files.mjs' && path.basename(payload.cwd ?? '') === '.git'
      ? { code: 2, stderr: 'protected' }
      : null
  );
  const call = (input) => runToolCall(
    fakePi(guard),
    { toolName: 'bash', input, toolCallId: 'x', sessionId: 's1' },
    { projectRoot, context: { cwd: projectRoot } },
  );

  it.each([
    ['relative'],
    ['absolute'],
  ])('refuses a write the file guard rejects from a %s cwd', async (form) => {
    const cwd = form === 'absolute' ? path.join(projectRoot, '.git') : '.git';
    const result = await call({ command: 'echo x > config', cwd });
    expect(result.block).toBe(true);
  });

  it('leaves a command in an ordinary folder alone', async () => {
    const result = await call({ command: 'echo x > notes.txt', cwd: 'sub' });
    expect(result.block).toBeFalsy();
  });
});

describe('omp modelRoles block', () => {
  const models = [{ provider: 'u', id: 'unic-code' }, { provider: 'u', id: 'unic-smart' }];

  it.each([
    ['a blank line', '\n\n'],
    ['a column-0 comment', '\n# owner note\n'],
    ['a CRLF blank line', '\r\n\r\n'],
  ])('reads slow past %s', async (_label, separator) => {
    fs.mkdirSync(path.join(projectRoot, '.omp'));
    fs.writeFileSync(path.join(projectRoot, '.omp/config.yml'), `modelRoles:\n  default: unic-code${separator}  slow: unic-smart\n`);
    const result = await selectOrchestratorModel({ setModel: async () => true }, {
      projectRoot,
      context: {
        model: models[0],
        modelRegistry: { getAvailable: () => models },
        sessionManager: { getEntries: () => [], getSessionId: () => 's1' },
      },
    });
    expect(result).toEqual({ action: 'selected', model: 'unic-smart' });
  });
});

describe('omp bash env', () => {
  const run = async (input) => {
    const seen = [];
    const result = await runToolCall(
      // Stands in for the guards: refuses a command that names .env outside double quotes.
      fakePi((name, payload) => {
        const command = payload.tool_input.command;
        if (name !== 'sensitive-data-guard.mjs') return null;
        seen.push(command);
        return /\.env/.test(command.replace(/"(?:\\.|[^"\\])*"/g, '""')) ? { code: 2, stderr: 'secret' } : null;
      }),
      { toolName: 'bash', input, toolCallId: 'x', sessionId: 's1' },
      { projectRoot, context: { cwd: projectRoot } },
    );
    return { result, seen };
  };

  it.each([['cat $F'], ['cat ${F}']])('judges %s with the variable filled in', async (command) => {
    const { result } = await run({ command, env: { F: '.env' } });
    expect(result.block).toBe(true);
  });

  it.each([
    ['cat "$F"', { F: '.env' }, 'cat ".env"'],
    ['sh -c "$M"', { M: 'say "$x" `y`' }, 'sh -c "say \\"\\$x\\" \\`y\\`"'],
    ['rm $M', { M: "a; b's" }, `rm 'a;' 'b'\\''s'`],
  ])('keeps a value the data the shell would make of it: %s', async (command, env, filled) => {
    const { seen } = await run({ command, env });
    expect(seen).toEqual([command, filled]);
  });

  it.each([
    ['ls', { F: '.env' }],
    ["echo '$F' \\$F", { F: '.env' }],
    ['git status', undefined],
    ['git status', 'oops'],
    // a value that is only mentioned stays data
    ['git commit -m $M', { M: 'cat .env' }],
    ['curl -d "$BODY" https://example.com', { BODY: 'cat .env' }],
    ['cat <<EOF > notes.md\n$TXT\nEOF', { TXT: 'cat .env' }],
    ['cat <<\'EOF\' > notes.md\n$TXT\nEOF', { TXT: '.env' }],
  ])('takes one look at %s', async (command, env) => {
    const { result, seen } = await run({ command, env });
    expect(seen).toEqual([command]);
    expect(result.block).toBe(false);
  });

  // where the value is run, it is filled in
  it.each([
    ['rm $F', 'rm cat .env'],
    ['$F', 'cat .env'],
    ['eval "$F"', 'eval "cat .env"'],
    ['node -e "$F"', 'node -e "cat .env"'],
    ['echo "$F" | sh', 'echo "cat .env" | sh'],
    ['bash <<EOF\n$F\nEOF', 'bash <<EOF\ncat .env\nEOF'],
    ['cat <<EOF\nx\nEOF\nrm $F', 'cat <<EOF\nx\nEOF\nrm cat .env'],
  ])('looks again at %s', async (command, filled) => {
    const { seen } = await run({ command, env: { F: 'cat .env' } });
    expect(seen).toEqual([command, filled]);
  });
});

describe('omp second look that cannot be made', () => {
  const run = (input, refuse) => runToolCall(
    fakePi((name) => (refuse && name === 'block-dangerous.mjs' ? { code: 2, stderr: 'first look' } : null)),
    { toolName: 'bash', input, toolCallId: 'x', sessionId: 's1' },
    { projectRoot, context: { cwd: projectRoot } },
  );
  const huge = { command: '"$F"'.repeat(200).replaceAll('""', '" "'), env: { F: 'a'.repeat(100_000) } };

  it('keeps the first refusal', async () => {
    const result = await run(huge, true);
    expect(result.block).toBe(true);
    expect(result.reason).toContain('first look');
  });

  it('refuses values too large to check', async () => {
    const result = await run(huge, false);
    expect(result.block).toBe(true);
    expect(result.reason).toContain('could not be checked');
  });

  it('leaves a value that is not a string where it is', async () => {
    const result = await run({ command: 'echo $F', env: { F: { toString: 1, valueOf: 1 } } }, false);
    expect(result.block).toBe(false);
  });
});

describe('omp tools that do what a guarded tool does', () => {
  const run = async (toolName, input) => {
    const seen = [];
    const result = await runToolCall(
      // Stands in for the guards: records what it was asked to judge and refuses whatever names .env or /forbidden.
      fakePi((name, payload) => {
        if (name !== 'sensitive-data-guard.mjs') return null;
        const said = payload.tool_input.command ?? payload.tool_input.path;
        seen.push([payload.tool_name, said]);
        return /\.env|forbidden/.test(said ?? '') ? { code: 2, stderr: 'refused' } : null;
      }),
      { toolName, input, toolCallId: 'x', sessionId: 's1' },
      { projectRoot, context: { cwd: projectRoot } },
    );
    return { result, seen };
  };

  it.each(['ast_grep', 'find'])('gives %s the search guard', async (toolName) => {
    const { result, seen } = await run(toolName, { pat: '$A', path: '.env' });
    expect(result.block).toBe(true);
    expect(seen).toEqual([['Grep', '.env']]);
  });

  it.each([
    ['lsp', { action: 'rename_file', file: 'a.js', new_name: '/forbidden' }, 'mv a.js /forbidden'],
    ['debug', { action: 'launch', program: 'sh', args: ['-c', 'ls /forbidden'] }, "sh -c 'ls /forbidden'"],
    ['github', { op: 'pr_push', forceWithLease: true }, 'git push --force-with-lease'],
  ])('shows the shell guards what %s would run', async (toolName, input, command) => {
    const { seen } = await run(toolName, input);
    expect(seen).toEqual([['Bash', command]]);
  });

  it.each([
    ['lsp', { action: 'diagnostics', file: '/forbidden' }],
    ['lsp', { action: 'rename_file', file: '.env', new_name: 'b', apply: false }],
    ['debug', { action: 'evaluate', expression: '.env' }],
    ['github', { op: 'pr_push' }],
  ])('adds no look to %s %j', async (toolName, input) => {
    const { result, seen } = await run(toolName, input);
    expect(seen).toEqual([]);
    expect(result.block).toBe(false);
  });
});
