import { describe, it, expect } from 'vitest';
import path from 'node:path';

import hook, { runInputGuard, takeOwnerInputOrder } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

// omp's before_agent_start cannot stop a prompt, so a prompt refused by the secret guard there still reached the
// model (with a note saying "Nothing was sent to the AI"). The `input` event is the one that can stop it.
function fakePi(guard = { code: 0, stdout: '', stderr: '' }) {
  const ran = [];
  const handlers = {};
  const messages = [];
  const pi = {
    on: (name, fn) => { handlers[name] = fn; },
    exec: async (_cmd, args) => {
      const results = args.slice(2).map((p) => {
        const scriptName = path.basename(p);
        ran.push({ scriptName, payload: JSON.parse(args[1]) });
        return { scriptName, killed: false, ...guard };
      });
      return { code: 0, stdout: JSON.stringify({ results }), stderr: '', killed: false };
    },
    sendMessage: (message, options) => messages.push({ message, options }),
    logger: { warn: () => {} },
  };
  return { pi, ran, handlers, messages };
}

function ctx(sessionId, notes) {
  return {
    cwd: '/proj',
    sessionManager: { getSessionId: () => sessionId, getSessionFile: () => `/proj/${sessionId}.jsonl` },
    ui: { notify: (text, level) => notes.push({ text, level }) },
  };
}

const REFUSAL = { code: 2, stdout: '', stderr: 'BLOCKED (sensitive data): 1 potential secret(s) detected. Nothing was sent to the AI.' };

describe('omp input guard (bh5322)', () => {
  it('stops a prompt the secret guard refuses and tells the user', async () => {
    const { pi, ran } = fakePi(REFUSAL);
    const notes = [];
    const result = await runInputGuard(pi, { type: 'input', text: 'push with <token>', source: 'interactive' },
      { projectRoot: '/proj', context: ctx('s-block', notes) });
    expect(result).toEqual({ handled: true });
    expect(ran.map((r) => r.scriptName)).toEqual(['sensitive-data-guard.mjs']);
    expect(ran[0].payload).toMatchObject({ hook_event_name: 'UserPromptSubmit', prompt: 'push with <token>', session_id: 's-block' });
    expect(notes).toHaveLength(1);
    expect(notes[0].text).toContain('not sent to the AI');
  });

  it('lets an ordinary prompt through', async () => {
    const { pi } = fakePi();
    const result = await runInputGuard(pi, { type: 'input', text: 'Add a subtract function', source: 'interactive' },
      { projectRoot: '/proj', context: ctx('s-ok', []) });
    expect(result).toBeUndefined();
  });

  it('skips image-only input without spawning the guard', async () => {
    const { pi, ran } = fakePi(REFUSAL);
    const result = await runInputGuard(pi, { type: 'input', text: '  ', images: [{}] }, { projectRoot: '/proj', context: ctx('s-img', []) });
    expect(result).toBeUndefined();
    expect(ran).toHaveLength(0);
  });

  it('the registered input handler returns handled for a refused prompt and does not record it as owner input', async () => {
    const { pi, handlers } = fakePi(REFUSAL);
    hook(pi);
    const notes = [];
    const out = await handlers.input({ type: 'input', text: 'refused prompt', source: 'interactive' }, ctx('s-handler', notes));
    expect(out).toEqual({ handled: true });
    expect(takeOwnerInputOrder('s-handler', 'refused prompt')).not.toBe('after-stop');
  });

  it('a notice that cannot be shown does not undo the refusal', async () => {
    const { pi, handlers } = fakePi(REFUSAL);
    hook(pi);
    const broken = { ...ctx('s-notify-throws', []), ui: { notify: () => { throw new Error('ui gone'); } } };
    const out = await handlers.input({ type: 'input', text: 'refused, notice fails', source: 'interactive' }, broken);
    expect(out).toEqual({ handled: true });
    expect(takeOwnerInputOrder('s-notify-throws', 'refused, notice fails')).not.toBe('after-stop');
    const fallback = fakePi(REFUSAL);
    fallback.pi.sendMessage = () => { throw new Error('send failed'); };
    expect(await runInputGuard(fallback.pi, { type: 'input', text: 'x secret', source: 'interactive' }, { projectRoot: '/proj', context: { cwd: '/proj' } })).toEqual({ handled: true });
  });

  it('the registered input handler still records an allowed prompt', async () => {
    const { pi, handlers } = fakePi();
    hook(pi);
    const out = await handlers.input({ type: 'input', text: 'allowed prompt', source: 'interactive' }, ctx('s-allowed', []));
    expect(out).toBeUndefined();
    expect(takeOwnerInputOrder('s-allowed', 'allowed prompt')).toBe('after-stop');
  });
});
