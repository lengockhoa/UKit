// C79-07: per-subcommand CLI watchdog budgets. `ukit update` shells out to
// `npm install -g` whose own budget (NPM_INSTALL_TIMEOUT_MS in
// src/core/update.js) is 10 minutes — killing the CLI at the flat 120s used to
// fire mid-install, printing a false "wedged filesystem" diagnostic and
// orphaning the npm child. `update` therefore gets a deadline aligned with
// that budget; every other command keeps 120s. The constant is duplicated
// inline (mirrored value) instead of importing update.js so this module stays
// dependency-free — audit fixtures lift bin/ukit into stub package roots that
// carry only src/cli/*.

export const DEFAULT_CLI_DEADLINE_MS = 120_000;
export const UPDATE_CLI_DEADLINE_MS = 10 * 60 * 1000; // mirrors NPM_INSTALL_TIMEOUT_MS

export function resolveCliDeadlineMs(argv = []) {
  const raw = Number(process.env.UKIT_CLI_DEADLINE_MS);
  if (Number.isFinite(raw) && raw > 0) return raw;
  const command = (argv[0] ?? '').toLowerCase();
  return command === 'update' ? UPDATE_CLI_DEADLINE_MS : DEFAULT_CLI_DEADLINE_MS;
}
