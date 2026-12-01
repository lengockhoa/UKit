import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { scanText, redactText } from '../../src/core/sensitiveValueScanner.js';
import { collectLaneStats } from '../../src/diagnostics/laneStats.js';
import { applyGatewayResilienceEnv } from '../../src/core/gatewayResilienceEnv.js';
import { resolveDecisionBaseUrl, resolveDecisionApiKey } from '../../src/core/gatewayProbe.js';
import { parseVerdictBlock, aggregatePanelVerdicts } from '../../src/core/reviewPanelAggregate.js';
import { parseVerdictBlock as parseVerdictBlockTwin } from '../../template_project/.claude/ukit/index/review-panel-aggregate.mjs';
import { proposeCodeFixTasks } from '../../src/learning/codeProposals.js';

let tmp;
beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-r5-'));
});
afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('round 5 bug 2: laneStats maxEvents keeps the newest rows', () => {
  it('drops the oldest events when over the cap', async () => {
    const dir = path.join(tmp, '.ukit', 'storage', 'cache');
    await fs.mkdir(dir, { recursive: true });
    const rows = [
      { lanes: { old: { hits: 1 } } },
      { lanes: { old: { hits: 1 } } },
      { lanes: { fresh: { hits: 1 } } },
      { lanes: { fresh: { hits: 1 } } },
    ];
    await fs.writeFile(path.join(dir, 'retriever-lanes.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    const res = await collectLaneStats(tmp, { maxEvents: 2 });
    expect(res.events).toBe(2);
    expect(Object.keys(res.lanes)).toEqual(['fresh']);
  });
});

describe('round 5 bug 3: applyGatewayResilienceEnv result shape', () => {
  it('non-gateway result carries migrated: []', async () => {
    const res = await applyGatewayResilienceEnv({ projectRoot: tmp, homeDir: tmp, env: {} });
    expect(res.customGateway).toBe(false);
    expect(res.migrated).toEqual([]);
  });

  it('settings-not-an-object result carries migrated: []', async () => {
    await fs.mkdir(path.join(tmp, '.claude'), { recursive: true });
    await fs.writeFile(path.join(tmp, '.claude', 'settings.json'), '[1,2]');
    const res = await applyGatewayResilienceEnv({ projectRoot: tmp, homeDir: tmp, env: { ANTHROPIC_BASE_URL: 'https://gw.test' } });
    expect(res.reason).toBe('settings JSON is not an object');
    expect(res.migrated).toEqual([]);
  });
});

describe('round 5 bug 4: decision gateway source label is per field', () => {
  it('reports ukit-config-json when the lane file lacks the field', async () => {
    const store = path.join(tmp, '.ukit', 'storage');
    await fs.mkdir(store, { recursive: true });
    await fs.writeFile(path.join(store, 'gatewayDecision.json'), JSON.stringify({ UKIT_DECISION_SCHEME: 'api-key' }));
    await fs.writeFile(path.join(store, 'config.json'), JSON.stringify({
      decisionGateway: { UKIT_DECISION_BASE_URL: 'https://cfg.test', UKIT_DECISION_API_KEY: 'cfg-key' },
    }));
    expect(resolveDecisionBaseUrl({ homeDir: tmp, env: {} }))
      .toEqual({ baseUrl: 'https://cfg.test', source: 'ukit-config-json' });
    expect(resolveDecisionApiKey({ projectRoot: null, homeDir: tmp, env: {} }).source).toBe('ukit-config-json');
  });
});

describe('round 5 bug 5: contradictory VERDICT lines fail closed', () => {
  const block = [
    '## Reviewer Verdict',
    'VERDICT: APPROVED',
    'notes',
    'VERDICT: CHANGES-REQUESTED',
  ].join('\n');

  it('most severe verdict wins', () => {
    expect(parseVerdictBlock(block).verdict).toBe('CHANGES-REQUESTED');
    expect(parseVerdictBlockTwin(block).verdict).toBe('CHANGES-REQUESTED');
  });

  it('panel does not approve', () => {
    expect(aggregatePanelVerdicts([block, block]).verdict).toBe('changes_requested');
  });
});

describe('round 5 bug 6: codeProposals denylist vs padded paths', () => {
  it('a leading-space protected path is still denied', async () => {
    const cache = path.join(tmp, '.ukit', 'storage', 'cache');
    await fs.mkdir(cache, { recursive: true });
    await fs.writeFile(path.join(cache, 'failure-patterns.json'), JSON.stringify({
      patterns: [{ signature: 'sig-pad', count: 5, sessions: 3, exitCodes: [124], files: [' src/decision/client.js'] }],
    }));
    const res = await proposeCodeFixTasks(tmp, { dryRun: true });
    expect(res.results[0].reason).toBe('denied-target');
    expect(res.created).toBe(0);
  });
});

describe('round 5 bug 7: allowlisting the bare value of a generic credential', () => {
  const value = 'Zq8vLm2Xc9Rt4Yw7Pk3N';
  const text = `password = "${value}"`;
  const digest = createHash('sha256').update(value).digest('hex');

  it('scanText honours an allowlisted bare value', () => {
    expect(scanText(text, { allowlistHashes: [digest] }).hasSecret).toBe(false);
  });

  it('redactText leaves an allowlisted bare value intact', () => {
    expect(redactText(text, { allowlistHashes: [digest] }).text).toBe(text);
  });
});
