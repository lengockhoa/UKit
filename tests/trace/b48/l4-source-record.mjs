// The source journey capture (scripts/e2e/v5-b48-source-journey.mjs), what was expected of it beforehand and what the slice changed.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { REPO, json } from './l4-memory-drive.mjs';

export const R = json('docs/release/evidence/v5-b48-l4-source-journey.json'); export const X = json('docs/release/evidence/v5-b48-l4-source-expectations.json'); export const CHG = json('docs/release/evidence/v5-b48-l4-speed-source-change-record.json');
export const S = R.scenarios; export const L = S.lab.cand; export const W = S.worktree.cand; export const E = S.edit.cand; export const U = S.update; export const V = S.live; export const M = S.mission.cand; export const F = S.speed;
export const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 1e8 }); export const known = (c) => git('cat-file', '-e', `${c}^{commit}`).status === 0;
/** The digest a shipped index or runtime module has at a commit, or null when this clone does not hold the commit. */
export const digestAt = (c, m) => (known(c) ? createHash('sha256').update(spawnSync('git', ['show', `${c}:template_project/.claude/ukit/${m}`], { cwd: REPO, maxBuffer: 1e8 }).stdout).digest('hex') : null);
export const hit = (q) => (q.hits[0] ? `${q.hits[0].file}:${q.hits[0].line}` : null); export const med = (l) => [...l].sort((a, b) => a - b)[l.length >> 1]; export const range = (l) => [Math.min(...l), Math.max(...l)];
export const at = (p) => p.split('.').reduce((o, k) => o?.[k], R);
