import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { compileContext } from '../../core/codeintel/compiler.js';
import { packetToText, validatePacket } from '../../core/codeintel/packet.js';
import { IndexFileSyntaxProvider } from '../../core/codeintel/providers.js';
import { routeTask } from '../../core/codeintel/router.js';
import { typedPath } from '../../core/projectRoot.js';

// `ukit code` — CLI surface over the codeintel plane (SPEC §11).
// Every subcommand emits a Context Packet v1: `--json` prints the raw packet,
// default prints `packetToText`. Unknown/missing subcommand → help + non-zero.

const HELP_FLAGS = new Set(['--help', '-h', 'help']);
const SUBCOMMANDS = new Set(['peek', 'search', 'context', 'impact']);

export function extractFlag(args, flag) {
  // Both forms are accepted, mirroring indexArgs.js: `--flag value` and
  // `--flag=value` (first `=` separates, so `a=b` values survive whole).
  const spaceIndex = args.indexOf(flag);
  const equalsIndex = args.findIndex((arg) => arg.startsWith(`${flag}=`));
  const index = spaceIndex < 0 ? equalsIndex
    : equalsIndex < 0 ? spaceIndex
      : Math.min(spaceIndex, equalsIndex);
  if (index < 0) return { value: null, rest: args };
  const isEqualsForm = args[index].startsWith(`${flag}=`);
  const value = isEqualsForm ? args[index].slice(flag.length + 1) : args[index + 1];
  // A missing value — or the next flag swallowed as the value — used to pass
  // silently (e.g. `--mode --budget 5` set mode='--budget' and dropped --budget).
  // The `=` form shares the contract: `--mode=` and `--mode=--budget` are errors.
  if (typeof value !== 'string' || value === '' || value.startsWith('--')) {
    throw new Error(`Missing value for ${flag}.`);
  }
  return {
    value,
    rest: isEqualsForm
      ? [...args.slice(0, index), ...args.slice(index + 1)]
      : [...args.slice(0, index), ...args.slice(index + 2)],
  };
}

// First occurrence wins; a later duplicate stays in `rest` and is rejected by
// assertNoUnknownOptions — deterministic, never silently half-applied.
function assertNoUnknownOptions(args) {
  const unknown = args.find((arg) => arg.startsWith('--'));
  if (unknown) {
    throw new Error(`Unknown option: ${unknown.split('=', 1)[0]}`);
  }
}

function hasFlag(args, flag) {
  return args.includes(flag);
}

// A supplied-but-invalid value ("abc", "0", "-2", "5x") is a usage error — it used
// to fall back silently to the default, hiding the typo. Absent value → fallback.
function parsePositiveInt(value, fallback, flag = 'value') {
  if (value === null || value === undefined) return fallback;
  if (!/^[1-9]\d*$/.test(String(value))) {
    throw new Error(`Invalid ${flag}: ${value}. Expected a positive integer.`);
  }
  return Number(value);
}

function printPacket(packet, { json }) {
  if (json) {
    console.log(JSON.stringify(packet, null, 2));
    return;
  }
  console.log(packetToText(packet));
  const validation = validatePacket(packet);
  if (!validation.ok) {
    console.log(`[UKit] packet validation warnings: ${validation.errors.join('; ')}`);
  }
}

async function printFileOutline(projectRoot, filePath) {
  try {
    const provider = new IndexFileSyntaxProvider({ rootDir: projectRoot });
    if (!provider.supports(filePath)) {
      return;
    }
    const symbols = await provider.symbols(filePath);
    if (!Array.isArray(symbols) || symbols.length === 0) {
      return;
    }
    console.log('');
    console.log(`## Outline (${filePath})`);
    for (const item of symbols) {
      console.log(`${item.line ?? '?'}: ${item.name ?? item.kind ?? ''}${item.kind ? ` [${item.kind}]` : ''}`);
    }
  } catch {
    // Outline is best-effort decoration; never fail the packet print for it.
  }
}

export async function runCode({ projectRoot, cwd = projectRoot, argv = [] }) {
  const [subcommandRaw, ...rest] = argv;
  const subcommand = (subcommandRaw ?? '').toLowerCase();

  if (!subcommand || HELP_FLAGS.has(subcommand)) {
    printCodeHelp();
    if (!subcommand) {
      process.exitCode = 1;
    }
    return;
  }

  if (!SUBCOMMANDS.has(subcommand)) {
    console.error(`[UKit] Unknown code subcommand: ${subcommand}`);
    printCodeHelp();
    process.exitCode = 1;
    return;
  }

  const json = hasFlag(rest, '--json');
  const withoutJson = rest.filter((arg) => arg !== '--json');

  if (subcommand === 'peek') {
    const { value: lines, rest: args } = extractFlag(withoutJson, '--lines');
    assertNoUnknownOptions(args);
    const filePath = typedPath(args[0], cwd, projectRoot);
    if (!filePath) {
      console.error('[UKit] Missing file path. Usage: ukit code peek <path> [--lines a-b] [--json]');
      process.exitCode = 1;
      return;
    }
    if (!(await fs.stat(path.resolve(projectRoot, filePath)).then((s) => s.isFile(), () => false))) {
      console.error(`[UKit] Not a file: ${filePath}`);
      process.exitCode = 1;
      return;
    }
    const packet = await compileContext(projectRoot, {
      prompt: filePath,
      filesHinted: [filePath],
    }, { mode: 'peek' });
    printPacket(packet, { json });
    if (!json) {
      await printFileOutline(projectRoot, filePath);
      if (lines) {
        console.log(`(note: --lines ${lines} accepted; v1 outline prints full symbol list)`);
      }
    }
    return;
  }

  if (subcommand === 'search') {
    const { value: limitArg, rest: args } = extractFlag(withoutJson, '--limit');
    const limit = parsePositiveInt(limitArg, 20, '--limit');
    assertNoUnknownOptions(args);
    const query = args.join(' ').trim();
    if (!query) {
      console.error('[UKit] Missing query. Usage: ukit code search "<query>" [--limit n] [--json]');
      process.exitCode = 1;
      return;
    }
    // An explicit search must search: the router's trivial-edit gate ("label",
    // "toggle", ...) answers prompts, not a query the user typed to look up.
    const skipped = routeTask({ prompt: query }).mode === 'none';
    const packet = await compileContext(projectRoot, query, skipped ? { mode: 'targeted' } : {});
    if (packet.evidence.length > limit) {
      const dropped = packet.evidence.splice(limit);
      for (const item of dropped) {
        packet.omitted.push({ what: item.path ?? 'evidence', why: 'limit' });
      }
    }
    if (packet.anchors.length > limit) {
      packet.anchors = packet.anchors.slice(0, limit);
    }
    printPacket(packet, { json });
    return;
  }

  if (subcommand === 'context') {
    const { value: mode, rest: afterMode } = extractFlag(withoutJson, '--mode');
    const { value: budgetArg, rest: afterBudget } = extractFlag(afterMode, '--budget');
    const budget = budgetArg !== null ? parsePositiveInt(budgetArg, null, '--budget') : undefined;
    const diagnostics = hasFlag(afterBudget, '--diagnostics');
    const args = afterBudget.filter((arg) => arg !== '--diagnostics');
    assertNoUnknownOptions(args);
    const task = args.join(' ').trim();
    if (!task) {
      console.error('[UKit] Missing task. Usage: ukit code context "<task>" [--mode m] [--budget n] [--diagnostics] [--json]');
      process.exitCode = 1;
      return;
    }
    const packet = await compileContext(projectRoot, task, {
      mode: mode ?? undefined,
      budget: budget ?? undefined,
      diagnostics: diagnostics || undefined,
    });
    printPacket(packet, { json });
    return;
  }

  // subcommand === 'impact'
  const { value: depthArg, rest: impactArgs } = extractFlag(withoutJson, '--depth');
  const depth = depthArg !== null ? parsePositiveInt(depthArg, null, '--depth') : undefined;
  assertNoUnknownOptions(impactArgs);
  // The operand is a path or a symbol: it is a path when such a file is here, or only at the project root (never that one).
  const named = impactArgs[0];
  const isPath = named && [cwd, projectRoot].some((dir) => existsSync(path.resolve(dir, named)));
  const target = isPath ? typedPath(named, cwd, projectRoot) : named;
  if (!target) {
    console.error('[UKit] Missing target. Usage: ukit code impact <path|symbol> [--depth N] [--json]');
    process.exitCode = 1;
    return;
  }
  const packet = await compileContext(projectRoot, {
    prompt: target,
    filesHinted: target.includes('/') || /\.[a-z0-9]+$/i.test(target) ? [target] : [],
  }, { mode: 'impact', depth: depth ?? undefined });
  printPacket(packet, { json });
}

export function printCodeHelp() {
  console.log('UKit Code Commands (codeintel plane)');
  console.log('Usage: ukit code <peek|search|context|impact> [args]');
  console.log('');
  console.log('Subcommands:');
  console.log('  peek <path> [--lines a-b]   L0 outline-only packet + file outline');
  console.log('  search "<query>" [--limit n]  Routed retrieval packet over the index');
  console.log('  context "<task>" [--mode m] [--budget n] [--diagnostics]  Compiled context packet for a task');
  console.log('  impact <path|symbol> [--depth N]  L2 packet with multi-hop reverse-import edges');
  console.log('');
  console.log('Options:');
  console.log('  --json              Print raw Context Packet JSON (default: text render)');
  console.log('  --mode <m>          Force router mode: none|peek|targeted|explore|impact|deep_flow|analogy');
  console.log('  --budget <n>        Override routed token budget');
  console.log('  --depth <N>         Impact-mode hop depth (clamped 1..codeIntel.impact.maxDepth)');
  console.log('  --diagnostics       Include post-edit diagnostics in next_actions');
  console.log('  Every value flag also accepts the --flag=value form.');
}
