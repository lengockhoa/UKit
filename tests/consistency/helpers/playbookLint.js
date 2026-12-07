import fs from 'node:fs';
import path from 'node:path';

export const TRUNCATION_MARKER = '[…truncated';
const YARN_BUILTINS = new Set(['add', 'install', 'run', 'test', 'why', 'dlx']);
const PATH_PREFIX = /^(src|scripts|tests|docs|template_project|template_user|manifests)\//;

// (a) delivery: every numbered step + Reply: line survives readPlaybookBody untruncated.
export function checkDeliveredBody({ file, raw, body, cap }) {
  const problems = [];
  const source = String(raw).replace(/\r\n/g, '\n');
  const steps = source.split('\n').filter((l) => /^\d+\. /.test(l));
  const hasReply = /^Reply:/m.test(source);
  const lost = steps.filter((l) => !String(body ?? '').includes(l));
  if (body == null) problems.push(`playbook ${file} produced no delivered body`);
  if (body != null && body.includes(TRUNCATION_MARKER)) problems.push(`playbook ${file} body is truncated (${body.length} chars vs cap ${cap}); lost steps: ${lost.length ? lost.map((l) => l.slice(0, 40)).join(' | ') : 'none (tail cut)'}`);
  else if (lost.length) problems.push(`playbook ${file} lost steps in delivery (${String(body).length} chars vs cap ${cap}): ${lost.join(' | ')}`);
  if (hasReply && !/^Reply:/m.test(String(body ?? ''))) problems.push(`playbook ${file} lost its Reply: line in delivery`);
  return problems;
}

// (b) references: backticked repo paths exist; `yarn <script>` is a package.json script.
export function checkPlaybookReferences({ file, text, repoRoot, scripts }) {
  const problems = [];
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    const token = m[1].trim();
    const first = token.split(/\s+/)[0];
    if (PATH_PREFIX.test(first) && /\.[A-Za-z0-9]+$/.test(first) && !/[<>*{}]/.test(first)) {
      if (!fs.existsSync(path.join(repoRoot, first))) {
        problems.push(`playbook ${file} references ${first} which does not exist — fix the playbook or restore the producer`);
      }
    }
    const y = /^yarn\s+([a-z][\w:-]*)/.exec(token);
    if (y && !YARN_BUILTINS.has(y[1]) && !(y[1] in scripts)) {
      problems.push(`playbook ${file} references yarn ${y[1]} which does not exist — fix the playbook or restore the producer`);
    }
  }
  return problems;
}
