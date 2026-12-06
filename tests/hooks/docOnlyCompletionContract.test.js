import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { classifyTaskSemantics } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

// P0-D (3.4.79) — planning/doc-only prompts were contracted as CODE_IMPLEMENTATION (Vietnamese
// "tài liệu kế hoạch", "guide", `update docs/x.md`) or as a service-runtime operation because the
// filename `docs/plans/deploy.md` read as a deploy order. They must owe only the written artifact;
// code prompts keep write+verification and deploy prompts keep operation verification.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'skill-router.sh');
const CATALOG = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');

function routeContract(prompt) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-doconly-'));
  try {
    fs.mkdirSync(path.join(tmp, '.claude', 'skills'), { recursive: true });
    fs.mkdirSync(path.join(tmp, '.claude', 'ukit', 'index'), { recursive: true });
    fs.copyFileSync(CATALOG, path.join(tmp, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
    fs.copyFileSync(path.join(path.dirname(CATALOG), 'lane-signals.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'lane-signals.mjs'));
    fs.copyFileSync(path.join(path.dirname(CATALOG), 'publication-intent.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'publication-intent.mjs'));
    execFileSync(HOOK, [], { cwd: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp }, input: JSON.stringify({ session_id: 's', prompt }), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    const state = JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
    return state.routeSummary?.executionContract || {};
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const DOC_ONLY = [
  ['Viết tài liệu kế hoạch triển khai vào docs/plans/rollout.md; không deploy, không publish npm.', 'docs/plans/rollout.md'],
  ['Write a deployment plan document in docs/plans/deploy.md; do not deploy or publish.', 'docs/plans/deploy.md'],
  ['Write a migration guide in docs/MIGRATION.md for 3.4.79. Do not publish.', 'docs/MIGRATION.md'],
  ['Update docs/AI_HANDOFF/queued/README.md to describe the superseded queue contract.', 'docs/AI_HANDOFF/queued/README.md'],
  ['Update docs/x.md and write the migration guide', 'docs/x.md'],
  ['Update docs/x.md and the release notes', 'docs/x.md'],
  ['Investigate logs and write a report to docs/report.md', 'docs/report.md'],
  ['Write a complete guide in docs/x.md', 'docs/x.md'],
  ['Update docs/x.md to describe how to handle errors', 'docs/x.md'],
  ['Update docs/x.md with the new section', 'docs/x.md'],
];

describe('doc-only completion contract', () => {
  for (const [prompt, artifact] of DOC_ONLY) {
    it(`owes only the report artifact: ${prompt.slice(0, 48)}`, () => {
      const semantic = classifyTaskSemantics({ promptText: prompt });
      expect(semantic.taskKind).toBe('DOCUMENTATION_OUTPUT');
      expect(semantic.reportArtifact).toBe(artifact);
      expect(semantic.operationGoal).toBeUndefined();
    });
  }

  it.each([
    ['Fix the login bug in src/auth.js', 'CODE_IMPLEMENTATION'],
    ['Viết tài liệu kế hoạch rồi sửa luôn code trong src/app.js', 'CODE_IMPLEMENTATION'],
    ['Write tests for the plan in docs/plans/x.md', 'CODE_IMPLEMENTATION'],
    ['Implement the plan in docs/plans/x.md', 'CODE_IMPLEMENTATION'],
    ['Update docs/plans/x.md and fix src/a.js', 'CODE_IMPLEMENTATION'],
    ['Deploy the service to production and verify health.', 'OPERATIONAL'],
    ['Write a report in docs/r.md then deploy to production', 'MIXED'],
    // Review HIGH: a docs clause coordinated with a verb-less code/config/release target kept only report debt.
    ['Update docs/x.md and src/app.ts', 'CODE_IMPLEMENTATION'],
    ['Update docs/x.md and package.json version', 'CODE_IMPLEMENTATION'],
    ['Update docs/x.md and add a function that parses config', 'CODE_IMPLEMENTATION'],
    ['Update docs/x.md and add a database migration', 'CODE_IMPLEMENTATION'],
    ['Update docs/x.md and run the migration', 'CODE_IMPLEMENTATION'],
    ['Update docs/x.md and the config file config.yaml', 'CODE_IMPLEMENTATION'],
    ['Update docs/x.md and the Dockerfile', 'CODE_IMPLEMENTATION'],
    ['Write docs/x.md guide: also add endpoint /api/users', 'CODE_IMPLEMENTATION'],
    ['Update docs/api.md, then run yarn release', 'CODE_IMPLEMENTATION'],
    ['Update docs/x.md and add validation', 'CODE_IMPLEMENTATION'],
    // Re-review HIGH: a verb/noun blacklist cannot be complete; a docs-path-free clause must be doc words only.
    ...['write the login handler', 'rewrite the parser', 'correct the bug in login', 'resolve the crash',
      'patch the vulnerability', 'optimize performance', 'upgrade react', 'merge the PR', 'open a PR', 'tag v1.2.3',
      'upload the artifact', 'send the email to customers', 'migrate the users', 'go live', 'roll out to prod',
      'rollback', 'reboot the machine', 'kill the process', 'enable the feature', 'disable the cron',
      'cancel the cron job', 'flip the switch', 'verify the fix works in production',
      // Round 3: a bare ordering noun is an order, not a doc modifier.
      'release', 'write the migration', 'rollout', 'upgrade', 'deployment',
      // Round 4 (MEDIUM): ambiguous nouns that can name code stay on the code contract.
      'update the page', 'update the file', 'write the contract', 'write the entry']
      .map((order) => [`Update docs/x.md and ${order}`, expect.not.stringMatching(/^DOCUMENTATION_OUTPUT$/)]),
    ['- Update docs/x.md\n- Write the login handler', 'CODE_IMPLEMENTATION'],
    ['Update docs/x.md. Write the login handler.', 'CODE_IMPLEMENTATION'],
    ['Write docs/guide.md guide and write the login handler', 'CODE_IMPLEMENTATION'],
    ['Update docs/x.md to fix the login handler', 'CODE_IMPLEMENTATION'],
    ['Investigate the crash, fix it and write a report to docs/r.md', 'CODE_IMPLEMENTATION'],
    ['Check the handler and patch it, then write docs/r.md report', 'CODE_IMPLEMENTATION'],
    // Round 5: an inspection lead must not launder a write/update order the ACTION_VERB list omits.
    ['Investigate logs and write the fix. Write a report to docs/r.md', 'CODE_IMPLEMENTATION'],
    ['investigate logs and write the fix and write a report to docs/r.md', 'CODE_IMPLEMENTATION'],
    ['xem log rồi cập nhật code and write a report to docs/r.md', 'CODE_IMPLEMENTATION'],
    ['Investigate logs. Xem log rồi cập nhật code. Write a report to docs/r.md', 'CODE_IMPLEMENTATION'],
    // Round 6 (LOW): a vague order inside or beside a docs-path clause is still an order.
    ...['Update docs/x.md, do it', 'Update docs/x.md do it', 'Update docs/x.md, proceed', 'Update docs/x.md and handle it',
      'Update docs/x.md and execute it', 'Update docs/x.md, then go ahead', 'Update docs/x.md and finish the task',
      'Cập nhật docs/x.md rồi làm tiếp phần còn lại']
      .map((prompt) => [prompt, expect.not.stringMatching(/^DOCUMENTATION_OUTPUT$/)]),
    // Final review (IMPORTANT): a docs-path clause is whitelist-only; an order behind plus/once/as well as/
    // parentheses/colon is never laundered as free prose.
    ...['Update docs/x.md plus revert main', 'Update docs/security.md once you rotate the leaked AWS keys',
      'Update docs/changelog.md as well as releasing v2.1', 'Update docs/ops.md plus purge the CDN cache',
      'Update docs/x.md: revert main', 'Update docs/x.md (revert main first)', 'Write a guide in docs/x.md (also revert main)',
      'Update docs/x.md plus unpublish v2', 'Update docs/x.md plus terminate the instance',
      'Update docs/x.md to describe how to handle errors plus revert main', 'Update docs/x.md to describe src/app.ts']
      .map((prompt) => [prompt, expect.not.stringMatching(/^DOCUMENTATION_OUTPUT$/)]),
  ])('keeps code/deploy obligations: %s', (prompt, kind) => {
    expect(classifyTaskSemantics({ promptText: prompt }).taskKind).toEqual(kind);
  });

  it('routes the embedded hook engine to the same doc-only contract', () => {
    const doc = routeContract(DOC_ONLY[1][0]);
    expect(doc.taskKind).toBe('DOCUMENTATION_OUTPUT');
    expect(doc.completionEvidence).toEqual(['report-artifact']);
    const code = routeContract('Fix the login bug in src/auth.js');
    expect(code.completionEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
    const deploy = routeContract('Deploy the service to production and verify health.');
    expect(deploy.completionEvidence).toEqual(['operation-verification']);
  });
});
