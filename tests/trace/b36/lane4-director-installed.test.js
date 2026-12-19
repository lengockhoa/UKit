// @test-size large — honest resource profile: the real installed-consumer harness (npm pack of
// this worktree, `npm i -g` into an isolated prefix + isolated HOME), a real `ukit install` run
// into a disposable git project, and real installed-CLI drives (`ukit install` twice, `ukit
// status`). The gap for V5-05:002 names an "installed-consumer test of the stated behaviour" as
// the honest cure, so the row is closed on a real installed copy, not on the worktree sources.
// Well above the integration nominal — the npm pack + global install alone exceed it.
//
// b36 lane 4, V5-05:002 (pool-plan §Lane 4): keep Director on Claude Code with model null and
// route each assignment using live eligibility, preserved presets, and evidence-based effort —
// driven through the INSTALLED consumer: the installed status output, the installed tier-lane
// modules over the real V3 route corpus, the installed seeded presets, and the evidence-based
// effort fields on real lanes.
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as repoContracts from '../../../template_project/.claude/ukit/index/execution-contracts.mjs';
import { V3_ROUTE_CORPUS } from '../../../tests/fixtures/v3RouteCorpus.js';
import {
  disposeInstalled, driveRecord, ensureInstalled, envOf, expectGapTie, expectRowIdentity, makeProject, runInstalled,
} from './lane4-helpers.mjs';

describe('b36 lane 4 — V5-05:002 installed Director routing (installed consumer)', () => {
  let ctx = null;
  beforeAll(async () => { ctx = await ensureInstalled(); }, 600_000);
  afterAll(() => disposeInstalled());

  it('V5-05:002 — "Your task is to keep Director on Claude Code with model null and route each assignment using live eligibility, preserved presets, and evidence-based effort." (installed consumer)', { timeout: 420_000 }, async () => {
    expectRowIdentity('V5-05', '002');
    expectGapTie('V5-05', '002', 'V5-05:002');
    const project = makeProject(ctx.base, 'proj-director');

    // Real installed consumer: the packed artifact installs into a real project.
    const install = runInstalled(ctx, project.root, ['install'], { timeout: 300_000 });
    expect(install.status, `ukit install failed: ${String(install.stderr).slice(-400)}`).toBe(0);

    // Director stays on Claude Code with model null — observed on the installed status drive
    // (model null renders as "model host default").
    const status = runInstalled(ctx, project.root, ['status'], { timeout: 120_000 });
    expect(status.status, `ukit status failed: ${String(status.stderr).slice(-400)}`).toBe(0);
    const directorLine = /Director:[^\n]*/.exec(status.stdout)?.[0];
    expect(directorLine, 'the installed status prints a Director line').toBeTruthy();
    expect(directorLine).toMatch(/Director:\s*claude-code \/ model host default/);
    const installedConfig = JSON.parse(fs.readFileSync(path.join(project.root, '.ukit', 'storage', 'config.json'), 'utf8'));
    expect(installedConfig.orchestration.director, 'Director engine/model null preserved in the installed config').toEqual({ engine: 'claude-code', model: null });

    // Live eligibility: every corpus assignment routes through the INSTALLED modules — the tier
    // and lane are computed per assignment from the real seeded registry, not canned.
    const installedTierLane = await import(pathToFileURL(path.join(project.root, '.claude', 'ukit', 'index', 'tier-lane.mjs')).href);
    const installedContracts = await import(pathToFileURL(path.join(project.root, '.claude', 'ukit', 'index', 'execution-contracts.mjs')).href);
    const laneShapes = new Set();
    for (const c of V3_ROUTE_CORPUS) {
      const contract = installedContracts.buildExecutionContract(c.expectedMode);
      const resolved = installedContracts.resolveModelTier({
        executionMode: c.expectedMode,
        riskFloor: { floor: c.expectedRiskFloor },
        hostCapabilities: { canBindModel: true, canBindEffort: true },
      });
      const lane = installedTierLane.buildTierLane({
        modelTier: resolved.tier, mainTier: null,
        delegationPolicy: contract?.delegationPolicy ?? null,
        executionMode: c.expectedMode, riskHigh: c.expectedRiskFloor === 'high-risk',
      });
      // Live eligibility: a lane is built exactly where a cost tier resolves; informational
      // assignments resolve no tier and therefore no lane — never a canned one.
      if (lane) {
        expect(lane.tier, `${c.name}: the lane rides the resolved tier`).toBe(resolved.tier);
        laneShapes.add(JSON.stringify({ tier: lane.tier, defaultLane: lane.defaultLane ?? null, delegationRequired: lane.delegationRequired ?? null, hasInstruction: Boolean(lane.instruction) }));
      } else {
        expect(resolved.tier, `${c.name}: no lane only where no cost tier resolves`).toBeNull();
      }
    }
    expect(laneShapes.size, 'the corpus exercises distinct live lane shapes').toBeGreaterThanOrEqual(3);

    // Preserved presets: the installed seeded registry is byte-identical to the shipped source,
    // and the installed config carries exactly the stripped preset view.
    expect(JSON.stringify(installedContracts.EXECUTION_CONTRACTS)).toBe(JSON.stringify(repoContracts.EXECUTION_CONTRACTS));
    expect(JSON.stringify(installedContracts.MODEL_TIER_BY_CONTRACT)).toBe(JSON.stringify(repoContracts.MODEL_TIER_BY_CONTRACT));
    expect(installedConfig.orchestration.contracts).toEqual(installedContracts.buildConfigContracts());

    // Evidence-based effort: complexity evidence raises High on the dispatch-only binding; risk
    // never does.
    const evidenced = installedContracts.resolveModelTier({ executionMode: 'tiny-fix', complexityEvidence: true, hostCapabilities: { canBindModel: true, canBindEffort: true } });
    expect(evidenced.effort).toBe('high');
    const evidenceLane = installedTierLane.buildTierLane({ modelTier: 'code', mainTier: 'smart', delegationPolicy: 'disallow', executionMode: 'tiny-fix', complexityHigh: true });
    expect(evidenceLane.effort).toBe('high');
    expect(evidenceLane.effortBinding).toBe('dispatch-param-only');
    const riskOnlyLane = installedTierLane.buildTierLane({ modelTier: 'code', mainTier: 'smart', delegationPolicy: 'disallow', executionMode: 'tiny-fix', riskHigh: true });
    expect(riskOnlyLane.effort).toBeUndefined();

    // The recorded drive contract (446): real environment, invocation, expected, observed, terminal.
    const rec = driveRecord({
      drive: 'installed-director-routing',
      environment: envOf(project.root),
      invocation: ['ukit', 'status'],
      expected: 'Director stays on Claude Code with model null; the seeded registry routes each assignment live',
      observed: { directorLine, corpusCases: V3_ROUTE_CORPUS.length, distinctLaneShapes: laneShapes.size },
      terminal: { exitCode: status.status },
    });
    expect(rec.environment.platform).toBe(process.platform);
    expect(rec.terminal.exitCode).toBe(0);
  });
});
