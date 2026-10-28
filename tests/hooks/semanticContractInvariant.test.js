import { it, expect } from 'vitest';
import * as engine from '../../template_project/.claude/ukit/index/publication-intent.mjs';

it('binds semantic identity to exact prompt, target and task', () => {
  const input = { promptText: 'Implement src/parser.js.', targetFile: 'src/parser.js', taskInstanceId: 'owned' };
  const first = engine.semanticContractIdentity(input);
  expect(engine.semanticContractIdentity(input)).toEqual(first);
  expect(engine.semanticContractIdentity({ ...input, taskInstanceId: 'other' })).not.toEqual(first);
  expect(engine.semanticContractIdentity({ ...input, promptText: 'Run git push.' })).not.toEqual(first);
  expect(engine.semanticContractIdentity({ ...input, targetFile: 'src/other.js' })).not.toEqual(first);
});

it('reports same-input engine disagreement without inventing operation debt', () => {
  const input = { promptText: 'Implement src/parser.js.', taskInstanceId: 'owned' };
  const stored = { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] };
  const fresh = { taskKind: 'MIXED', completionEvidence: [...stored.completionEvidence, 'operation-verification'] };
  const identity = engine.semanticContractIdentity(input);
  const result = engine.compareSemanticContracts({ stored, fresh, previousIdentity: identity, identity });
  expect(result.status).toBe('invariant-violation');
  expect(result.stored).toEqual(stored);
  expect(result.rederived).toEqual(fresh);
  expect(result.identity).toEqual(identity);
});

it('distinguishes attributable engine migration from same-version disagreement', () => {
  const identity = engine.semanticContractIdentity({ promptText: 'Review only.', taskInstanceId: 'owned' });
  const result = engine.compareSemanticContracts({ stored: { taskKind: 'CODE_IMPLEMENTATION' }, fresh: { taskKind: 'READ_ONLY' },
    previousIdentity: { ...identity, engineVersion: 'older-engine' }, identity });
  expect(result.status).toBe('engine-migration');
});
