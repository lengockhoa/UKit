// Shadow quality-comparison harness (G5 / TASK-004, G5-FR06).
// Pure replay: re-runs recorded evidence inputs through the completion-evidence
// gate and compares against the recorded ledger evaluateCompletion() result.
// No ledger writes, no VM spawns, no model calls — the gate evaluator is
// injected (defaults to a dynamic import of ./completionGate.js so this module
// lands safely when TASK-003 ships in the same wave).
//
// Ledger verdict semantics (template_project/.claude/ukit/runtime/execution-ledger.mjs):
//   complete:true        → released (all evidence satisfied)
//   continue:true        → blocked (unfinished work keeps recovering)
//   continue:false (loud release, no complete flag) → released
// Gate verdict semantics (SPEC §4):
//   PASS → released; MORE_EVIDENCE | FIX_REQUIRED | FAILED → blocked.
// Comparison kinds:
//   agree        — both released or both blocked
//   stricter     — ledger released where the gate blocks (counted as
//                  falsePassBlocks: a ledger release the gate would have held)
//   looser       — gate released where the ledger blocked
//   unverifiable — recorded data insufficient; never guessed.

export const VERDICT_KINDS = Object.freeze(['agree', 'stricter', 'looser', 'unverifiable']);

const BLOCKING_VERDICTS = new Set(['MORE_EVIDENCE', 'FIX_REQUIRED', 'FAILED']);

function gateReleased(verdict) {
  return verdict === 'PASS';
}

// Ledger released = explicit completion OR a loud release without continuation.
// `continue` must be a boolean; `complete` is optional.
function ledgerVerdict(ledger) {
  if (ledger == null || typeof ledger !== 'object') return null;
  if (typeof ledger.continue !== 'boolean') return null;
  const released = ledger.complete === true || ledger.continue === false;
  return { complete: ledger.complete === true, continue: ledger.continue, released };
}

async function defaultEvaluator(evidence) {
  const mod = await import('./completionGate.js');
  return mod.evaluateCompletionEvidence(evidence);
}

function freezeRow(row) {
  return Object.freeze({ ...row, ledger: Object.freeze({ ...row.ledger }) });
}

export async function runQualityShadow({ fixtures, evaluator } = {}) {
  const evaluate = typeof evaluator === 'function' ? evaluator : defaultEvaluator;
  const list = Array.isArray(fixtures) ? fixtures : [];

  const rows = [];
  const summary = { total: 0, agreements: 0, disagreements: 0, falsePassBlocks: 0, unverifiable: 0 };

  for (const fx of list) {
    const id = fx && fx.id != null ? String(fx.id) : `fixture-${rows.length}`;
    const ledgerV = ledgerVerdict(fx && fx.ledger);
    const evidence = fx && fx.evidence;

    let verdict = null;
    let evalOk = evidence != null;
    if (evalOk) {
      try {
        const result = await evaluate(evidence);
        verdict = result && typeof result.verdict === 'string' ? result.verdict : null;
        evalOk = verdict === 'PASS' || BLOCKING_VERDICTS.has(verdict);
      } catch {
        evalOk = false;
      }
    }

    let row;
    if (!evalOk || ledgerV === null) {
      row = freezeRow({
        id,
        gate: 'unverifiable',
        ledger: { complete: ledgerV ? ledgerV.complete : false, continue: ledgerV ? ledgerV.continue : false },
        agreement: false,
        kind: 'unverifiable',
      });
      summary.unverifiable += 1;
    } else {
      const released = gateReleased(verdict);
      let kind;
      let agreement;
      if (released === ledgerV.released) {
        kind = 'agree';
        agreement = true;
      } else {
        kind = ledgerV.released ? 'stricter' : 'looser';
        agreement = false;
      }
      row = freezeRow({
        id,
        gate: verdict,
        ledger: { complete: ledgerV.complete, continue: ledgerV.continue },
        agreement,
        kind,
      });
      if (agreement) {
        summary.agreements += 1;
      } else {
        summary.disagreements += 1;
        if (kind === 'stricter') summary.falsePassBlocks += 1;
      }
    }

    rows.push(row);
    summary.total += 1;
  }

  return { rows: Object.freeze(rows), summary: Object.freeze(summary) };
}
