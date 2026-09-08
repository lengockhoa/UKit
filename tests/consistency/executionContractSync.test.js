import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONTRACT_RISK_PROFILES,
  EXECUTION_CONTRACTS,
  EXECUTION_MODE_ORDER,
  MODEL_TIER_BY_CONTRACT,
  buildConfigContracts,
} from '../../src/core/executionContracts.js';
import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);

/**
 * route-task.mjs is a shipped standalone CLI that cannot import from src/, so it keeps a
 * literal copy of the contract tables. This extracts an object literal by brace counting
 * so the copy can be locked to the canonical tables — the local-build completionEvidence
 * drift that motivated this module is the failure mode these tests exist to prevent.
 */
function extractObjectLiteral(source, marker) {
  const markerIndex = source.indexOf(marker);
  if (markerIndex === -1) return null;
  const openBrace = source.indexOf('{', markerIndex);
  if (openBrace === -1) return null;
  let depth = 0;
  for (let i = openBrace; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return new Function(`return (${source.slice(openBrace, i + 1)});`)();
      }
    }
  }
  return null;
}

const routeTaskSource = fs.readFileSync(abs('templates/.claude/ukit/index/route-task.mjs'), 'utf8');
const taskRoutingSource = fs.readFileSync(abs('src/index/taskRouting.js'), 'utf8');
const templateConfig = JSON.parse(fs.readFileSync(abs('templates/ukit/storage/config.json'), 'utf8'));

describe('canonical execution contract tables', () => {
  it('covers the seven execution modes in the canonical order', () => {
    expect(EXECUTION_MODE_ORDER).toEqual([
      'tiny-fix',
      'local-fix',
      'local-build',
      'find-cause',
      'shared-edit',
      'map-impact',
      'review-release',
    ]);
    expect(Object.keys(EXECUTION_CONTRACTS).sort()).toEqual([...EXECUTION_MODE_ORDER].sort());
  });

  it('maps every mode to a model tier', () => {
    expect(Object.keys(MODEL_TIER_BY_CONTRACT).sort()).toEqual([...EXECUTION_MODE_ORDER].sort());
  });

  it('maps every mode to a risk profile', () => {
    expect(Object.keys(CONTRACT_RISK_PROFILES).sort()).toEqual([...EXECUTION_MODE_ORDER].sort());
  });
});

describe('route-task.mjs contract copy stays locked to the canonical tables', () => {
  const shipped = extractObjectLiteral(routeTaskSource, 'const contracts = {');

  it('finds the literal contracts table in route-task.mjs', () => {
    expect(shipped).toBeTruthy();
  });

  it('defines exactly the canonical modes', () => {
    expect(Object.keys(shipped).sort()).toEqual([...EXECUTION_MODE_ORDER].sort());
  });

  for (const mode of EXECUTION_MODE_ORDER) {
    it(`${mode} equals the canonical contract plus its model tier`, () => {
      expect(shipped[mode]).toEqual({
        modelTier: MODEL_TIER_BY_CONTRACT[mode],
        ...EXECUTION_CONTRACTS[mode],
      });
    });
  }
});

describe('route-task.mjs risk-profile copy stays locked to CONTRACT_RISK_PROFILES', () => {
  const shipped = extractObjectLiteral(routeTaskSource, 'const policyByMode = {');

  it('finds the literal risk-profile table in route-task.mjs', () => {
    expect(shipped).toBeTruthy();
  });

  it('equals the canonical risk profiles', () => {
    expect(shipped).toEqual(CONTRACT_RISK_PROFILES);
  });
});

describe('config contract defaults derive from the canonical tables', () => {
  it('buildConfigContracts strips runtime-only bookkeeping keys', () => {
    const configContracts = buildConfigContracts();
    expect(configContracts['local-build'].completionEvidence).toBeUndefined();
    expect(configContracts['map-impact'].mirrorConsistencyRequired).toBeUndefined();
    expect(configContracts['local-build'].modelTier).toBeUndefined();
    expect(configContracts['local-build'].postEditReviewPolicy).toBe('sidecar-non-blocking');
  });

  it('template config.json contracts equal buildConfigContracts()', () => {
    expect(templateConfig.orchestration.contracts).toEqual(buildConfigContracts());
  });

  it('runtimeConfig defaults equal buildConfigContracts()', () => {
    expect(buildDefaultRuntimeConfig().orchestration.contracts).toEqual(buildConfigContracts());
  });
});

describe('in-process routing consumes the canonical module', () => {
  it('taskRouting.js imports the shared tables', () => {
    expect(taskRoutingSource).toMatch(
      /import\s*\{[^}]*EXECUTION_CONTRACTS[^}]*\}\s*from\s*'\.\.\/core\/executionContracts\.js';/
    );
  });

  it('taskRouting.js no longer carries its own literal contract table', () => {
    expect(taskRoutingSource.includes('const contracts = {')).toBe(false);
  });
});
