// Synthetic shadow-evidence ledger for gate tests (schema 2). Real evidence lives in docs/release/uve-evidence/.
import fs from 'node:fs';
import path from 'node:path';
import { rulesHash, ledgerDir, prebuildKey, SHADOW_MISS_RULE } from '../../template_project/.claude/ukit/index/uve.mjs';

export const KINDS = ['shared-core', 'contract', 'fixture', 'test-discovery-config', 'function'];
export const cmp = (id, category, over = {}) => ({ id, category, kind: `${category}-edit`, file: `src/f${id}.js`, authority: 'native-impact', universe: 100, accountingEqual: true,
  selected: 40, detected: id % 2 === 0, failingTests: id % 2 === 0 ? ['tests/a.test.js'] : [], falseNegatives: [], ...over });
export const goodResults = (n = 24) => Array.from({ length: n }, (_, i) => cmp(i + 1, KINDS[i % KINDS.length]));
export function writeShadow(root, results, { name = 'shadow-test.json', over = {} } = {}) {
  const dir = ledgerDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const rec = { schema: 2, kind: 'uve-shadow', platform: prebuildKey(), rulesHash: rulesHash(), missRule: SHADOW_MISS_RULE, snapshot: { head: 'a'.repeat(40), tree: 'b'.repeat(40), clean: true }, universe: 100, results, ...over };
  fs.writeFileSync(path.join(dir, name), `${JSON.stringify(rec)}\n`);
  return path.join(dir, name);
}
