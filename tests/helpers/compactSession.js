// Synthetic session files for the compaction report: sizes and times only.
import fs from 'node:fs';

export const MIN = 60_000;
export const iso = (t) => new Date(t).toISOString();

let n = 0;
/** One Claude Code reply that calls `tool`; `tokens` null = the host wrote no usage. */
export function reply(at, tokens, tool = 'Bash') {
  n += 1;
  return {
    type: 'assistant',
    timestamp: iso(at),
    message: {
      id: `m${n}`,
      ...(tokens == null ? {} : { usage: { input_tokens: 10, cache_read_input_tokens: tokens - 10, cache_creation_input_tokens: 0, output_tokens: 5 } }),
      content: [{ type: 'tool_use', id: `t${n}`, name: tool, input: { command: 'cat SECRET-COMMAND' } }],
    },
  };
}
export const result = (at, chars) => ({ type: 'user', timestamp: iso(at), message: { content: [{ type: 'tool_result', tool_use_id: `t${n}`, content: 'S'.repeat(chars) }] } });
export const prompt = (at, content = 'SECRET-PROMPT') => ({ type: 'user', timestamp: iso(at), message: { content } });
export const boundary = (at, { trigger = 'auto', pre = 160_000, ms = 120_000 } = {}) => ({
  type: 'system', subtype: 'compact_boundary', timestamp: iso(at), compactMetadata: { trigger, preTokens: pre, durationMs: ms },
});

/** `cycles` cycles of `every` minutes that end at `end`; each starts with a compaction. `rounds` owner messages in each. */
export function session({ end, every = 10, cycles = 6, base = 60_000, tool = 'Bash', chars = 8_000, usage = true, mark = {}, rounds = 0 }) {
  const lines = [reply(end - cycles * every * MIN - MIN, usage ? base : null, tool)];
  for (let i = cycles; i > 0; i -= 1) {
    const at = end - i * every * MIN;
    lines.push(boundary(at, mark), reply(at + 1_000, usage ? base : null, tool));
    const steps = Math.max(1, rounds);
    for (let k = 1; k <= steps; k += 1) {
      const t = at + k * 3_000;
      if (rounds) lines.push(prompt(t));
      lines.push(result(t + 1_000, chars), reply(t + 2_000, usage ? base + (50_000 * k) / steps : null, tool));
    }
  }
  return lines;
}

export function writeSession(file, lines) {
  fs.writeFileSync(file, `${lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n')}\n`);
  return file;
}
