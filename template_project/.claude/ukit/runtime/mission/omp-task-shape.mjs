// omp-task-shape.mjs — explicit parser for the omp `task` tool payload (V5-04). Pure; never throws.
// Recognised shapes (observed in omp sessions, see tests/fixtures/omp/task-payloads.json):
//   batch   { context?, tasks: [ { agent, name?, task|assignment|prompt, model?, task_id? } | "<string assignment>" ], async? }
//   single  { agent|subagent_type?, description?, prompt|task|assignment?, model?, run_in_background? }  (also Claude Agent/Task)
//   unknown anything else (non-object, empty tasks[], object without agent or any text field). It is still ONE item, flagged
//           known:false, so the dispatch is recorded as `unknown-shape` instead of being guessed.
const str = (v) => (typeof v === 'string' ? v : '');
const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function batchItem(t, root) {
  if (typeof t === 'string') return { known: t.trim() !== '', raw: { task: t }, name: '', text: t.trim(), description: t, agent: '', model: '', background: root.async === true || root.run_in_background === true };
  if (!isObj(t)) return { known: false, raw: {}, name: '', text: '', description: '', agent: '', model: '', background: false };
  const body = str(t.task) || str(t.assignment) || str(t.prompt);
  const name = str(t.name) || str(t.description);
  return {
    known: Boolean(body || name),
    raw: t,
    name,
    text: `${name}\n${body}`.trim(),
    description: str(t.name) || str(t.task) || str(t.description),
    agent: str(t.agent) || str(t.subagent_type),
    model: str(t.model),
    background: t.run_in_background === true || root.async === true || root.run_in_background === true,
  };
}

export function parseOmpTaskPayload(input) {
  if (!isObj(input)) return { kind: 'unknown', items: [{ known: false, raw: {}, name: '', text: '', description: '', agent: '', model: '', background: false }] };
  if (Array.isArray(input.tasks) && input.tasks.length) {
    return { kind: 'batch', items: input.tasks.map((t) => batchItem(t, input)) };
  }
  const body = str(input.prompt) || str(input.task) || str(input.assignment);
  const agent = str(input.subagent_type) || str(input.agent);
  const known = Boolean(body || str(input.description) || agent);
  return {
    kind: known ? 'single' : 'unknown',
    items: [{
      known, raw: input, name: '', text: `${str(input.description)}\n${body}`.trim(), description: str(input.description) || body,
      agent, model: str(input.model), background: input.run_in_background === true,
    }],
  };
}
