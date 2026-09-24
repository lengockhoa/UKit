const QUERY_FLAG_DEFINITIONS = new Map([
  ['--limit', { requiresValue: true }],
  ['--no-outline', { requiresValue: false }],
]);
const TRIAGE_FLAG_DEFINITIONS = new Map();
const CONTEXT_FLAG_DEFINITIONS = new Map([
  ['--target', { requiresValue: true }],
  ['--type', { requiresValue: true }],
  ['--no-outline', { requiresValue: false }],
]);
const VERIFY_FLAG_DEFINITIONS = new Map([
  ['--target', { requiresValue: true }],
  ['--type', { requiresValue: true }],
]);
const ROUTE_FLAG_DEFINITIONS = new Map([
  ['--target', { requiresValue: true }],
  ['--type', { requiresValue: true }],
  ['--tool-command', { requiresValue: true }],
  ['--last-prompt', { requiresValue: true }],
  ['--adapter', { requiresValue: true }],
]);

function assertString(value) {
  return typeof value === 'string' && value.length > 0;
}

export function parseIndexArgs(argv, flagDefinitions) {
  const tokens = [];
  const flags = new Map();

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (!arg.startsWith('--')) {
      tokens.push(arg);
      continue;
    }

    const equalsIndex = arg.indexOf('=');
    const [flag, valueFromEquals = null] = equalsIndex >= 0
      ? [arg.slice(0, equalsIndex), arg.slice(equalsIndex + 1)]
      : [arg, null];
    const definition = flagDefinitions.get(flag);
    if (!definition) {
      throw new Error(`Unknown option: ${flag}`);
    }

    if (definition.requiresValue) {
      let value = valueFromEquals;
      if (value === null) {
        i += 1;
        value = argv[i];
      }

      if (!assertString(value) || value.startsWith('--')) {
        throw new Error(`Missing value for ${flag}.`);
      }

      flags.set(flag, value);
      continue;
    }

    if (valueFromEquals !== null) {
      throw new Error(`${flag} does not take a value.`);
    }

    flags.set(flag, true);
  }

  return { tokens, flags };
}

export {
  QUERY_FLAG_DEFINITIONS,
  TRIAGE_FLAG_DEFINITIONS,
  CONTEXT_FLAG_DEFINITIONS,
  VERIFY_FLAG_DEFINITIONS,
  ROUTE_FLAG_DEFINITIONS,
};
