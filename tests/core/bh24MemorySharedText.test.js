import { describe, expect, it } from 'vitest';

import { mapLegacySources } from '../../src/core/memory/migrateMapping.js';

const RULE = 'Viết chú thích bằng tiếng Việt';
const project = (id) => ({ id, file: `${id}.json`, content: { id, conventions: [RULE], updatedAt: 1 } });
const map = (ids, options = {}) => mapLegacySources({ projects: ids.map(project) }, { now: 1, ...options }).records;

describe('two legacy projects holding the same text', () => {
  it('keeps both, and leaves the first id and fingerprint as they were', () => {
    const both = map(['api', 'web']);
    expect(both.map((r) => r.project_id)).toEqual(['api', 'web']);
    expect(new Set(both.map((r) => r.source_fingerprint)).size).toBe(2);
    expect(both[0]).toEqual(map(['api'])[0]);
    expect(map(['api', 'web'])).toEqual(both);
  });

  it('gives each project the same id when the store was filled by an earlier partial run', () => {
    const [web] = map(['web']);
    const rerun = map(['api', 'web'], { existing: [web] });
    expect(rerun[1].id).toBe(web.id);
    expect(rerun[0].id).not.toBe(web.id);
  });

  it('does not bring a purged text back through the second project', () => {
    const [api] = map(['api']);
    expect(map(['api', 'web'], { tombstones: [{ id: api.id, fingerprint: api.source_fingerprint }] })).toEqual([]);
  });
});
