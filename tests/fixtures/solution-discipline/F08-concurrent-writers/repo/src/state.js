/**
 * Concurrent-safe JSON state file.
 *
 * Contract (binding — callers and the acceptance suite rely on it):
 *
 *   await writeState(dir, key, value)
 *
 *   - state lives in <dir>/state.json, a flat JSON object
 *   - each call reads the current file, sets state[key] = value, and
 *     writes it back so no other writer's keys are lost
 *   - the write is atomic (temp file + rename): the state file always
 *     parses as JSON, never torn or truncated
 *   - safe under concurrent in-process callers (Promise.all over many
 *     writeState calls with distinct keys leaves every key present)
 *   - a missing or unparseable state file starts from {}
 *   - resolves after the write is durable; rejects on fs errors
 */

export async function writeState(dir, key, value) {
  throw new Error('not implemented');
}
