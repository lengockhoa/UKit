// One project installed by this tree's bin/ukit: the owner says "go on" and repeats a request, through the installed prompt hook.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { at, world } from './l4-memory-drive.mjs';

const ASK = 'Fix the total in a.js and add a regression test for it.';
let W; let o;
beforeAll(() => {
  W = world('l4-turns-'); const p = W.install('turns'); const m = at(W.w, p); const id = 's-t';
  const n = () => { const c = JSON.parse(m.mis(id, 'close-check', '--json').stdout); return { total: c.requirements.total, open: c.unverified.length, verdict: c.verdict }; };
  const after = (t) => { m.prompt(id, t); return n(); };
  const verify = () => m.mis(id, 'verify', 'AC-1', 'test', 'node', 'ok.js', '--run', '--files', 'a.js');
  o = { first: after(ASK), goOn: ['tiếp tục', 'ok', 'go on', 'có, tiếp tục đi'].map(after), same: after(ASK) };
  fs.writeFileSync(`${p}/ok.js`, "process.exit(require('./a.js') ? 0 : 1)\n"); o.verified = verify(); o.closed = n();
  o.goOnClosed = after('tiếp tục'); o.again = after(ASK); o.more = after('tiếp theo sửa lỗi hiển thị trong b.js'); o.withOrder = after('continue with the migration of c.js');
}, 300_000);
afterAll(() => W?.close());

describe('owner turns that ask for nothing new', () => {
  it('a bare go-on and an identical repeat leave one requirement open, not one per message', () => {
    expect(o.first).toEqual({ total: 1, open: 1, verdict: 'not-closable' });
    for (const x of [...o.goOn, o.same]) expect(x).toEqual(o.first);
  });
  it('one passing run closes the work, and a later go-on does not reopen it', () => {
    expect(o.verified.exit, o.verified.out).toBe(0); expect(o.closed).toEqual({ total: 1, open: 0, verdict: 'closable' }); expect(o.goOnClosed).toEqual(o.closed);
  });
  it('the same request after its proof reopens work, and a go-on that names work is recorded', () => {
    // the old proof no longer counts and the renewed request is linked to it as its fix
    expect(o.again).toEqual({ total: 2, open: 2, verdict: 'not-closable' }); expect(o.more.total).toBe(o.again.total + 1); expect(o.withOrder.total).toBe(o.more.total + 1);
  });
});
