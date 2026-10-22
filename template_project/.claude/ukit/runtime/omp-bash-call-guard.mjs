// omp-bash-call-guard.mjs — block-only preflight for OMP `bash` call shape.
//
// Field evidence (BAGuide, 2026-10-19..22): 1,771 of 6,541 bash calls failed with
// "Service mode does not accept async or timeout; use ready.timeout for readiness."
// Every failing call carried `name` (the supervised-SERVICE mode) together with `async`
// or `timeout`; calls without `name` never failed, and 66 immediate retries that dropped
// `name` succeeded. The agent used `name` as a label on an ordinary finite command.
//
// Host contract (omp 18.12.5, bash tool `execute`, read from the binary):
// - `name` non-empty  => service mode. `async === true` or any `timeout` is rejected;
//   readiness is `ready.timeout` (seconds) with `ready.log` / `ready.port`.
// - no `name`         => ordinary command; `async` / `timeout` are valid; `ready` is
//   ignored with a warning (not an error), so it is not validated here.
//
// This guard blocks only the combination the host is known to reject, with guidance that
// separates the two intents. It never rewrites input and never changes the meaning of a
// command — choosing finite vs service is the caller's job. The host owns the schema; this
// is a tolerant, version-pinned mirror of one rule. It can only act where the host runs the
// tool_call hook before its own validator; where the host validates first, the native
// error is the only signal and this guard cannot intervene (guidance in RULES.md still applies).

/**
 * @param {object} args - bash tool input
 * @returns {{ valid: boolean, violations: Array<{code: string, field: string}> }}
 */
export function validateOmpBashArgs(args) {
  const violations = [];
  if (!args || typeof args !== 'object' || Array.isArray(args)) return { valid: true, violations };
  const name = typeof args.name === 'string' ? args.name.trim() : '';
  if (name === '') return { valid: true, violations };
  if (args.async === true) violations.push({ code: 'service-with-async', field: 'async' });
  if (args.timeout !== undefined && args.timeout !== null) {
    violations.push({ code: 'service-with-timeout', field: 'timeout' });
  }
  return { valid: violations.length === 0, violations };
}

/**
 * @param {object} args - bash tool input
 * @returns {{ action: 'allow' } | { action: 'block', violations: object[], guidance: string }}
 */
export function preflightOmpBashCall(args) {
  const { valid, violations } = validateOmpBashArgs(args);
  if (valid) return { action: 'allow' };
  const fields = violations.map((v) => `\`${v.field}\``).join(' + ');
  const guidance = [
    `omp bash: \`name\` selects SERVICE mode, which rejects ${fields}. Do not resend this invocation unchanged.`,
    'Pick one intent:',
    '- Ordinary finite command (tests, build, one-shot script): remove `name` and `ready`; keep `timeout` / `async` as needed. `name` is not a label.',
    '- Genuine long-running service/watcher: keep `name`, remove `async` and `timeout`, and set readiness with `ready: { log|port, timeout }` (seconds). Inspect it via `read proc://<name>`.',
  ].join('\n');
  return { action: 'block', violations, guidance };
}
