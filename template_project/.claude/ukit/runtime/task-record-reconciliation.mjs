// Conservative task-record comparison only. Evidence must be independently loaded and
// authenticated by the caller; this function grants neither completion nor cleanup.
import crypto from 'node:crypto';

const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
const fail = (reason) => { throw new Error(reason); };
const statusLine = /^- Status: `([^`\r\n]+)`\r?$/gm;
// The verdict is the word on its own line; the next line counts only when it is a verdict word, so an empty
// "VERDICT:" placeholder never takes the following heading for its value.
const verdicts = (text) => [...text.matchAll(/^VERDICT:(?:[^\S\r\n]*|\s*(?=(?:APPROVED|CHANGES|REJECT|BLOCK|PASS|FAIL)))([^\s][^\r\n]*)/gm)].map((m) => m[1].trim());

export function reconcileTaskRecord(source, destination, proof, evidence) {
  if (typeof source !== 'string' || typeof destination !== 'string' || !proof || !(evidence instanceof Map)) fail('invalid-proof');
  const srcStatus = [...source.matchAll(statusLine)];
  const dstStatus = [...destination.matchAll(statusLine)];
  if (srcStatus.length !== 1 || dstStatus.length !== 1) fail('status-ambiguous');
  let preserved = source;
  let status = null;
  if (srcStatus[0][1] !== dstStatus[0][1]) {
    const p = proof.status;
    // This narrow repair may retain a blocked integration, never promote delivery.
    if (!p || p.before !== srcStatus[0][1] || p.after !== dstStatus[0][1] || p.after !== 'blocked') fail('status-unsupported');
    const ev = evidence.get(p.evidence);
    if (typeof ev !== 'string' || !ev.includes(dstStatus[0][0])) fail('status-evidence-missing');
    preserved = source.slice(0, srcStatus[0].index) + dstStatus[0][0] + source.slice(srcStatus[0].index + srcStatus[0][0].length);
    status = { ...p };
  }
  // All source bytes other than the separately evidenced status MUST be preserved.
  // That includes requirements, AC, dependencies, executor reports and old verdicts.
  if (!destination.startsWith(preserved)) fail('protected-content-changed');
  const additions = proof.additions;
  if (!Array.isArray(additions) || additions.map((p) => p.text).join('') !== destination.slice(preserved.length)) fail('unexplained-addition');
  const knownVerdicts = new Set(verdicts(source));
  const checked = [];
  for (const p of additions) {
    if (!p || typeof p.text !== 'string' || !p.text.trim()) fail('invalid-addition');
    const ev = evidence.get(p.evidence);
    if (typeof ev !== 'string' || !ev.includes(p.text)) fail('addition-evidence-missing');
    const headings = [...p.text.matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) => m[1]);
    if (!/^\s*#{1,6}\s/.test(p.text)) fail('metadata-section-unsupported');
    if (!headings.length || headings.some((h) => !/^(?:Reviewer Verdict|Recovery (?:evidence|persistence|integration debt)|Owner-bound integration blocker)(?:\s|$)/.test(h))) fail('metadata-section-unsupported');
    for (const v of verdicts(p.text)) {
      if (knownVerdicts.size && !knownVerdicts.has(v)) fail('verdict-changed');
      knownVerdicts.add(v);
    }
    checked.push({ sha256: sha(p.text), evidence: p.evidence });
  }
  return { kind: 'history-progression', sourceSha256: sha(source), destinationSha256: sha(destination), protectedSha256: sha(preserved), status, additions: checked, completion: false, cleanupEligible: false };
}
