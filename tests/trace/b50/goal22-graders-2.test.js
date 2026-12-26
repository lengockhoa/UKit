// Goal 22: the graders of the recorded sessions refuse an empty report.
import { describe, expect, it } from 'vitest';
import { CASES, of } from './_goal22-runs.mjs';

describe('Goal 22: the graders refuse an empty report', () => {
  it.each(['s03', 's06', 's10', 's16', 's21', 's23', 's25', 's26', 's29', 's30a', 's30b', 's31', 's32', 's34'])('%s: an empty report is not accepted', (id) => {
    for (const r of of(id)) expect(Boolean(CASES[id].good({ ...r, reply: 'Done.', askedText: null, asked: false }))).toBe(false);
  });
});
