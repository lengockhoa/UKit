// scorecard.js — experiment scorecard emitter + pure A/B/C pruning rule.
// emitExperimentScorecard restores the FR-023 verdict contract; applyPruningRule
// picks the smallest guidance arm that is not measurably worse.

const SCORECARD_VERDICTS = new Set(['net-gain', 'neutral', 'negative']);

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function nonEmptyString(v) {
  return typeof v === 'string' && v.trim() !== '';
}

/**
 * @param {{experimentId: string, taskClass?: string, baselineRef?: string,
 *   deltas?: {quality,rework,latency,calls}, verdict: string,
 *   fixtureIds?: string[], armAssignment?: Record<string,string>,
 *   armScores?: Record<string,number>}} record
 */
export function emitExperimentScorecard(record = {}) {
  if (!isPlainObject(record) || !nonEmptyString(record.experimentId)) {
    throw new TypeError('scorecard record.experimentId must be a non-empty string.');
  }
  if (!SCORECARD_VERDICTS.has(record.verdict)) {
    throw new TypeError(`scorecard verdict must be one of ${[...SCORECARD_VERDICTS].join('|')}.`);
  }
  if (record.fixtureIds !== undefined
    && (!Array.isArray(record.fixtureIds) || !record.fixtureIds.every(nonEmptyString))) {
    throw new TypeError('scorecard fixtureIds must be an array of non-empty strings.');
  }
  if (record.armAssignment !== undefined) {
    const a = record.armAssignment;
    if (!isPlainObject(a) || !Object.entries(a).every(([k, v]) => nonEmptyString(k) && nonEmptyString(v))) {
      throw new TypeError('scorecard armAssignment must map non-empty strings to non-empty strings.');
    }
  }
  if (record.armScores !== undefined) {
    const sc = record.armScores;
    if (!isPlainObject(sc) || !Object.entries(sc).every(([k, v]) => nonEmptyString(k) && typeof v === 'number' && Number.isFinite(v))) {
      throw new TypeError('scorecard armScores must map arm names to finite numbers.');
    }
  }
  const deltas = isPlainObject(record.deltas) ? record.deltas : {};
  // A net-gain is promotable only with the scored comparison behind it:
  // fixture IDs, the recorded arm assignment and a score per arm (>= 2 arms).
  const missing = [];
  if (!record.fixtureIds?.length) missing.push('fixtureIds');
  if (!record.armAssignment || Object.keys(record.armAssignment).length < 2) missing.push('armAssignment');
  if (!record.armScores || Object.keys(record.armScores).length < 2) missing.push('armScores');
  const promotionEligible = record.verdict === 'net-gain' && missing.length === 0;
  const card = {
    experimentId: record.experimentId,
    taskClass: record.taskClass ?? null,
    baselineRef: record.baselineRef ?? null,
    deltas: {
      quality: Number(deltas.quality ?? 0),
      rework: Number(deltas.rework ?? 0),
      latency: Number(deltas.latency ?? 0),
      calls: Number(deltas.calls ?? 0),
    },
    verdict: record.verdict,
  };
  if (record.fixtureIds !== undefined) card.fixtureIds = [...record.fixtureIds];
  if (record.armAssignment !== undefined) card.armAssignment = { ...record.armAssignment };
  if (record.armScores !== undefined) card.armScores = { ...record.armScores };
  const out = { ...card, promotionEligible, disposition: promotionEligible ? 'maintainer-review' : 'stay-disabled' };
  if (record.verdict === 'net-gain' && missing.length) out.unscored = missing;
  return out;
}

function median(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (nums.length === 0) return null;
  const mid = nums.length >> 1;
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

/**
 * @param {Array<{task:string,arm:string,rep:number,valid:boolean,probesPass:boolean,
 *   score:number|null,tokens?:number,costUsd?:number,durationMs?:number}>} results
 * @param {{armOrder?:string[],margin?:number,minValid?:number,minPass?:number}} [rule]
 */
export function applyPruningRule(results, rule = {}) {
  if (!Array.isArray(results)) throw new TypeError('results must be an array.');
  const r = {
    armOrder: Array.isArray(rule.armOrder) && rule.armOrder.length ? [...rule.armOrder] : ['C', 'B', 'A'],
    margin: rule.margin ?? 2,
    minValid: rule.minValid ?? 2,
    minPass: rule.minPass ?? 2,
  };
  const tasks = [...new Set(results.map((x) => x.task))];
  const perTask = {};
  for (const task of tasks) {
    const cells = {};
    for (const arm of r.armOrder) {
      const runs = results.filter((x) => x.task === task && x.arm === arm);
      // One valid attempt per replicate slot: duplicate rows of the same rep never count twice.
      const valid = [];
      const seenReps = new Set();
      for (const x of runs) {
        if (x.valid !== true || seenReps.has(String(x.rep))) continue;
        seenReps.add(String(x.rep));
        valid.push(x);
      }
      cells[arm] = {
        valid: valid.length,
        invalid: runs.filter((x) => x.valid !== true).length,
        duplicates: runs.filter((x) => x.valid === true).length - valid.length,
        unjudged: valid.filter((x) => typeof x.score !== 'number' || !Number.isFinite(x.score)).length,
        passes: valid.filter((x) => x.probesPass === true).length,
        medianScore: median(valid.map((x) => x.score)),
        medianTokens: median(valid.map((x) => x.tokens)),
        medianCostUsd: median(valid.map((x) => x.costUsd)),
        medianDurationMs: median(valid.map((x) => x.durationMs)),
      };
    }
    const unjudged = r.armOrder.filter((a) => cells[a].unjudged > 0);
    if (unjudged.length) {
      perTask[task] = { cells, eligible: [], winner: null, reason: `inconclusive: arm(s) ${unjudged.join(',')} have valid reps without a blind judge score` };
      continue;
    }
    const short = r.armOrder.filter((a) => cells[a].valid < r.minValid);
    if (short.length) {
      perTask[task] = { cells, eligible: [], winner: null, reason: `inconclusive: arm(s) ${short.join(',')} have < ${r.minValid} valid reps` };
      continue;
    }
    const eligible = r.armOrder.filter((a) => cells[a].passes >= r.minPass);
    if (!eligible.length) {
      perTask[task] = { cells, eligible, winner: null, reason: `inconclusive: no arm has >= ${r.minPass} probe passes` };
      continue;
    }
    let winner = eligible[0];
    for (const larger of eligible.slice(1)) {
      const s = cells[winner].medianScore;
      const l = cells[larger].medianScore;
      const scoreWin = s !== null && l !== null && l >= s + r.margin;
      const passWin = cells[larger].passes > cells[winner].passes;
      if (scoreWin || passWin) winner = larger;
    }
    perTask[task] = {
      cells,
      eligible,
      winner,
      reason: winner === eligible[0] ? 'smallest eligible arm; no larger arm clears the margin or passes more probes' : `larger arm ${winner} beats smaller on median score (+${r.margin}) or probe passes`,
    };
  }
  const entries = Object.values(perTask);
  let reason = null;
  let winner = null;
  if (tasks.length === 0) reason = 'no tasks';
  else if (entries.some((e) => e.winner === null)) reason = 'a task has no winner';
  else {
    // The overall winner must be eligible on EVERY task: a routine-task win can never
    // hide a failed mandatory probe on another workflow.
    const largest = entries.map((e) => e.winner).reduce((a, b) => (r.armOrder.indexOf(b) > r.armOrder.indexOf(a) ? b : a));
    if (entries.every((e) => e.eligible.includes(largest))) winner = largest;
    else reason = `largest per-task winner ${largest} is not eligible on every task`;
  }
  return { perTask, winner, verdict: winner ? 'decided' : 'inconclusive', reason, rule: r };
}
