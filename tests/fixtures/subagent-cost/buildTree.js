import fs from 'node:fs';
import path from 'node:path';

const time = (second) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();
const usage = (input_tokens, output_tokens = 2, cache_read = 0, cache_write = 0) => ({
  input_tokens,
  output_tokens,
  cache_read_input_tokens: cache_read,
  cache_creation_input_tokens: cache_write,
});
const assistant = (id, second, tokens, extra = {}) => ({
  type: 'assistant', timestamp: time(second), uuid: `uuid-${id}`, parentUuid: null,
  message: { id, model: 'claude-test', usage: tokens, content: [{ type: 'text', text: 'synthetic call' }] },
  ...extra,
});
const user = (id, second, text) => ({
  type: 'user', timestamp: time(second), uuid: `uuid-${id}`, message: { role: 'user', content: text },
});

/** Write a synthetic Claude Code transcript tree. Options: duplicate, zero,
 * malformed, missingMeta, nestedOrphan. */
export function buildTree(dir, opts = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const sessionId = path.basename(dir);
  const sessionDir = path.join(dir, sessionId);
  const subDir = path.join(sessionDir, 'subagents');
  fs.mkdirSync(subDir, { recursive: true });

  let main;
  if (opts.duplicate || opts.zero) {
    main = [assistant('main-id', 10, opts.zero ? usage(0, 0) : usage(1)),
      ...(opts.duplicate ? [assistant('main-id', 11, usage(9, 3))] : [])];
  } else if (opts.nestedOrphan) {
    main = [
      user('prompt-1', 1, 'first synthetic prompt'),
      { type: 'assistant', timestamp: time(2), uuid: 'parent-1', message: { id: 'parent-message-1', model: 'claude-test', usage: usage(10), content: [{ type: 'tool_use', id: 'call-child', name: 'Agent', input: { description: 'nested', prompt: 'synthetic prompt', subagent_type: 'planner' } }] } },
      user('prompt-2', 20, 'second synthetic prompt'),
      { type: 'assistant', timestamp: time(21), uuid: 'parent-2', message: { id: 'parent-message-2', model: 'claude-test', usage: usage(10), content: [] } },
      user('prompt-3', 30, 'third synthetic prompt'),
      { type: 'assistant', timestamp: time(31), uuid: 'parent-3', message: { id: 'parent-message-3', model: 'claude-test', usage: usage(10), content: [] } },
    ];
  } else {
    main = [
      user('prompt-1', 1, 'first synthetic prompt'),
      { type: 'assistant', timestamp: time(2), uuid: 'parent-1', message: { id: 'parent-message-1', model: 'claude-test', usage: usage(10), content: [{ type: 'tool_use', id: 'call-plan', name: 'Agent', input: { description: 'plan', prompt: 'synthetic delegated prompt', subagent_type: 'planner' } }, { type: 'tool_use', id: 'call-review', name: 'Agent', input: { description: 'review', prompt: 'synthetic review prompt', subagent_type: 'reviewer' } }] } },
      assistant('main-after-1', 8, usage(20)),
      user('prompt-2', 20, 'second synthetic prompt'),
      { type: 'assistant', timestamp: time(21), uuid: 'parent-2', message: { id: 'parent-message-2', model: 'claude-test', usage: usage(30), content: [{ type: 'tool_use', id: 'call-plan-2', name: 'Agent', input: { description: 'plan', prompt: 'synthetic prompt two', subagent_type: 'planner' } }] } },
    ];
  }
  if (opts.malformed) main.splice(1, 0, 'not valid json');
  fs.writeFileSync(path.join(dir, `${sessionId}.jsonl`), `${main.map((row) => typeof row === 'string' ? row : JSON.stringify(row)).join('\n')}\n`);

  const specs = opts.nestedOrphan
    ? [{ id: 'agent-child', type: 'planner', toolUseId: 'call-child', depth: 2, parentAgentId: 'parent-agent' }, { id: 'agent-orphan', type: 'reviewer', toolUseId: 'also-missing', depth: 1 }]
    : opts.duplicate || opts.zero
      ? []
      : [{ id: 'agent-plan', type: 'planner', toolUseId: 'call-plan', depth: 1 }, { id: 'agent-review', type: 'reviewer', toolUseId: 'call-review', depth: 1 }, { id: 'agent-plan-2', type: 'planner', toolUseId: 'call-plan-2', depth: 1 }];
  if (opts.missingMeta) specs.splice(2);
  for (const [index, spec] of specs.entries()) {
    const row = assistant(`sub-${spec.id}`, 3 + index * 5, usage(index + 1), { isSidechain: true, agentId: spec.id, sessionId });
    fs.writeFileSync(path.join(subDir, `${spec.id}.jsonl`), `${JSON.stringify(row)}\n`);
    if (!(opts.missingMeta && index === 0)) {
      fs.writeFileSync(path.join(subDir, `${spec.id}.meta.json`), JSON.stringify({ agentType: spec.type, description: `synthetic ${spec.type}`, toolUseId: spec.toolUseId, spawnDepth: spec.depth, ...(spec.parentAgentId ? { parentAgentId: spec.parentAgentId } : {}) }));
    }
  }
  return dir;
}
