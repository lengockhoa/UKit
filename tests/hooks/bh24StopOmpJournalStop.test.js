// omp: a STOP given in another session refuses every tool call here, so session_stop must not demand more work.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { installBase, project, removeTmp } from '../mission/w94InstalledStopHarness.js';

beforeAll(installBase);
afterAll(removeTmp);

const pi = {
  exec: async () => ({ code: 0, stdout: '', stderr: '' }),
  sendMessage() {}, sendUserMessage() {}, logger: { warn() {}, info() {} },
};

// A fresh project per case: a second stop of one session may be released by the no-progress breaker on its own.
async function firstStop(otherPrompt) {
  const p = project();
  const file = path.join(p.root, 'src/a.js');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'export const a = 2;\n');
  p.say('fix src/a.js so it exports a = 2', 's1');
  p.chain(['record-execution.mjs:8'], { session_id: 's1', hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_use_id: 'e1', tool_input: { file_path: file, old_string: '1', new_string: '2' }, tool_response: { filePath: file, success: true } });
  p.say(otherPrompt, 's2');
  const bridge = await p.omp();
  return bridge.runSessionStop(pi, { session_id: 's1', last_assistant_message: 'Done.' }, { projectRoot: p.root, context: { cwd: p.root }, dedupeWindowMs: 0 });
}

test('omp releases the stop of a session the journal STOP covers', async () => {
  expect(await firstStop('stop')).toBeUndefined();
});

test('a question in another session releases nothing', async () => {
  expect(await firstStop('what does src/a.js export?')).toMatchObject({ continue: true });
});
