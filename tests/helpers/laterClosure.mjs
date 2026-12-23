// An item that an earlier batch left open may be closed only by proof that did not exist then:
// at least one cited test must live in the folder of a LATER batch (tests/trace/b<N>/) and exist.
import fs from 'node:fs';
import path from 'node:path';

export function laterProof(root, ledger, req, batch) {
  return (req?.evidence ?? []).map((k) => ledger.refs[k] ?? '').filter((ref) => {
    const m = /^test:(tests\/trace\/b(\d+)\/[^#]+)#/.exec(ref);
    return m && Number(m[2]) > batch && fs.existsSync(path.join(root, m[1]));
  });
}
