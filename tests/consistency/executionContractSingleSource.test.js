import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EXECUTION_CONTRACTS,
  EXECUTION_MODE_ORDER,
  MODEL_TIER_BY_CONTRACT,
  buildExecutionContract,
} from '../../src/core/executionContracts.js';
import * as runtime from '../../template_project/.claude/ukit/index/execution-contracts.mjs';
import * as resolver from '../../template_project/.claude/ukit/index/route-resolver.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const hookSource = read('template_project/.claude/hooks/skill-router.sh');
const resolverSource = read('template_project/.claude/ukit/index/route-resolver.mjs');
const canonicalSource = read('src/core/executionContracts.js');
const runtimeSource = read('template_project/.claude/ukit/index/execution-contracts.mjs');

function extractLiteral(source, marker, open, close) {
  const start = source.indexOf(marker);
  if (start === -1) return null;
  const from = source.indexOf(open, start);
  let depth = 0;
  for (let i = from; i < source.length; i += 1) {
    if (source[i] === open) depth += 1;
    else if (source[i] === close && --depth === 0) {
      return new Function(`return (${source.slice(from, i + 1)});`)();
    }
  }
  return null;
}

const hookFn = hookSource.slice(hookSource.indexOf('function buildExecutionContract'));

describe('execution contract table has a single hand-written source', () => {
  it('runtime module has no imports outside node built-ins', () => {
    const specs = [...runtimeSource.matchAll(/^\s*(?:import|export)\b[^'"]*from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
    expect(specs.filter((s) => !s.startsWith('node:'))).toEqual([]);
  });

  it('src re-exports the runtime module names with no literal table', () => {
    for (const name of Object.keys(runtime)) {
      expect(canonicalSource, name).toContain(name);
    }
    expect(canonicalSource).not.toMatch(/const contracts\s*=\s*\{/);
    
    expect(canonicalSource).toContain('execution-contracts.mjs');
  });

  it('route-resolver.mjs has no literal contracts table or mode order', () => {
    expect(resolverSource).not.toContain('const contracts = {');
    expect(resolverSource).not.toMatch(/'local-build',\s*'find-cause'/);
    expect(resolverSource).toContain("from './execution-contracts.mjs'");
  });

  it('route-resolver re-exports the shared implementations', () => {
    expect(resolver.buildExecutionContract).toBe(runtime.buildExecutionContract);
    expect(resolver.resolveModelTier).toBe(runtime.resolveModelTier);
    expect(resolver.ROUTE_EFFORTS).toBe(runtime.ROUTE_EFFORTS);
  });

  it('buildExecutionContract merges modelTier and rejects unknown modes', () => {
    for (const mode of EXECUTION_MODE_ORDER) {
      expect(buildExecutionContract(mode)).toEqual({ ...EXECUTION_CONTRACTS[mode], modelTier: MODEL_TIER_BY_CONTRACT[mode] });
    }
    expect(buildExecutionContract('nope')).toBeNull();
    expect(buildExecutionContract(null)).toBeNull();
  });

  it('hook ordered-modes array equals EXECUTION_MODE_ORDER', () => {
    const modes = extractLiteral(hookSource, 'const orderedModes = [', '[', ']');
    expect(modes).toEqual(EXECUTION_MODE_ORDER);
  });

  // KNOWN DRIFT (found by this test, hook left untouched in this slice): the live hook's
  // local-build lacks verification evidence. Pinned exactly so any change to either side fails here;
  // fixing the hook (a behaviour change) means deleting this entry.
  const HOOK_KNOWN_DRIFT = {
    'local-build': { completionRule: 'require-write', completionEvidence: ['write-evidence'] },
  };

  it('hook contracts literal equals the canonical table, except the pinned known drift', () => {
    const literal = extractLiteral(hookFn, 'const contracts = {', '{', '}');
    expect(literal).toBeTruthy();
    expect(Object.keys(literal)).toEqual([...EXECUTION_MODE_ORDER]);
    for (const mode of EXECUTION_MODE_ORDER) {
      const expected = { ...EXECUTION_CONTRACTS[mode], ...HOOK_KNOWN_DRIFT[mode] };
      expect(literal[mode], mode).toEqual(expected);
    }
  });

  it('hook table plus modelTier matches buildExecutionContract for every non-drifted mode', () => {
    const literal = extractLiteral(hookFn, 'const contracts = {', '{', '}');
    for (const mode of EXECUTION_MODE_ORDER.filter((m) => !HOOK_KNOWN_DRIFT[m])) {
      expect({ ...literal[mode], modelTier: MODEL_TIER_BY_CONTRACT[mode] }, mode).toEqual(buildExecutionContract(mode));
    }
  });
});
