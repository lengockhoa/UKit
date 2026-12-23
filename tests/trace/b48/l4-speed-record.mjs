// The speed journey captures (scripts/e2e/v5-b48-speed-journey.mjs), what was expected of them beforehand and what the slice changed.
import { spawnSync } from 'node:child_process';
import { baselineRecord } from '../../../scripts/bench/speed-compare.mjs';
import { REPO, json } from './l4-memory-drive.mjs';

const E = (n) => json(`docs/release/evidence/v5-b48-l4-${n}.json`);
export const R = E('speed-journey'); export const Q = E('loop-journey'); export const X = E('speed-expectations'); export const CHG = E('speed-change-record');
export const S = R.scenarios; export const G = S.suite; export const K = S.tasks; export const N = S.native; export const M = S.mission; export const D = S.delivery.runs; export const V = S.live; export const L = Q.scenarios.loop;
export const LV = [1, 4, 8]; export const ARMS = ['prev', 'cand']; export const VER = { prev: '5.2.83', cand: R.candidate.version };
export const med = (l) => [...l].sort((a, b) => a - b)[l.length >> 1]; export const range = (l) => [Math.min(...l), Math.max(...l)]; export const num = Number.isFinite; export const uniq = (l) => [...new Set(l)];
export const suiteRuns = LV.flatMap((n) => ARMS.flatMap((a) => G.levels[n][a].map((r) => ({ n, a, ...r }))));
/** The highest number of rows running at one moment. */
export const overlap = (rows, from = 'runStartedMs', to = 'endMs') => Math.max(...rows.map((r) => rows.filter((x) => x[from] <= r[from] && x[to] > r[from]).length));
export const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 1e8 }); export const known = (c) => git('cat-file', '-e', `${c}^{commit}`).status === 0;
export const at = (p) => p.split('.').reduce((o, k) => o?.[k], { speed: R, loop: Q });
/** Recorded runs of one arm as a baseline record of the comparison rules. */
export const asRecord = (arm, runs, over = {}) => baselineRecord({
  workload: { command: runs[0].command, testScope: `${runs[0].files} files, ${runs[0].cases} cases`, inputFixture: runs[0].casesSha, outputObligations: ['PASS', 'the same case ids'] },
  selectedChecks: ['suite'], acceptedEvidence: [{ check: 'suite', ref: runs.map((r) => r.runId).join(' '), ok: runs.every((r) => r.verdict === 'PASS' && r.exit === 0) }],
  provenance: arm === 'cand' ? { commit: R.candidate.commit, candidate: R.candidate.sha256 } : { commit: 'npmjs 5.2.83', candidate: R.comparator.sha256 },
  cacheState: 'warm', operationRef: runs.map((r) => r.runId).join(' '), host: { os: R.host.os, node: R.host.node, cpuModel: R.host.cpuModel }, config: { workers: runs[0].workers }, samplesMs: runs.map((r) => r.ms), observation: 'live', ...over });
