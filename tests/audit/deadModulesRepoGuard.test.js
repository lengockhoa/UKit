import { describe, it, expect } from 'vitest';
import { analyze } from '../../scripts/audit/dead-modules.mjs';

// Every src/ module must be reachable from production entry points (bin, scripts, template_project,
// manifests). Modules referenced only by tests must be allow-listed here WITH a reason.
const TEST_ONLY_ALLOWLIST = {
  'src/index/crossCheckMatrix.js': 're-export shim of shipped cross-check-matrix.mjs; pinned by crossCheckParity test',
  'src/index/piStatusModel.js': 're-export shim of shipped pi-status-model.mjs',
  'src/core/experiments/scorecard.js': 'loaded by scripts/audit/instruction-audit.mjs via path.join dynamic import the walker cannot follow',
  'src/index/importResolution.js': 'target of UVE shadow mutation M4 (scripts/bench/uve-shadow.mjs); repo-only, not packaged',
  'src/index/sensitivePath.js': 'gold/blind index retrieval target; repo-only, not packaged',
};

describe('repo dead-module guard', () => {
  const r = analyze();

  it('has no src/ module unreachable from any entry point', () => {
    expect(r.unreachable).toEqual([]);
  });

  it('has no new test-only src/ module outside the reasoned allow-list', () => {
    const unexpected = r.testOnly.filter((f) => !TEST_ONLY_ALLOWLIST[f]);
    expect(unexpected).toEqual([]);
  });

  it('keeps the allow-list free of stale entries', () => {
    const stale = Object.keys(TEST_ONLY_ALLOWLIST).filter((f) => !r.testOnly.includes(f));
    expect(stale).toEqual([]);
  });
});
