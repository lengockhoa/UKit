// What the model lane may be called: experimental until an independent evaluation of exactly this module is on record.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { SEMANTIC_EVALUATION, recordedReadiness, semanticReadiness } from '../../../template_project/.claude/ukit/index/uve-semantic.mjs';
import { REPO } from '../b27/_uve-fixture.js';
import { add, gateway, HIDDEN, open, scene } from './l1-semantic-kit.js';

afterEach(async () => { for (const x of open.splice(0)) await x.cleanup(); });
const MODULE = createHash('sha256').update(fs.readFileSync(path.join(REPO, 'template_project/.claude/ukit/index/uve-semantic.mjs'), 'utf8')).digest('hex');
const good = { evaluator: 'someone else', author: 'the author', moduleSha256: MODULE, realHiddenDependencyCases: 20, requiredTestsLost: 0, idsOutsideCandidates: 0 };

describe('readiness of the model lane', () => {
  it('UVE:740 only a complete evaluation of this module by someone other than its author promotes the lane', () => {
    expect(semanticReadiness(good)).toEqual({ maturity: 'production', reason: null });
    for (const [bad, why] of [[null, 'no independent'], [{ ...good, evaluator: 'The Author ' }, 'is the author'], [{ ...good, evaluator: '' }, 'not named'], [{ ...good, moduleSha256: 'x' }, 'another version'],
      [{ ...good, realHiddenDependencyCases: 19 }, 'fewer than 20'], [{ ...good, requiredTestsLost: 1 }, 'was lost'], [{ ...good, idsOutsideCandidates: undefined }, 'counted']]) {
      const r = semanticReadiness(bad); expect(r.maturity, why).toBe('experimental'); expect(r.reason).toContain(why);
    }
  });

  it('UVE:740 what this repository declares about the lane is what its record allows', () => {
    const { maturity } = recordedReadiness(REPO);
    const status = /^Status: \*\*([^*]+)\*\*/m.exec(fs.readFileSync(path.join(REPO, 'docs/release/uve-semantic.md'), 'utf8'))[1];
    expect(status.startsWith('EXPERIMENTAL')).toBe(maturity === 'experimental');
    expect(fs.existsSync(path.join(REPO, SEMANTIC_EVALUATION)) || maturity === 'experimental').toBe(true);
  });

  it('UVE:740 a plan that took a suggestion says the lane is experimental, and a project that did not opt in has no lane', async () => {
    const g = await gateway(add(HIDDEN)); const p = await scene({}, { enabled: false });
    expect((await p.plan(g)).semantic).toEqual({ status: 'skipped', reason: 'disabled' }); expect(g.seen).toHaveLength(0);
    p.semantic(true); expect((await p.plan(g)).semantic).toMatchObject({ status: 'applied', maturity: 'experimental' });
    expect((await p.cli(['plan', '--changed'], g.env)).stdout).toContain('Model suggestions (experimental): 1 test(s) added');
    fs.mkdirSync(path.dirname(path.join(p.root, SEMANTIC_EVALUATION)), { recursive: true }); fs.writeFileSync(path.join(p.root, SEMANTIC_EVALUATION), JSON.stringify(good));
    expect(recordedReadiness(p.root).maturity).toBe('production');
  }, 120_000);
});
